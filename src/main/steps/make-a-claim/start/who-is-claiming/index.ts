import { radioQuestion } from '../../fieldBuilders';
import { createStartStep } from '../startStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createStartStep({
  stepName: 'who-is-claiming',
  stepDir: __dirname,
  fields: [radioQuestion('whoIsClaiming', ['MYSELF', 'SOLICITOR', 'LITIGATION_FRIEND', 'AGENT'])],
});
