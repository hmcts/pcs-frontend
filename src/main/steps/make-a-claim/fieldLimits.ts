/**
 * The longest answer each field takes. Where pcs-api's CitizenPossessionClaimValidator checks a field these match
 * its limits, so nothing the journey accepts is refused at submit.
 */
const ADDRESS_LINE = 100;
const POSTCODE = 14;

export const FIELD_LIMITS = {
  addressLine: ADDRESS_LINE,
  postcode: POSTCODE,
} as const;
