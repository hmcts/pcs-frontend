import { textField } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** A Wales claim types the notice it served, for example Form RHW20, instead of choosing England's notice types. */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'wales-notice-type',
  stepDir: __dirname,
  fields: [
    textField('walesNoticeType', {
      maxLength: FIELD_LIMITS.walesNoticeType,
      errorMessage: 'errors.walesNoticeType',
      isPageHeading: true,
      labelClasses: 'govuk-label--l',
      translationKey: { label: 'question', hint: 'hint' },
    }),
  ],
});
