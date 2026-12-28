export type ScanOutcome = 'EXTRACTED' | 'LOW_CONFIDENCE' | 'UNREADABLE' | 'MISSING';

export type LegislativeCountry = 'ENGLAND' | 'WALES';

export type Choice = 'YES' | 'NO' | '';

export type ClaimantKind = 'PERSON' | 'ORGANISATION';

export type RentFrequency = 'WEEKLY' | 'FORTNIGHTLY' | 'MONTHLY' | 'OTHER';

export interface PaperClaimAddress {
  addressLine1: string;
  addressLine2: string;
  addressLine3: string;
  postTown: string;
  county: string;
  postCode: string;
}

export interface PaperClaimDefendant {
  nameKnown?: boolean | null;
  firstName?: string | null;
  lastName?: string | null;
  addressKnown?: boolean | null;
  addressSameAsProperty?: boolean | null;
  correspondenceAddress?: PaperClaimAddress | null;
}

export interface PaperClaimTenancy {
  type?: string | null;
  otherTypeDetails?: string | null;
  walesType?: string | null;
  walesOtherTypeDetails?: string | null;
  startDate?: string | null;
}

export interface PaperClaimRent {
  amount?: string | null;
  frequency?: RentFrequency | null;
  otherFrequency?: string | null;
  dailyCharge?: string | null;
}

export interface PaperClaimDailyRate {
  onForm?: string | null;
  perDayCorrect?: boolean | null;
  amended?: string | null;
}

export interface PaperClaimClaimant {
  type?: ClaimantKind | null;
  firstName?: string | null;
  lastName?: string | null;
  organisationName?: string | null;
  address?: PaperClaimAddress | null;
}

/** Where documents are sent when that is not the claimant's own address, and how to reach the claimant. */
export interface PaperClaimContact {
  address?: PaperClaimAddress | null;
  email?: string;
  phoneNumber?: string;
}

/** Answers the paper forms ask that the online claim has no field for; they are kept in a case note. */
export interface PaperClaimPaperOnly {
  includesResidentialProperty?: boolean;
  humanRightsAct?: boolean;
  personsInPossession?: string;
  legalRepresentativeCosts?: string;
  totalAmount?: string;
  reference?: string;
  dxNumber?: string;
}

export interface PaperClaimFees {
  notIncludedReason?: 'HWF_ONLINE' | 'HWF_EX160' | 'OTHER' | string;
  helpWithFeesReference?: string;
  otherReason?: string;
  paymentMethod?: string;
  accountNumber?: string;
  reference?: string;
}

export interface PaperClaimStatementOfTruth {
  completedBy?: 'CLAIMANT' | 'LEGAL_REPRESENTATIVE' | string;
  agreement?: 'BELIEVE_TRUE' | 'AGREED' | string;
  fullName?: string;
  position?: string;
  firmName?: string;
  dateSigned?: string;
}

/** One reason for possession: by the value of the ground's option, or while the grounds are not known by the number the form gives it. */
export interface PaperClaimGroundReason {
  ground?: string;
  reason: string;
}

export interface PaperClaimInformation {
  provided: boolean;
  details?: string;
}

export interface PaperClaimNotice {
  served: boolean;
  type?: string;
  otherTypeDetails?: string;
  serviceMethod?: string;
  dateServed?: string;
}

export interface PaperClaimUnderlessee {
  present: boolean;
  nameKnown?: boolean;
  name?: string;
  addressKnown?: boolean;
  address?: PaperClaimAddress | null;
}

export interface PaperClaimAlternatives {
  demotion: boolean;
  suspension: boolean;
  demotionHousingAct?: string;
  suspensionHousingAct?: string;
  expressTermsServed?: boolean;
  expressTermsDetails?: string;
  demotionReason?: string;
  suspensionReason?: string;
}

/** A summary of the attached schedule of arrears; its rows have no place on the claim. */
export interface PaperClaimArrearsSchedule {
  entries: number;
  firstDate?: string;
  lastDate?: string;
  totalDue: string;
  totalPaid: string;
  closingBalance?: string;
  scanPage?: number;
}

export interface PaperClaimArrears {
  totalDate?: string;
  atNotice?: string;
  schedule?: PaperClaimArrearsSchedule;
}

/** What the N119's particulars of claim say that the online claim asks in its own pages. Every part is optional. */
export interface PaperClaimParticulars {
  groundReasons?: PaperClaimGroundReason[];
  unassignedReasons?: string[];
  /** Read only: the grounds N119 4.1 names. */
  namedGrounds?: string[];
  arrearsRecovery?: PaperClaimInformation;
  notice?: PaperClaimNotice;
  defendantCircumstances?: PaperClaimInformation;
  claimantCircumstances?: PaperClaimInformation;
  underlesseeOrMortgagee?: PaperClaimUnderlessee;
  alternatives?: PaperClaimAlternatives;
  arrears?: PaperClaimArrears;
}

/** The body the review event is submitted with: the claim as the caseworker confirmed or corrected it. */
export interface PaperClaimReviewRequest {
  propertyAddress: PaperClaimAddress;
  legislativeCountry?: LegislativeCountry | null;
  claimant?: PaperClaimClaimant | null;
  additionalClaimants?: PaperClaimClaimant[] | null;
  claimantType?: string | null;
  defendants: PaperClaimDefendant[];
  tenancy: PaperClaimTenancy;
  rent: PaperClaimRent;
  dailyRate: PaperClaimDailyRate;
  arrearsTotal?: string | null;
  grounds?: string[] | null;
  otherGroundDescription?: string | null;
  fees?: PaperClaimFees | null;
  statementOfTruth?: PaperClaimStatementOfTruth | null;
  contact?: PaperClaimContact | null;
  paperOnly?: PaperClaimPaperOnly | null;
  particulars?: PaperClaimParticulars | null;
}

export interface ScanPage {
  number: number;
  form?: string | null;
  width: number;
  height: number;
  unit: string;
}

export interface ScanRegion {
  page: number;
  /** x,y pairs, each normalised 0..1 to the page's width and height. */
  polygon: number[];
}

export interface ScanField {
  key: string;
  label: string;
  formLabel?: string | null;
  text?: string | null;
  confidence?: number | null;
  outcome: ScanOutcome;
  regions: ScanRegion[];
  /** The answer paths this field pre-filled, such as `propertyAddress` or `rent.amount`. */
  answers: string[];
}

export interface Option {
  value: string;
  label: string;
}

export interface GroundOption {
  value: string;
  label: string;
  group: string;
  rentArrears?: boolean;
  needsDescription?: boolean;
  /** Ticked on this scan in a way that unambiguously means this ground. */
  preselected?: boolean;
}

export interface PaperClaimReviewOptions {
  noticeTypes: Option[];
  noticeServiceMethods: Option[];
  /** The sections of the Housing Act each order can be made under. */
  housingActs: { demotion: Option[]; suspension: Option[] };
  feeNotIncludedReasons: Option[];
  paymentMethods: Option[];
  statementOfTruthSigners: Option[];
  /** The one statement to show for each signer, by who signed. */
  statementOfTruthAgreements: Record<string, Option[]>;
  claimantKinds: Option[];
  groundSets: Record<string, GroundOption[]>;
  /** The ground set to show, by `<COUNTRY>.<TENANCY>.<CLAIMANT>`. */
  groundSetFor: Record<string, string>;
  claimantTypes: Record<LegislativeCountry, Option[]>;
  tenancyTypes: Option[];
  walesOccupationTypes: Option[];
  rentFrequencies: Option[];
  dailyRentDivisors: Partial<Record<RentFrequency, number>>;
}

/** What pcs-api returns to review a scan: what was read, and the answers saved or pre-filled. */
export interface PaperClaimReviewStart {
  scanId: string;
  scan: {
    documentId: string;
    fileName: string;
    pages: ScanPage[];
  };
  extraction: {
    status: 'EXTRACTED' | 'FAILED';
    failureReason?: string | null;
  };
  fields: ScanField[];
  answers: PaperClaimReviewRequest;
  options: PaperClaimReviewOptions;
  /** Present when the claim cannot be created from paper; the review is not offered. */
  refusal?: PaperClaimRefusal;
}

export interface PaperClaimRefusal {
  code: 'CANNOT_CREATE_FROM_PAPER' | string;
  message: string;
  reasons: string[];
}

export const CANNOT_CREATE_FROM_PAPER = 'This claim cannot be created from paper yet. Process it as you do now.';

export type PaperScanStatus =
  | 'AWAITING_EXTRACTION'
  | 'EXTRACTION_SUBMITTED'
  | 'EXTRACTED'
  | 'FAILED'
  | 'ANSWERS_SAVED'
  | 'CASE_CREATED'
  | 'EXPIRED';

export interface PaperScanState {
  scanId: string;
  status: PaperScanStatus;
  failureReason?: string | null;
  caseReference?: string | null;
  /** When the scan was registered, if pcs-api says. */
  createdAt?: string | null;
}

/** The scan document as CDAM stored it, which pcs-api attaches to the case when it is created. */
export interface PaperScanDocument {
  url: string;
  binaryUrl: string;
  filename: string;
  hashToken?: string;
}
