import type { Request } from 'express';

export interface PaymentSessionState {
  caseReference?: string;
  serviceRequestReference?: string;
  paymentReference?: string;
  feeAmount?: number;
  feeAmountInPence?: string;
  counterClaimAmountInPence?: string;
  counterClaimType?: string;
  successRedirectUrl?: string;
  failureRedirectUrl?: string;
  // Where a declined card goes when the journey explains it apart from other failures; otherwise failureRedirectUrl.
  declinedRedirectUrl?: string;
  pendingRedirectUrl?: string;
  customerReference?: string;
  pbaAccount?: string;
}

function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save(err => (err ? reject(err) : resolve()));
  });
}

export function setPaymentSessionState(req: Request, paymentSessionState: PaymentSessionState): void {
  req.session.payment = {
    ...paymentSessionState,
  };
}

export async function persistPaymentSessionState(
  req: Request,
  paymentSessionState: PaymentSessionState
): Promise<void> {
  setPaymentSessionState(req, paymentSessionState);
  await saveSession(req);
}

export function getPaymentSessionState(req: Request): PaymentSessionState | undefined {
  return req.session.payment;
}

export async function clearPaymentSessionState(req: Request): Promise<void> {
  delete req.session.payment;
  await saveSession(req);
}

/**
 * Keeps only the payment reference, and for the private landlord claim fee also the fee it was for, which the claim
 * submitted page falls back to while the case does not show the fee yet.
 */
export async function retainPaymentReferenceOnly(req: Request): Promise<void> {
  const paymentReference = req.session.payment?.paymentReference;

  if (!paymentReference) {
    await clearPaymentSessionState(req);
    return;
  }

  const { caseReference, serviceRequestReference, feeAmountInPence } = req.session.payment ?? {};
  req.session.payment = {
    paymentReference,
    ...(feeAmountInPence ? { caseReference, serviceRequestReference, feeAmountInPence } : {}),
  };
  await saveSession(req);
}

export async function clearPaymentReferenceOnly(req: Request): Promise<void> {
  const paymentSessionState = getPaymentSessionState(req);
  if (paymentSessionState) {
    delete paymentSessionState.paymentReference;
    await saveSession(req);
  }
}
