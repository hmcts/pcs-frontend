import { validateMobileNumber } from '../respond-to-claim/contact-preferences-text-message';

import { textField, yesNoQuestion } from './fieldBuilders';
import { FIELD_LIMITS } from './fieldLimits';

import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';

/** Contact by text message, as the respond to claim journey asks it: a UK mobile number is needed for Yes. */
export function textMessageQuestion(): FormFieldConfig {
  return yesNoQuestion('contactByText', {
    isPageHeading: false,
    legendClasses: 'govuk-!-font-weight-bold govuk-!-font-size-24',
    translationKey: { label: 'question' },
    subFields: {
      yes: {
        textMessageNumber: textField('textMessageNumber', {
          maxLength: FIELD_LIMITS.textMessageNumber,
          errorMessage: 'errors.textMessageNumber',
          classes: 'govuk-input--width-20',
          attributes: { autocomplete: 'tel', type: 'tel' },
          validator: (value: unknown): boolean | string =>
            validateMobileNumber(value) === true || 'errors.textMessageNumberInvalid',
        }),
      },
    },
  });
}
