/** Path patterns of the private landlord make a claim journey, for its routes and its feature gate. */
export const MAKE_A_CLAIM_START_ROUTE = '/make-a-claim';

export const PROPERTY_INELIGIBLE_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-ineligible`;

export const PROPERTY_NO_COURT_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-no-court`;

export const CHECK_YOUR_ANSWERS_URL = `${MAKE_A_CLAIM_START_ROUTE}/check-your-answers`;

export const MAKE_A_CLAIM_ROUTE = '/case/:caseReference/make-a-claim';

export const PAY_CLAIM_FEE_ROUTE = '/case/:caseReference/pay-claim-fee';

export const PAY_CLAIM_FEE_START_ROUTE = `${PAY_CLAIM_FEE_ROUTE}/start`;

export const CLAIM_SUBMITTED_ROUTE = '/case/:caseReference/claim-submitted';

export const CLAIMANT_DASHBOARD_ROUTE = '/case/:caseReference/claimant-dashboard';

/** The claimant's account page, "Your property possession account", which lists every claim they have made. */
export const CLAIMANT_ACCOUNT_URL = '/claims';

/** Every path pattern the journey serves; each also covers the paths below it. */
export const MAKE_A_CLAIM_ROUTES = [
  MAKE_A_CLAIM_START_ROUTE,
  MAKE_A_CLAIM_ROUTE,
  PAY_CLAIM_FEE_ROUTE,
  CLAIM_SUBMITTED_ROUTE,
  CLAIMANT_DASHBOARD_ROUTE,
] as const;

export function makeAClaimPath(route: string, caseReference: string): string {
  return route.replace(':caseReference', caseReference);
}

/**
 * The path a claim fee card payment comes back from GOV.UK Pay to, under the payment return URL, naming the payment
 * by a key of its own. Payments adds the payment's internal reference and `/confirmation` after it.
 */
export const CLAIM_FEE_PAYMENT_RETURN_SEGMENT = 'claim-fee';

/** Where a claimant goes back to after paying the claim fee, for each way the payment went. */
export function claimFeePaymentRedirects(caseReference: string): {
  successRedirectUrl: string;
  pendingRedirectUrl: string;
  failureRedirectUrl: string;
  declinedRedirectUrl: string;
} {
  const submitted = makeAClaimPath(CLAIM_SUBMITTED_ROUTE, caseReference);
  const pay = makeAClaimPath(PAY_CLAIM_FEE_ROUTE, caseReference);
  return {
    successRedirectUrl: `${submitted}?status=success`,
    pendingRedirectUrl: `${submitted}?status=pending`,
    failureRedirectUrl: `${pay}?payment=failed`,
    declinedRedirectUrl: `${pay}?payment=declined`,
  };
}
