import { flowConfig } from '../flow.config';
import { createInterstitialStep } from '../interstitialStep';
import { stepUrlKeepingReturn } from '../rentStatementWarning';
import { returnToOf } from '../returnTo';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Shown when the claimant cancels on Your Support. Nothing was saved; Continue goes back to the summary the Change
 * link came from, or to the claim's task list. The same page, with the same content, as the one a defendant sees
 * when Your Support changed nothing.
 */
export const step: StepDefinition = createInterstitialStep('your-support-not-changed', __dirname, {
  ownBackUrl: true,
  extendGetContent: req => ({
    hideCancel: true,
    backUrl: stepUrlKeepingReturn(req, 'your-support'),
  }),
  resolveRedirectAfterPost: async req =>
    getStepUrl(returnToOf(req) ?? 'task-list', flowConfig, req.res?.locals.validatedCase?.id),
});
