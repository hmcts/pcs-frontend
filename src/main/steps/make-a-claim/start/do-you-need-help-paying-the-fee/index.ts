import { helpWithFeesNeededField } from '../../../utils/helpWithFeesFields';
import { createStartStep } from '../startStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** Asked before the claim exists, as the general application asks it. Needing help goes on to whether the claimant has applied. */
export const step: StepDefinition = createStartStep({
  stepName: 'do-you-need-help-paying-the-fee',
  stepDir: __dirname,
  fields: [helpWithFeesNeededField()],
  invalidates: ['have-you-already-applied-for-help-with-fees'],
});
