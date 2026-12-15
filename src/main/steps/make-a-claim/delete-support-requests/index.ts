import { readClaim } from '../claimDraft';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import { carriedVersionOf, staleDraftRedirect, stepUrlKeepingReturn } from '../rentStatementWarning';
import {
  CONFIRM_CLEAR_FIELD,
  NO_SUPPORT_CHOICE,
  YOUR_SUPPORT_STEP,
  hasSupportRequests,
} from '../supportRequestWarning';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Warns that saying no support is needed will delete the support requests already made. Nothing is saved here: the
 * button posts the choice back to Your Support, which clears the requests once the warning is accepted and carries on
 * as it would have, and Go back returns to Your Support with the requests unchanged.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'delete-support-requests',
  stepDir: __dirname,
  fields: [],
  ownBackUrl: true,
  redirectWhen: req =>
    // Bounce back when confirming would delete nothing, and refuse a warning for a claim saved since.
    hasSupportRequests(readClaim(req)) ? staleDraftRedirect(req) : stepUrlKeepingReturn(req, YOUR_SUPPORT_STEP),
  extendGetContent: req => {
    const t = getTranslationFunction(req);
    const back = stepUrlKeepingReturn(req, YOUR_SUPPORT_STEP);
    return {
      formAction: back,
      hiddenFields: [
        { name: 'choice', value: NO_SUPPORT_CHOICE },
        { name: CONFIRM_CLEAR_FIELD, value: 'yes' },
      ],
      draftVersion: carriedVersionOf(req) ?? readClaim(req).draftVersion,
      saveAndContinue: t('continueButton'),
      warningButton: true,
      saveForLater: undefined,
      cancel: t('goBack'),
      dashboardUrl: back,
      backUrl: back,
    };
  },
  resolveRedirectAfterPost: async req =>
    stepUrlKeepingReturn(req, YOUR_SUPPORT_STEP) ||
    getStepUrl('task-list', flowConfig, req.res?.locals.validatedCase?.id),
});
