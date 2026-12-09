/**
 * The longest answer each field takes. Where pcs-api's CitizenPossessionClaimValidator checks a field these match
 * its limits, so nothing the journey accepts is refused at submit.
 */
const NAME = 60;
const REASON = 500;
const CIRCUMSTANCES = 950;
const ADDRESS_LINE = 100;
const POSTCODE = 14;

export const FIELD_LIMITS = {
  claimantFirstName: NAME,
  claimantLastName: NAME,
  claimantName: NAME,
  organisationName: NAME,
  emailAddress: 254,
  phoneNumber: 20,
  textMessageNumber: 20,
  defendantFirstName: NAME,
  defendantLastName: NAME,
  otherTenancyTypeDetails: REASON,
  noTenancyAgreementReason: REASON,
  otherGroundsDetails: REASON,
  groundReason: REASON,
  defendantCircumstances: CIRCUMSTANCES,
  claimantCircumstances: CIRCUMSTANCES,
  addressLine: ADDRESS_LINE,
  postcode: POSTCODE,
  defaultText: 100,
  defaultLongText: REASON,
} as const;
