export type ScanOutcome = 'EXTRACTED' | 'LOW_CONFIDENCE' | 'UNREADABLE' | 'MISSING';

export type LegislativeCountry = 'ENGLAND' | 'WALES';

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

/** The body the review event is submitted with: the claim as the caseworker confirmed or corrected it. */
export interface PaperClaimReviewRequest {
  propertyAddress: PaperClaimAddress;
  legislativeCountry?: LegislativeCountry | null;
  claimantName?: string | null;
  claimantType?: string | null;
  defendants: PaperClaimDefendant[];
  tenancy: PaperClaimTenancy;
  rent: PaperClaimRent;
  dailyRate: PaperClaimDailyRate;
  arrearsTotal?: string | null;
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

export interface PaperClaimReviewOptions {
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
}

export type PaperScanStatus =
  'AWAITING_EXTRACTION' | 'EXTRACTION_SUBMITTED' | 'EXTRACTED' | 'FAILED' | 'ANSWERS_SAVED' | 'CASE_CREATED';

export interface PaperScanState {
  scanId: string;
  status: PaperScanStatus;
  failureReason?: string | null;
  caseReference?: string | null;
}

/** The scan document as CDAM stored it, which pcs-api attaches to the case when it is created. */
export interface PaperScanDocument {
  url: string;
  binaryUrl: string;
  filename: string;
  hashToken?: string;
}
