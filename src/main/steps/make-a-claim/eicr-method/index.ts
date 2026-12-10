import { howServedQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'eicr-method',
  stepDir: __dirname,
  fields: [howServedQuestion('methods')],
});
