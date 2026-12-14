import { longTextField, textField, yesNoQuestion } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Asked when the claimant received a deposit. The design asks it inside the deposit page; it is a page of its own
 * here because the form builder cannot check a question revealed inside another revealed question.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'deposit-protected',
  stepDir: __dirname,
  fields: [
    yesNoQuestion('depositProtected', {
      subFields: {
        yes: {
          depositSchemeNumber: textField('depositSchemeNumber', {
            maxLength: FIELD_LIMITS.registrationNumber,
            errorMessage: 'errors.depositSchemeNumber',
          }),
        },
        no: {
          depositNotProtectedReason: longTextField('depositNotProtectedReason', {
            required: true,
            maxLength: FIELD_LIMITS.depositNotProtectedReason,
            errorMessage: 'errors.depositNotProtectedReason',
          }),
        },
      },
    }),
  ],
});
