import config from 'config';
import { NextFunction, Request, Response } from 'express';

import { HTTPError } from '../../../HttpError';
import { createFormStep } from '../../../modules/steps';
import { flowConfig } from '../flow.config';

import { Logger } from '@modules/logger';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import {
  type PaymentSessionState,
  getPaymentSessionState,
  persistPaymentSessionState,
} from '@services/paymentSessionService';
import { mapRequestLanguageToPaymentLanguage, paymentService } from '@services/pcsApi/paymentService';

const STEP_NAME = 'pay-for-your-application';

const logger = Logger.getLogger(STEP_NAME);

// Paying twice for one application:
// - Once the fee is paid, pcs-api refuses to start another card payment on it (PaymentService.verifyNotPaidFee).
// - Once a payment comes back paid or pending, the session keeps only its payment reference, so this page can't start
//   another; going Back to it after paying is sent to "Application submitted" instead (applicationFeePaymentFinished).
// - Back from GOV.UK Pay before paying, then Continue again, starts a second payment; the first is never completed,
//   so it expires unpaid.
// - Still open: two payments started (two tabs) and both completed before the first callback marks the fee paid.
//   Ask Linus whether the payments service cancels an unfinished payment when another is started on the same service
//   request; if not, the guard belongs in pcs-api, for the claim and counterclaim fees too (15 Dec 2026).

// Whether the card payment last started for this case's application fee has come back paid or pending: the payment
// return then keeps only its payment reference (retainPaymentReferenceOnly), dropping the fee.
function applicationFeePaymentFinished(req: Request, caseReference: string | undefined): boolean {
  const started = caseReference ? req.session.applicationFeePayments?.[caseReference] : undefined;
  const payment = getPaymentSessionState(req);
  return !!started && payment?.paymentReference === started && !payment.serviceRequestReference;
}

function applicationSubmittedUrl(caseReference: string): string {
  return getStepUrl('application-submitted', flowConfig, caseReference);
}

// The application fee the payment session was set up with when the application on this case was submitted.
// The session holds one payment, so an application submitted on another case in another tab replaces it:
// refuse it rather than show or charge that case's fee here.
function requirePaymentSession(
  req: Request
): PaymentSessionState & { caseReference: string; serviceRequestReference: string; feeAmount: number } {
  const paymentSessionState = getPaymentSessionState(req);
  if (!paymentSessionState) {
    throw new HTTPError('No payment session set up', 500);
  }
  const caseReference = req.res?.locals.validatedCase?.id;
  if (!caseReference || paymentSessionState.caseReference !== String(caseReference)) {
    logger.warn('The payment session belongs to another case');
    throw new HTTPError('Payment error', 500);
  }
  const { serviceRequestReference, feeAmount } = paymentSessionState;
  if (!serviceRequestReference) {
    logger.warn('No payment service request reference found in session');
    throw new HTTPError('Payment error', 500);
  }
  if (!feeAmount) {
    logger.warn('No fee amount found in session');
    throw new HTTPError('Payment error', 500);
  }
  return { ...paymentSessionState, caseReference: String(caseReference), serviceRequestReference, feeAmount };
}

export const step: StepDefinition = createFormStep({
  customTemplate: `${__dirname}/payForYourApplication.njk`,
  fields: [],
  flowConfig,
  journeyFolder: 'makeAnApplication',
  stepDir: __dirname,
  stepName: STEP_NAME,
  translationKeys: {
    pageTitle: 'pageTitle',
    heading: 'heading',
    applicationFee: 'applicationFee',
    formattedFeeAmount: 'formattedFeeAmount',
    youWillBeRedirected: 'youWillBeRedirected',
    govPayIsASecureService: 'govPayIsASecureService',
    continueToPayment: 'buttons.continueToPayment',
  },
  // Showing the page only shows the fee. The card payment is created when the user presses
  // "Continue to payment", as for the claim fee, so reloading the page or coming Back to it
  // doesn't create another payment.
  // The POST handler reads this before beforeRedirect, so once the fee is paid it gives nothing rather than
  // refusing, and beforeRedirect sends the user on to "Application submitted".
  extendGetContent: async (req: Request) => {
    const caseReference = req.res?.locals.validatedCase?.id;
    if (caseReference && applicationFeePaymentFinished(req, caseReference)) {
      return {};
    }
    return { feeAmount: requirePaymentSession(req).feeAmount };
  },
  // Create the card payment and send the browser to the payment page with a redirect, as the claim
  // fee and the counterclaim fee do, rather than putting the payment page's address in the page.
  beforeRedirect: async (req: Request) => {
    const accessToken = req.session.user?.accessToken;
    if (!accessToken) {
      logger.warn('User not authenticated - no access token');
      throw new HTTPError('Authentication required', 401);
    }

    const caseReference = req.res?.locals.validatedCase?.id;
    if (caseReference && applicationFeePaymentFinished(req, caseReference)) {
      req.res?.redirect(303, applicationSubmittedUrl(caseReference));
      return;
    }

    const paymentSessionState = requirePaymentSession(req);

    const paymentReturnUrl = config.get('payment.returnUrl') as string;
    if (!paymentReturnUrl) {
      logger.error('No payment return URL configured');
      throw new HTTPError('Payment error', 500);
    }

    const createCardPaymentResponse = await paymentService.createCardPaymentRequest(
      accessToken,
      paymentSessionState.serviceRequestReference,
      {
        amount: paymentSessionState.feeAmount,
        language: mapRequestLanguageToPaymentLanguage(req.language),
        returnUrl: paymentReturnUrl,
      }
    );

    const paymentConfirmationUrl = applicationSubmittedUrl(paymentSessionState.caseReference);
    const paymentUnsuccessfulUrl = getStepUrl('payment-unsuccessful', flowConfig, paymentSessionState.caseReference);

    req.session.applicationFeePayments = {
      ...req.session.applicationFeePayments,
      [paymentSessionState.caseReference]: createCardPaymentResponse.paymentReference,
    };
    await persistPaymentSessionState(req, {
      ...paymentSessionState,
      paymentReference: createCardPaymentResponse.paymentReference,
      successRedirectUrl: paymentConfirmationUrl + '?status=success',
      pendingRedirectUrl: paymentConfirmationUrl + '?status=pending',
      failureRedirectUrl: paymentUnsuccessfulUrl,
    });

    req.res?.redirect(303, createCardPaymentResponse.nextUrl); // postHandler short-circuits on res.headersSent
  },
});

// Back to this page after the fee is paid goes to "Application submitted" rather than an error, as the fee has gone
// from the session. registerSteps runs step middleware on GET, after the case is loaded.
step.middleware = [
  ...(step.middleware ?? []),
  (req: Request, res: Response, next: NextFunction) => {
    const caseReference = res.locals.validatedCase?.id;
    if (caseReference && applicationFeePaymentFinished(req, caseReference)) {
      return res.redirect(303, applicationSubmittedUrl(caseReference));
    }
    return next();
  },
];
