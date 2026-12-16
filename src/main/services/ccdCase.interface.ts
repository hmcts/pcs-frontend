import type { RespondToClaimSectionEnum } from '../steps/respond-to-claim/sections.config';

import type { CitizenPossessionClaim } from './citizenPossessionClaim.interface';
import type { CcdFlags } from './cuiRa/cuiRa.interface';

import { WarrantReturn } from '@utils/warrantReturn';

export type YesNoValue = 'YES' | 'NO' | null;
export type YesNoNotSureValue = 'YES' | 'NO' | 'NOT_SURE' | null;
export enum YesNoEnum {
  YES = 'YES',
  NO = 'NO',
  PREFER_NOT_TO_SAY = 'PREFER_NOT_TO_SAY',
}
export type FrequencyValue = 'WEEKLY' | 'MONTHLY';
export enum LanguageUsed {
  ENGLISH = 'ENGLISH',
  WELSH = 'WELSH',
  ENGLISH_AND_WELSH = 'ENGLISH_AND_WELSH',
}

export type EqualityAndDiversityQuestionsChoice = 'CONTINUE' | 'SKIP' | null;

export type PenceAmount = string;

export interface IncomeExpenseDetails {
  applies?: YesNoValue;
  amount?: PenceAmount;
  frequency?: FrequencyValue;
}

export interface HouseholdCircumstances {
  shareAdditionalCircumstances?: YesNoValue;
  additionalCircumstancesDetails?: string;
  exceptionalHardship?: YesNoValue;
  exceptionalHardshipDetails?: string;
  dependantChildren?: YesNoValue;
  dependantChildrenDetails?: string;
  otherDependants?: YesNoValue;
  otherDependantDetails?: string;
  alternativeAccommodation?: YesNoNotSureValue;
  alternativeAccommodationTransferDate?: string;
  otherTenants?: YesNoValue;
  otherTenantsDetails?: string;
  shareIncomeExpenseDetails?: YesNoValue;
  incomeFromJobs?: YesNoValue;
  incomeFromJobsAmount?: PenceAmount;
  incomeFromJobsFrequency?: FrequencyValue;
  pension?: YesNoValue;
  pensionAmount?: PenceAmount;
  pensionFrequency?: FrequencyValue;
  universalCredit?: YesNoValue;
  hasAppliedForUniversalCredit?: YesNoValue;
  universalCreditAmount?: PenceAmount | null;
  universalCreditFrequency?: FrequencyValue | null;
  ucApplicationDate?: string | null;
  otherBenefits?: YesNoValue;
  otherBenefitsAmount?: PenceAmount;
  otherBenefitsFrequency?: FrequencyValue;
  moneyFromElsewhere?: YesNoValue;
  moneyFromElsewhereDetails?: string;
  priorityDebts?: YesNoValue;
  debtTotal?: string;
  debtContribution?: string;
  debtContributionFrequency?: FrequencyValue;
  householdBills?: IncomeExpenseDetails;
  loanPayments?: IncomeExpenseDetails;
  childSpousalMaintenance?: IncomeExpenseDetails;
  mobilePhone?: IncomeExpenseDetails;
  groceryShopping?: IncomeExpenseDetails;
  fuelParkingTransport?: IncomeExpenseDetails;
  schoolCosts?: IncomeExpenseDetails;
  clothing?: IncomeExpenseDetails;
  otherExpenses?: IncomeExpenseDetails;
}

export type PaymentAgreement = {
  anyPaymentsMade?: YesNoValue;
  paymentDetails?: string;
  repaymentPlanAgreed?: YesNoNotSureValue;
  repaymentAgreedDetails?: string;
  repayArrearsInstalments?: YesNoValue;
  additionalRentContribution?: PenceAmount;
  additionalContributionFrequency?: string;
};

export interface CcdCaseAddress {
  AddressLine1?: string;
  AddressLine2?: string;
  AddressLine3?: string;
  PostTown?: string;
  County?: string;
  PostCode?: string;
  Country?: string;
}

/** Single claim ground summary entry in claimGroundSummaries array. */
export interface CcdClaimGroundSummaryValue {
  category: string;
  code: string;
  label: string;
  reason?: string;
  isRentArrears: string;
}

export interface CcdClaimGroundSummaryItem {
  value: CcdClaimGroundSummaryValue;
  id: string;
}

export interface Party {
  id: string;
  idamId: string;
  firstName: string;
  lastName: string;
  orgName?: string;
}

export interface Document {
  document_url: string;
  document_filename: string;
  document_binary_url: string;
}

export interface DocumentWithId {
  id: string;
  document: Document;
}

export interface GenApp {
  applicationType: GenAppType;
  party: Party;
  submittedOn: string;
  submissionDocument: DocumentWithId;
  supportingDocuments: CcdCollectionItem<Document>[];
}
/** Claimant organisation item in possessionClaimResponse.claimantOrganisations. */
export interface CcdClaimantOrganisation {
  value: string;
  id: string;
}

/** Parties involved in the claim  */
export interface CcdParty {
  firstName?: string;
  lastName?: string;
  orgName?: string;
  nameKnown?: string;
  address?: CcdCaseAddress;
  addressKnown?: string;
  addressSameAsProperty?: string;
  dateOfBirth?: string;
  rank?: number;
}

/** Claimant-entered defendant details captured when the claim was created. */
export interface CcdClaimantEnteredDefendantDetails {
  nameKnown?: YesNoValue;
  firstName?: string;
  lastName?: string;
  address?: CcdCaseAddress;
  addressKnown?: YesNoValue;
  addressSameAsProperty?: YesNoValue;
}

/** Defendant party contact details (name/address known flags and values). */
export interface CcdDefendantParty {
  firstName?: string;
  lastName?: string;
  nameKnown?: string;
  emailAddress?: string;
  address?: CcdCaseAddress;
  addressKnown?: string;
  addressSameAsProperty?: string;
  phoneNumberProvided?: YesNoValue;
  phoneNumber?: string;
  textMessageNumber?: string;
  pcqId?: string;
}

/** Counter-claim data captured across the counterclaim journey screens. */
export interface CcdCounterClaim {
  status?: string;
  needHelpWithFees?: YesNoValue;
  appliedForHwf?: YesNoValue;
  hwfReferenceNumber?: string;
  claimType?: string;
  isClaimAmountKnown?: string;
  claimAmount?: PenceAmount;
  estimatedMaxClaimAmount?: PenceAmount;
  counterClaimAgainst?: CcdCollectionItem<CcdParty>[];
  counterClaimFor?: string;
  counterClaimReasons?: string;
  otherOrderRequestDetails?: string;
  otherOrderRequestFacts?: string;
}

/** CCD SDK Document type -- flat reference with URLs. */
export interface CcdDocumentReference {
  document_url: string;
  document_binary_url: string;
  document_filename: string;
  document_hash?: string;
  category_id?: string;
  upload_timestamp?: string;
}

/** Wraps CCD Document with metadata fields (matches backend UploadedDocument). */
export interface CcdUploadedDocument {
  document: CcdDocumentReference;
  contentType?: string;
  sizeInBytes?: number;
}

export interface CcdDynamicStringListType {
  value: {
    code: string;
    label: string;
  };
}

export interface CcdCollectionItem<T> {
  id?: string;
  value: T;
}

export interface CcdDefendantResponses {
  correspondenceAddressConfirmation?: YesNoValue;
  propertyAddressConfirmation?: YesNoValue;
  tenancyTypeConfirmation?: YesNoNotSureValue;
  tenancyType?: string;
  freeLegalAdvice?: string;
  tenancyStartDateConfirmation?: YesNoNotSureValue;
  tenancyStartDate?: string;
  defendantNameConfirmation?: string;
  dateOfBirth?: string;
  contactByPhone?: YesNoValue;
  contactByEmail?: YesNoValue;
  contactByPost?: YesNoValue;
  contactByText?: YesNoValue;
  rentArrearsAmountConfirmation?: string;
  rentArrearsAmount?: string;
  exemptLandlord?: YesNoNotSureValue;
  landlordLicensed?: YesNoNotSureValue;
  writtenTerms?: YesNoNotSureValue;
  disputeClaim?: YesNoValue;
  disputeClaimDetails?: string;
  counterClaim?: CcdCounterClaim;
  paymentAgreement?: PaymentAgreement;
  householdCircumstances?: HouseholdCircumstances;
  possessionNoticeReceived?: YesNoNotSureValue;
  noticeReceivedDate?: string;
  defendantDocuments?: CcdCollectionItem<CcdUploadedDocument>[];
  counterClaimDocuments?: CcdCollectionItem<CcdUploadedDocument>[];
  languageUsed?: LanguageUsed;
  equalityAndDiversityQuestionsChoice?: EqualityAndDiversityQuestionsChoice;
  otherConsiderations?: YesNoValue;
  otherConsiderationsDetails?: string;
  makeCounterClaim?: YesNoValue;
  statementOfTruth?: StatementOfTruth;
  hasSolicitor?: YesNoValue;
  counterClaimWantToUploadFiles?: YesNoValue;
  statementOfTruthCompletedBy?: string;
  completedSections?: RespondToClaimSectionEnum[];
  status?: 'SUBMITTED' | 'CREATED';
}

export interface StatementOfTruth {
  accepted?: YesNoValue;
  fullName?: string;
  nameOfFirm?: string;
  positionHeld?: string;
  hasLegalRepresentation?: YesNoValue;
}

export interface PossessionClaimResponse {
  claimantOrganisations?: CcdClaimantOrganisation[];
  claimantName?: string;
  claimantServiceAddress?: CcdCaseAddress;
  defendantContactDetails?: {
    party?: CcdDefendantParty;
  };
  claimantEnteredDefendantDetails?: CcdClaimantEnteredDefendantDetails;
  defendantResponses?: CcdDefendantResponses;
  currentDefendantPartyId?: string;
  responseDocumentId?: string;
  counterclaimDocumentId?: string;
  draftVersion?: number;
  claimIssuedDate?: string;

  defendantFlags?: CcdFlags;
}

/** One party's external ("support") flags, as exposed by pcs-api's requestSupport / manageSupport events. */
export interface CcdPartySupport {
  supportFlags?: CcdFlags;
}

/** `partySupport` collection item. `id` is the party id pcs-api binds the flags to. */
export interface CcdPartySupportEntry {
  id: string;
  value: CcdPartySupport;
}

export type CaseData = CcdCaseData;

/** Case data payload from CCD (START callback case_data or CcdCase.data). */
export interface CcdCaseData {
  caseNameHmctsInternal?: string;
  dateIssued?: string;
  claimIssueDate?: string;
  dateSubmitted?: string;
  claimantName?: string;
  isClaimantNameCorrect?: YesNoValue;
  overriddenClaimantName?: string;
  defendantName?: string;
  defendantAddress?: string;
  rentArrears_Total?: string;
  isExemptLandlord?: YesNoValue;
  introGrounds_IntroductoryDemotedOrOtherGrounds?: string[];
  secureGroundsWales_DiscretionaryGrounds?: string[];
  noticeServed?: string;
  walesNoticeServed?: string;
  propertyAddress?: CcdCaseAddress;
  // Read views of the property address that pcs-api fills on every case read, which a citizen can see.
  detailsTab_PropertyAddress?: CcdCaseAddress;
  postCode?: string;
  claimGroundSummaries?: CcdClaimGroundSummaryItem[];
  userPcqId?: string;
  userPcqIdSet?: string;
  tenancy_TenancyLicenceDate?: string;
  legislativeCountry?: string;
  notice_HandedOverDateTime?: string;
  notice_PostedDate?: string;
  notice_DeliveredDate?: string;
  notice_EmailSentDateTime?: string;
  notice_OtherElectronicDateTime?: string;
  notice_OtherDateTime?: string;
  notice_HandedOverDate?: string;
  notice_EmailSentDate?: string;
  notice_OtherElectronicDate?: string;
  notice_OtherDate?: string;
  notice_ServiceMethod?: string;
  notice_PersonName?: string;
  notice_EmailAddress?: string;
  notice_OtherExplanation?: string;
  notice_OtherElectronicExplanation?: string;
  notice_Documents?: CcdCollectionItem<Document>[];
  tenancy_TypeOfTenancyLicence?: string;
  tenancy_DetailsOfOtherTypeOfTenancyLicence?: string;
  occupationLicenceTypeWales?: string;
  otherLicenceTypeDetails?: string;
  licenceStartDate?: string;
  possessionClaimResponse?: PossessionClaimResponse;
  citizenPossessionClaim?: CitizenPossessionClaim;
  /** Read only, and only on a case read: the main claim's fee, set by pcs-api once the claim is submitted. */
  claimFee?: {
    serviceRequestReference?: string;
    /** Pence. */
    feeAmount?: string;
    paymentStatus?: 'PAID' | 'NOT_PAID' | 'PARTIALLY_PAID';
    /** Set when Help with Fees covers the claim fee, so no fee is to be paid. */
    helpWithFeesReference?: string;
  };
  // Narrowed by pcs-api to the defendant parties the logged-in user owns (requestSupport START).
  partySupport?: CcdPartySupportEntry[];
  submitDraftAnswers?: string;
  genApps?: CcdCollectionItem<GenApp>[];
  allClaimants?: CcdCollectionItem<CcdParty>[];
  allDefendants?: CcdCollectionItem<CcdParty>[];
  allLinkedDefendants?: CcdCollectionItem<CcdDefendantParty>[];
  citizenGenAppRequest?: CitizenGenAppRequest;
  uploadedAdditionalDocuments?: CcdCollectionItem<CcdUploadedDocument>[];
  // Populated by the uploadDocuments START handler (@JsonUnwrapped on PCSCase).
  showRelatedApplicationsPage?: YesNoValue;
  relatedApplicationOptions?: CcdCollectionItem<RelatedApplicationOption>[];
  selectedRelatedApplicationId?: string;
  // Gen-apps applicant fields written at create-case time
  applicantForename?: string;
  applicantSurname?: string;
  dashboardData?: CcdDashboardData;
  sdkEventPayload?: string;
  allDocuments?: CcdCollectionItem<CcdCaseDocument>[];
  detailsTab_TenancyLicenceDetails?: DetailsTab_TenancyLicenceDetails;
  detailsTab_RentArrearsDetails?: DetailsTab_RentArrearsDetails;
  detailsTab_OccupationContractLicenceDetails?: DetailsTab_OccupationContractLicenceDetails;
  detailsTab_NoticeDetails?: {
    noticeDocuments?: CcdCollectionItem<Document>[];
  };
  warrantReturn?: WarrantReturn;
  claimantType?: CcdDynamicStringListType;
}

export interface CcdCaseDocument {
  document_binary_url?: string;
  document_filename?: string;
  upload_timestamp?: string;
  category_id?: string;
}

export type DocumentUploadCategoryCode =
  | 'ADJOURN_HEARING_APPLICATION'
  | 'SUSPEND_EVICTION_APPLICATION'
  | 'SET_ASIDE_ORDER_APPLICATION'
  | 'GENERAL_APPLICATION'
  | 'COUNTERCLAIM';

export interface RelatedApplicationOption {
  genAppId?: string;
  counterClaimId?: string;
  category: DocumentUploadCategoryCode;
  submittedDate?: string;
}

/** Case representation used by services: id + case_data. */
export interface CcdCase {
  id: string;
  data: CcdCaseData;
  state?: string;
  after_submit_callback_response?: {
    confirmation_header?: string | null;
    confirmation_body?: string | null;
  };
}

/** Links object in CCD START callback response. */
export interface CcdStartCallbackLinks {
  self: {
    href: string;
  };
}

/** case_details envelope from CCD START callback (metadata + case_data). */
export interface CcdCaseDetails {
  id: number;
  jurisdiction: string;
  state: string;
  version: number;
  case_type_id: string;
  created_date: string;
  last_modified: string;
  last_state_modified_date: string;
  security_classification: string;
  case_data: CcdCaseData;
  data_classification?: Record<string, unknown>;
  supplementary_data?: Record<string, unknown>;
  after_submit_callback_response?: unknown;
  callback_response_status_code?: unknown;
  callback_response_status?: unknown;
  delete_draft_response_status_code?: unknown;
  delete_draft_response_status?: unknown;
}

export interface StartCallbackData {
  token: string;
  _links: CcdStartCallbackLinks;
  case_details: CcdCaseDetails;
  event_id: string;
}

export interface CcdTemplateKeyValue {
  key: string;
  value: string;
}

export interface CcdDashboardNotification {
  templateId: string;
  templateValues: CcdCollectionItem<CcdTemplateKeyValue>[];
}

export interface CcdDashboardTask {
  templateId: string;
  status: string;
}

export interface CcdDashboardTaskGroup {
  groupId: string;
  tasks: CcdCollectionItem<CcdDashboardTask>[];
}

export interface CcdDashboardData {
  caseId?: string;
  propertyAddress?: CcdCaseAddress;
  notifications?: CcdCollectionItem<CcdDashboardNotification>[];
  taskGroups?: CcdCollectionItem<CcdDashboardTaskGroup>[];
  relatedApplications?: CcdCollectionItem<CcdRelatedApplication>[];
}

export interface CcdRelatedApplication {
  id?: string;
  type?: GenAppType;
  applicationSubmittedDate?: string;
}

export enum GenAppType {
  SUSPEND = 'SUSPEND',
  ADJOURN = 'ADJOURN',
  SET_ASIDE = 'SET_ASIDE',
  SOMETHING_ELSE = 'SOMETHING_ELSE',
}

export interface CitizenGenAppRequest {
  applicationType?: GenAppType;
  within14Days?: YesNoValue;
  needHwf?: YesNoValue;
  appliedForHwf?: YesNoValue;
  hwfReference?: string;
  otherPartiesAgreed?: YesNoValue;
  withoutNotice?: YesNoValue;
  withoutNoticeReason?: string;
  languageUsed?: LanguageUsed;
  whatOrderWanted?: string;
  hasSupportingDocuments?: YesNoValue;
  uploadedDocuments?: CcdCollectionItem<CcdUploadedDocument>[];
  sotAccepted?: YesNoValue;
  sotFullName?: string;
  clientReference?: string;
}

/** Claim summary returned by GET /cases/defendant-claims on pcs-api. */
export interface ClaimSummary {
  caseReference?: string;
  claimantName?: string;
  propertyPostcode?: string;
}

export interface ClaimantClaimSummary {
  caseReference?: string;
  /** The CCD case state; AWAITING_SUBMISSION_TO_HMCTS while the claim is a draft. */
  state?: string;
  /** The claim fee's payment status; absent until a fee has been requested. */
  paymentStatus?: string | null;
  /** The Help with Fees reference that covers the claim fee, if one does. */
  helpWithFeesReference?: string | null;
  propertyAddress?: {
    addressLine1?: string;
    addressLine2?: string;
    addressLine3?: string;
    postTown?: string;
    county?: string;
    postcode?: string;
  };
}

export enum GenAppState {
  PENDING_GEN_APP_ISSUED = 'PENDING_GEN_APP_ISSUED',
  GEN_APP_ISSUED = 'GEN_APP_ISSUED',
}

export interface MakeAnApplicationResponse {
  state?: GenAppState;
  serviceRequestReference?: string;
  feeAmount?: number;
}

export interface DetailsTab_TenancyLicenceDetails {
  typeOfTenancyLicence: string;
  tenancyLicenceDate: string;
  hasCopyOfTenancyLicence: string;
  tenancyLicenceDocuments: CcdCollectionItem<CcdCaseDocument>[];
}

export interface DetailsTab_RentArrearsDetails {
  rentAmount: string;
  calculationFrequency: string;
  dailyRate: string;
  stepsToRecoverArrears: string;
  rentStatement: CcdCollectionItem<CcdCaseDocument>[];
  arrearsTotal: string;
  judgmentRequested: string;
}

export interface DetailsTab_OccupationContractLicenceDetails {
  agreementType: string;
  agreementTypeDescription: string;
  agreementStartDate: string;
  documents: CcdCollectionItem<CcdCaseDocument>[];
}
