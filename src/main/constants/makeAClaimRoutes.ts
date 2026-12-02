/** Path patterns of the private landlord make a claim journey, for its routes and its feature gate. */
export const MAKE_A_CLAIM_START_ROUTE = '/make-a-claim';

export const PROPERTY_INELIGIBLE_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-ineligible`;

export const PROPERTY_NO_COURT_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-no-court`;

export const CHECK_YOUR_ANSWERS_URL = `${MAKE_A_CLAIM_START_ROUTE}/check-your-answers`;

export const MAKE_A_CLAIM_ROUTE = '/case/:caseReference/make-a-claim';

/** The claimant's account page, "Your property possession account", which lists every claim they have made. */
export const CLAIMANT_ACCOUNT_URL = '/claims';

/** Every path pattern the journey serves; each also covers the paths below it. */
export const MAKE_A_CLAIM_ROUTES = [MAKE_A_CLAIM_START_ROUTE, MAKE_A_CLAIM_ROUTE] as const;
