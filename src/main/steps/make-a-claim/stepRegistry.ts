import { step as eligible } from './eligible';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** The pages of a claim once it exists. */
export const stepRegistry: Record<string, StepDefinition> = {
  eligible,
};
