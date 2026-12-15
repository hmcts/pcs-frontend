import config from 'config';
import { Request } from 'express';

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

// The application fee the payment session was set up with when the application on this case was submitted.
// The session holds one payment, so an application submitted on another case in another tab replaces it:
// refuse it rather than show or charge that case's fee here.
function requirePaymentSession(
  req: Request
): PaymentSessionState & { serviceRequestReference: string; feeAmount: number } {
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
  return { ...paymentSessionState, serviceRequestReference, feeAmount };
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
  extendGetContent: async (req: Request) => ({ feeAmount: requirePaymentSession(req).feeAmount }),
  // Create the card payment and send the browser to the payment page with a redirect, as the claim
  // fee and the counterclaim fee do, rather than putting the payment page's address in the page.
  beforeRedirect: async (req: Request) => {
    const accessToken = req.session.user?.accessToken;
    if (!accessToken) {
      logger.warn('User not authenticated - no access token');
      throw new HTTPError('Authentication required', 401);
    }

    const paymentSessionState = requirePaymentSession(req);

    const paymentReturnUrl = config.get('payment.returnUrl') as string;
    if (!paymentReturnUrl) {
      logger.error('No payment return URL configured');
      throw new HTTPError('Payment error', 500);
    }

    const caseReference = req.res?.locals.validatedCase?.id;
    const createCardPaymentResponse = await paymentService.createCardPaymentRequest(
      accessToken,
      paymentSessionState.serviceRequestReference,
      {
        amount: paymentSessionState.feeAmount,
        language: mapRequestLanguageToPaymentLanguage(req.language),
        returnUrl: paymentReturnUrl,
      }
    );

    const paymentConfirmationUrl = getStepUrl('application-submitted', flowConfig, caseReference);
    const paymentUnsuccessfulUrl = getStepUrl('payment-unsuccessful', flowConfig, caseReference);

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
