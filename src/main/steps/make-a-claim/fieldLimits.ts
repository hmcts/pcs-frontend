/**
 * The longest answer each field takes. Where pcs-api's CitizenPossessionClaimValidator checks a field these match
 * its limits, so nothing the journey accepts is refused at submit.
 */
const NAME = 60;
const SHORT_TEXT = 250;
const REASON = 500;
const CIRCUMSTANCES = 950;
const OTHER_REASONS = 6400;
const STATEMENT_OF_TRUTH = 100;
const ADDRESS_LINE = 100;
const POSTCODE = 14;
const RENT_SMART_WALES_NUMBER = 40;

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
  otherOccupationContractDetails: REASON,
  noTenancyAgreementReason: REASON,
  noCertificateOrReportReason: REASON,
  noWrittenTermsReason: REASON,
  noHmoLicenceReason: REASON,
  depositNotProtectedReason: REASON,
  registrationNumber: NAME,
  rentSmartWalesNumber: RENT_SMART_WALES_NUMBER,
  licensedAgentName: NAME,
  walesNoticeType: 60,
  otherGroundsDetails: REASON,
  groundReason: REASON,
  noNoticeReason: REASON,
  noticeTypeOther: 60,
  noticeUnavailableReason: REASON,
  handedToName: SHORT_TEXT,
  emailedTo: SHORT_TEXT,
  otherElectronicDetails: SHORT_TEXT,
  otherMethodDetails: SHORT_TEXT,
  recoverySteps: REASON,
  defendantCircumstances: CIRCUMSTANCES,
  claimantCircumstances: CIRCUMSTANCES,
  otherReasonsDetail: OTHER_REASONS,
  statementOfTruthFullName: STATEMENT_OF_TRUTH,
  statementOfTruthPosition: STATEMENT_OF_TRUTH,
  addressLine: ADDRESS_LINE,
  postcode: POSTCODE,
  defaultText: 100,
  defaultLongText: REASON,
} as const;
