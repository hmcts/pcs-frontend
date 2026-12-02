/** Path patterns of the private landlord make a claim journey, for its routes and its feature gate. */
export const MAKE_A_CLAIM_START_ROUTE = '/make-a-claim';

export const PROPERTY_INELIGIBLE_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-ineligible`;

export const PROPERTY_NO_COURT_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-no-court`;

/** Every path pattern the journey serves; each also covers the paths below it. */
export const MAKE_A_CLAIM_ROUTES = [MAKE_A_CLAIM_START_ROUTE] as const;
