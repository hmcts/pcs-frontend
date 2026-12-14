import type { Request } from 'express';

import { CallbackRejectedError } from '../../HttpError';
import { MAKE_A_CLAIM_START_ROUTE, PROPERTY_INELIGIBLE_URL } from '../../constants/makeAClaimRoutes';

import { isOtherTenancy, isRegulatedTenancy, isWalesClaim } from './conditions';
import { flowConfig, taskListPath } from './flow.config';
import { withReturnTo } from './returnTo';
import { SECTION_CYAS } from './sections.config';
import { WALES_BLOCKS, type WalesBlock } from './walesBlocks';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';

/** pcs-api refusals that are an answer the claimant must change, by the page that asks it. */
const STEP_FOR_PATH: [pattern: RegExp, step: string][] = [
  [/^claimant(\.individualOrOrganisation)?$/, 'individual-or-organisation'],
  [/^claimant\.(firstName|lastName|name)$/, 'claimant-name'],
  [/^claimant\.organisationName$/, 'organisation-name'],
  [/^claimant\.address(\.[A-Za-z0-9]+)?$/, 'claimant-address'],
  [/^claimant\.emailAddress$/, 'claimant-email'],
  [/^claimant\.phoneNumber$/, 'claimant-phone'],
  [/^claimant\.textMessageNumber$/, 'claimant-text-message'],
  [/^additionalClaimants$/, 'multiple-claimants'],
  [/^additionalClaimants\[\d+\](\.individualOrOrganisation)?$/, 'additional-claimant-type'],
  [/^additionalClaimants\[\d+\]\.(firstName|lastName|name)$/, 'additional-claimant-name'],
  [/^additionalClaimants\[\d+\]\.organisationName$/, 'additional-claimant-organisation-name'],
  [/^additionalClaimants\[\d+\]\.address(\.[A-Za-z0-9]+)?$/, 'additional-claimant-address'],
  [/^additionalClaimants\[\d+\]\.emailAddress$/, 'additional-claimant-email'],
  [/^additionalClaimants\[\d+\]\.(contactByPhone|phoneNumber)$/, 'additional-claimant-phone'],
  [/^additionalClaimants\[\d+\]\.(contactByText|textMessageNumber)$/, 'additional-claimant-text-message'],
  [/^defendants(\[\d+\](\.(nameKnown|firstName|lastName))?)?$/, 'defendant-name'],
  [/^defendants\[\d+\]\.(addressKnown|addressSameAsProperty|address(\.[A-Za-z0-9]+)?)$/, 'defendant-address'],
  [/^tenancy\.(tenancyType|otherTenancyTypeDetails)$/, 'tenancy-type'],
  [/^tenancy\.(occupationContractType|otherOccupationContractDetails)$/, 'occupation-contract-type'],
  [/^tenancy\.noTenancyAgreementReason$/, 'tenancy-agreement'],
  [/^tenancy\.(hasEnergyPerformanceCertificate|noEnergyPerformanceCertificateReason)$/, 'epc-available'],
  [/^tenancy\.energyPerformanceDocuments(\[\d+\])?$/, 'upload-epc'],
  [/^tenancy\.(hasGasSafetyReport|noGasSafetyReportReason)$/, 'gas-safety-available'],
  [/^tenancy\.gasSafetyReportDocuments(\[\d+\])?$/, 'upload-gas-safety'],
  [/^tenancy\.(hasElectricalInstallationConditionReport|noElectricalInstallationConditionReason)$/, 'eicr-available'],
  [/^tenancy\.electricalInstallationDocuments(\[\d+\])?$/, 'upload-eicr'],
  [/^tenancy\.tenancyAgreementDocuments(\[\d+\])?$/, 'upload-tenancy-agreement'],
  [/^tenancy\.(energyPerformanceServed|energyPerformanceNotServedReason)$/, 'epc-served'],
  [/^tenancy\.energyPerformanceService(\.[A-Za-z]+)?$/, 'epc-method'],
  [/^tenancy\.(gasSafetyReportServed|gasSafetyReportNotServedReason)$/, 'gas-safety-served'],
  [/^tenancy\.gasSafetyReportService(\.[A-Za-z]+)?$/, 'gas-safety-method'],
  [/^tenancy\.(electricalInstallationServed|electricalInstallationNotServedReason)$/, 'eicr-served'],
  [/^tenancy\.electricalInstallationService(\.[A-Za-z]+)?$/, 'eicr-method'],
  [/^tenancy\.writtenTermsServed$/, 'written-terms-served'],
  [/^tenancy\.writtenTermsService(\.[A-Za-z]+)?$/, 'written-terms-method'],
  [/^tenancy\.(writtenTermsAvailable|noWrittenTermsReason)$/, 'written-terms-available'],
  [/^tenancy\.writtenTermsDocuments(\[\d+\])?$/, 'upload-written-terms'],
  [/^tenancy\.(rentSmartWalesLicensed|landlordRegistrationNumber)$/, 'rent-smart-wales'],
  [/^tenancy\.(licensedAgentAppointed|licensedAgentName|licensedAgentRegistrationNumber)$/, 'licensed-agent'],
  [/^tenancy\.depositReceived$/, 'deposit-received'],
  [/^tenancy\.(depositProtected|depositSchemeNumber|depositNotProtectedReason)$/, 'deposit-protected'],
  [/^tenancy\.houseInMultipleOccupation$/, 'hmo'],
  [/^tenancy\.(hmoLicenceAvailable|noHmoLicenceReason)$/, 'hmo-licence-available'],
  [/^tenancy\.hmoLicenceDocuments(\[\d+\])?$/, 'upload-hmo-licence'],
  [/^grounds$/, 'rent-arrears-claim'],
  [/^grounds\.rentArrearsGrounds$/, 'rent-arrears-grounds'],
  [/^grounds\.otherGrounds$/, 'other-grounds'],
  [/^grounds\.otherGroundsDetails$/, 'other-grounds'],
  [/^grounds\.hasExcludedGrounds$/, 'excluded-grounds-claim'],
  [/^grounds\.(excludedGrounds|excludedOtherGroundDetails)$/, 'excluded-grounds'],
  [/^grounds\.excludedReason$/, 'excluded-reason'],
  [
    /^grounds\.(groundReasons|walesGroundReasons|regulatedGroundReasons|otherTenancyGroundReasons)(\.[A-Z0-9_]+|\.reason)?$/,
    'ground-reason',
  ],
  [/^grounds\.(walesDiscretionaryGrounds|walesMandatoryGrounds|walesEstateManagementGrounds)$/, 'wales-grounds'],
  [/^grounds\.otherTenancyGrounds$/, 'other-tenancy-grounds'],
  [/^grounds\.regulatedGrounds$/, 'regulated-grounds'],
  [/^grounds\.hasRentArrearsGrounds$/, 'rent-arrears-claim'],
  [/^rentArrears\.currentArrears$/, 'current-arrears'],
  [/^rentArrears\.rentAmount$/, 'rent-amount'],
  [/^rentArrears\.arrearsAtNoticeDate$/, 'arrears-at-notice'],
  [/^rentArrears\.rentStatementDocuments(\[\d+\])?$/, 'upload-rent-statement'],
  [/^rentArrears\.rentHistoryTable\[\d+\]\.(datePaid|amountPaid)$/, 'rent-statement-payment'],
  [/^rentArrears\.rentHistoryTable(\[\d+\](\.[A-Za-z]+)?)?$/, 'rent-statement'],
  [/^rentArrears\.rentFrequency$/, 'rent-frequency'],
  [/^rentArrears\.rentPaymentPattern$/, 'rent-payment-pattern'],
  [/^rentArrears\.rentDueDay$/, 'rent-due-day'],
  [/^rentArrears\.rentDueWeekday$/, 'rent-due-weekday'],
  [/^rentArrears\.rentIntervalCount$/, 'rent-interval'],
  [/^rentArrears\.rentIntervalUnit$/, 'rent-interval'],
  [/^rentArrears\.recoverySteps$/, 'recovery-steps'],
  [/^notice\.(noticeServed|noNoticeReason)$/, 'notice-served'],
  [/^notice\.(noticeType|noticeTypeOther)$/, 'notice-type'],
  [/^notice\.walesNoticeType$/, 'wales-notice-type'],
  [/^notice\.noticeUnavailableReason$/, 'notice-available'],
  [/^notice\.noticeDocuments(\[\d+\])?$/, 'upload-notice'],
  [
    /^notice\.(noticeMethods|postedDate|deliveredDate|handedToName|handedDate|emailedTo|emailedDate|otherElectronicDetails|otherElectronicDate|otherMethodDetails|otherMethodDate)$/,
    'notice-method',
  ],
  [/^circumstances\.defendantCircumstances$/, 'defendant-circumstances'],
  [/^circumstances\.claimantCircumstances$/, 'claimant-circumstances'],
  [/^helpWithFees\.needHwf$/, 'do-you-need-help-paying-the-fee'],
  [/^helpWithFees\.(appliedForHwf|hwfReference)$/, 'have-you-already-applied-for-help-with-fees'],
  [/^otherInformation\.languageUsed$/, 'language-used'],
  [/^otherInformation\.otherReasonsDetail$/, 'other-reasons'],
  [/^otherInformation\.otherDocuments(\[\d+\])?$/, 'upload-other-documents'],
  [/^submission\./, 'check-your-answers'],
];

/** The pages that ask a property in Wales the tenancy answers the England pages ask. */
const WALES_STEPS: Record<string, string> = {
  'tenancy-agreement': 'occupation-contract-agreement',
  'upload-tenancy-agreement': 'upload-occupation-contract',
  'rent-arrears-claim': 'wales-grounds',
  'other-grounds': 'wales-grounds',
};

/** The page that asks an "Other" tenancy or occupation contract the grounds the assured tenancy pages ask. */
const OTHER_TENANCY_STEPS: Record<string, string> = {
  'rent-arrears-claim': 'other-tenancy-grounds',
  'other-grounds': 'other-tenancy-grounds',
};

/** The page that asks a regulated tenancy the grounds the assured tenancy pages ask. */
const REGULATED_STEPS: Record<string, string> = {
  'rent-arrears-claim': 'regulated-grounds',
  'other-grounds': 'regulated-grounds',
};

/** Refusals that mean the claimant cannot use the service, by where they are told so. */
const INELIGIBLE_REDIRECTS: Record<string, string> = {
  PROPERTY_NOT_IN_ENGLAND_OR_WALES: PROPERTY_INELIGIBLE_URL,
  CLAIMANT_TYPE_NOT_ELIGIBLE: `${MAKE_A_CLAIM_START_ROUTE}/not-private-landlord`,
  CLAIM_AGAINST_TRESPASSERS_NOT_ELIGIBLE: `${MAKE_A_CLAIM_START_ROUTE}/trespass-ineligible`,
  WHO_IS_CLAIMING_NOT_ELIGIBLE: `${MAKE_A_CLAIM_START_ROUTE}/who-is-claiming`,
};

const SUBMIT_ERROR_KEYS: Record<string, string> = {
  REQUIRED: 'required',
  TOO_LONG: 'tooLong',
  INVALID_FORMAT: 'invalidFormat',
};

const ANSWER_REFUSAL = /^(REQUIRED|TOO_LONG|INVALID_FORMAT):([A-Za-z]+(?:\[\d+\])?(?:\.[A-Za-z0-9_]+(?:\[\d+\])?)*)$/;

export const DRAFT_CHANGED = 'DRAFT_CHANGED';

const RENT_ARREARS_GROUND_NOT_ALLOWED = 'RENT_ARREARS_GROUND_NOT_ALLOWED';
const MUST_APPLY_FOR_HELP_WITH_FEES = 'MUST_APPLY_FOR_HELP_WITH_FEES';

const MESSAGE_REFUSALS = [
  'DRAFT_NOT_FOUND',
  DRAFT_CHANGED,
  'PAYMENT_SERVICE_UNAVAILABLE',
  RENT_ARREARS_GROUND_NOT_ALLOWED,
  MUST_APPLY_FOR_HELP_WITH_FEES,
];

const SUBMIT_FAILED = 'failed';

type SubmitRefusalOutcome = { redirect: string } | { blocked: WalesBlock } | { codes: string[] };

const BLOCKED = /^BLOCKED:(.+)$/;

/**
 * What to do when the submit fails: send the claimant to an ineligible page or the page saying a Wales claim cannot
 * continue, or show them the problems to put
 * right, carried as the codes pcs-api gave (or a general failure) for the check your answers page to explain.
 */
export function submitRefusalOutcome(error: unknown): SubmitRefusalOutcome {
  const reasons = error instanceof CallbackRejectedError ? error.reasons : [];
  const ineligible = reasons.find(reason => INELIGIBLE_REDIRECTS[reason]);
  if (ineligible) {
    return { redirect: INELIGIBLE_REDIRECTS[ineligible] };
  }
  // A claim for a property in Wales that cannot go ahead, which the pages should have stopped already
  const blocked = reasons
    .map(reason => BLOCKED.exec(reason)?.[1])
    .find((code): code is WalesBlock => WALES_BLOCKS.includes(code as WalesBlock));
  if (blocked) {
    return { blocked };
  }
  const known = reasons.filter(reason => ANSWER_REFUSAL.test(reason) || MESSAGE_REFUSALS.includes(reason));
  return { codes: known.length > 0 ? known : [SUBMIT_FAILED] };
}

interface ErrorSummaryItem {
  text: string;
  href?: string;
}

/** The pages that ask this claim's tenancy the answers the assured tenancy pages ask, where they differ. */
function stepsInPlaceOf(req: Request): Record<string, string> {
  if (isOtherTenancy(req)) {
    return { ...(isWalesClaim(req) ? WALES_STEPS : {}), ...OTHER_TENANCY_STEPS };
  }
  if (isWalesClaim(req)) {
    return WALES_STEPS;
  }
  return isRegulatedTenancy(req) ? REGULATED_STEPS : {};
}

function stepForPath(
  path: string,
  caseId: string,
  inPlaceOf: Record<string, string>
): { step: string; href: string } | undefined {
  const englandStep = STEP_FOR_PATH.find(([pattern]) => pattern.test(path))?.[1];
  if (!englandStep) {
    return undefined;
  }
  // Whether rent is owed is asked on its own page on a regulated tenancy, after Ground 1.
  const step = /^grounds\.hasRentArrearsGrounds$/.test(path) ? englandStep : inPlaceOf[englandStep] || englandStep;
  if (step === 'check-your-answers') {
    return { step, href: path.endsWith('Agreed') ? '#statementOfTruth' : `#${path.split('.').pop()}` };
  }
  return { step, href: answerUrl(step, caseId, queryForPath(path)) };
}

/** A page the check your answers page links to, which returns to check your answers once answered. */
function answerUrl(step: string, caseId: string, query = ''): string {
  return withReturnTo(`${getStepUrl(step, flowConfig, caseId)}${query}`, 'check-your-answers');
}

/** Which defendant or additional claimant, rent statement row or ground a refused path is about, as the page that asks it expects. */
function queryForPath(path: string): string {
  const defendant = Number(/^(?:defendants|additionalClaimants)\[(\d+)\]/.exec(path)?.[1] ?? 0);
  const row = /^rentArrears\.rentHistoryTable\[(\d+)\]\.(datePaid|amountPaid)$/.exec(path)?.[1];
  const ground =
    /^grounds\.(?:groundReasons|walesGroundReasons|regulatedGroundReasons|otherTenancyGroundReasons)\.([A-Z0-9_]+)$/.exec(
      path
    )?.[1];
  if (ground) {
    return `?ground=${ground}`;
  }
  if (row !== undefined) {
    return `?row=${row}`;
  }
  return defendant > 0 ? `?index=${defendant}` : '';
}

/** The error summary for the problems the check your answers page was sent back with, one line each. */
export function submitErrorItems(req: Request, codes: string[]): ErrorSummaryItem[] {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const caseId = req.res?.locals.validatedCase?.id ?? '';
  const items = codes.map((code): ErrorSummaryItem => {
    const answer = ANSWER_REFUSAL.exec(code);
    if (answer) {
      const target = stepForPath(answer[2], caseId, stepsInPlaceOf(req));
      if (target) {
        const page = t(`makeAClaim:submitErrors.pages.${target.step}`);
        return {
          text: t(`makeAClaim:submitErrors.${SUBMIT_ERROR_KEYS[answer[1]]}`, { page }),
          href: target.href,
        };
      }
      return { text: t('makeAClaim:submitErrors.checkAnswers'), href: taskListPath(caseId) };
    }
    if (code === 'DRAFT_NOT_FOUND') {
      return { text: t('makeAClaim:submitErrors.draftNotFound'), href: MAKE_A_CLAIM_START_ROUTE };
    }
    if (code === DRAFT_CHANGED) {
      return { text: t('makeAClaim:submitErrors.draftChanged') };
    }
    if (code === RENT_ARREARS_GROUND_NOT_ALLOWED) {
      return {
        text: t('makeAClaim:submitErrors.rentArrearsGroundNotAllowed'),
        href: answerUrl('rent-arrears-grounds', caseId),
      };
    }
    if (code === MUST_APPLY_FOR_HELP_WITH_FEES) {
      return {
        text: t('makeAClaim:submitErrors.mustApplyForHelpWithFees'),
        href: answerUrl('have-you-already-applied-for-help-with-fees', caseId),
      };
    }
    if (code === 'PAYMENT_SERVICE_UNAVAILABLE') {
      return { text: t('makeAClaim:submitErrors.paymentServiceUnavailable') };
    }
    return { text: t('makeAClaim:submitErrors.failed') };
  });
  return items.filter((item, index) => items.findIndex(other => other.text === item.text) === index);
}

/** The codes a check your answers URL carries, ignoring anything that is not one the page explains. */
export function submitErrorCodes(query: unknown): string[] {
  const raw = Array.isArray(query) ? query.join(',') : typeof query === 'string' ? query : '';
  return raw
    .split(',')
    .filter(code => code === SUBMIT_FAILED || ANSWER_REFUSAL.test(code) || MESSAGE_REFUSALS.includes(code))
    .slice(0, 20);
}

/**
 * Whether pcs-api refused a draft save or submit with DRAFT_CHANGED, meaning the draft version sent is no longer
 * the stored one. A repeat of a save that already went through never gets here: saveClaimDraft takes that as done.
 */
export function isDraftChanged(error: unknown): boolean {
  return error instanceof CallbackRejectedError && error.reasons.includes(DRAFT_CHANGED);
}

/**
 * Where a save refused because another tab changed the claim goes: the check your answers page of the section the
 * refused page is in, reloaded with the claim as it is now and explaining it was changed elsewhere. A page in no
 * section with one of its own, such as those before submitting, goes to the final check your answers page.
 */
export function draftChangedUrl(caseId: string, stepName?: string): string {
  const section = stepName ? flowConfig.sections?.find(candidate => candidate.steps.includes(stepName)) : undefined;
  const sectionCya = section ? SECTION_CYAS[section.id as keyof typeof SECTION_CYAS] : undefined;
  return `${getStepUrl(sectionCya ?? 'check-your-answers', flowConfig, caseId)}?submitError=${DRAFT_CHANGED}`;
}

/** The error summary a section's check your answers page shows when a save from it, or from its pages, was refused. */
export function sectionDraftChangedItems(req: Request): ErrorSummaryItem[] {
  if (!submitErrorCodes(req.query?.submitError).includes(DRAFT_CHANGED)) {
    return [];
  }
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  return [{ text: t('makeAClaim:submitErrors.sectionDraftChanged') }];
}
