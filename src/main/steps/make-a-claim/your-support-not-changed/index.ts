import { flowConfig } from '../flow.config';
import { createInterstitialStep } from '../interstitialStep';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Shown when the claimant cancels on Your Support. Nothing was saved; Continue goes to the claim's task list. The
 * same page, with the same content, as the one a defendant sees when Your Support changed nothing.
 */
export const step: StepDefinition = createInterstitialStep('your-support-not-changed', __dirname, {
  ownBackUrl: true,
  extendGetContent: req => {
    const caseReference = req.res?.locals.validatedCase?.id;
    return {
      hideCancel: true,
      backUrl: getStepUrl('your-support', flowConfig, caseReference),
    };
  },
  resolveRedirectAfterPost: async req => getStepUrl('task-list', flowConfig, req.res?.locals.validatedCase?.id),
});
