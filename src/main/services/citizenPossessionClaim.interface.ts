import type { CcdCaseAddress, CcdCollectionItem, CcdDocumentReference } from './ccdCase.interface';
import type { CcdFlags } from './cuiRa/cuiRa.interface';

/** The private landlord's possession claim as pcs-api's `citizenPossessionClaim` field holds it. */
export type YesNo = 'YES' | 'NO';

export type CitizenClaimantType = 'PRIVATE_LANDLORD';

export type WhoIsClaiming = 'MYSELF' | 'SOLICITOR' | 'LITIGATION_FRIEND' | 'AGENT';

export type CitizenTenancyType = 'ASSURED' | 'EXCLUDED' | 'REGULATED' | 'OTHER';

/** The England tenancy or licence types as pcs-api's PrivateLandlordTypeOfTenancyLicence names them. */
export type PrivateLandlordTypeOfTenancyLicence =
  'ASSURED_TENANCY' | 'EXCLUDED_TENANCY' | 'REGULATED_TENANCY' | 'OTHER';

/** The tenancy type page's answers, and the names pcs-api keeps them by. */
export const TENANCY_TYPE_VALUES: Record<CitizenTenancyType, PrivateLandlordTypeOfTenancyLicence> = {
  ASSURED: 'ASSURED_TENANCY',
  EXCLUDED: 'EXCLUDED_TENANCY',
  REGULATED: 'REGULATED_TENANCY',
  OTHER: 'OTHER',
};

/** The occupation contract or licence asked about instead of the tenancy for a property in Wales. */
export type OccupationContractType = 'STANDARD_CONTRACT' | 'SECURE_CONTRACT' | 'OTHER';

export const RENT_ARREARS_GROUNDS = ['GROUND_8', 'GROUND_10', 'GROUND_11'] as const;

export type RentArrearsGround = (typeof RENT_ARREARS_GROUNDS)[number];

/** The rent arrears grounds, as the legal rep journey's AssuredRentArrearsPossessionGrounds names them. */
const ASSURED_RENT_ARREARS_GROUNDS = {
  GROUND_8: 'SERIOUS_RENT_ARREARS_GROUND8',
  GROUND_10: 'RENT_ARREARS_GROUND10',
  GROUND_11: 'PERSISTENT_DELAY_GROUND11',
} as const;

export type AssuredRentArrearsGround = (typeof ASSURED_RENT_ARREARS_GROUNDS)[RentArrearsGround];

export const MANDATORY_OTHER_GROUNDS = [
  'GROUND_1',
  'GROUND_1A',
  'GROUND_1B',
  'GROUND_2',
  'GROUND_2ZA',
  'GROUND_2ZB',
  'GROUND_2ZC',
  'GROUND_2ZD',
  'GROUND_4',
  'GROUND_4A',
  'GROUND_5',
  'GROUND_5A',
  'GROUND_5B',
  'GROUND_5C',
  'GROUND_5D',
  'GROUND_5E',
  'GROUND_5F',
  'GROUND_5G',
  'GROUND_5H',
  'GROUND_6',
  'GROUND_6A',
  'GROUND_6B',
  'GROUND_7',
  'GROUND_7A',
  'GROUND_7B',
] as const;

/** Grounds the claimant describes themselves, filed in their own category. */
export const OTHER_GROUND = 'OTHER';

export const DISCRETIONARY_OTHER_GROUNDS = [
  'GROUND_9',
  'GROUND_12',
  'GROUND_13',
  'GROUND_14',
  'GROUND_14A',
  'GROUND_14ZA',
  'GROUND_15',
  'GROUND_17',
  'GROUND_18',
] as const;

/** The mandatory grounds the grounds page lists: the other mandatory grounds, then Ground 8. */
export const MANDATORY_GROUNDS_LISTED = [...MANDATORY_OTHER_GROUNDS, 'GROUND_8'] as const;

/** The discretionary grounds the grounds page lists, with Grounds 10 and 11 in their place after Ground 9. */
export const DISCRETIONARY_GROUNDS_LISTED = [
  'GROUND_9',
  'GROUND_10',
  'GROUND_11',
  ...DISCRETIONARY_OTHER_GROUNDS.slice(1),
] as const;

export type OtherGround =
  | (typeof MANDATORY_OTHER_GROUNDS)[number]
  | (typeof DISCRETIONARY_OTHER_GROUNDS)[number]
  | RentArrearsGround
  | typeof OTHER_GROUND;

export const isRentArrearsGround = (ground: string | undefined): boolean =>
  (RENT_ARREARS_GROUNDS as readonly string[]).includes(ground ?? '');

/** The grounds on an excluded tenancy or licence, as pcs-api's IntroductoryDemotedOrOtherGrounds names them. */
export const EXCLUDED_GROUNDS = [
  'RENT_ARREARS',
  'ANTI_SOCIAL',
  'BREACH_OF_THE_TENANCY',
  'ABSOLUTE_GROUNDS',
  'OTHER',
] as const;

export type ExcludedGround = (typeof EXCLUDED_GROUNDS)[number];

/** The regulated tenancy grounds the grounds page lists under "Mandatory grounds", as pcs-api's PrivateLandlordRegulatedGround names them. */
export const REGULATED_MANDATORY_GROUNDS = [
  'REGULATED_GROUND_11',
  'REGULATED_GROUND_12',
  'REGULATED_GROUND_13',
  'REGULATED_GROUND_14',
  'REGULATED_GROUND_15',
  'REGULATED_GROUND_16',
  'REGULATED_GROUND_20',
] as const;

/** The regulated tenancy grounds the grounds page lists under "Discretionary grounds". */
export const REGULATED_DISCRETIONARY_GROUNDS = [
  'REGULATED_GROUND_1',
  'REGULATED_GROUND_2',
  'REGULATED_GROUND_3',
  'REGULATED_GROUND_4',
  'REGULATED_GROUND_5',
  'REGULATED_GROUND_6',
  'REGULATED_GROUND_8',
  'REGULATED_GROUND_9',
  'REGULATED_GROUND_10',
  'REGULATED_GROUND_10A',
] as const;

export type RegulatedGround =
  (typeof REGULATED_MANDATORY_GROUNDS)[number] | (typeof REGULATED_DISCRETIONARY_GROUNDS)[number];

/** Rent arrears or breach of the tenancy, after which a regulated tenancy is asked whether rent is owed. */
export const REGULATED_RENT_ARREARS_GROUND: RegulatedGround = 'REGULATED_GROUND_1';

/** Every regulated tenancy ground in the order the grounds page lists them. */
const LISTED_REGULATED_GROUNDS: readonly string[] = [
  ...REGULATED_MANDATORY_GROUNDS,
  ...REGULATED_DISCRETIONARY_GROUNDS,
];

/** The grounds that need no reason: the rent arrears ones, and other grounds, which have their own details. */
const GROUNDS_WITHOUT_REASON: readonly string[] = [...RENT_ARREARS_GROUNDS, OTHER_GROUND];

/** Every other ground in the order the grounds page lists them. */
const LISTED_GROUNDS: readonly string[] = [...MANDATORY_OTHER_GROUNDS, ...DISCRETIONARY_OTHER_GROUNDS, OTHER_GROUND];

export const WALES_DISCRETIONARY_GROUNDS = [
  'RENT_ARREARS_S157',
  'ANTISOCIAL_BEHAVIOUR_S157',
  'OTHER_BREACH_OF_CONTRACT_S157',
  'ESTATE_MANAGEMENT_GROUNDS_S160',
] as const;

export const WALES_MANDATORY_GROUNDS = [
  'FAILURE_TO_GIVE_UP_POSSESSION_S170',
  'LANDLORD_NOTICE_PERIODIC_S178',
  'SERIOUS_ARREARS_PERIODIC_S181',
  'LANDLORD_NOTICE_FT_END_S186',
  'SERIOUS_ARREARS_FIXED_TERM_S187',
  'FAIL_TO_GIVE_UP_BREAK_NOTICE_S191',
  'LANDLORD_BREAK_CLAUSE_S199',
  'CONVERTED_FIXED_TERM_SCH12_25B2',
] as const;

export type WalesGround = (typeof WALES_DISCRETIONARY_GROUNDS)[number] | (typeof WALES_MANDATORY_GROUNDS)[number];

export type WalesMandatoryGround = (typeof WALES_MANDATORY_GROUNDS)[number];

/** The mandatory grounds a secure contract offers; a standard contract offers them all. */
export const WALES_SECURE_MANDATORY_GROUNDS: readonly WalesMandatoryGround[] = [
  'FAILURE_TO_GIVE_UP_POSSESSION_S170',
  'LANDLORD_NOTICE_FT_END_S186',
  'FAIL_TO_GIVE_UP_BREAK_NOTICE_S191',
  'LANDLORD_BREAK_CLAUSE_S199',
];

/** Section 160, whose estate management grounds are chosen under it and each have a reason in its place. */
export const ESTATE_MANAGEMENT_GROUND = 'ESTATE_MANAGEMENT_GROUNDS_S160';

/** The estate management grounds, as pcs-api's EstateManagementGroundsWales names them. */
export const WALES_ESTATE_MANAGEMENT_GROUNDS = [
  'BUILDING_WORKS',
  'REDEVELOPMENT_SCHEMES',
  'CHARITIES',
  'DISABLED_SUITABLE_DWELLING',
  'HOUSING_ASSOCIATIONS_AND_TRUSTS',
  'SPECIAL_NEEDS_DWELLINGS',
  'RESERVE_SUCCESSORS',
  'JOINT_CONTRACT_HOLDERS',
  'OTHER_ESTATE_MANAGEMENT_REASONS',
] as const;

export type WalesEstateManagementGround = (typeof WALES_ESTATE_MANAGEMENT_GROUNDS)[number];

/** The Wales grounds that are claimed for rent arrears, and so lead into the rent arrears task. */
export const WALES_RENT_ARREARS_GROUNDS: readonly string[] = [
  'RENT_ARREARS_S157',
  'SERIOUS_ARREARS_PERIODIC_S181',
  'SERIOUS_ARREARS_FIXED_TERM_S187',
];

/** The Wales rent arrears ground that needs no reason; sections 181 and 187 each need one. */
const WALES_RENT_ARREARS_GROUND = 'RENT_ARREARS_S157';

/** Every Wales ground in the order the Wales grounds page lists them, the estate management grounds after section 160. */
const LISTED_WALES_GROUNDS: readonly string[] = [
  ...WALES_DISCRETIONARY_GROUNDS,
  ...WALES_ESTATE_MANAGEMENT_GROUNDS,
  ...WALES_MANDATORY_GROUNDS,
];

export type RentFrequency = 'WEEKLY' | 'FORTNIGHTLY' | 'MONTHLY' | 'OTHER';

/** How rent is paid when it is not weekly or monthly: at fixed intervals, or by an informal arrangement. */
export type RentPaymentPattern = 'FIXED_INTERVALS' | 'INFORMAL';

export const RENT_WEEKDAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;

export type RentWeekday = (typeof RENT_WEEKDAYS)[number];

/** The unit of "every [n] [unit]" for rent paid at fixed intervals, as pcs-api's RentIntervalUnit names them. */
export const RENT_INTERVAL_UNITS = ['DAYS', 'WEEKS', 'MONTHS', 'YEARS'] as const;

export type RentIntervalUnit = (typeof RENT_INTERVAL_UNITS)[number];

export type ProofType = 'UPLOAD_STATEMENT' | 'TABLE';

export type NoticeType = 'NOTICE_SEEKING_POSSESSION' | 'NOTICE_TO_QUIT' | 'OTHER';

export const NOTICE_METHODS = [
  'FIRST_CLASS_POST',
  'PERMITTED_PLACE',
  'PERSONALLY_HANDED',
  'EMAIL',
  'OTHER_ELECTRONIC',
  'OTHER',
] as const;

export type NoticeMethod = (typeof NOTICE_METHODS)[number];

/** The ways of serving notice as pcs-api's NoticeServedDetails names them: the permitted place under its own name. */
export type NoticeServiceMethod = Exclude<NoticeMethod, 'PERMITTED_PLACE'> | 'DELIVERED_PERMITTED_PLACE';

/** A way of serving notice as the how-served page names it, and as pcs-api keeps it. */
export const toNoticeServiceMethod = (method: NoticeMethod): NoticeServiceMethod =>
  method === 'PERMITTED_PLACE' ? 'DELIVERED_PERMITTED_PLACE' : method;

export const fromNoticeServiceMethod = (method: NoticeServiceMethod): NoticeMethod =>
  method === 'DELIVERED_PERMITTED_PLACE' ? 'PERMITTED_PLACE' : method;

/** Where pcs-api keeps the date and details of each way of serving notice. */
export const NOTICE_SERVED_METHOD_FIELDS: Record<
  NoticeMethod,
  { date: keyof NoticeServedFields; details?: keyof NoticeServedFields }
> = {
  FIRST_CLASS_POST: { date: 'notice_PostedDate' },
  PERMITTED_PLACE: { date: 'notice_DeliveredDate' },
  PERSONALLY_HANDED: { date: 'notice_HandedOverDate', details: 'notice_PersonName' },
  EMAIL: { date: 'notice_EmailSentDate', details: 'notice_EmailAddress' },
  OTHER_ELECTRONIC: { date: 'notice_OtherElectronicDate', details: 'notice_OtherElectronicExplanation' },
  OTHER: { date: 'notice_OtherDate', details: 'notice_OtherExplanation' },
};

/** The date and details fields under each way of serving notice. */
export const NOTICE_METHOD_DETAILS: Record<NoticeMethod, { date: string; details?: string }> = {
  FIRST_CLASS_POST: { date: 'postedDate' },
  PERMITTED_PLACE: { date: 'deliveredDate' },
  PERSONALLY_HANDED: { date: 'handedDate', details: 'handedToName' },
  EMAIL: { date: 'emailedDate', details: 'emailedTo' },
  OTHER_ELECTRONIC: { date: 'otherElectronicDate', details: 'otherElectronicDetails' },
  OTHER: { date: 'otherMethodDate', details: 'otherMethodDetails' },
};

/**
 * How a document was served on the contract holder in Wales: the same ways, dates and details as serving notice,
 * held in pcs-api's DocumentServiceDetails.
 */
export interface ServiceDetails {
  methods?: NoticeServiceMethod[];
  postedDate?: string;
  deliveredDate?: string;
  handedToName?: string;
  handedDate?: string;
  emailedTo?: string;
  emailedDate?: string;
  otherElectronicDetails?: string;
  otherElectronicDate?: string;
  otherMethodDetails?: string;
  otherMethodDate?: string;
}

/** The documents a Wales claimant says they have uploaded, as pcs-api's UploadedDocumentChecklistType names them. */
export const UPLOADED_DOCUMENT_CHECKLIST = [
  'OCCUPATION_LICENCE',
  'WRITTEN_TERMS_OF_OCCUPATION_CONTRACT',
  'ENERGY_PERFORMANCE_CERTIFICATE',
  'CURRENT_GAS_SAFETY_REPORT',
  'CURRENT_EICR_REPORT',
  'DEPOSIT_SCHEME',
  'NOTICE_SERVED',
] as const;

export type UploadedDocumentChecklistItem = (typeof UPLOADED_DOCUMENT_CHECKLIST)[number];

export type EqualityQuestionsChoice = 'CONTINUE' | 'SKIP';

export type LanguageUsed = 'ENGLISH' | 'WELSH' | 'ENGLISH_AND_WELSH';

export type LegislativeCountry = 'England' | 'Wales';

export type ClaimantKind = 'INDIVIDUAL' | 'ORGANISATION';

/** A defendant, as pcs-api's shared DefendantDetails holds one. */
export interface DefendantDetails {
  nameKnown?: YesNo;
  firstName?: string;
  lastName?: string;
  addressKnown?: YesNo;
  addressSameAsPossession?: YesNo;
  correspondenceAddress?: CcdCaseAddress;
}

/** The claimant, as pcs-api's shared ClientClaimantDetails holds one, with the contact answers a citizen gives. */
export interface ClientClaimantDetails {
  clientClaimantType?: ClaimantKind;
  firstName?: string;
  lastName?: string;
  organisationName?: string;
  address?: CcdCaseAddress;
  emailAddress?: string;
  contactByEmail?: YesNo;
  contactByPhone?: YesNo;
  phoneNumber?: string;
  contactByText?: YesNo;
  textMessageNumber?: string;
}

/** An additional claimant, as pcs-api's shared AdditionalClaimantDetails holds one. */
export interface AdditionalClaimantDetails {
  claimantType?: ClaimantKind;
  firstName?: string;
  lastName?: string;
  organisationName?: string;
  address?: CcdCaseAddress;
  emailAddress?: string;
  contactByPhone?: YesNo;
  phoneNumber?: string;
  contactByText?: YesNo;
  textMessageNumber?: string;
}

/** Documents as CCD `Document` collection items, the way pcs-api keeps them in the claim. */
export type ClaimDocuments = CcdCollectionItem<CcdDocumentReference>[];

export interface RentTableRow {
  periodStart?: string;
  dateDue?: string;
  amountDue?: string;
  datePaid?: string;
  amountPaid?: string;
}

export interface GroundReason {
  ground?: string;
  reason?: string;
}

/** The England tenancy or licence: pcs-api's shared TenancyLicenceDetails, unwrapped with its `tenancy_` prefix. */
export interface TenancyLicenceFields {
  tenancy_PrivateLandlordTypeOfTenancyLicence?: PrivateLandlordTypeOfTenancyLicence;
  tenancy_DetailsOfOtherTypeOfTenancyLicence?: string;
  tenancy_TenancyLicenceDate?: string;
  tenancy_HasCopyOfTenancyLicence?: YesNo;
  tenancy_ReasonsForNoTenancyLicenceDocuments?: string;
  tenancy_TenancyLicenceDocuments?: ClaimDocuments;
}

/** A yes or no answer as CCD's YesOrNo sends it. */
export type YesOrNo = 'Yes' | 'No';

/** The notice served: pcs-api's shared NoticeServedDetails, unwrapped with its `notice_` prefix. */
export interface NoticeServedFields {
  notice_NoticeType?: NoticeType;
  notice_OtherNoticeTypeDetails?: string;
  notice_ServiceMethods?: NoticeServiceMethod[];
  notice_PostedDate?: string;
  notice_DeliveredDate?: string;
  notice_PersonName?: string;
  notice_HandedOverDate?: string;
  notice_EmailAddress?: string;
  notice_EmailSentDate?: string;
  notice_OtherElectronicExplanation?: string;
  notice_OtherElectronicDate?: string;
  notice_OtherExplanation?: string;
  notice_OtherDate?: string;
  notice_PrivateLandlordAbleToUploadDocument?: YesNo;
  notice_UnableToUploadReason?: string;
  notice_Documents?: ClaimDocuments;
}

/** Every notice served field, which are all dropped once notice was not served. */
export const NOTICE_SERVED_FIELDS: readonly (keyof NoticeServedFields)[] = [
  'notice_NoticeType',
  'notice_OtherNoticeTypeDetails',
  'notice_ServiceMethods',
  'notice_PostedDate',
  'notice_DeliveredDate',
  'notice_PersonName',
  'notice_HandedOverDate',
  'notice_EmailAddress',
  'notice_EmailSentDate',
  'notice_OtherElectronicExplanation',
  'notice_OtherElectronicDate',
  'notice_OtherExplanation',
  'notice_OtherDate',
  'notice_PrivateLandlordAbleToUploadDocument',
  'notice_UnableToUploadReason',
  'notice_Documents',
];

/** The rent and the arrears, as the case data's RentDetails and RentArrearsSection unwrap them. Money is pence. */
export interface RentFields {
  rentDetails_CurrentRent?: string;
  rentDetails_Frequency?: RentFrequency;
  rentArrears_Total?: string;
  rentArrears_TotalDate?: string;
  rentArrears_ArrearsAtNoticeDate?: string;
  rentArrears_ProofType?: ProofType;
  rentArrears_StatementDocuments?: ClaimDocuments;
  rentArrears_RecoveryAttemptDetails?: string;
  arrearsJudgmentWanted?: YesNo;
}

export const RENT_FIELDS: readonly (keyof RentFields)[] = [
  'rentDetails_CurrentRent',
  'rentDetails_Frequency',
  'rentArrears_Total',
  'rentArrears_TotalDate',
  'rentArrears_ArrearsAtNoticeDate',
  'rentArrears_ProofType',
  'rentArrears_StatementDocuments',
  'rentArrears_RecoveryAttemptDetails',
  'arrearsJudgmentWanted',
];

/** Draft only: the answers that lay out a created rent statement or work out an unusual payment pattern. */
export interface RentStatementDetails {
  rentPaymentPattern?: RentPaymentPattern;
  rentDueDay?: number;
  rentDueWeekday?: RentWeekday;
  rentIntervalCount?: number;
  rentIntervalUnit?: RentIntervalUnit;
  rentHistoryTable?: CcdCollectionItem<RentTableRow>[];
}

/** The rent and how it falls due, under the names the rent statement works them out from. */
export interface RentTerms extends RentStatementDetails {
  rentAmount?: string;
  rentFrequency?: RentFrequency;
}

export function rentTermsOf(claim: CitizenPossessionClaim): RentTerms {
  return {
    ...claim.rentStatement,
    rentAmount: claim.rentDetails_CurrentRent,
    rentFrequency: claim.rentDetails_Frequency,
  };
}

/** Drops every rent and arrears answer. */
export function deleteRentAnswers(claim: CitizenPossessionClaim): void {
  for (const field of RENT_FIELDS) {
    delete claim[field];
  }
  delete claim.rentStatement;
}

/** The Wales landlord answers but the mandatory documents, as the case data's WelshCompliance holds them. */
export interface WelshCompliance {
  energyPerformanceServed?: YesNo;
  noEnergyPerformanceServedReason?: string;
  energyPerformanceService?: ServiceDetails;
  gasSafetyReportServed?: YesNo;
  noGasSafetyReportServedReason?: string;
  gasSafetyReportService?: ServiceDetails;
  electricalInstallationServed?: YesNo;
  noElectricalInstallationServedReason?: string;
  electricalInstallationService?: ServiceDetails;
  writtenTermsServed?: YesNo;
  writtenTermsService?: ServiceDetails;
  writtenTermsAvailable?: YesNo;
  noWrittenTermsReason?: string;
  writtenTermsDocuments?: ClaimDocuments;
  rentSmartWalesLicensed?: YesNo;
  landlordRegistrationNumber?: string;
  licensedAgentAppointed?: YesNo;
  licensedAgentName?: string;
  licensedAgentRegistrationNumber?: string;
  depositReceived?: YesNo;
  depositProtected?: YesNo;
  depositSchemeNumber?: string;
  depositNotProtectedReason?: string;
  houseInMultipleOccupation?: YesNo;
  hmoLicenceAvailable?: YesNo;
  noHmoLicenceReason?: string;
  hmoLicenceDocuments?: ClaimDocuments;
}

/** The Wales mandatory documents, as the case data's WalesDocuments unwraps them. */
export interface WalesDocumentsFields {
  walesDocs_HasEnergyPerformanceCertificate?: YesNo;
  walesDocs_EnergyPerformance?: ClaimDocuments;
  walesDocs_NoEpcReason?: string;
  walesDocs_HasGasSafetyReport?: YesNo;
  walesDocs_GasSafetyReport?: ClaimDocuments;
  walesDocs_NoGasReportReason?: string;
  walesDocs_HasElectricalInstallationConditionReport?: YesNo;
  walesDocs_ElectricalInstallation?: ClaimDocuments;
  walesDocs_NoEicrReason?: string;
}

/**
 * The grounds as the grounds pages ask them. The claim holds them as the legal rep journey's own fields
 * (GroundsFields), which groundsOf and writeGrounds translate from and to.
 */
export interface CitizenGrounds {
  hasRentArrearsGrounds?: YesNo;
  rentArrearsGrounds?: RentArrearsGround[];
  hasOtherGrounds?: YesNo;
  otherGrounds?: OtherGround[];
  otherGroundsDetails?: string;
  groundReasons?: CcdCollectionItem<GroundReason>[];
  hasExcludedGrounds?: YesNo;
  excludedGrounds?: ExcludedGround[];
  excludedOtherGroundDetails?: string;
  excludedReason?: string;
  otherTenancyGrounds?: ExcludedGround[];
  otherTenancyGroundReasons?: CcdCollectionItem<GroundReason>[];
  walesDiscretionaryGrounds?: (typeof WALES_DISCRETIONARY_GROUNDS)[number][];
  walesMandatoryGrounds?: WalesMandatoryGround[];
  walesEstateManagementGrounds?: WalesEstateManagementGround[];
  walesGroundReasons?: CcdCollectionItem<GroundReason>[];
  regulatedGrounds?: RegulatedGround[];
  regulatedGroundReasons?: CcdCollectionItem<GroundReason>[];
  /** An excluded tenancy's reason for each ground chosen, as an "Other" tenancy's are kept. */
  excludedGroundReasons?: CcdCollectionItem<GroundReason>[];
}

/** The grounds and their reasons, flat on the claim under the legal rep journey's ids. */
export interface GroundsFields {
  claimDueToRentArrears?: YesOrNo;
  rentArrears_RentArrearsGrounds?: AssuredRentArrearsGround[];
  hasOtherAdditionalGrounds?: YesOrNo;
  plGrounds_AdditionalMandatoryGrounds?: string[];
  plGrounds_AdditionalDiscretionaryGrounds?: string[];
  plGrounds_AdditionalOtherGround?: 'OTHER'[];
  plGrounds_AdditionalOtherGroundDescription?: string;
  plGrounds_NoArrearsMandatoryGrounds?: string[];
  plGrounds_NoArrearsDiscretionaryGrounds?: string[];
  plGrounds_NoArrearsOtherGround?: 'OTHER'[];
  plGrounds_NoArrearsOtherGroundDescription?: string;
  plGrounds_RegulatedMandatoryGrounds?: string[];
  plGrounds_RegulatedDiscretionaryGrounds?: string[];
  plGrounds_RegulatedOtherGroundDescription?: string;
  plGrounds_RegulatedOwedRent?: YesNo;
  introGrounds_HasIntroductoryDemotedOtherGroundsForPossession?: YesNo;
  introGrounds_IntroductoryDemotedOrOtherGrounds?: ExcludedGround[];
  introGrounds_OtherGroundDescription?: string;
  antiSocialBehaviourGround?: string;
  breachOfTheTenancyGround?: string;
  absoluteGrounds?: string;
  otherGround?: string;
  noGrounds?: string;
  possessionGroundsWales_PrivateLandlordDiscretionaryGrounds?: string[];
  possessionGroundsWales_PrivateLandlordOtherGroundsDetails?: string;
  possessionGroundsWales_MandatoryGrounds?: string[];
  possessionGroundsWales_EstateManagementGrounds?: WalesEstateManagementGround[];
  secureGroundsWales_PrivateLandlordDiscretionaryGrounds?: string[];
  secureGroundsWales_PrivateLandlordOtherGroundsDetails?: string;
  secureGroundsWales_MandatoryGrounds?: string[];
  secureGroundsWales_EstateManagementGrounds?: WalesEstateManagementGround[];
  [assuredReason: `plAssuredReasons_Ground${string}`]: string | undefined;
  [regulatedReason: `plRegulatedReasons_Ground${string}`]: string | undefined;
  [walesReason: `wales${string}Reason`]: string | undefined;
}

/** The statement of truth, as pcs-api's shared StatementOfTruthDetails holds it. */
export interface StatementOfTruthDetails {
  agreementClaimant?: 'BELIEVE_TRUE'[];
  fullNameParty?: string;
  positionParty?: string;
}

/** The Wales occupation contract or licence, as pcs-api's shared OccupationLicenceDetailsWales holds it. */
export interface OccupationLicenceDetailsWales {
  occupationLicenceTypeWales?: OccupationContractType;
  otherLicenceTypeDetails?: string;
  licenceStartDate?: string;
  hasCopyOfLicence?: YesNo;
  reasonsForNoLicenceDocuments?: string;
  licenceDocuments?: ClaimDocuments;
}

export interface CitizenPossessionClaim
  extends TenancyLicenceFields, NoticeServedFields, RentFields, WalesDocumentsFields, GroundsFields {
  /** The section check your answers pages the claimant has continued from since last changing those answers. */
  confirmedSections?: string[];
  /** The version of the stored draft these answers were read from, which a save sends back. */
  draftVersion?: number;
  /** Sent only with a save the claimant made with Save for later, which pcs-api emails them about. Never stored. */
  saveForLater?: YesNo;
  propertyAddress?: CcdCaseAddress;
  eligibility?: {
    claimantType?: CitizenClaimantType;
    isTrespass?: YesNo;
    whoIsClaiming?: WhoIsClaiming;
    legislativeCountry?: LegislativeCountry;
  };
  claimant?: ClientClaimantDetails;
  hasAdditionalClaimants?: YesNo;
  additionalClaimants?: CcdCollectionItem<AdditionalClaimantDetails>[];
  /** Draft only: YES once the claimant has said there are no more additional claimants to add. */
  additionalClaimantsConfirmed?: YesNo;
  defendants?: CcdCollectionItem<DefendantDetails>[];
  additionalDefendants?: YesNo;
  /** Draft only: YES once the claimant has said there are no more defendants to add. */
  defendantsConfirmed?: YesNo;
  occupationLicenceDetailsWales?: OccupationLicenceDetailsWales;
  welshCompliance?: WelshCompliance;

  /** England: whether notice was served, and why not. */
  noticeServed?: YesOrNo;
  noticeNotServedReason?: string;
  /** Wales: whether notice was served, the notice served typed in, for example Form RHW20, and why it was not. */
  walesNoticeServed?: YesOrNo;
  walesTypeOfNoticeServed?: string;
  walesNoticeStatement?: string;
  rentStatement?: RentStatementDetails;
  claimantCircumstances?: { claimantCircumstancesDetails?: string };
  defendantCircumstancesInfo?: string;
  /** Draft only: that Save and continue was pressed on each page, so a blank answer still counts as answered. */
  claimantCircumstancesAnswered?: YesNo;
  defendantCircumstancesAnswered?: YesNo;
  otherDocuments?: ClaimDocuments;
  additionalReasonsForPossession?: { hasReasons?: YesNo; reasons?: string };
  applicationWithClaim?: YesNo;
  languageUsed?: LanguageUsed;
  /** Wales only: which documents the claimant says they have uploaded. */
  documentsYouveUploaded?: UploadedDocumentChecklistItem[];
  supportFlags?: CcdFlags;
  /** Draft only. */
  equalityQuestionsChoice?: EqualityQuestionsChoice;
  pcqId?: string;
  /** Whether the claim fee is to be paid with Help with Fees, named as pcs-api names a general application's answers. */
  helpWithFees?: {
    needHwf?: YesNo;
    appliedForHwf?: YesNo;
    hwfReference?: string;
  };
  statementOfTruth?: StatementOfTruthDetails;
}

/** Whether the claim is for a property in Wales, whose tenancy and grounds pages are asked differently. */
export const isWalesClaimData = (claim: CitizenPossessionClaim): boolean =>
  claim.eligibility?.legislativeCountry === 'Wales';

/**
 * Whether the tenancy in England, or the occupation contract in Wales, is "Other", which asks the short list of
 * grounds and the reasons for them on one page.
 */
export function isOtherTenancyClaim(claim: CitizenPossessionClaim): boolean {
  return isWalesClaimData(claim)
    ? claim.occupationLicenceDetailsWales?.occupationLicenceTypeWales === 'OTHER'
    : tenancyTypeOf(claim) === 'OTHER';
}

/** Whether notice was served, in England or in Wales, as a YES or NO. */
export function noticeServedOf(claim: CitizenPossessionClaim): YesNo | undefined {
  const served = isWalesClaimData(claim) ? claim.walesNoticeServed : claim.noticeServed;
  return served === undefined ? undefined : served === 'Yes' ? 'YES' : 'NO';
}

/** The reason notice was not served, in England or in Wales. */
export function noNoticeReasonOf(claim: CitizenPossessionClaim): string | undefined {
  return isWalesClaimData(claim) ? claim.walesNoticeStatement : claim.noticeNotServedReason;
}

/** The ways the notice was served, as the how-served page names them. */
export function noticeMethodsOf(claim: CitizenPossessionClaim): NoticeMethod[] | undefined {
  return claim.notice_ServiceMethods?.map(fromNoticeServiceMethod);
}

/** The date and details of each way the notice was served, under the names the how-served page gives them. */
export function noticeServiceDetailsOf(claim: CitizenPossessionClaim): Record<string, string | undefined> {
  const details: Record<string, string | undefined> = {};
  for (const method of NOTICE_METHODS) {
    const kept = NOTICE_SERVED_METHOD_FIELDS[method];
    const asked = NOTICE_METHOD_DETAILS[method];
    details[asked.date] = claim[kept.date] as string | undefined;
    if (asked.details && kept.details) {
      details[asked.details] = claim[kept.details] as string | undefined;
    }
  }
  return details;
}

/** The tenancy type page's answer for the England tenancy pcs-api keeps. */
export function tenancyTypeOf(claim: CitizenPossessionClaim): CitizenTenancyType | undefined {
  const type = claim.tenancy_PrivateLandlordTypeOfTenancyLicence;
  return (Object.keys(TENANCY_TYPE_VALUES) as CitizenTenancyType[]).find(key => TENANCY_TYPE_VALUES[key] === type);
}

/** The mandatory Wales grounds offered for the claim's occupation contract. */
export function walesMandatoryGroundsOffered(claim: CitizenPossessionClaim): readonly WalesMandatoryGround[] {
  return claim.occupationLicenceDetailsWales?.occupationLicenceTypeWales === 'SECURE_CONTRACT'
    ? WALES_SECURE_MANDATORY_GROUNDS
    : WALES_MANDATORY_GROUNDS;
}

/** The grounds of an "Other" tenancy or occupation contract that have a section on its reasons page. */
export type OtherTenancyReasonGround = Exclude<ExcludedGround, 'RENT_ARREARS'>;

/** The chosen grounds of an "Other" tenancy or occupation contract given a reason, in the grounds page order. */
export function otherTenancyGroundsNeedingReasons(
  claim: CitizenPossessionClaim,
  grounds: CitizenGrounds = groundsOf(claim)
): OtherTenancyReasonGround[] {
  return EXCLUDED_GROUNDS.filter(
    (ground): ground is OtherTenancyReasonGround =>
      ground !== 'RENT_ARREARS' && Boolean(grounds.otherTenancyGrounds?.includes(ground))
  );
}

/** The chosen grounds of an excluded tenancy given a reason, in the grounds page order; none when it has no grounds. */
export function excludedGroundsNeedingReasons(grounds: CitizenGrounds): OtherTenancyReasonGround[] {
  return grounds.hasExcludedGrounds === 'YES'
    ? EXCLUDED_GROUNDS.filter(
        (ground): ground is OtherTenancyReasonGround =>
          ground !== 'RENT_ARREARS' && Boolean(grounds.excludedGrounds?.includes(ground))
      )
    : [];
}

/** Whether the tenancy is a regulated tenancy in England, which asks its own grounds and whether rent is owed after them. */
export function isRegulatedClaim(claim: CitizenPossessionClaim): boolean {
  return tenancyTypeOf(claim) === 'REGULATED' && !isWalesClaimData(claim);
}

/** Whether a regulated tenancy claim has Ground 1, rent arrears or breach of the tenancy, which asks whether rent is owed. */
export function hasRegulatedRentArrearsGround(
  claim: CitizenPossessionClaim,
  grounds: CitizenGrounds = groundsOf(claim)
): boolean {
  return isRegulatedClaim(claim) && Boolean(grounds.regulatedGrounds?.includes(REGULATED_RENT_ARREARS_GROUND));
}

/** The regulated tenancy grounds chosen, in the order the grounds page lists them. Each needs a reason. */
export function regulatedGroundsOf(
  claim: CitizenPossessionClaim,
  grounds: CitizenGrounds = groundsOf(claim)
): RegulatedGround[] {
  return [...(grounds.regulatedGrounds ?? [])].sort(
    (a, b) => LISTED_REGULATED_GROUNDS.indexOf(a) - LISTED_REGULATED_GROUNDS.indexOf(b)
  );
}

/**
 * The grounds pcs-api needs a reason for, in the order the grounds page lists them, whatever order the saved
 * claim holds them in.
 */
export function groundsNeedingReasons(
  claim: CitizenPossessionClaim,
  grounds: CitizenGrounds = groundsOf(claim)
): string[] {
  if (isOtherTenancyClaim(claim)) {
    return otherTenancyGroundsNeedingReasons(claim, grounds);
  }
  if (isRegulatedClaim(claim)) {
    return regulatedGroundsOf(claim, grounds);
  }
  if (isExcludedClaim(claim)) {
    return excludedGroundsNeedingReasons(grounds);
  }
  if (isWalesClaimData(claim)) {
    const discretionary = grounds.walesDiscretionaryGrounds ?? [];
    return [
      ...discretionary,
      ...(discretionary.includes(ESTATE_MANAGEMENT_GROUND) ? (grounds.walesEstateManagementGrounds ?? []) : []),
      ...(grounds.walesMandatoryGrounds ?? []),
    ]
      .filter(ground => ground !== WALES_RENT_ARREARS_GROUND && ground !== ESTATE_MANAGEMENT_GROUND)
      .sort((a, b) => LISTED_WALES_GROUNDS.indexOf(a) - LISTED_WALES_GROUNDS.indexOf(b));
  }
  return (grounds.otherGrounds ?? [])
    .filter(ground => !GROUNDS_WITHOUT_REASON.includes(ground))
    .sort((a, b) => LISTED_GROUNDS.indexOf(a) - LISTED_GROUNDS.indexOf(b));
}

/** Where pcs-api keeps the reasons for the claim's grounds: by the country the property is in, or the tenancy's own. */
export function groundReasonsKeyOf(
  claim: CitizenPossessionClaim
):
  | 'groundReasons'
  | 'walesGroundReasons'
  | 'regulatedGroundReasons'
  | 'otherTenancyGroundReasons'
  | 'excludedGroundReasons' {
  if (isOtherTenancyClaim(claim)) {
    return 'otherTenancyGroundReasons';
  }
  if (isRegulatedClaim(claim)) {
    return 'regulatedGroundReasons';
  }
  if (isExcludedClaim(claim)) {
    return 'excludedGroundReasons';
  }
  return isWalesClaimData(claim) ? 'walesGroundReasons' : 'groundReasons';
}

/** The reasons the claimant has given, kept where pcs-api keeps them for the claim. */
export function groundReasonsOf(
  claim: CitizenPossessionClaim,
  grounds: CitizenGrounds = groundsOf(claim)
): CcdCollectionItem<GroundReason>[] {
  return grounds[groundReasonsKeyOf(claim)] ?? [];
}

/** Whether the tenancy is an excluded tenancy or licence in England, whose grounds are asked separately from an assured tenancy's. */
export function isExcludedClaim(claim: CitizenPossessionClaim): boolean {
  return tenancyTypeOf(claim) === 'EXCLUDED' && claim.eligibility?.legislativeCountry !== 'Wales';
}

/**
 * Whether the claim is for rent arrears, which asks for the rent arrears details and proof: the rent arrears ground of
 * an excluded or "Other" tenancy, or Yes to the rent arrears question. Grounds 10 and 11 chosen on the grounds list
 * without it do not make it one. This differs from the legal rep journey, whose routing
 * (AssuredTenancyRentSectionRoutingPolicy) treats Grounds 8, 10 and 11 as rent arrears grounds.
 */
export function claimsRentArrears(claim: CitizenPossessionClaim, grounds: CitizenGrounds = groundsOf(claim)): boolean {
  if (isOtherTenancyClaim(claim)) {
    return Boolean(grounds.otherTenancyGrounds?.includes('RENT_ARREARS'));
  }
  if (isRegulatedClaim(claim)) {
    return hasRegulatedRentArrearsGround(claim, grounds) && grounds.hasRentArrearsGrounds === 'YES';
  }
  if (isExcludedClaim(claim)) {
    return grounds.hasExcludedGrounds === 'YES' && Boolean(grounds.excludedGrounds?.includes('RENT_ARREARS'));
  }
  return grounds.hasRentArrearsGrounds === 'YES';
}

/** The legal rep journey's name for each ground's reason field, by the grounds pages' name for the ground. */
const INTRODUCTORY_REASON_FIELDS: Record<OtherTenancyReasonGround, keyof GroundsFields> = {
  ANTI_SOCIAL: 'antiSocialBehaviourGround',
  BREACH_OF_THE_TENANCY: 'breachOfTheTenancyGround',
  ABSOLUTE_GROUNDS: 'absoluteGrounds',
  OTHER: 'otherGround',
};

const WALES_ESTATE_MANAGEMENT_REASON_NAMES: Record<WalesEstateManagementGround, string> = {
  BUILDING_WORKS: 'BuildingWorks',
  REDEVELOPMENT_SCHEMES: 'RedevelopmentSchemes',
  CHARITIES: 'Charities',
  DISABLED_SUITABLE_DWELLING: 'DisabledSuitableDwelling',
  HOUSING_ASSOCIATIONS_AND_TRUSTS: 'HousingAssociationsAndTrusts',
  SPECIAL_NEEDS_DWELLINGS: 'SpecialNeedsDwellings',
  RESERVE_SUCCESSORS: 'ReserveSuccessors',
  JOINT_CONTRACT_HOLDERS: 'JointContractHolders',
  OTHER_ESTATE_MANAGEMENT_REASONS: 'OtherEstateManagementReasons',
};

const estateManagementReasonFields = (prefix: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(WALES_ESTATE_MANAGEMENT_REASON_NAMES).map(([ground, name]) => [ground, `${prefix}${name}Reason`])
  );

const WALES_STANDARD_REASON_FIELDS: Record<string, string> = {
  ANTISOCIAL_BEHAVIOUR_S157: 'walesAntisocialBehaviourSection157Reason',
  OTHER_BREACH_OF_CONTRACT_S157: 'walesOtherBreachSection157Reason',
  FAILURE_TO_GIVE_UP_POSSESSION_S170: 'walesFailToGiveUpS170Reason',
  LANDLORD_NOTICE_PERIODIC_S178: 'walesLandlordNoticePeriodicS178Reason',
  SERIOUS_ARREARS_PERIODIC_S181: 'walesSeriousArrearsPeriodicS181Reason',
  LANDLORD_NOTICE_FT_END_S186: 'walesLandlordNoticeFtEndS186Reason',
  SERIOUS_ARREARS_FIXED_TERM_S187: 'walesSeriousArrearsFixedTermS187Reason',
  FAIL_TO_GIVE_UP_BREAK_NOTICE_S191: 'walesFailToGiveUpBreakNoticeS191Reason',
  LANDLORD_BREAK_CLAUSE_S199: 'walesLandlordBreakClauseS199Reason',
  CONVERTED_FIXED_TERM_SCH12_25B2: 'walesConvertedFixedTermSch1225B2Reason',
  ...estateManagementReasonFields('wales'),
};

const WALES_SECURE_REASON_FIELDS: Record<string, string> = {
  ANTISOCIAL_BEHAVIOUR_S157: 'walesSecureAntisocialBehaviourSection157Reason',
  OTHER_BREACH_OF_CONTRACT_S157: 'walesSecureOtherBreachOfContractReason',
  FAILURE_TO_GIVE_UP_POSSESSION_S170: 'walesSecureFailureToGiveUpPossessionSection170Reason',
  LANDLORD_NOTICE_FT_END_S186: 'walesSecureLandlordNoticeSection186Reason',
  FAIL_TO_GIVE_UP_BREAK_NOTICE_S191: 'walesSecureFailureToGiveUpPossessionSection191Reason',
  LANDLORD_BREAK_CLAUSE_S199: 'walesSecureLandlordNoticeSection199Reason',
  ...estateManagementReasonFields('walesSecure'),
};

/** The secure contract's mandatory grounds, as the legal rep journey's SecureContractMandatoryGroundsWales names them. */
const WALES_SECURE_MANDATORY_GROUND_NAMES: Partial<Record<WalesMandatoryGround, string>> = {
  FAILURE_TO_GIVE_UP_POSSESSION_S170: 'FAILURE_TO_GIVE_UP_POSSESSION_S170',
  LANDLORD_NOTICE_FT_END_S186: 'LANDLORD_NOTICE_S186',
  FAIL_TO_GIVE_UP_BREAK_NOTICE_S191: 'FAILURE_TO_GIVE_UP_POSSESSION_S191',
  LANDLORD_BREAK_CLAUSE_S199: 'LANDLORD_NOTICE_S199',
};

/** "Others" in the legal rep journey's regulated and Wales lists. */
const OTHERS = 'OTHERS';

/** Every grounds field but the reasons, which are found by their names. */
const GROUNDS_FIELD_NAMES: readonly (keyof GroundsFields)[] = [
  'claimDueToRentArrears',
  'rentArrears_RentArrearsGrounds',
  'hasOtherAdditionalGrounds',
  'plGrounds_AdditionalMandatoryGrounds',
  'plGrounds_AdditionalDiscretionaryGrounds',
  'plGrounds_AdditionalOtherGround',
  'plGrounds_AdditionalOtherGroundDescription',
  'plGrounds_NoArrearsMandatoryGrounds',
  'plGrounds_NoArrearsDiscretionaryGrounds',
  'plGrounds_NoArrearsOtherGround',
  'plGrounds_NoArrearsOtherGroundDescription',
  'plGrounds_RegulatedMandatoryGrounds',
  'plGrounds_RegulatedDiscretionaryGrounds',
  'plGrounds_RegulatedOtherGroundDescription',
  'plGrounds_RegulatedOwedRent',
  'introGrounds_HasIntroductoryDemotedOtherGroundsForPossession',
  'introGrounds_IntroductoryDemotedOrOtherGrounds',
  'introGrounds_OtherGroundDescription',
  'noGrounds',
  ...Object.values(INTRODUCTORY_REASON_FIELDS),
  'possessionGroundsWales_PrivateLandlordDiscretionaryGrounds',
  'possessionGroundsWales_PrivateLandlordOtherGroundsDetails',
  'possessionGroundsWales_MandatoryGrounds',
  'possessionGroundsWales_EstateManagementGrounds',
  'secureGroundsWales_PrivateLandlordDiscretionaryGrounds',
  'secureGroundsWales_PrivateLandlordOtherGroundsDetails',
  'secureGroundsWales_MandatoryGrounds',
  'secureGroundsWales_EstateManagementGrounds',
];

const WALES_REASON_FIELD_NAMES: ReadonlySet<string> = new Set([
  ...Object.values(WALES_STANDARD_REASON_FIELDS),
  ...Object.values(WALES_SECURE_REASON_FIELDS),
]);

const isGroundsField = (key: string): boolean =>
  (GROUNDS_FIELD_NAMES as readonly string[]).includes(key) ||
  key.startsWith('plAssuredReasons_Ground') ||
  key.startsWith('plRegulatedReasons_Ground') ||
  WALES_REASON_FIELD_NAMES.has(key);

/** The ground a reason field is the reason for, or undefined for a field that is not a ground's reason. */
export function groundOfReasonField(field: string): string | undefined {
  const assured = /^plAssuredReasons_Ground([0-9A-Z]+)$/.exec(field)?.[1];
  if (assured) {
    return `GROUND_${assured}`;
  }
  const regulated = /^plRegulatedReasons_Ground([0-9A-Z]+)$/.exec(field)?.[1];
  if (regulated) {
    return `REGULATED_GROUND_${regulated}`;
  }
  const byField = (fields: Record<string, string>) => Object.entries(fields).find(([, name]) => name === field)?.[0];
  return (
    byField(INTRODUCTORY_REASON_FIELDS) ?? byField(WALES_STANDARD_REASON_FIELDS) ?? byField(WALES_SECURE_REASON_FIELDS)
  );
}

/** GROUND_1A is plAssuredReasons_Ground1A; REGULATED_GROUND_10A is plRegulatedReasons_Ground10A. */
const assuredReasonField = (ground: string) => `plAssuredReasons_Ground${ground.replace(/^GROUND_/, '')}`;
const regulatedReasonField = (ground: string) => `plRegulatedReasons_Ground${ground.replace(/^REGULATED_GROUND_/, '')}`;

type GroundsList = 'regulated' | 'excluded' | 'otherTenancy' | 'walesStandard' | 'walesSecure' | 'assured';

function groundsListFor(claim: CitizenPossessionClaim): GroundsList {
  if (isOtherTenancyClaim(claim)) {
    return 'otherTenancy';
  }
  if (isWalesClaimData(claim)) {
    return claim.occupationLicenceDetailsWales?.occupationLicenceTypeWales === 'SECURE_CONTRACT'
      ? 'walesSecure'
      : 'walesStandard';
  }
  if (isRegulatedClaim(claim)) {
    return 'regulated';
  }
  return isExcludedClaim(claim) ? 'excluded' : 'assured';
}

const fromYesOrNo = (answer: YesOrNo | undefined): YesNo | undefined => answer && (answer === 'Yes' ? 'YES' : 'NO');
const toYesOrNo = (answer: YesNo | undefined): YesOrNo | undefined => answer && (answer === 'YES' ? 'Yes' : 'No');

/** The reasons kept in the fields named by `fieldOf`, as the grounds pages' list of reasons, in `order`. */
function reasonsFrom(
  claim: CitizenPossessionClaim,
  order: readonly string[],
  fieldOf: (ground: string) => string | undefined
): CcdCollectionItem<GroundReason>[] | undefined {
  const record = claim as Record<string, unknown>;
  const reasons = order.flatMap(ground => {
    const field = fieldOf(ground);
    const reason = field ? record[field] : undefined;
    return typeof reason === 'string' ? [{ id: ground, value: { ground, reason } }] : [];
  });
  return reasons.length ? reasons : undefined;
}

function writeReasons(
  claim: CitizenPossessionClaim,
  reasons: CcdCollectionItem<GroundReason>[] | undefined,
  fieldOf: (ground: string) => string | undefined
): void {
  for (const { value } of reasons ?? []) {
    const field = value.ground ? fieldOf(value.ground) : undefined;
    if (field) {
      (claim as Record<string, unknown>)[field] = value.reason;
    }
  }
}

const inOrder = <T extends string>(listed: readonly T[], chosen: readonly string[] | undefined): T[] | undefined =>
  chosen && listed.filter(ground => chosen.includes(ground));

/** The claim's grounds and reasons, read from its flat fields for the tenancy or contract type it has. */
export function groundsOf(claim: CitizenPossessionClaim): CitizenGrounds {
  const grounds: CitizenGrounds = {};
  switch (groundsListFor(claim)) {
    case 'assured': {
      const arrears = claim.claimDueToRentArrears === 'Yes';
      const [mandatory, discretionary, other, details] = arrears
        ? [
            claim.plGrounds_AdditionalMandatoryGrounds,
            claim.plGrounds_AdditionalDiscretionaryGrounds,
            claim.plGrounds_AdditionalOtherGround,
            claim.plGrounds_AdditionalOtherGroundDescription,
          ]
        : [
            claim.plGrounds_NoArrearsMandatoryGrounds,
            claim.plGrounds_NoArrearsDiscretionaryGrounds,
            claim.plGrounds_NoArrearsOtherGround,
            claim.plGrounds_NoArrearsOtherGroundDescription,
          ];
      grounds.hasRentArrearsGrounds = fromYesOrNo(claim.claimDueToRentArrears);
      grounds.rentArrearsGrounds = claim.rentArrears_RentArrearsGrounds?.flatMap(name =>
        RENT_ARREARS_GROUNDS.filter(ground => ASSURED_RENT_ARREARS_GROUNDS[ground] === name)
      );
      grounds.hasOtherGrounds = fromYesOrNo(claim.hasOtherAdditionalGrounds);
      if (mandatory || discretionary || other) {
        grounds.otherGrounds = [
          ...(inOrder(MANDATORY_GROUNDS_LISTED, mandatory) ?? []),
          ...(inOrder(DISCRETIONARY_GROUNDS_LISTED, discretionary) ?? []),
          ...(other?.includes(OTHER_GROUND) ? [OTHER_GROUND] : []),
        ] as OtherGround[];
      }
      grounds.otherGroundsDetails = details;
      grounds.groundReasons = reasonsFrom(claim, LISTED_GROUNDS, assuredReasonField);
      break;
    }
    case 'regulated': {
      const mandatory = claim.plGrounds_RegulatedMandatoryGrounds;
      const discretionary = claim.plGrounds_RegulatedDiscretionaryGrounds;
      if (mandatory || discretionary) {
        grounds.regulatedGrounds = [
          ...(inOrder(REGULATED_MANDATORY_GROUNDS, mandatory) ?? []),
          ...(inOrder(REGULATED_DISCRETIONARY_GROUNDS, discretionary) ?? []),
        ];
      }
      if ([...(mandatory ?? []), ...(discretionary ?? [])].includes(OTHERS)) {
        grounds.otherGrounds = [OTHER_GROUND];
      }
      grounds.otherGroundsDetails = claim.plGrounds_RegulatedOtherGroundDescription;
      grounds.hasRentArrearsGrounds = claim.plGrounds_RegulatedOwedRent;
      grounds.regulatedGroundReasons = reasonsFrom(claim, LISTED_REGULATED_GROUNDS, regulatedReasonField);
      break;
    }
    case 'excluded':
      grounds.hasExcludedGrounds = claim.introGrounds_HasIntroductoryDemotedOtherGroundsForPossession;
      grounds.excludedGrounds = inOrder(EXCLUDED_GROUNDS, claim.introGrounds_IntroductoryDemotedOrOtherGrounds);
      grounds.excludedOtherGroundDetails = claim.introGrounds_OtherGroundDescription;
      grounds.excludedReason = claim.noGrounds;
      grounds.excludedGroundReasons = reasonsFrom(
        claim,
        EXCLUDED_GROUNDS,
        ground => INTRODUCTORY_REASON_FIELDS[ground as OtherTenancyReasonGround]
      );
      break;
    case 'otherTenancy':
      grounds.otherTenancyGrounds = inOrder(EXCLUDED_GROUNDS, claim.introGrounds_IntroductoryDemotedOrOtherGrounds);
      grounds.otherTenancyGroundReasons = reasonsFrom(
        claim,
        EXCLUDED_GROUNDS,
        ground => INTRODUCTORY_REASON_FIELDS[ground as OtherTenancyReasonGround]
      );
      break;
    default: {
      const secure = groundsListFor(claim) === 'walesSecure';
      const discretionary = secure
        ? claim.secureGroundsWales_PrivateLandlordDiscretionaryGrounds
        : claim.possessionGroundsWales_PrivateLandlordDiscretionaryGrounds;
      const mandatory = secure
        ? claim.secureGroundsWales_MandatoryGrounds?.flatMap(name =>
            WALES_SECURE_MANDATORY_GROUNDS.filter(ground => WALES_SECURE_MANDATORY_GROUND_NAMES[ground] === name)
          )
        : inOrder(WALES_MANDATORY_GROUNDS, claim.possessionGroundsWales_MandatoryGrounds);
      grounds.walesDiscretionaryGrounds = inOrder(WALES_DISCRETIONARY_GROUNDS, discretionary);
      grounds.walesMandatoryGrounds = mandatory;
      grounds.walesEstateManagementGrounds = secure
        ? claim.secureGroundsWales_EstateManagementGrounds
        : claim.possessionGroundsWales_EstateManagementGrounds;
      if (discretionary?.includes(OTHERS)) {
        grounds.otherGrounds = [OTHER_GROUND];
      }
      grounds.otherGroundsDetails = secure
        ? claim.secureGroundsWales_PrivateLandlordOtherGroundsDetails
        : claim.possessionGroundsWales_PrivateLandlordOtherGroundsDetails;
      if (discretionary || mandatory) {
        const chosen: string[] = [...(discretionary ?? []), ...(mandatory ?? [])];
        grounds.hasRentArrearsGrounds = chosen.some(ground => WALES_RENT_ARREARS_GROUNDS.includes(ground))
          ? 'YES'
          : 'NO';
      }
      const reasonFields = secure ? WALES_SECURE_REASON_FIELDS : WALES_STANDARD_REASON_FIELDS;
      grounds.walesGroundReasons = reasonsFrom(claim, LISTED_WALES_GROUNDS, ground => reasonFields[ground]);
    }
  }
  return Object.fromEntries(Object.entries(grounds).filter(([, value]) => value !== undefined)) as CitizenGrounds;
}

/**
 * Writes the grounds and reasons to the claim's flat fields, for the tenancy or contract type it has, replacing
 * every grounds field it held.
 */
export function writeGrounds(claim: CitizenPossessionClaim, grounds: CitizenGrounds): void {
  for (const key of Object.keys(claim)) {
    if (isGroundsField(key)) {
      delete (claim as Record<string, unknown>)[key];
    }
  }
  const fields: GroundsFields = {};
  const others = grounds.otherGrounds?.includes(OTHER_GROUND);
  switch (groundsListFor(claim)) {
    case 'assured': {
      const arrears = grounds.hasRentArrearsGrounds === 'YES';
      const listed = grounds.otherGrounds?.filter(
        ground => ground !== OTHER_GROUND && !(arrears && isRentArrearsGround(ground))
      );
      const mandatory = listed && inOrder(MANDATORY_GROUNDS_LISTED, listed);
      const discretionary = listed && inOrder(DISCRETIONARY_GROUNDS_LISTED, listed);
      const other: 'OTHER'[] | undefined = grounds.otherGrounds && (others ? [OTHER_GROUND] : []);
      fields.claimDueToRentArrears = toYesOrNo(grounds.hasRentArrearsGrounds);
      fields.rentArrears_RentArrearsGrounds = grounds.rentArrearsGrounds?.map(
        ground => ASSURED_RENT_ARREARS_GROUNDS[ground]
      );
      fields.hasOtherAdditionalGrounds = toYesOrNo(grounds.hasOtherGrounds);
      if (arrears) {
        fields.plGrounds_AdditionalMandatoryGrounds = mandatory;
        fields.plGrounds_AdditionalDiscretionaryGrounds = discretionary;
        fields.plGrounds_AdditionalOtherGround = other;
        fields.plGrounds_AdditionalOtherGroundDescription = grounds.otherGroundsDetails;
      } else {
        fields.plGrounds_NoArrearsMandatoryGrounds = mandatory;
        fields.plGrounds_NoArrearsDiscretionaryGrounds = discretionary;
        fields.plGrounds_NoArrearsOtherGround = other;
        fields.plGrounds_NoArrearsOtherGroundDescription = grounds.otherGroundsDetails;
      }
      writeReasons(fields, grounds.groundReasons, assuredReasonField);
      break;
    }
    case 'regulated':
      if (grounds.regulatedGrounds || grounds.otherGrounds) {
        fields.plGrounds_RegulatedMandatoryGrounds = [
          ...(inOrder(REGULATED_MANDATORY_GROUNDS, grounds.regulatedGrounds) ?? []),
          ...(others ? [OTHERS] : []),
        ];
        fields.plGrounds_RegulatedDiscretionaryGrounds =
          inOrder(REGULATED_DISCRETIONARY_GROUNDS, grounds.regulatedGrounds) ?? [];
      }
      fields.plGrounds_RegulatedOtherGroundDescription = grounds.otherGroundsDetails;
      fields.plGrounds_RegulatedOwedRent = grounds.hasRentArrearsGrounds;
      writeReasons(fields, grounds.regulatedGroundReasons, regulatedReasonField);
      break;
    case 'excluded':
      fields.introGrounds_HasIntroductoryDemotedOtherGroundsForPossession = grounds.hasExcludedGrounds;
      fields.introGrounds_IntroductoryDemotedOrOtherGrounds = grounds.excludedGrounds;
      fields.introGrounds_OtherGroundDescription = grounds.excludedOtherGroundDetails;
      fields.noGrounds = grounds.excludedReason;
      writeReasons(
        fields,
        grounds.excludedGroundReasons,
        ground => INTRODUCTORY_REASON_FIELDS[ground as OtherTenancyReasonGround]
      );
      break;
    case 'otherTenancy':
      fields.introGrounds_IntroductoryDemotedOrOtherGrounds = grounds.otherTenancyGrounds;
      writeReasons(
        fields,
        grounds.otherTenancyGroundReasons,
        ground => INTRODUCTORY_REASON_FIELDS[ground as OtherTenancyReasonGround]
      );
      break;
    default: {
      const secure = groundsListFor(claim) === 'walesSecure';
      const discretionary =
        grounds.walesDiscretionaryGrounds || grounds.otherGrounds
          ? [...(grounds.walesDiscretionaryGrounds ?? []), ...(others ? [OTHERS] : [])]
          : undefined;
      if (secure) {
        fields.secureGroundsWales_PrivateLandlordDiscretionaryGrounds = discretionary;
        fields.secureGroundsWales_PrivateLandlordOtherGroundsDetails = grounds.otherGroundsDetails;
        fields.secureGroundsWales_MandatoryGrounds = grounds.walesMandatoryGrounds?.flatMap(ground => {
          const name = WALES_SECURE_MANDATORY_GROUND_NAMES[ground];
          return name ? [name] : [];
        });
        fields.secureGroundsWales_EstateManagementGrounds = grounds.walesEstateManagementGrounds;
      } else {
        fields.possessionGroundsWales_PrivateLandlordDiscretionaryGrounds = discretionary;
        fields.possessionGroundsWales_PrivateLandlordOtherGroundsDetails = grounds.otherGroundsDetails;
        fields.possessionGroundsWales_MandatoryGrounds = grounds.walesMandatoryGrounds;
        fields.possessionGroundsWales_EstateManagementGrounds = grounds.walesEstateManagementGrounds;
      }
      const reasonFields = secure ? WALES_SECURE_REASON_FIELDS : WALES_STANDARD_REASON_FIELDS;
      writeReasons(fields, grounds.walesGroundReasons, ground => reasonFields[ground]);
    }
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      (claim as Record<string, unknown>)[key] = value;
    }
  }
}

/** A copy of the claim with the grounds written to its grounds fields. */
export function withGrounds(claim: CitizenPossessionClaim, grounds: CitizenGrounds): CitizenPossessionClaim {
  const written = { ...claim };
  writeGrounds(written, grounds);
  return written;
}

/** Changes the claim's grounds as the grounds pages hold them, and writes them back to its flat fields. */
export function updateGrounds(claim: CitizenPossessionClaim, update: (grounds: CitizenGrounds) => void): void {
  const grounds = groundsOf(claim);
  update(grounds);
  writeGrounds(claim, grounds);
}
