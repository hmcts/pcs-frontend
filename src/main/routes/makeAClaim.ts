import { randomUUID } from 'crypto';

import config from 'config';
import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import { escape } from 'lodash';

import { CallbackRejectedError, HTTPError } from '../HttpError';
import {
  CLAIMANT_ACCOUNT_URL,
  CLAIMANT_DASHBOARD_ROUTE,
  CLAIM_FEE_PAYMENT_RETURN_SEGMENT,
  CLAIM_SUBMITTED_ROUTE,
  MAKE_A_CLAIM_ROUTE,
  PAY_CLAIM_FEE_ROUTE,
  PAY_CLAIM_FEE_START_ROUTE,
  claimFeePaymentRedirects,
  makeAClaimPath,
} from '../constants/makeAClaimRoutes';
import { oidcMiddleware } from '../middleware';
import { taskListPath } from '../steps/make-a-claim/flow.config';
import { formatPence } from '../steps/make-a-claim/rentHistory';
import { startFlowConfig } from '../steps/make-a-claim/start/flow.config';
import { startStepRegistry } from '../steps/make-a-claim/start/stepRegistry';
import { AWAITING_SUBMISSION, submittedClaimRedirect } from '../steps/make-a-claim/submittedClaim';
import { penceToPounds } from '../steps/utils/currencyConversion';

import { Logger } from '@modules/logger';
import { getTranslationFunction, stepDependencyCheckMiddleware, withStepContext } from '@modules/steps';
import type { GetController } from '@modules/steps/controller';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import type { CcdCase } from '@services/ccdCase.interface';
import { getPaymentSessionState, persistPaymentSessionState } from '@services/paymentSessionService';
import { type PaymentOutcome, getClaimFeePaymentOutcome, paymentService } from '@services/pcsApi/paymentService';
import { formatCaseReferenceForDisplay, sanitiseCaseReference } from '@utils/caseReference';
import { findClaimantCase, sessionUserId } from '@utils/claimantClaims';
import { safeRedirect303 } from '@utils/safeRedirect';

const logger = Logger.getLogger('makeAClaim');

function controllerOf(step: StepDefinition): GetController {
  return typeof step.getController === 'function' ? step.getController() : step.getController;
}

/** Mounts the pages asked before a claim exists, each signed in unless its flow says otherwise. */
function registerStartSteps(app: Application): void {
  for (const step of Object.values(startStepRegistry)) {
    const requiresAuth = startFlowConfig.steps[step.name]?.requiresAuth !== false;
    const auth: RequestHandler[] = requiresAuth ? [oidcMiddleware] : [];
    const context = withStepContext({ name: step.name, journey: 'makeAClaim' });
    app.get(
      step.url,
      context,
      ...auth,
      stepDependencyCheckMiddleware(startFlowConfig),
      ...(step.middleware ?? []),
      (req, res) => controllerOf(step).get(req, res)
    );
    if (step.postController) {
      app.post(step.url, context, ...auth, step.postController.post);
    }
  }
}

interface ClaimFeeDetails {
  serviceRequestReference: string;
  feeAmountInPence: string;
  paid: boolean;
}

/** The fee for a submitted claim, as pcs-api keeps it on the case, or as the submit gave it when the case does not show it yet. */
function claimFeeFor(req: Request, ccdCase: CcdCase, caseReference: string): ClaimFeeDetails | undefined {
  const claimFee = ccdCase.data.claimFee;
  const paid = claimFee?.paymentStatus === 'PAID';
  if (claimFee?.serviceRequestReference && claimFee.feeAmount) {
    return {
      serviceRequestReference: claimFee.serviceRequestReference,
      feeAmountInPence: claimFee.feeAmount,
      paid,
    };
  }
  const session = getPaymentSessionState(req);
  if (session?.caseReference === caseReference && session.serviceRequestReference && session.feeAmountInPence) {
    return {
      serviceRequestReference: session.serviceRequestReference,
      feeAmountInPence: session.feeAmountInPence,
      paid,
    };
  }
  return undefined;
}

interface CardPaymentOutcome {
  outcome?: PaymentOutcome;
  /** The payment reference of the card payment that went through. */
  paidReference?: string;
}

/** How long GOV.UK Pay keeps a card payment open for the claimant to finish after it is started. */
const OPEN_CARD_PAYMENT_MS = 90 * 60 * 1000;

/**
 * How the card payments started for the claim fee went: success as soon as one did, else pending if any is still being
 * made, else failed. pcs-api learns of a payment from Payments a little later, so until then the claim's own payment
 * status would still offer to take the fee again. A payment whose status cannot be read counts as pending, and so does
 * one the claimant has not come back from while GOV.UK Pay keeps it open, as Back or a second tab could otherwise start
 * another; Payments itself refuses a second card payment once one has succeeded.
 */
async function cardPaymentOutcome(req: Request, caseReference: string): Promise<CardPaymentOutcome> {
  const payments = req.session.claimFeePayments?.[caseReference] ?? [];
  const outcomes: PaymentOutcome[] = [];
  for (const { paymentReference, internalReference, startedAt } of [...payments].reverse()) {
    if (!internalReference) {
      if (startedAt !== undefined && Date.now() - startedAt < OPEN_CARD_PAYMENT_MS) {
        outcomes.push('pending');
      }
      continue;
    }
    try {
      const { status } = await paymentService.getCardPaymentStatus(
        req.session.user?.accessToken as string,
        internalReference as string
      );
      const outcome = getClaimFeePaymentOutcome(status);
      if (outcome === 'success') {
        return { outcome, paidReference: paymentReference };
      }
      outcomes.push(outcome);
    } catch (error) {
      logger.warn('Could not read the claim fee card payment status', error);
      outcomes.push('pending');
    }
  }
  return { outcome: (['pending', 'failure'] as const).find(outcome => outcomes.includes(outcome)) };
}

interface ClaimFeeState extends CardPaymentOutcome {
  fee?: ClaimFeeDetails;
  /** The fee while it is still to be taken: not paid, and no card payment for it has gone through or is under way. */
  due?: ClaimFeeDetails;
  /** pcs-api asked for the fee at submit, but neither the case nor the submit says what it is. */
  feeMissing: boolean;
}

/**
 * The claim's fee and how the card payments for it went, from the case and the payments the claimant came back with.
 * Help with Fees covers the whole fee, so a claim with a Help with Fees reference owes nothing, as submittedClaimRedirect
 * has it. A fee the case shows as paid needs no look at the card payments.
 */
async function claimFeeState(req: Request, ccdCase: CcdCase, caseReference: string): Promise<ClaimFeeState> {
  if (ccdCase.data.claimFee?.helpWithFeesReference) {
    return { feeMissing: false };
  }
  const fee = claimFeeFor(req, ccdCase, caseReference);
  const card = fee?.paid ? {} : await cardPaymentOutcome(req, caseReference);
  const due = fee && !fee.paid && card.outcome !== 'success' && card.outcome !== 'pending' ? fee : undefined;
  const feeMissing = !fee && Boolean(req.session.claimFeesRequired?.[caseReference]);
  return { fee, ...card, due, feeMissing };
}

/** The message the pay page shows for each way a payment did not go through. */
const PAYMENT_PROBLEMS = new Map([
  ['failed', 'paymentFailed'],
  ['declined', 'paymentDeclined'],
]);

function caseReferenceOf(req: Request): string {
  const caseReference = sanitiseCaseReference(String(req.params.caseReference ?? ''));
  if (!caseReference) {
    throw new HTTPError('Invalid case reference format', 404);
  }
  return caseReference;
}

/**
 * The submitted claim's case, read once for the request. The pages of a submitted claim are the claimant's alone: a
 * user who can read the case without having made the claim, such as its defendant, is shown it as not found. It asks
 * CCD for the user's role on this one case rather than searching, so it holds straight after the claim is submitted.
 */
async function requireClaimant(req: Request, caseReference: string): Promise<CcdCase> {
  const accessToken = req.session.user?.accessToken;
  if (!accessToken) {
    throw new HTTPError('Authentication required', 401);
  }
  const ccdCase = await findClaimantCase(accessToken, sessionUserId(req), caseReference);
  if (!ccdCase) {
    throw new HTTPError('Case not found', 404);
  }
  return ccdCase;
}

function pageContent(req: Request, keys: string[], prefix: string): Record<string, unknown> {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  return {
    t,
    signedIn: true,
    ...Object.fromEntries(keys.map(key => [key, t(`makeAClaim:${prefix}.${key}`, { returnObjects: true })])),
  };
}

function registerSubmittedClaimRoutes(app: Application): void {
  app.get(PAY_CLAIM_FEE_ROUTE, oidcMiddleware, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const caseReference = caseReferenceOf(req);
      const ccdCase = await requireClaimant(req, caseReference);
      const { due: fee, feeMissing } = await claimFeeState(req, ccdCase, caseReference);
      if (feeMissing) {
        logger.error(`pcs-api asked for the claim fee of case ${caseReference} without saying what it is`);
        throw new HTTPError('Claim fee not available', 503);
      }
      if (!fee) {
        return res.redirect(303, makeAClaimPath(CLAIM_SUBMITTED_ROUTE, caseReference));
      }
      const content = pageContent(
        req,
        [
          'pageTitle',
          'heading',
          'makePaymentHeading',
          'feeHeading',
          'amountHeading',
          'feeName',
          'payButton',
          'problemTitle',
        ],
        'payClaimFee'
      );
      const t = content.t as ReturnType<typeof getTranslationFunction>;
      const paymentProblem = PAYMENT_PROBLEMS.get(String(req.query.payment));
      res.render('make-a-claim/templates/payClaimFee.njk', {
        ...content,
        feeAmount: formatPence(fee.feeAmountInPence),
        payIntro: t('makeAClaim:payClaimFee.payIntro', { feeAmount: formatPence(fee.feeAmountInPence) }),
        payUrl: makeAClaimPath(PAY_CLAIM_FEE_START_ROUTE, caseReference),
        paymentProblem: paymentProblem ? t(`makeAClaim:payClaimFee.${paymentProblem}`) : undefined,
      });
    } catch (error) {
      next(error);
    }
  });

  // Only "Pay claim fee" starts a payment, as a POST, so opening, refreshing or prefetching the address does not.
  app.get(PAY_CLAIM_FEE_START_ROUTE, oidcMiddleware, (req: Request, res: Response, next: NextFunction) => {
    try {
      return res.redirect(303, makeAClaimPath(PAY_CLAIM_FEE_ROUTE, caseReferenceOf(req)));
    } catch (error) {
      return next(error);
    }
  });

  app.post(PAY_CLAIM_FEE_START_ROUTE, oidcMiddleware, async (req: Request, res: Response, next: NextFunction) => {
    let ccdCase: CcdCase;
    // Outside the payment's try, so a non-claimant is not found rather than offered to try the payment again.
    try {
      ccdCase = await requireClaimant(req, caseReferenceOf(req));
    } catch (error) {
      return next(error);
    }
    try {
      const caseReference = caseReferenceOf(req);
      const { due: fee, feeMissing } = await claimFeeState(req, ccdCase, caseReference);
      if (feeMissing) {
        logger.error(`pcs-api asked for the claim fee of case ${caseReference} without saying what it is`);
        throw new HTTPError('Claim fee not available', 503);
      }
      if (!fee) {
        return res.redirect(303, makeAClaimPath(CLAIM_SUBMITTED_ROUTE, caseReference));
      }
      const returnKey = randomUUID();
      const payment = await paymentService.startCardPaymentRequest({
        accessToken: req.session.user?.accessToken as string,
        serviceRequestReference: fee.serviceRequestReference,
        amount: Number(penceToPounds(fee.feeAmountInPence)),
        requestLanguage: req.language,
        returnUrl: `${config.get<string>('payment.returnUrl')}/${CLAIM_FEE_PAYMENT_RETURN_SEGMENT}/${returnKey}`,
      });
      req.session.claimFeePayments = {
        ...req.session.claimFeePayments,
        [caseReference]: [
          ...(req.session.claimFeePayments?.[caseReference] ?? []),
          { paymentReference: payment.paymentReference, returnKey, startedAt: Date.now() },
        ],
      };
      await persistPaymentSessionState(req, {
        caseReference,
        serviceRequestReference: fee.serviceRequestReference,
        feeAmountInPence: fee.feeAmountInPence,
        paymentReference: payment.paymentReference,
        ...claimFeePaymentRedirects(caseReference),
      });
      return res.redirect(303, payment.nextUrl);
    } catch (error) {
      logger.error('Failed to start the claim fee card payment', error);
      const caseReference = sanitiseCaseReference(String(req.params.caseReference ?? ''));
      return caseReference
        ? safeRedirect303(res, `${makeAClaimPath(PAY_CLAIM_FEE_ROUTE, caseReference)}?payment=failed`, '/', ['/case'])
        : next(error);
    }
  });

  app.get(CLAIM_SUBMITTED_ROUTE, oidcMiddleware, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const caseReference = caseReferenceOf(req);
      const ccdCase = await requireClaimant(req, caseReference);
      if (ccdCase.state === AWAITING_SUBMISSION) {
        return res.redirect(303, taskListPath(caseReference));
      }
      const { fee, outcome, paidReference, due, feeMissing } = await claimFeeState(req, ccdCase, caseReference);
      if (due || feeMissing) {
        // A card payment that did not go through is explained on the pay page, as on a return from GOV.UK Pay.
        const problem = outcome === 'failure' ? '?payment=failed' : '';
        return res.redirect(303, `${makeAClaimPath(PAY_CLAIM_FEE_ROUTE, caseReference)}${problem}`);
      }
      const content = pageContent(
        req,
        [
          'submittedIntro',
          'generalApplicationAndSupport',
          'whatHappensNextHeading',
          'whatHappensNext',
          'paymentSummaryHeading',
          'paymentForLabel',
          'claimFeeName',
          'totalAmountLabel',
          'claimFormHeading',
          'claimFormText',
          'claimFormLink',
          'feedbackLink',
          'closeButton',
        ],
        'claimSubmitted'
      );
      const t = content.t as ReturnType<typeof getTranslationFunction>;
      // The title says what is recorded of the payment, not what the address says.
      const titleKey =
        fee?.paid || outcome === 'success' ? 'panelTitle' : outcome === 'pending' ? 'pendingTitle' : 'submittedTitle';
      const panelTitle = t(`makeAClaim:claimSubmitted.${titleKey}`);
      res.render('make-a-claim/templates/claimSubmitted.njk', {
        ...content,
        pageTitle: panelTitle,
        panelTitle,
        paymentReferenceText: paidReference
          ? t('makeAClaim:claimSubmitted.paymentReference', { paymentReference: escape(paidReference) })
          : undefined,
        totalAmount: fee ? formatPence(fee.feeAmountInPence) : undefined,
        overviewUrl: CLAIMANT_ACCOUNT_URL,
        panelText: t('makeAClaim:claimSubmitted.panelText', {
          caseNumber: formatCaseReferenceForDisplay(caseReference),
        }),
        claimFormUrl: makeAClaimPath(CLAIMANT_DASHBOARD_ROUTE, caseReference),
        feedbackUrl: 'https://www.smartsurvey.co.uk/s/Poss_feedback/',
      });
    } catch (error) {
      next(error);
    }
  });
}

/**
 * A journey page fails once the claim is submitted, because its event only runs on a draft: a second click on
 * Submit, or a page opened in another tab. CCD refuses that with a 422 and no callback errors. Send the claimant on
 * to the claim's fee instead of an error page; every other error goes to the error handler.
 */
async function submittedClaimErrorHandler(
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!(error instanceof HTTPError) || error.status !== 422 || error instanceof CallbackRejectedError) {
    return next(error);
  }
  const caseReference = sanitiseCaseReference(String(req.params.caseReference ?? ''));
  const accessToken = req.session?.user?.accessToken;
  const redirect = caseReference && accessToken ? await submittedClaimRedirect(accessToken, caseReference) : undefined;
  return redirect ? res.redirect(303, redirect) : next(error);
}

export default function makeAClaimRoutes(app: Application): void {
  registerStartSteps(app);
  registerSubmittedClaimRoutes(app);
  app.use(MAKE_A_CLAIM_ROUTE, submittedClaimErrorHandler);
}
