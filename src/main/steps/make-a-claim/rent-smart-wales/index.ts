import { textField, yesNoQuestion } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';
import { prefixValidator } from '../formValues';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-smart-wales',
  stepDir: __dirname,
  fields: [
    yesNoQuestion('rentSmartWalesLicensed', {
      subFields: {
        yes: {
          landlordRegistrationNumber: textField('landlordRegistrationNumber', {
            maxLength: FIELD_LIMITS.rentSmartWalesNumber,
            errorMessage: 'errors.landlordRegistrationNumber',
            validator: prefixValidator('RN', 'errors.landlordRegistrationNumberFormat'),
          }),
        },
      },
    }),
  ],
});
