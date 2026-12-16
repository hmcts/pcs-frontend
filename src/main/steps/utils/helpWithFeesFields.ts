import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';

/** The longest Help with Fees reference pcs-api keeps. */
export const HWF_REFERENCE_MAX_LENGTH = 60;

/** A Help with Fees reference as the Help with Fees service issues it, for example HWF-A1B-23C, the hyphens optional. */
const HWF_REFERENCE_FORMAT = /^HWF-?[A-Z0-9]{3}-?[A-Z0-9]{3}$/i;

/** Whether a reference is in the Help with Fees format, ignoring spaces and case. */
export function isHwfReferenceFormat(reference: string): boolean {
  return HWF_REFERENCE_FORMAT.test(reference.replace(/\s+/g, ''));
}

/** A reference in the Help with Fees format as it is issued, HWF-A1B-23C; any other answer just trimmed. */
export function normaliseHwfReference(reference: string): string {
  if (!isHwfReferenceFormat(reference)) {
    return reference.trim();
  }
  const compact = reference.replace(/[\s-]+/g, '').toUpperCase();
  return `${compact.slice(0, 3)}-${compact.slice(3, 6)}-${compact.slice(6)}`;
}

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

interface AlreadyAppliedOptions {
  /** Refuses a reference not in the Help with Fees format with the step's `errors.hwfReferenceFormat`. */
  checksReferenceFormat?: boolean;
}

/** "Have you already applied for help with fees?", Yes revealing the Help with Fees reference. */
export function alreadyAppliedForHwfField(
  extra: Partial<FormFieldConfig> = {},
  { checksReferenceFormat = false }: AlreadyAppliedOptions = {}
): FormFieldConfig {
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
            ...(checksReferenceFormat
              ? {
                  validator: (value: unknown) => isHwfReferenceFormat(String(value)) || 'errors.hwfReferenceFormat',
                }
              : {}),
          },
        },
      },
      { value: 'no', translationKey: 'options.no' },
    ],
    ...extra,
  };
}
