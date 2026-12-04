import { FIELD_LIMITS } from './fieldLimits';

import type { FormFieldConfig, FormFieldOption } from '@modules/steps/formBuilder/formFieldConfig.interface';

const PAGE_LEGEND = 'govuk-fieldset__legend--l';

/** A question asked as the page's heading, answered from `options` (keys under the step's `options.`). */
export function radioQuestion(
  name: string,
  values: readonly string[],
  extra: Partial<FormFieldConfig> & { subFields?: Record<string, Record<string, FormFieldConfig>> } = {}
): FormFieldConfig {
  const { subFields, ...rest } = extra;
  return {
    name,
    type: 'radio',
    required: true,
    isPageHeading: true,
    legendClasses: PAGE_LEGEND,
    translationKey: { label: 'question', hint: 'hint' },
    options: values.map((value): FormFieldOption => ({
      value,
      translationKey: `options.${value}`,
      ...(subFields?.[value] ? { subFields: subFields[value] } : {}),
    })),
    ...rest,
  };
}

export function yesNoQuestion(
  name: string,
  extra: Partial<FormFieldConfig> & { subFields?: Record<string, Record<string, FormFieldConfig>> } = {}
): FormFieldConfig {
  const { subFields, ...rest } = extra;
  return {
    ...radioQuestion(name, ['yes', 'no'], { subFields, ...rest }),
    options: ['yes', 'no'].map((value): FormFieldOption => ({
      value,
      translationKey: `makeAClaim:options.${value}`,
      ...(subFields?.[value] ? { subFields: subFields[value] } : {}),
    })),
  };
}

export function textField(name: string, extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return {
    name,
    type: 'text',
    required: true,
    maxLength: FIELD_LIMITS.defaultText,
    translationKey: { label: `labels.${name}`, hint: `hints.${name}` },
    classes: 'govuk-!-width-two-thirds',
    labelClasses: 'govuk-label--s',
    ...extra,
  };
}
