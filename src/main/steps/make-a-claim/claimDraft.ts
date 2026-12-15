import type { Request } from 'express';
import { cloneDeep, isEqual } from 'lodash';

import { CallbackRejectedError, HTTPError } from '../../HttpError';
import { parseDraftVersion } from '../utils/buildDraftDefendantResponse';

import { UNREADABLE } from './formValues';

import type { CcdDraftEvent } from '@modules/documents/storage';
import type { CcdCase } from '@services/ccdCase.interface';
import { CcdCaseModel } from '@services/ccdCaseData.model';
import { ccdCaseService } from '@services/ccdCaseService';
import {
  type CitizenPossessionClaim,
  ESTATE_MANAGEMENT_GROUND,
  NOTICE_SERVED_FIELDS,
  NOTICE_SERVED_METHOD_FIELDS,
  type NoticeMethod,
  OTHER_GROUND,
  WALES_RENT_ARREARS_GROUNDS,
  claimsRentArrears,
  groundsNeedingReasons,
  hasRegulatedRentArrearsGround,
  isExcludedClaim,
  isOtherTenancyClaim,
  isRegulatedClaim,
  isWalesClaimData,
  noticeMethodsOf,
  noticeServedOf,
  otherTenancyGroundsNeedingReasons,
  walesMandatoryGroundsOffered,
} from '@services/citizenPossessionClaim.interface';

export const MAKE_A_CLAIM_EVENT_ID = 'citizenMakePossessionClaim';

export const MAKE_A_CLAIM_DRAFT_EVENT: CcdDraftEvent = {
  id: MAKE_A_CLAIM_EVENT_ID,
  pageId: 'citizenMakePossessionClaimDraftSavePage',
} as const;

/** The claim as last saved, from the case the request's event start loaded. */
export function readClaim(req: Request): CitizenPossessionClaim {
  return req.res?.locals.validatedCase?.data?.citizenPossessionClaim ?? {};
}

/** A copy of the saved claim for a step to change and save. */
export function draftClaim(req: Request): CitizenPossessionClaim {
  return cloneDeep(readClaim(req));
}

/** The rent history each way of proving the arrears keeps; the evidence of the others is dropped. */
const PROOF_EVIDENCE = {
  UPLOAD_STATEMENT: 'rentStatementDocuments',
  TABLE: 'rentHistoryTable',
} as const;

function keepOnlyProof(rentArrears: NonNullable<CitizenPossessionClaim['rentArrears']>): void {
  for (const [proofType, evidence] of Object.entries(PROOF_EVIDENCE)) {
    if (proofType !== rentArrears.proofType) {
      delete rentArrears[evidence];
    }
  }
}

/** Each required document question for a property in Wales, its documents and its reason for having none. */
const REQUIRED_DOCUMENTS = [
  ['hasEnergyPerformanceCertificate', 'energyPerformanceDocuments', 'noEnergyPerformanceCertificateReason'],
  ['hasGasSafetyReport', 'gasSafetyReportDocuments', 'noGasSafetyReportReason'],
  [
    'hasElectricalInstallationConditionReport',
    'electricalInstallationDocuments',
    'noElectricalInstallationConditionReason',
  ],
] as const;

/**
 * Keeps only the Wales grounds the occupation contract offers, the estate management grounds while section 160 is
 * chosen, and the reasons of the grounds still asked one, so changing the contract type or unticking a ground drops
 * what no longer applies. Whether the claim is for rent arrears is worked out again from the grounds kept.
 */
function keepOnlyWalesGroundsOffered(
  claim: CitizenPossessionClaim,
  grounds: NonNullable<CitizenPossessionClaim['grounds']>
): void {
  if (grounds.walesMandatoryGrounds) {
    const offered = walesMandatoryGroundsOffered(claim);
    grounds.walesMandatoryGrounds = grounds.walesMandatoryGrounds.filter(ground => offered.includes(ground));
  }
  if (!grounds.walesDiscretionaryGrounds?.includes(ESTATE_MANAGEMENT_GROUND)) {
    delete grounds.walesEstateManagementGrounds;
  }
  if (grounds.walesGroundReasons) {
    const asked = groundsNeedingReasons(claim);
    grounds.walesGroundReasons = grounds.walesGroundReasons.filter(item => asked.includes(item.value.ground ?? ''));
  }
  if (grounds.walesDiscretionaryGrounds || grounds.walesMandatoryGrounds) {
    const chosen: string[] = [...(grounds.walesDiscretionaryGrounds ?? []), ...(grounds.walesMandatoryGrounds ?? [])];
    grounds.hasRentArrearsGrounds = chosen.some(ground => WALES_RENT_ARREARS_GROUNDS.includes(ground)) ? 'YES' : 'NO';
  }
}

/** For each "Have you served …?" question in Wales: its answer, its reason for not serving, and how it was served. */
const SERVED_DOCUMENTS = [
  ['energyPerformanceServed', 'noEnergyPerformanceServedReason', 'energyPerformanceService'],
  ['gasSafetyReportServed', 'noGasSafetyReportServedReason', 'gasSafetyReportService'],
  ['electricalInstallationServed', 'noElectricalInstallationServedReason', 'electricalInstallationService'],
] as const;

type Tenancy = NonNullable<CitizenPossessionClaim['tenancy']>;

/** The Wales written terms, Rent Smart Wales, deposit, HMO and served-document answers a later answer hides. */
function normaliseWalesLandlordAnswers(tenancy: Tenancy): void {
  for (const [answer, documents, reason] of REQUIRED_DOCUMENTS) {
    if (tenancy[answer] === 'NO') {
      delete tenancy[documents];
    }
    if (tenancy[answer] === 'YES') {
      delete tenancy[reason];
    }
  }
  for (const [served, reason, service] of SERVED_DOCUMENTS) {
    if (tenancy[served] === 'NO') {
      delete tenancy[service];
    }
    if (tenancy[served] === 'YES') {
      delete tenancy[reason];
    }
  }
  if (tenancy.writtenTermsServed === 'NO') {
    delete tenancy.writtenTermsService;
    delete tenancy.writtenTermsAvailable;
    delete tenancy.noWrittenTermsReason;
    delete tenancy.writtenTermsDocuments;
  }
  if (tenancy.writtenTermsAvailable === 'NO') {
    delete tenancy.writtenTermsDocuments;
  }
  if (tenancy.writtenTermsAvailable === 'YES') {
    delete tenancy.noWrittenTermsReason;
  }
  if (tenancy.rentSmartWalesLicensed === 'YES') {
    delete tenancy.licensedAgentAppointed;
  }
  if (tenancy.rentSmartWalesLicensed === 'NO') {
    delete tenancy.landlordRegistrationNumber;
  }
  if (tenancy.rentSmartWalesLicensed !== 'NO' || tenancy.licensedAgentAppointed !== 'YES') {
    delete tenancy.licensedAgentName;
    delete tenancy.licensedAgentRegistrationNumber;
  }
  if (tenancy.depositReceived === 'NO') {
    delete tenancy.depositProtected;
  }
  if (tenancy.depositProtected !== 'YES') {
    delete tenancy.depositSchemeNumber;
  }
  if (tenancy.depositProtected !== 'NO') {
    delete tenancy.depositNotProtectedReason;
  }
  if (tenancy.houseInMultipleOccupation === 'NO') {
    delete tenancy.hmoLicenceAvailable;
    delete tenancy.noHmoLicenceReason;
    delete tenancy.hmoLicenceDocuments;
  }
  if (tenancy.hmoLicenceAvailable === 'NO') {
    delete tenancy.hmoLicenceDocuments;
  }
  if (tenancy.hmoLicenceAvailable === 'YES') {
    delete tenancy.noHmoLicenceReason;
  }
}

/** The notice answers of the other country, and every notice detail once notice was not served, are dropped. */
function normaliseNotice(normalised: CitizenPossessionClaim): void {
  const otherCountry: (keyof CitizenPossessionClaim)[] = isWalesClaimData(normalised)
    ? ['noticeServed', 'noticeNotServedReason', 'notice_NoticeType', 'notice_OtherNoticeTypeDetails']
    : ['walesNoticeServed', 'walesTypeOfNoticeServed', 'walesNoticeStatement'];
  otherCountry.forEach(field => delete normalised[field]);
  if (noticeServedOf(normalised) === 'NO') {
    [...NOTICE_SERVED_FIELDS, 'walesTypeOfNoticeServed' as const].forEach(field => delete normalised[field]);
    return;
  }
  delete normalised.noticeNotServedReason;
  delete normalised.walesNoticeStatement;
  const methods = noticeMethodsOf(normalised);
  if (methods) {
    for (const [method, { date, details }] of Object.entries(NOTICE_SERVED_METHOD_FIELDS)) {
      if (!methods.includes(method as NoticeMethod)) {
        delete normalised[date];
        if (details) {
          delete normalised[details];
        }
      }
    }
  }
  if (normalised.notice_NoticeType && normalised.notice_NoticeType !== 'OTHER') {
    delete normalised.notice_OtherNoticeTypeDetails;
  }
  if (normalised.notice_PrivateLandlordAbleToUploadDocument === 'NO') {
    delete normalised.notice_Documents;
  }
  if (normalised.notice_PrivateLandlordAbleToUploadDocument === 'YES') {
    delete normalised.notice_UnableToUploadReason;
  }
}

/**
 * Drops answers a later change made unreachable, so the saved claim never holds details for a question the
 * claimant no longer sees.
 */
export function normaliseClaim(claim: CitizenPossessionClaim): CitizenPossessionClaim {
  const normalised = cloneDeep(claim);
  const { claimant, tenancy, grounds } = normalised;
  const { occupationLicenceDetailsWales: occupationLicence } = normalised;

  if (claimant?.clientClaimantType === 'INDIVIDUAL') {
    delete claimant.organisationName;
  }
  if (claimant?.clientClaimantType === 'ORGANISATION') {
    delete claimant.firstName;
    delete claimant.lastName;
  }
  for (const defendant of normalised.defendants ?? []) {
    if (defendant.value.nameKnown === 'NO') {
      delete defendant.value.firstName;
      delete defendant.value.lastName;
    }
    if (defendant.value.addressSameAsPossession === 'YES') {
      delete defendant.value.correspondenceAddress;
    }
  }
  if (normalised.hasAdditionalClaimants === 'NO') {
    delete normalised.additionalClaimants;
    delete normalised.additionalClaimantsConfirmed;
  }
  for (const { value } of normalised.additionalClaimants ?? []) {
    if (value.claimantType === 'INDIVIDUAL') {
      delete value.organisationName;
    }
    if (value.claimantType === 'ORGANISATION') {
      delete value.firstName;
      delete value.lastName;
    }
    if (value.contactByPhone === 'NO') {
      delete value.phoneNumber;
    }
    if (value.contactByText === 'NO') {
      delete value.textMessageNumber;
    }
  }
  if (normalised.defendants?.length) {
    normalised.additionalDefendants = normalised.defendants.length > 1 ? 'YES' : 'NO';
  }
  if (claimant?.contactByText === 'NO') {
    delete claimant.textMessageNumber;
  }
  if (claimant?.contactByPhone === 'NO') {
    delete claimant.phoneNumber;
  }
  if (
    normalised.tenancy_PrivateLandlordTypeOfTenancyLicence &&
    normalised.tenancy_PrivateLandlordTypeOfTenancyLicence !== 'OTHER'
  ) {
    delete normalised.tenancy_DetailsOfOtherTypeOfTenancyLicence;
  }
  if (normalised.tenancy_HasCopyOfTenancyLicence === 'NO') {
    delete normalised.tenancy_TenancyLicenceDocuments;
  }
  if (normalised.tenancy_HasCopyOfTenancyLicence === 'YES') {
    delete normalised.tenancy_ReasonsForNoTenancyLicenceDocuments;
  }
  if (occupationLicence?.occupationLicenceTypeWales && occupationLicence.occupationLicenceTypeWales !== 'OTHER') {
    delete occupationLicence.otherLicenceTypeDetails;
  }
  if (occupationLicence?.hasCopyOfLicence === 'NO') {
    delete occupationLicence.licenceDocuments;
  }
  if (occupationLicence?.hasCopyOfLicence === 'YES') {
    delete occupationLicence.reasonsForNoLicenceDocuments;
  }
  if (isRegulatedClaim(normalised)) {
    if (grounds) {
      delete grounds.rentArrearsGrounds;
      delete grounds.hasOtherGrounds;
      delete grounds.groundReasons;
      if (!hasRegulatedRentArrearsGround(normalised)) {
        delete grounds.hasRentArrearsGrounds;
      }
      if (grounds.otherGrounds) {
        grounds.otherGrounds = grounds.otherGrounds.filter(ground => ground === OTHER_GROUND);
      }
    }
    if (!claimsRentArrears(normalised)) {
      delete normalised.rentArrears;
    }
  } else if (grounds) {
    delete grounds.regulatedGrounds;
    delete grounds.regulatedGroundReasons;
  }
  if (isExcludedClaim(normalised)) {
    if (grounds) {
      delete grounds.hasRentArrearsGrounds;
      delete grounds.rentArrearsGrounds;
      delete grounds.hasOtherGrounds;
      delete grounds.otherGrounds;
      delete grounds.otherGroundsDetails;
      delete grounds.groundReasons;
      if (grounds.hasExcludedGrounds !== 'YES') {
        delete grounds.excludedGrounds;
      }
      if (!grounds.excludedGrounds?.includes('OTHER')) {
        delete grounds.excludedOtherGroundDetails;
      }
    }
    if (!claimsRentArrears(normalised)) {
      delete normalised.rentArrears;
    }
  } else if (grounds) {
    delete grounds.hasExcludedGrounds;
    delete grounds.excludedGrounds;
    delete grounds.excludedOtherGroundDetails;
    delete grounds.excludedReason;
  }
  if (isOtherTenancyClaim(normalised)) {
    if (grounds) {
      delete grounds.hasRentArrearsGrounds;
      delete grounds.rentArrearsGrounds;
      delete grounds.hasOtherGrounds;
      delete grounds.otherGrounds;
      delete grounds.otherGroundsDetails;
      delete grounds.groundReasons;
      delete grounds.walesDiscretionaryGrounds;
      delete grounds.walesMandatoryGrounds;
      delete grounds.walesEstateManagementGrounds;
      delete grounds.walesGroundReasons;
      if (grounds.otherTenancyGroundReasons) {
        const asked: readonly string[] = otherTenancyGroundsNeedingReasons(normalised);
        grounds.otherTenancyGroundReasons = grounds.otherTenancyGroundReasons.filter(item =>
          asked.includes(item.value.ground ?? '')
        );
      }
    }
    if (!claimsRentArrears(normalised)) {
      delete normalised.rentArrears;
    }
  } else if (grounds) {
    delete grounds.otherTenancyGrounds;
    delete grounds.otherTenancyGroundReasons;
    if (isWalesClaimData(normalised)) {
      keepOnlyWalesGroundsOffered(normalised, grounds);
    }
  }
  if (tenancy) {
    normaliseWalesLandlordAnswers(tenancy);
  }
  if (grounds?.hasRentArrearsGrounds === 'NO') {
    delete grounds.rentArrearsGrounds;
    delete grounds.hasOtherGrounds;
    if (!claimsRentArrears(normalised)) {
      delete normalised.rentArrears;
    }
  }
  const { rentArrears } = normalised;
  if (grounds?.otherGrounds && !grounds.otherGrounds.includes(OTHER_GROUND)) {
    delete grounds.otherGroundsDetails;
  }
  if (grounds?.hasOtherGrounds === 'NO') {
    delete grounds.otherGrounds;
    delete grounds.otherGroundsDetails;
    delete grounds.groundReasons;
  }
  normaliseNotice(normalised);
  if (rentArrears && (noticeServedOf(normalised) === 'NO' || !claimsRentArrears(normalised))) {
    delete rentArrears.arrearsAtNoticeDate;
  }
  if (rentArrears) {
    delete rentArrears.otherFrequencyDetails;
  }
  if (rentArrears?.rentFrequency && rentArrears.rentFrequency !== 'OTHER') {
    delete rentArrears.rentPaymentPattern;
  }
  if (rentArrears?.rentFrequency && rentArrears.rentFrequency !== 'MONTHLY') {
    delete rentArrears.rentDueDay;
  }
  if (rentArrears?.rentFrequency && rentArrears.rentFrequency !== 'WEEKLY') {
    delete rentArrears.rentDueWeekday;
  }
  // Only an informal arrangement is proved by upload alone. Until "How do they pay their rent?" is answered, a
  // statement created for weekly or monthly rent, and its payments, are kept for rent paid at fixed intervals.
  if (rentArrears?.rentFrequency === 'OTHER' && rentArrears.rentPaymentPattern === 'INFORMAL') {
    rentArrears.proofType = 'UPLOAD_STATEMENT';
  }
  if (rentArrears && rentArrears.proofType !== 'TABLE') {
    delete rentArrears.rentDueDay;
    delete rentArrears.rentDueWeekday;
  }
  if (rentArrears && (rentArrears.proofType !== 'TABLE' || rentArrears.rentFrequency !== 'OTHER')) {
    delete rentArrears.rentIntervalCount;
    delete rentArrears.rentIntervalUnit;
  }
  if (rentArrears?.proofType) {
    keepOnlyProof(rentArrears);
  }
  if (normalised.additionalReasonsForPossession?.hasReasons === 'NO') {
    delete normalised.additionalReasonsForPossession.reasons;
  }
  const helpWithFees = normalised.helpWithFees;
  if (helpWithFees && helpWithFees.needHwf !== 'YES') {
    delete helpWithFees.appliedForHwf;
  }
  if (helpWithFees && helpWithFees.appliedForHwf !== 'YES') {
    delete helpWithFees.hwfReference;
  }
  return normalised;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The saved collection item an edited one stands for: the same id, the same ground, or else the same position. */
function savedItemFor(saved: unknown[], item: unknown, index: number): unknown {
  if (isPlainObject(item)) {
    const value = isPlainObject(item.value) ? item.value : {};
    const match = saved.find(
      candidate =>
        isPlainObject(candidate) &&
        ((item.id && candidate.id === item.id) ||
          (value.ground && isPlainObject(candidate.value) && candidate.value.ground === value.ground))
    );
    if (match) {
      return match;
    }
  }
  return saved[index];
}

/**
 * Puts the saved answer back wherever the page's answer could not be read ({@link UNREADABLE}), field by field,
 * inside edited collection items too. Answers left empty stay cleared.
 */
export function restoreUnreadable<T>(saved: unknown, updated: T): T {
  if (updated === UNREADABLE) {
    return (saved === UNREADABLE ? undefined : saved) as T;
  }
  if (Array.isArray(updated)) {
    const savedItems = Array.isArray(saved) ? saved : [];
    return updated.map((item, index) => restoreUnreadable(savedItemFor(savedItems, item, index), item)) as T;
  }
  if (isPlainObject(updated)) {
    const savedObject = isPlainObject(saved) ? saved : {};
    return Object.fromEntries(
      Object.entries(updated).map(([key, value]) => [key, restoreUnreadable(savedObject[key], value)])
    ) as T;
  }
  return updated;
}

/**
 * Applies a page's answers to a copy of the saved claim, keeping saved answers the page's could not replace. The
 * claim keeps the draft version the page was showing, so a save after another tab's is refused.
 */
export function answeredClaim(req: Request, apply: (claim: CitizenPossessionClaim) => void): CitizenPossessionClaim {
  const claim = draftClaim(req);
  apply(claim);
  const shownVersion = parseDraftVersion(req.body?.draftVersion);
  return {
    ...restoreUnreadable(readClaim(req), claim),
    ...(shownVersion !== undefined ? { draftVersion: shownVersion } : {}),
  };
}

function withoutSaveForLater(claim: CitizenPossessionClaim): CitizenPossessionClaim {
  const { saveForLater: _saveForLater, ...answers } = claim;
  return answers;
}

function sendDraft(
  accessToken: string,
  caseId: string,
  normalised: CitizenPossessionClaim,
  savedForLater: boolean
): Promise<CcdCase> {
  return ccdCaseService.updateDraft(MAKE_A_CLAIM_DRAFT_EVENT, accessToken, caseId, {
    citizenPossessionClaim: { ...withoutSaveForLater(normalised), ...(savedForLater ? { saveForLater: 'YES' } : {}) },
  });
}

/** Saves the whole claim as the case's draft. The draft save replaces what was saved before. */
export async function saveClaimDraftForCase(
  accessToken: string,
  caseId: string,
  claim: CitizenPossessionClaim
): Promise<CcdCase> {
  return sendDraft(accessToken, caseId, normaliseClaim(claim), false);
}

/**
 * The claimant's answers alone: without what pcs-api owns, without which summaries they confirmed and without
 * collection ids, which each request makes, and with lists of choices in a fixed order, since pcs-api keeps them as
 * sets and returns them in any order.
 */
function answersOf(claim: CitizenPossessionClaim | undefined): unknown {
  const {
    draftVersion: _version,
    propertyAddress: _address,
    confirmedSections: _confirmed,
    saveForLater: _later,
    submission,
    ...answers
  } = claim ?? {};
  const {
    serviceRequestReference: _reference,
    feeAmount: _fee,
    paymentStatus: _status,
    helpWithFeesReference: _helpWithFees,
    ...signed
  } = submission ?? {};
  const withoutIds = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      const items = value.map(withoutIds);
      return items.every(item => typeof item === 'string') ? [...(items as string[])].sort() : items;
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key, item]) => key !== 'id' && item !== undefined)
          .map(([key, item]) => [key, withoutIds(item)])
      );
    }
    return value;
  };
  return withoutIds({ ...answers, submission: signed });
}

/** Whether saving `updated` over `saved` would change any of the claimant's answers. */
export function answersChanged(saved: CitizenPossessionClaim, updated: CitizenPossessionClaim): boolean {
  return !isEqual(answersOf(normaliseClaim(saved)), answersOf(normaliseClaim(updated)));
}

/**
 * Saves the claim as the version the page was showing, and keeps the request's case in step with it. A save
 * refused because another tab saved first stays refused, but a repeat of a save that already went through (a
 * double click) is taken as done. The summaries the claimant has confirmed are kept as saved unless
 * `confirmedSections` gives them, never as `claim` holds them. A save made with Save for later tells pcs-api so,
 * which emails the claimant that their claim is saved.
 */
export async function saveClaimDraft(
  req: Request,
  claim: CitizenPossessionClaim,
  confirmedSections: readonly string[] | undefined = readClaim(req).confirmedSections
): Promise<void> {
  const accessToken = req.session?.user?.accessToken;
  const validatedCase = req.res?.locals.validatedCase;
  if (!accessToken || !validatedCase?.id) {
    throw new HTTPError('Cannot save the claim without a signed-in user and a case', 500);
  }
  const normalised = normaliseClaim({
    ...claim,
    confirmedSections: confirmedSections?.length ? [...new Set(confirmedSections)] : undefined,
  });
  let saved: CitizenPossessionClaim | undefined;
  try {
    const savedForLater = req.body?.action === 'saveForLater';
    saved = (await sendDraft(accessToken, validatedCase.id, normalised, savedForLater)).data?.citizenPossessionClaim;
  } catch (error) {
    if (!(error instanceof CallbackRejectedError && error.reasons.includes('DRAFT_CHANGED'))) {
      throw error;
    }
    const stored = (await ccdCaseService.getCaseByIdForEvent(accessToken, validatedCase.id, MAKE_A_CLAIM_EVENT_ID)).data
      ?.citizenPossessionClaim;
    // A section confirmed from an out-of-date page is a change too, not a repeat of a save that went through.
    const sameConfirmations = isEqual(
      [...(stored?.confirmedSections ?? [])].sort(),
      [...(normalised.confirmedSections ?? [])].sort()
    );
    if (!sameConfirmations || !isEqual(answersOf(stored), answersOf(normalised))) {
      throw error;
    }
    saved = stored;
  }
  if (req.res?.locals) {
    req.res.locals.validatedCase = new CcdCaseModel({
      id: validatedCase.id,
      data: { ...validatedCase.data, citizenPossessionClaim: saved ?? normalised },
    });
  }
}

interface ClaimFee {
  serviceRequestReference: string;
  feeAmount: string;
}

/** What pcs-api's submit confirmation says; it takes no payment when Help with Fees covers the claim fee. */
interface SubmitConfirmation extends Partial<ClaimFee> {
  paymentRequired?: boolean;
}

/** What the submit leaves to pay: nothing only when pcs-api says so, else the claim fee as far as the answer shows it. */
export interface SubmitOutcome {
  paymentRequired: boolean;
  fee?: ClaimFee;
}

/** The claim fee pcs-api's submit created, from the confirmation it answers with or the claim it returns. */
function claimFeeFrom(submitted: CcdCase): SubmitOutcome {
  const body = submitted.after_submit_callback_response?.confirmation_body;
  let confirmation: SubmitConfirmation = {};
  if (body) {
    try {
      confirmation = JSON.parse(body) as SubmitConfirmation;
    } catch {
      confirmation = {};
    }
  }
  if (confirmation.paymentRequired === false) {
    return { paymentRequired: false };
  }
  const submission = submitted.data?.citizenPossessionClaim?.submission;
  const serviceRequestReference = confirmation.serviceRequestReference ?? submission?.serviceRequestReference;
  const feeAmount = confirmation.feeAmount ?? submission?.feeAmount;
  return {
    paymentRequired: true,
    ...(serviceRequestReference && feeAmount ? { fee: { serviceRequestReference, feeAmount: String(feeAmount) } } : {}),
  };
}

/**
 * Submits the claim. pcs-api submits the saved draft, not what the submit sends, so the last answers are saved
 * first and the submit names the draft version that save left. It answers with the claim fee's service request when there is a fee to pay.
 */
export async function submitClaim(req: Request, claim: CitizenPossessionClaim): Promise<SubmitOutcome> {
  const accessToken = req.session?.user?.accessToken;
  const caseId = req.res?.locals.validatedCase?.id;
  if (!accessToken || !caseId) {
    throw new HTTPError('Cannot submit the claim without a signed-in user and a case', 500);
  }
  await saveClaimDraft(req, claim);
  const started = await ccdCaseService.startCaseEvent(accessToken, caseId, MAKE_A_CLAIM_EVENT_ID);
  const submitted = await ccdCaseService.submitCaseEvent(
    accessToken,
    caseId,
    MAKE_A_CLAIM_EVENT_ID,
    started.eventToken,
    { citizenPossessionClaim: { draftVersion: readClaim(req).draftVersion } }
  );
  return claimFeeFrom(submitted);
}
