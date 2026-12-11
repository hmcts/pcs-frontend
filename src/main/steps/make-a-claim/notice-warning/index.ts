import { createInterstitialStep } from '../interstitialStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createInterstitialStep('notice-warning', __dirname, {
  customTemplate: 'make-a-claim/templates/noticeWarning.njk',
});
