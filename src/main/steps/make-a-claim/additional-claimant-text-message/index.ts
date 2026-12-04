import { createAdditionalClaimantStep } from '../additionalClaimantStep';
import { textMessageQuestion } from '../textMessageQuestion';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createAdditionalClaimantStep({
  stepName: 'additional-claimant-text-message',
  stepDir: __dirname,
  fields: [textMessageQuestion()],
  previous: () => 'additional-claimant-phone',
  next: () => 'multiple-claimants',
});
