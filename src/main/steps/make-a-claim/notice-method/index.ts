import { howServedQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'notice-method',
  stepDir: __dirname,
  fields: [howServedQuestion('noticeMethods')],
});
