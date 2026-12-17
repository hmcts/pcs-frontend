import { parseDraftVersion } from '../../utils/buildDraftDefendantResponse';
import { readClaim } from '../claimDraft';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import {
  CONFIRM_DELETE_FIELD,
  carriedActionOf,
  carriedVersionOf,
  pendingAnswerOf,
  staleDraftRedirect,
  stepUrlKeepingReturn,
  warnedStepOf,
  wouldClearStatement,
} from '../rentStatementWarning';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Warns that a change of answer will delete the rent statement the claimant created. Nothing is saved here: the
 * button posts the pending answer back to the page it was given on, which saves it and carries on as it would have,
 * and Go back returns to that page with the saved answer unchanged.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'delete-rent-statement',
  stepDir: __dirname,
  fields: [],
  ownBackUrl: true,
  redirectWhen: req => {
    const from = warnedStepOf(req);
    if (!from) {
      return getStepUrl('task-list', flowConfig, req.res?.locals.validatedCase?.id);
    }
    // Bounce back when confirming would delete nothing, and refuse a warning for a claim saved since.
    return wouldClearStatement(req, from) ? staleDraftRedirect(req, from) : stepUrlKeepingReturn(req, from);
  },
  extendGetContent: req => {
    const from = warnedStepOf(req);
    if (!from) {
      return {};
    }
    const t = getTranslationFunction(req);
    const { field, value } = pendingAnswerOf(from);
    const back = stepUrlKeepingReturn(req, from);
    return {
      formAction: back,
      hiddenFields: [
        { name: field, value },
        { name: CONFIRM_DELETE_FIELD, value: 'yes' },
      ],
      draftVersion: carriedVersionOf(req) ?? parseDraftVersion(readClaim(req).draftVersion),
      continueAction: carriedActionOf(req),
      saveAndContinue: t(carriedActionOf(req) === 'saveForLater' ? 'deleteAndSaveForLater' : 'deleteAndContinue'),
      warningButton: true,
      saveForLater: undefined,
      cancel: t('goBack'),
      dashboardUrl: back,
      backUrl: back,
    };
  },
  resolveRedirectAfterPost: async req => {
    const from = warnedStepOf(req);
    return from
      ? stepUrlKeepingReturn(req, from)
      : getStepUrl('task-list', flowConfig, req.res?.locals.validatedCase?.id);
  },
});
