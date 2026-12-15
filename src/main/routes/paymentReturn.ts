import type { Application, Request, Response } from 'express';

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

export default function paymentReturnRoutes(app: Application): void {
  app.get(
    '/payment/return/:internalReference/confirmation{/:confirmationToken}',
    oidcMiddleware,
    handlePaymentReturnConfirmation
  );
}
