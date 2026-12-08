import { FIELD_LIMITS } from './fieldLimits';
import { amountValidator, emailValidator } from './formValues';

import type { FormFieldConfig, FormFieldOption } from '@modules/steps/formBuilder/formFieldConfig.interface';
import { NOTICE_METHODS, NOTICE_METHOD_DETAILS, type NoticeMethod } from '@services/citizenPossessionClaim.interface';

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

export function moneyField(name: string, extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return {
    name,
    type: 'text',
    required: true,
    prefix: { text: '£' },
    classes: 'govuk-input--width-10',
    attributes: { inputmode: 'decimal', spellcheck: false },
    validator: amountValidator(`errors.${name.split('.').pop()}Invalid`),
    translationKey: { label: `labels.${name.split('.').pop()}`, hint: `hints.${name.split('.').pop()}` },
    labelClasses: 'govuk-label--s',
    ...extra,
  };
}

export function dateField(name: string, extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return {
    name,
    type: 'date',
    required: true,
    noFutureDate: true,
    noCurrentDate: false,
    translationKey: { label: `labels.${name.split('.').pop()}`, hint: `hints.${name.split('.').pop()}` },
    legendClasses: 'govuk-fieldset__legend--s',
    ...extra,
  };
}

export function longTextField(name: string, extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return {
    name,
    type: 'character-count',
    required: false,
    maxLength: FIELD_LIMITS.defaultLongText,
    translationKey: { label: `labels.${name.split('.').pop()}`, hint: `hints.${name.split('.').pop()}` },
    labelClasses: 'govuk-label--s',
    ...extra,
  };
}

/** A free text answer asked as the page's heading. */
export function pageHeadingLongText(name: string, extra: Partial<FormFieldConfig> = {}): FormFieldConfig {
  return longTextField(name, {
    translationKey: { label: 'question', hint: 'hint' },
    labelClasses: 'govuk-label--l',
    isPageHeading: true,
    ...extra,
  });
}

/** A Yes / No question whose No answer asks, in a required text box, why not. */
export function yesNoWithReason(name: string, reasonName: string, maxLength: number): FormFieldConfig {
  return yesNoQuestion(name, {
    subFields: {
      no: {
        [reasonName]: longTextField(reasonName, {
          required: true,
          maxLength,
          errorMessage: `errors.${reasonName}`,
        }),
      },
    },
  });
}

function serviceDetailsField(method: NoticeMethod, name: string): FormFieldConfig {
  const common = { errorMessage: `errors.${name}` };
  if (method === 'EMAIL') {
    return textField(name, {
      ...common,
      maxLength: FIELD_LIMITS.emailedTo,
      attributes: { type: 'email', spellcheck: false },
      validator: emailValidator('errors.emailedToInvalid'),
    });
  }
  if (method === 'PERSONALLY_HANDED') {
    return textField(name, { ...common, maxLength: FIELD_LIMITS.handedToName });
  }
  return longTextField(name, {
    ...common,
    required: true,
    maxLength: method === 'OTHER_ELECTRONIC' ? FIELD_LIMITS.otherElectronicDetails : FIELD_LIMITS.otherMethodDetails,
  });
}

function serviceSubFields(method: NoticeMethod): Record<string, FormFieldConfig> {
  const { date, details } = NOTICE_METHOD_DETAILS[method];
  return {
    ...(details ? { [details]: serviceDetailsField(method, details) } : {}),
    [date]: dateField(date),
  };
}

/**
 * "How did you serve …?": the ways of serving, each revealing its date and any details, asked as the page's heading.
 * Serving notice and serving the written terms, EPC, gas safety report and EICR in Wales all ask it, each with its
 * own wording in its step's `options`, `labels` and `dateErrors`.
 */
export function howServedQuestion(name: string): FormFieldConfig {
  return {
    name,
    type: 'checkbox',
    required: true,
    isPageHeading: true,
    legendClasses: PAGE_LEGEND,
    translationKey: { label: 'question', hint: 'hint' },
    options: NOTICE_METHODS.map(method => ({
      value: method,
      translationKey: `options.${method}`,
      subFields: serviceSubFields(method),
    })),
  };
}
