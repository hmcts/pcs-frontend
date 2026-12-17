import { createIneligibleStep } from '../startStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createIneligibleStep('litigation-friend-ineligible', __dirname);
