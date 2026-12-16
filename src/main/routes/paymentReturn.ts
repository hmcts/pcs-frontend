import type { Application, Request, Response } from 'express';

import { CLAIM_FEE_PAYMENT_RETURN_SEGMENT, claimFeePaymentRedirects } from '../constants/makeAClaimRoutes';
import { oidcMiddleware } from '../middleware/oidc';

import { Logger } from '@modules/logger';
import { clearPaymentReferenceOnly, retainPaymentReferenceOnly } from '@services/paymentSessionService';
import {
  getClaimFeePaymentOutcome,
  getPaymentOutcome,
  isDeclinedPaymentStatus,
  paymentService,
} from '@services/pcsApi/paymentService';
import { safeRedirect303 } from '@utils/safeRedirect';

const logger = Logger.getLogger('paymentReturn');

function getDefaultReturnPath(caseReference?: string): string {
  return caseReference ? `/case/${caseReference}` : '/';
}

async function handlePaymentReturnConfirmation(req: Request, res: Response): Promise<void | Response> {
  const paymentSession = req.session.payment;
  const accessToken = req.session.user?.accessToken;

  if (!paymentSession?.paymentReference) {
    logger.warn('Payment return called without payment reference in session');
    return safeRedirect303(res, '/', '/', ['/']);
  }

  const internalPaymentReference = req.params.internalReference as string;

  if (!accessToken) {
    logger.error('Payment return called without user access token');
    return res.status(401).render('error', { error: 'Authentication required' });
  }

  // Only for a claim fee payment this session started for the case, which is the payment it is waiting on, and only
  // its first return: an application fee on the same case also carries its case reference.
  const caseReference = paymentSession.caseReference;
  const claimFeePayment = caseReference
    ? req.session.claimFeePayments?.[caseReference]?.find(
        payment => payment.paymentReference === paymentSession.paymentReference
      )
    : undefined;
  if (claimFeePayment && !claimFeePayment.internalReference) {
    claimFeePayment.internalReference = internalPaymentReference;
  }

  const defaultReturnPath = getDefaultReturnPath(paymentSession.caseReference);

  try {
    const statusResponse = await paymentService.getCardPaymentStatus(accessToken, internalPaymentReference);
    const outcome = claimFeePayment
      ? getClaimFeePaymentOutcome(statusResponse.status)
      : getPaymentOutcome(statusResponse.status);

    const successRedirectUrl = paymentSession.successRedirectUrl || defaultReturnPath;
    const failureRedirectUrl = paymentSession.failureRedirectUrl || defaultReturnPath;
    const pendingRedirectUrl = paymentSession.pendingRedirectUrl || failureRedirectUrl;

    let redirectTarget = pendingRedirectUrl;

    if (outcome === 'success') {
      redirectTarget = successRedirectUrl;
      await retainPaymentReferenceOnly(req);
    } else if (outcome === 'failure') {
      redirectTarget =
        (isDeclinedPaymentStatus(statusResponse.status) && paymentSession.declinedRedirectUrl) || failureRedirectUrl;
      await clearPaymentReferenceOnly(req);
    } else {
      await retainPaymentReferenceOnly(req);
    }

    return safeRedirect303(res, redirectTarget, defaultReturnPath, ['/case', '/dashboard', '/payment']);
  } catch (error) {
    logger.error('Failed to retrieve card payment status on return callback', error);
    return safeRedirect303(res, paymentSession.failureRedirectUrl, defaultReturnPath, [
      '/case',
      '/dashboard',
      '/payment',
    ]);
  }
}

/** The claim fee payment a return URL names by its key, and the case it is for. */
function claimFeePaymentFor(
  req: Request,
  returnKey: string
): { caseReference: string; payment: NonNullable<Request['session']['claimFeePayments']>[string][number] } | undefined {
  for (const [caseReference, payments] of Object.entries(req.session.claimFeePayments ?? {})) {
    const payment = payments.find(started => started.returnKey === returnKey);
    if (payment) {
      return { caseReference, payment };
    }
  }
  return undefined;
}

/**
 * A claim fee card payment coming back from GOV.UK Pay, matched to the payment it is by the key its return URL names,
 * so that two payments in flight are each matched to their own return, whichever comes back first.
 */
async function handleClaimFeePaymentReturn(req: Request, res: Response): Promise<void | Response> {
  const accessToken = req.session.user?.accessToken;
  const found = claimFeePaymentFor(req, req.params.returnKey as string);
  if (!found) {
    logger.warn('Claim fee payment return called for a payment this session did not start');
    return safeRedirect303(res, '/', '/', ['/']);
  }
  if (!accessToken) {
    logger.error('Payment return called without user access token');
    return res.status(401).render('error', { error: 'Authentication required' });
  }
  const { caseReference, payment } = found;
  // Only its first return: the internal reference is what its status is looked up by from then on.
  payment.internalReference ??= req.params.internalReference as string;
  const redirects = claimFeePaymentRedirects(caseReference);
  const defaultReturnPath = getDefaultReturnPath(caseReference);
  // The session's payment details are kept for the latest payment started, which this one may not be.
  const isLatest = req.session.payment?.paymentReference === payment.paymentReference;
  try {
    const { status } = await paymentService.getCardPaymentStatus(accessToken, payment.internalReference);
    const outcome = getClaimFeePaymentOutcome(status);
    let redirectTarget = redirects.pendingRedirectUrl;
    if (outcome === 'success') {
      redirectTarget = redirects.successRedirectUrl;
    } else if (outcome === 'failure') {
      redirectTarget = isDeclinedPaymentStatus(status) ? redirects.declinedRedirectUrl : redirects.failureRedirectUrl;
    }
    if (isLatest && outcome === 'failure') {
      await clearPaymentReferenceOnly(req);
    } else if (isLatest) {
      await retainPaymentReferenceOnly(req);
    }
    return safeRedirect303(res, redirectTarget, defaultReturnPath, ['/case']);
  } catch (error) {
    logger.error('Failed to retrieve card payment status on return callback', error);
    return safeRedirect303(res, redirects.failureRedirectUrl, defaultReturnPath, ['/case']);
  }
}

export default function paymentReturnRoutes(app: Application): void {
  app.get(
    '/payment/return/:internalReference/confirmation{/:confirmationToken}',
    oidcMiddleware,
    handlePaymentReturnConfirmation
  );
  app.get(
    `/payment/return/${CLAIM_FEE_PAYMENT_RETURN_SEGMENT}/:returnKey/:internalReference/confirmation{/:confirmationToken}`,
    oidcMiddleware,
    handleClaimFeePaymentReturn
  );
}
