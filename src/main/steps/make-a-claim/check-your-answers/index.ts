import type { Request } from 'express';

import { CallbackRejectedError } from '../../../HttpError';
import { CLAIM_SUBMITTED_ROUTE, PAY_CLAIM_FEE_ROUTE, makeAClaimPath } from '../../../constants/makeAClaimRoutes';
import { answeredClaim, saveClaimDraft, submitClaim } from '../claimDraft';
import { claimMappings } from '../claimMapping';
import { textField } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep, isRendering, unansweredStepUrl } from '../formStep';
import { withReturnTo } from '../returnTo';
import { makeAClaimSectionConfirmation, unconfirmedCya } from '../sectionConfirmation';
import { makeAClaimSections } from '../sections.config';
import { stepRegistry } from '../stepRegistry';
import {
  draftChangedUrl,
  isDraftChanged,
  loadSubmitErrorTranslations,
  submitErrorCodes,
  submitErrorItems,
  submitRefusalOutcome,
} from '../submitErrors';
import { submittedClaimRedirect } from '../submittedClaim';
import { allCards } from '../summary';
import { cannotContinueUrl, firstBlockUrl } from '../walesBlocks';

import { Logger } from '@modules/logger';
import { getTranslationFunction } from '@modules/steps';
import { getStepUrl, isStepVisible } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { persistPaymentSessionState } from '@services/paymentSessionService';
import { getAllSectionStatuses, getFirstVisibleStep, safeIsAnswered } from '@services/sectionStatus';

const CHECK_AND_SUBMIT = 'checkAndSubmit';
const HELP_WITH_FEES_STEPS = ['do-you-need-help-paying-the-fee', 'have-you-already-applied-for-help-with-fees'];

const logger = Logger.getLogger('makeAClaimCheckYourAnswers');

/**
 * Where to send a claimant who opens check your answers before it is available: the first question not yet
 * answered in the first section that is not done, else the first of its summaries not yet confirmed, which then
 * returns here, or else that section's first page. Once it is available, a Help with Fees answer the claim does not
 * have yet, then a final question of its own task not yet answered, such as the language used, is asked first. A page
 * sent back with submit errors, such as a claim changed in another tab, is still shown, so the claimant is told what
 * happened. A claim for a property in Wales that cannot go ahead goes to the page that says why.
 */
async function firstUnfinishedQuestion(req: Request): Promise<string | undefined> {
  if (req.method !== 'GET' || submitErrorCodes(req.query?.submitError).length > 0) {
    return undefined;
  }
  // A claim for a property in Wales that cannot go ahead is not offered for submit
  const blocked = firstBlockUrl(req);
  if (blocked) {
    return blocked;
  }
  const statuses = await getAllSectionStatuses(flowConfig, stepRegistry, req, makeAClaimSectionConfirmation);
  const unansweredIn = (stepNames: readonly string[]) =>
    stepNames.find(stepName => {
      const step = stepRegistry[stepName];
      return step?.isAnswered !== undefined && isStepVisible(flowConfig, stepName, req) && !safeIsAnswered(step, req);
    });
  if (statuses.get(CHECK_AND_SUBMIT) !== 'NOT_AVAILABLE_YET') {
    const helpWithFeesQuestion = unansweredIn(HELP_WITH_FEES_STEPS);
    if (helpWithFeesQuestion) {
      return withReturnTo(unansweredStepUrl(req, helpWithFeesQuestion), 'check-your-answers');
    }
    const finalQuestion = unansweredIn(
      makeAClaimSections
        .find(candidate => candidate.id === CHECK_AND_SUBMIT)
        ?.steps.filter(stepName => stepName !== 'check-your-answers') ?? []
    );
    return finalQuestion ? unansweredStepUrl(req, finalQuestion) : undefined;
  }
  const caseReference = caseReferenceOf(req);
  const section = makeAClaimSections.find(
    candidate =>
      candidate.id !== CHECK_AND_SUBMIT && !['DONE', 'NOT_APPLICABLE'].includes(statuses.get(candidate.id) ?? '')
  );
  if (!section) {
    return taskListPath(caseReference);
  }
  const unanswered = unansweredIn(section.steps);
  if (unanswered) {
    return unansweredStepUrl(req, unanswered);
  }
  const cya = unconfirmedCya(section, req);
  if (cya) {
    return withReturnTo(getStepUrl(cya, flowConfig, caseReference), 'check-your-answers');
  }
  const target = getFirstVisibleStep(section, flowConfig, req);
  return target ? getStepUrl(target, flowConfig, caseReference) : taskListPath(caseReference);
}

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'check-your-answers',
  stepDir: __dirname,
  customTemplate: 'make-a-claim/templates/summary.njk',
  redirectWhen: firstUnfinishedQuestion,
  fields: [
    {
      name: 'statementOfTruth',
      type: 'checkbox',
      required: true,
      legendClasses: 'govuk-fieldset__legend--m',
      translationKey: { label: 'statementOfTruth.legend', hint: 'statementOfTruth.hint' },
      validator: (value: unknown): boolean | string =>
        Array.isArray(value) && value.includes('contempt') && value.includes('belief')
          ? true
          : 'errors.statementOfTruth',
      options: [
        { value: 'contempt', translationKey: 'statementOfTruth.contempt' },
        { value: 'belief', translationKey: 'statementOfTruth.belief' },
      ],
    },
    textField('statementOfTruthFullName', {
      maxLength: FIELD_LIMITS.statementOfTruthFullName,
      attributes: { autocomplete: 'name' },
    }),
    textField('statementOfTruthPosition', { required: false, maxLength: FIELD_LIMITS.statementOfTruthPosition }),
  ],
  extendGetContent: async (req, formContent) => {
    const t = getTranslationFunction(req);
    const codes = submitErrorCodes(req.query?.submitError);
    await loadSubmitErrorTranslations(req, codes);
    const submitErrors = submitErrorItems(req, codes);
    return {
      ...(isRendering(formContent) ? { cards: await allCards(req) } : {}),
      saveAndContinue: t('submitButton'),
      ...(submitErrors.length > 0 && !formContent.errorSummary
        ? { errorSummary: { titleText: t('makeAClaim:summary.problem'), errorList: submitErrors } }
        : {}),
    };
  },
  beforeRedirect: async req => {
    const claim = answeredClaim(req, draft =>
      claimMappings['check-your-answers'].fromForm?.(draft, req.body ?? {}, req)
    );
    const caseId = req.res?.locals.validatedCase?.id as string;
    if (req.body?.action === 'saveForLater') {
      try {
        return await saveClaimDraft(req, claim);
      } catch (error) {
        if (!isDraftChanged(error)) {
          throw error;
        }
        return req.res?.redirect(303, draftChangedUrl(caseId));
      }
    }
    try {
      const { paymentRequired, fee } = await submitClaim(req, claim);
      if (!paymentRequired) {
        return req.res?.redirect(303, makeAClaimPath(CLAIM_SUBMITTED_ROUTE, caseId));
      }
      // Kept so the pay page cannot take a claim pcs-api asked to be paid for as having nothing to pay.
      req.session.claimFeesRequired = { ...req.session.claimFeesRequired, [caseId]: true };
      if (fee) {
        await persistPaymentSessionState(req, {
          caseReference: caseId,
          serviceRequestReference: fee.serviceRequestReference,
          feeAmountInPence: fee.feeAmount,
        });
      } else {
        logger.warn(`pcs-api asked for the claim fee of case ${caseId} without saying what it is`);
      }
      return req.res?.redirect(303, makeAClaimPath(PAY_CLAIM_FEE_ROUTE, caseId));
    } catch (error) {
      logger.error(`Failed to submit private landlord claim for case ${caseId}`, {
        error: error instanceof Error ? error.message : String(error),
        reasons: error instanceof CallbackRejectedError ? error.reasons : undefined,
      });
      const submitted = await submittedClaimRedirect(req.session.user?.accessToken as string, caseId);
      if (submitted) {
        return req.res?.redirect(303, submitted);
      }
      const outcome = submitRefusalOutcome(error);
      return req.res?.redirect(
        303,
        'redirect' in outcome
          ? outcome.redirect
          : 'blocked' in outcome
            ? cannotContinueUrl(req, outcome.blocked)
            : `${req.originalUrl.split('?')[0]}?submitError=${encodeURIComponent(outcome.codes.join(','))}`
      );
    }
  },
});
