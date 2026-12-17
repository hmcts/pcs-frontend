import type { Request } from 'express';

import { CallbackRejectedError } from '../../HttpError';
import { MAKE_A_CLAIM_START_ROUTE, PROPERTY_INELIGIBLE_URL } from '../../constants/makeAClaimRoutes';

import { isOtherTenancy, isRegulatedTenancy, isWalesClaim } from './conditions';
import { MAKE_A_CLAIM_JOURNEY, flowConfig, taskListPath } from './flow.config';
import { type ReturnToStep, withReturnTo } from './returnTo';
import { SECTION_APPLIES, SECTION_CYAS } from './sections.config';
import { WALES_BLOCKS, type WalesBlock } from './walesBlocks';

import { getStepTranslations, getTranslationFunction, loadStepNamespaces } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import { type CitizenPossessionClaim, groundOfReasonField } from '@services/citizenPossessionClaim.interface';

/** pcs-api refusals that are an answer the claimant must change, by the page that asks it. */
const STEP_FOR_PATH: [pattern: RegExp, step: string][] = [
  [/^claimant(\.clientClaimantType)?$/, 'individual-or-organisation'],
  [/^claimant\.(firstName|lastName|name)$/, 'claimant-name'],
  [/^claimant\.organisationName$/, 'organisation-name'],
  [/^claimant\.address(\.[A-Za-z0-9]+)?$/, 'claimant-address'],
  [/^claimant\.emailAddress$/, 'claimant-email'],
  [/^claimant\.phoneNumber$/, 'claimant-phone'],
  [/^claimant\.textMessageNumber$/, 'claimant-text-message'],
  [/^(additionalClaimants|hasAdditionalClaimants)$/, 'multiple-claimants'],
  [/^additionalClaimants\[\d+\](\.claimantType)?$/, 'additional-claimant-type'],
  [/^additionalClaimants\[\d+\]\.(firstName|lastName|name)$/, 'additional-claimant-name'],
  [/^additionalClaimants\[\d+\]\.organisationName$/, 'additional-claimant-organisation-name'],
  [/^additionalClaimants\[\d+\]\.address(\.[A-Za-z0-9]+)?$/, 'additional-claimant-address'],
  [/^additionalClaimants\[\d+\]\.emailAddress$/, 'additional-claimant-email'],
  [/^additionalClaimants\[\d+\]\.(contactByPhone|phoneNumber)$/, 'additional-claimant-phone'],
  [/^additionalClaimants\[\d+\]\.(contactByText|textMessageNumber)$/, 'additional-claimant-text-message'],
  [/^defendants(\[\d+\](\.(nameKnown|firstName|lastName))?)?$/, 'defendant-name'],
  [
    /^defendants\[\d+\]\.(addressKnown|addressSameAsPossession|correspondenceAddress(\.[A-Za-z0-9]+)?)$/,
    'defendant-address',
  ],
  [/^tenancy_(PrivateLandlordTypeOfTenancyLicence|DetailsOfOtherTypeOfTenancyLicence)$/, 'tenancy-type'],
  [/^occupationLicenceDetailsWales\.(occupationLicenceTypeWales|otherLicenceTypeDetails)$/, 'occupation-contract-type'],
  [/^tenancy_ReasonsForNoTenancyLicenceDocuments$/, 'tenancy-agreement'],
  [/^tenancy_TenancyLicenceDate$/, 'tenancy-start-date'],
  [/^occupationLicenceDetailsWales\.licenceStartDate$/, 'occupation-contract-start-date'],
  [/^occupationLicenceDetailsWales\.reasonsForNoLicenceDocuments$/, 'occupation-contract-agreement'],
  [/^walesDocs_(HasEnergyPerformanceCertificate|NoEpcReason)$/, 'epc-available'],
  [/^walesDocs_EnergyPerformance(\[\d+\])?$/, 'upload-epc'],
  [/^walesDocs_(HasGasSafetyReport|NoGasReportReason)$/, 'gas-safety-available'],
  [/^walesDocs_GasSafetyReport(\[\d+\])?$/, 'upload-gas-safety'],
  [/^walesDocs_(HasElectricalInstallationConditionReport|NoEicrReason)$/, 'eicr-available'],
  [/^walesDocs_ElectricalInstallation(\[\d+\])?$/, 'upload-eicr'],
  [/^tenancy_TenancyLicenceDocuments(\[\d+\])?$/, 'upload-tenancy-agreement'],
  [/^occupationLicenceDetailsWales\.licenceDocuments(\[\d+\])?$/, 'upload-occupation-contract'],
  [/^welshCompliance\.(energyPerformanceServed|noEnergyPerformanceServedReason)$/, 'epc-served'],
  [/^welshCompliance\.energyPerformanceService(\.[A-Za-z]+)?$/, 'epc-method'],
  [/^welshCompliance\.(gasSafetyReportServed|noGasSafetyReportServedReason)$/, 'gas-safety-served'],
  [/^welshCompliance\.gasSafetyReportService(\.[A-Za-z]+)?$/, 'gas-safety-method'],
  [/^welshCompliance\.(electricalInstallationServed|noElectricalInstallationServedReason)$/, 'eicr-served'],
  [/^welshCompliance\.electricalInstallationService(\.[A-Za-z]+)?$/, 'eicr-method'],
  [/^welshCompliance\.writtenTermsServed$/, 'written-terms-served'],
  [/^welshCompliance\.writtenTermsService(\.[A-Za-z]+)?$/, 'written-terms-method'],
  [/^welshCompliance\.(writtenTermsAvailable|noWrittenTermsReason)$/, 'written-terms-available'],
  [/^welshCompliance\.writtenTermsDocuments(\[\d+\])?$/, 'upload-written-terms'],
  [/^welshCompliance\.(rentSmartWalesLicensed|landlordRegistrationNumber)$/, 'rent-smart-wales'],
  [/^welshCompliance\.(licensedAgentAppointed|licensedAgentName|licensedAgentRegistrationNumber)$/, 'licensed-agent'],
  [/^welshCompliance\.depositReceived$/, 'deposit-received'],
  [/^welshCompliance\.(depositProtected|depositSchemeNumber|depositNotProtectedReason)$/, 'deposit-protected'],
  [/^welshCompliance\.houseInMultipleOccupation$/, 'hmo'],
  [/^welshCompliance\.(hmoLicenceAvailable|noHmoLicenceReason)$/, 'hmo-licence-available'],
  [/^welshCompliance\.hmoLicenceDocuments(\[\d+\])?$/, 'upload-hmo-licence'],
  [/^grounds$/, 'rent-arrears-claim'],
  [/^claimDueToRentArrears$/, 'rent-arrears-claim'],
  [/^rentArrears_RentArrearsGrounds$/, 'rent-arrears-grounds'],
  [/^hasOtherAdditionalGrounds$/, 'other-grounds-claim'],
  [
    /^plGrounds_(Additional|NoArrears)(MandatoryGrounds|DiscretionaryGrounds|OtherGround|OtherGroundDescription)$/,
    'other-grounds',
  ],
  [/^plGrounds_Regulated(MandatoryGrounds|DiscretionaryGrounds|OtherGroundDescription)$/, 'regulated-grounds'],
  [/^plGrounds_RegulatedOwedRent$/, 'rent-arrears-claim'],
  [/^introGrounds_HasIntroductoryDemotedOtherGroundsForPossession$/, 'excluded-grounds-claim'],
  [/^introGrounds_(IntroductoryDemotedOrOtherGrounds|OtherGroundDescription)$/, 'excluded-grounds'],
  [/^noGrounds$/, 'excluded-reason'],
  [/^(possessionGroundsWales|secureGroundsWales)_[A-Za-z]+$/, 'wales-grounds'],
  [/^rentArrears_Total$/, 'current-arrears'],
  [/^rentDetails_CurrentRent$/, 'rent-amount'],
  [/^rentArrears_ArrearsAtNoticeDate$/, 'arrears-at-notice'],
  [/^rentArrears_StatementDocuments(\[\d+\])?$/, 'upload-rent-statement'],
  [/^rentStatement\.rentHistoryTable\[\d+\]\.(datePaid|amountPaid)$/, 'rent-statement-payment'],
  [/^rentStatement\.rentHistoryTable(\[\d+\](\.[A-Za-z]+)?)?$/, 'rent-statement'],
  [/^rentDetails_Frequency$/, 'rent-frequency'],
  [/^rentStatement\.rentPaymentPattern$/, 'rent-payment-pattern'],
  [/^rentStatement\.rentDueDay$/, 'rent-due-day'],
  [/^rentStatement\.rentDueWeekday$/, 'rent-due-weekday'],
  [/^rentStatement\.rentIntervalCount$/, 'rent-interval'],
  [/^rentStatement\.rentIntervalUnit$/, 'rent-interval'],
  [/^rentArrears_RecoveryAttemptDetails$/, 'recovery-steps'],
  [/^(noticeServed|noticeNotServedReason|walesNoticeServed|walesNoticeStatement)$/, 'notice-served'],
  [/^notice_(NoticeType|OtherNoticeTypeDetails)$/, 'notice-type'],
  [/^walesTypeOfNoticeServed$/, 'wales-notice-type'],
  [/^notice_(PrivateLandlordAbleToUploadDocument|UnableToUploadReason)$/, 'notice-available'],
  [/^notice_Documents(\[\d+\])?$/, 'upload-notice'],
  [
    /^notice_(ServiceMethods|PostedDate|DeliveredDate|PersonName|HandedOverDate|EmailAddress|EmailSentDate|OtherElectronicExplanation|OtherElectronicDate|OtherExplanation|OtherDate)$/,
    'notice-method',
  ],
  [/^defendantCircumstancesInfo$/, 'defendant-circumstances'],
  [/^claimantCircumstances(\.claimantCircumstancesDetails)?$/, 'claimant-circumstances'],
  [/^helpWithFees\.needHwf$/, 'do-you-need-help-paying-the-fee'],
  [/^helpWithFees\.(appliedForHwf|hwfReference)$/, 'have-you-already-applied-for-help-with-fees'],
  [/^languageUsed$/, 'language-used'],
  [/^additionalReasonsForPossession(\.(hasReasons|reasons))?$/, 'other-reasons'],
  [/^otherDocuments(\[\d+\])?$/, 'upload-other-documents'],
  [/^statementOfTruth\./, 'check-your-answers'],
];

/** The check your answers page's field for each part of the statement of truth pcs-api refuses. */
const STATEMENT_OF_TRUTH_FIELDS: Record<string, string> = {
  agreementClaimant: 'statementOfTruth',
  fullNameParty: 'statementOfTruthFullName',
  positionParty: 'statementOfTruthPosition',
};

/** The pages that ask a property in Wales the tenancy answers the England pages ask. */
const WALES_STEPS: Record<string, string> = {
  'tenancy-agreement': 'occupation-contract-agreement',
  'upload-tenancy-agreement': 'upload-occupation-contract',
  'rent-arrears-claim': 'wales-grounds',
  'other-grounds': 'wales-grounds',
};

/** The page that asks an "Other" tenancy or occupation contract the grounds the assured tenancy pages ask. */
const OTHER_TENANCY_STEPS: Record<string, string> = {
  'excluded-grounds': 'other-tenancy-grounds',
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
  NOT_IN_PAST: 'invalidFormat',
};

const ANSWER_REFUSAL =
  /^(REQUIRED|TOO_LONG|INVALID_FORMAT|NOT_IN_PAST):([A-Za-z][A-Za-z0-9_]*(?:\[\d+\])?(?:\.[A-Za-z0-9_]+(?:\[\d+\])?)*)$/;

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
  const englandStep = groundOfReasonField(path)
    ? 'ground-reason'
    : STEP_FOR_PATH.find(([pattern]) => pattern.test(path))?.[1];
  if (!englandStep) {
    return undefined;
  }
  // Whether rent is owed is asked on its own page on a regulated tenancy, after Ground 1.
  const step = /^plGrounds_RegulatedOwedRent$/.test(path) ? englandStep : inPlaceOf[englandStep] || englandStep;
  if (step === 'check-your-answers') {
    return { step, href: `#${STATEMENT_OF_TRUTH_FIELDS[path.split('.').pop() ?? ''] ?? 'statementOfTruth'}` };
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
  const row = /^rentStatement\.rentHistoryTable\[(\d+)\]\.(datePaid|amountPaid)$/.exec(path)?.[1];
  const ground = groundOfReasonField(path);
  if (ground) {
    return `?ground=${ground}`;
  }
  if (row !== undefined) {
    return `?row=${row}`;
  }
  return defendant > 0 ? `?index=${defendant}` : '';
}

/** The notice's served dates by the names the notice method page gives their messages. */
const NOTICE_DATE_FIELDS: Record<string, string> = {
  notice_PostedDate: 'postedDate',
  notice_DeliveredDate: 'deliveredDate',
  notice_HandedOverDate: 'handedDate',
  notice_EmailSentDate: 'emailedDate',
  notice_OtherElectronicDate: 'otherElectronicDate',
  notice_OtherDate: 'otherMethodDate',
};

/** Where the page that asks a date keeps its message for a date that is not in the past. */
function pastDateMessageKey(path: string): string | undefined {
  const served = NOTICE_DATE_FIELDS[path] ?? /^welshCompliance\.[A-Za-z]+Service\.([A-Za-z]+)$/.exec(path)?.[1];
  if (served) {
    return `dateErrors.${served}.futureDate`;
  }
  return /^(tenancy_TenancyLicenceDate|occupationLicenceDetailsWales\.licenceStartDate)$/.test(path)
    ? 'errors.date.futureDate'
    : undefined;
}

/** A date refused at submit as not in the past, in the words of the page that asks it. */
function pastDateMessage(req: Request, step: string, path: string): string | undefined {
  const key = pastDateMessageKey(path);
  const message = key
    ?.split('.')
    .reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      getStepTranslations(req, step, MAKE_A_CLAIM_JOURNEY)
    );
  return typeof message === 'string' ? message : undefined;
}

/** Loads the translations of the pages whose date messages the error summary uses. */
export async function loadSubmitErrorTranslations(req: Request, codes: string[]): Promise<void> {
  const caseId = req.res?.locals.validatedCase?.id ?? '';
  const steps = codes.flatMap(code => {
    const answer = ANSWER_REFUSAL.exec(code);
    const target = answer?.[1] === 'NOT_IN_PAST' ? stepForPath(answer[2], caseId, stepsInPlaceOf(req)) : undefined;
    return target ? [target.step] : [];
  });
  if (steps.length > 0) {
    await loadStepNamespaces(req, steps, MAKE_A_CLAIM_JOURNEY);
  }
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
        const pastDate = answer[1] === 'NOT_IN_PAST' ? pastDateMessage(req, target.step, answer[2]) : undefined;
        return {
          text: pastDate ?? t(`makeAClaim:submitErrors.${SUBMIT_ERROR_KEYS[answer[1]]}`, { page }),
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

/** Pages that remove an item from a summary, which are in no section themselves: they belong to that summary's. */
const REMOVE_PAGE_SUMMARIES: Record<string, string> = {
  'remove-claimant': SECTION_CYAS.aboutYou,
  'remove-defendant': SECTION_CYAS.defendants,
};

/**
 * Where a save refused because another tab changed the claim goes: the check your answers page of the section the
 * refused page is in, reloaded with the claim as it is now and explaining it was changed elsewhere. A page in no
 * section with one of its own, such as those before submitting, goes to the final check your answers page, as does
 * a page whose section no longer applies to the claim as it is now (`claim`), such as rent arrears once another tab
 * said none are claimed.
 */
export function draftChangedUrl(
  caseId: string,
  stepName?: string,
  claim?: CitizenPossessionClaim,
  returnTo?: ReturnToStep
): string {
  const section = stepName ? flowConfig.sections?.find(candidate => candidate.steps.includes(stepName)) : undefined;
  const sectionCya =
    (stepName ? REMOVE_PAGE_SUMMARIES[stepName] : undefined) ??
    (section &&
    (!claim ||
      (SECTION_APPLIES as Partial<Record<string, (claim: CitizenPossessionClaim) => boolean>>)[section.id]?.(claim) !==
        false)
      ? SECTION_CYAS[section.id as keyof typeof SECTION_CYAS]
      : undefined);
  const url = `${getStepUrl(sectionCya ?? 'check-your-answers', flowConfig, caseId)}?submitError=${DRAFT_CHANGED}`;
  // Reached from a Change link on a summary page, a section's page goes on to that page when continued.
  // A summary page inside the refused page's own section is where the section's check your answers leads anyway.
  const returnsInside = Boolean(section && returnTo && section.steps.includes(returnTo));
  return sectionCya && returnTo && !returnsInside ? withReturnTo(url, returnTo) : url;
}

/** The error summary a section's check your answers page shows when a save from it, or from its pages, was refused. */
export function sectionDraftChangedItems(req: Request): { text: string }[] {
  if (!submitErrorCodes(req.query?.submitError).includes(DRAFT_CHANGED)) {
    return [];
  }
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  return [{ text: t('makeAClaim:submitErrors.sectionDraftChanged') }];
}
