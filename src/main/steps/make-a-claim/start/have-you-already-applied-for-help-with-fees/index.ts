import { alreadyAppliedForHwfField } from '../../../utils/helpWithFeesFields';
import { createStartStep } from '../startStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** Whether the claimant has applied for Help with Fees, revealing the reference, which must be in the HWF format. */
export const step: StepDefinition = createStartStep({
  stepName: 'have-you-already-applied-for-help-with-fees',
  stepDir: __dirname,
  fields: [
    alreadyAppliedForHwfField(
      { isPageHeading: true, legendClasses: 'govuk-fieldset__legend--l' },
      { checksReferenceFormat: true }
    ),
  ],
});
