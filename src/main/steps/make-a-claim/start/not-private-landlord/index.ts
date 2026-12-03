import { EXIT_URL, INFO_TEMPLATE, createStartStep } from '../startStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createStartStep({
  stepName: 'not-private-landlord',
  stepDir: __dirname,
  fields: [],
  customTemplate: INFO_TEMPLATE,
  extendGetContent: () => ({ exitUrl: EXIT_URL }),
});
