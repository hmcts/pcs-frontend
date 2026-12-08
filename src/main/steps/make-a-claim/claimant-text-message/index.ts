import { createMakeAClaimStep } from '../formStep';
import { textMessageQuestion } from '../textMessageQuestion';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'claimant-text-message',
  stepDir: __dirname,
  fields: [textMessageQuestion()],
});
