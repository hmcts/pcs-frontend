import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { EXCLUDED_GROUNDS } from '@services/citizenPossessionClaim.interface';

/** The grounds page of an "Other" tenancy: the excluded tenancy's short list, "Other" being a ground. */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'other-tenancy-grounds',
  stepDir: __dirname,
  fields: [
    {
      name: 'otherTenancyGrounds',
      type: 'checkbox',
      required: true,
      isPageHeading: true,
      legendClasses: 'govuk-fieldset__legend--l',
      translationKey: { label: 'question', hint: 'hint' },
      options: EXCLUDED_GROUNDS.map(ground => ({ value: ground, translationKey: `options.${ground}` })),
    },
  ],
});
