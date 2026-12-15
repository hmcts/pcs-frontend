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
 * held in pcs-api's CitizenClaimServiceDetails.
 */
export interface ServiceDetails {
  methods?: NoticeMethod[];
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

export interface CitizenPossessionClaim extends TenancyLicenceFields, NoticeServedFields {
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
  /** The Wales documents and landlord answers. */
  tenancy?: {
    hasEnergyPerformanceCertificate?: YesNo;
    energyPerformanceDocuments?: ClaimDocuments;
    noEnergyPerformanceCertificateReason?: string;
    hasGasSafetyReport?: YesNo;
    gasSafetyReportDocuments?: ClaimDocuments;
    noGasSafetyReportReason?: string;
    hasElectricalInstallationConditionReport?: YesNo;
    electricalInstallationDocuments?: ClaimDocuments;
    noElectricalInstallationConditionReason?: string;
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
  };
  grounds?: {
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
  };
  /** England: whether notice was served, and why not. */
  noticeServed?: YesOrNo;
  noticeNotServedReason?: string;
  /** Wales: whether notice was served, the notice served typed in, for example Form RHW20, and why it was not. */
  walesNoticeServed?: YesOrNo;
  walesTypeOfNoticeServed?: string;
  walesNoticeStatement?: string;
  rentArrears?: {
    rentAmount?: string;
    rentFrequency?: RentFrequency;
    /** No longer asked or written; kept so drafts that hold it still read. */
    otherFrequencyDetails?: string;
    rentPaymentPattern?: RentPaymentPattern;
    rentDueDay?: number;
    rentDueWeekday?: RentWeekday;
    rentIntervalCount?: number;
    rentIntervalUnit?: RentIntervalUnit;
    arrearsAtNoticeDate?: string;
    currentArrears?: string;
    currentArrearsDate?: string;
    proofType?: ProofType;
    rentStatementDocuments?: ClaimDocuments;
    rentHistoryTable?: CcdCollectionItem<RentTableRow>[];
    moneyJudgmentWanted?: YesNo;
    recoverySteps?: string;
  };
  claimantCircumstances?: { claimantCircumstancesDetails?: string };
  defendantCircumstances?: { defendantCircumstancesInfo?: string };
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
  /** Read only: set by pcs-api in the case view after submit; anything sent here is dropped. */
  submission?: {
    serviceRequestReference?: string;
    feeAmount?: string;
    paymentStatus?: 'PAID' | 'NOT_PAID' | 'PARTIALLY_PAID';
    /** Set by pcs-api when Help with Fees covers the claim fee, so no fee is to be paid. */
    helpWithFeesReference?: string;
  };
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
export function otherTenancyGroundsNeedingReasons(claim: CitizenPossessionClaim): OtherTenancyReasonGround[] {
  return EXCLUDED_GROUNDS.filter(
    (ground): ground is OtherTenancyReasonGround =>
      ground !== 'RENT_ARREARS' && Boolean(claim.grounds?.otherTenancyGrounds?.includes(ground))
  );
}

/** Whether the tenancy is a regulated tenancy in England, which asks its own grounds and whether rent is owed after them. */
export function isRegulatedClaim(claim: CitizenPossessionClaim): boolean {
  return tenancyTypeOf(claim) === 'REGULATED' && !isWalesClaimData(claim);
}

/** Whether a regulated tenancy claim has Ground 1, rent arrears or breach of the tenancy, which asks whether rent is owed. */
export function hasRegulatedRentArrearsGround(claim: CitizenPossessionClaim): boolean {
  return isRegulatedClaim(claim) && Boolean(claim.grounds?.regulatedGrounds?.includes(REGULATED_RENT_ARREARS_GROUND));
}

/** The regulated tenancy grounds chosen, in the order the grounds page lists them. Each needs a reason. */
export function regulatedGroundsOf(claim: CitizenPossessionClaim): RegulatedGround[] {
  return [...(claim.grounds?.regulatedGrounds ?? [])].sort(
    (a, b) => LISTED_REGULATED_GROUNDS.indexOf(a) - LISTED_REGULATED_GROUNDS.indexOf(b)
  );
}

/**
 * The grounds pcs-api needs a reason for, in the order the grounds page lists them, whatever order the saved
 * claim holds them in.
 */
export function groundsNeedingReasons(claim: CitizenPossessionClaim): string[] {
  if (isOtherTenancyClaim(claim)) {
    return otherTenancyGroundsNeedingReasons(claim);
  }
  if (isRegulatedClaim(claim)) {
    return regulatedGroundsOf(claim);
  }
  if (isWalesClaimData(claim)) {
    const grounds = claim.grounds;
    const discretionary = grounds?.walesDiscretionaryGrounds ?? [];
    return [
      ...discretionary,
      ...(discretionary.includes(ESTATE_MANAGEMENT_GROUND) ? (grounds?.walesEstateManagementGrounds ?? []) : []),
      ...(grounds?.walesMandatoryGrounds ?? []),
    ]
      .filter(ground => !WALES_RENT_ARREARS_GROUNDS.includes(ground) && ground !== ESTATE_MANAGEMENT_GROUND)
      .sort((a, b) => LISTED_WALES_GROUNDS.indexOf(a) - LISTED_WALES_GROUNDS.indexOf(b));
  }
  return (claim.grounds?.otherGrounds ?? [])
    .filter(ground => !GROUNDS_WITHOUT_REASON.includes(ground))
    .sort((a, b) => LISTED_GROUNDS.indexOf(a) - LISTED_GROUNDS.indexOf(b));
}

/** Where pcs-api keeps the reasons for the claim's grounds: by the country the property is in, or the tenancy's own. */
export function groundReasonsKeyOf(
  claim: CitizenPossessionClaim
): 'groundReasons' | 'walesGroundReasons' | 'regulatedGroundReasons' | 'otherTenancyGroundReasons' {
  if (isOtherTenancyClaim(claim)) {
    return 'otherTenancyGroundReasons';
  }
  if (isRegulatedClaim(claim)) {
    return 'regulatedGroundReasons';
  }
  return isWalesClaimData(claim) ? 'walesGroundReasons' : 'groundReasons';
}

/** The reasons the claimant has given, kept where pcs-api keeps them for the claim. */
export function groundReasonsOf(claim: CitizenPossessionClaim): CcdCollectionItem<GroundReason>[] {
  return claim.grounds?.[groundReasonsKeyOf(claim)] ?? [];
}

/** Whether the tenancy is an excluded tenancy or licence in England, whose grounds are asked separately from an assured tenancy's. */
export function isExcludedClaim(claim: CitizenPossessionClaim): boolean {
  return tenancyTypeOf(claim) === 'EXCLUDED' && claim.eligibility?.legislativeCountry !== 'Wales';
}

/**
 * Whether the claim is for rent arrears, which asks for the rent arrears details and proof: the rent arrears ground of
 * an excluded or "Other" tenancy, or a rent arrears ground chosen on the rent arrears question or on the grounds list.
 */
export function claimsRentArrears(claim: CitizenPossessionClaim): boolean {
  if (isOtherTenancyClaim(claim)) {
    return Boolean(claim.grounds?.otherTenancyGrounds?.includes('RENT_ARREARS'));
  }
  if (isRegulatedClaim(claim)) {
    return hasRegulatedRentArrearsGround(claim) && claim.grounds?.hasRentArrearsGrounds === 'YES';
  }
  if (isExcludedClaim(claim)) {
    return (
      claim.grounds?.hasExcludedGrounds === 'YES' && Boolean(claim.grounds.excludedGrounds?.includes('RENT_ARREARS'))
    );
  }
  return (
    claim.grounds?.hasRentArrearsGrounds === 'YES' ||
    (claim.grounds?.otherGrounds ?? []).some(ground => isRentArrearsGround(ground))
  );
}
