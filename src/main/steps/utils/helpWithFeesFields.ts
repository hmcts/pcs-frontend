import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';

/** The longest Help with Fees reference pcs-api keeps. */
export const HWF_REFERENCE_MAX_LENGTH = 60;

/** "Do you need help paying the fee?", asked for an application's fee and for the claim fee. */
export function helpWithFeesNeededField(extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return {
    name: 'helpWithFeesNeeded',
    type: 'radio',
    required: true,
    translationKey: { label: 'question' },
    legendClasses: 'govuk-fieldset__legend--m',
    errorMessage: 'errors.needHelpPayingFee',
    options: [
      { value: 'yes', translationKey: 'options.yes' },
      { value: 'no', translationKey: 'options.no' },
    ],
    ...extra,
  };
}

/** "Have you already applied for help with fees?", Yes revealing the Help with Fees reference. */
export function alreadyAppliedForHwfField(extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return {
    name: 'alreadyAppliedForHwf',
    type: 'radio',
    required: true,
    translationKey: { label: 'question' },
    legendClasses: 'govuk-fieldset__legend--m',
    errorMessage: 'errors.haveYouAlreadyApplied',
    options: [
      {
        value: 'yes',
        translationKey: 'options.yes',
        subFields: {
          hwfReference: {
            name: 'hwfReference',
            type: 'text',
            required: true,
            maxLength: HWF_REFERENCE_MAX_LENGTH,
            labelClasses: 'govuk-!-font-weight-bold',
            translationKey: {
              label: 'revealedHwfQuestion.label',
              hint: 'revealedHwfQuestion.hint',
            },
            errorMessage: 'errors.hwfReference',
          },
        },
      },
      { value: 'no', translationKey: 'options.no' },
    ],
    ...extra,
  };
}
