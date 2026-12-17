import { readClaim } from '../claimDraft';
import { rentChangeExceedsLimit } from '../claimMapping';
import { createMakeAClaimStep } from '../formStep';
import { oneOf } from '../formValues';
import { MAX_RENT_INTERVAL_COUNT, MAX_RENT_PERIODS } from '../rentHistory';

import { getTranslationFunction } from '@modules/steps';
import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { RENT_INTERVAL_UNITS } from '@services/citizenPossessionClaim.interface';

export const intervalCountOf = (value: unknown): number | undefined => {
  const count = typeof value === 'string' ? value.trim() : '';
  return /^\d{1,4}$/.test(count) && Number(count) >= 1 && Number(count) <= MAX_RENT_INTERVAL_COUNT
    ? Number(count)
    : undefined;
};

const countField: FormFieldConfig = {
  name: 'rentIntervalCount',
  type: 'text',
  required: true,
  maxLength: 4,
  classes: 'govuk-input--width-3',
  labelClasses: 'govuk-visually-hidden',
  attributes: { inputmode: 'numeric', spellcheck: false },
  translationKey: { label: 'labels.rentIntervalCount' },
  validator: (value: unknown): boolean | string => (intervalCountOf(value) ? true : 'errors.rentIntervalCountInvalid'),
  validate: (value, formData, _allData, req) => {
    const rentIntervalCount = intervalCountOf(value);
    const rentIntervalUnit = oneOf(formData.rentIntervalUnit, RENT_INTERVAL_UNITS);
    return req &&
      rentIntervalCount &&
      rentIntervalUnit &&
      rentChangeExceedsLimit(readClaim(req), req, { rentIntervalCount, rentIntervalUnit })
      ? getTranslationFunction(req)('errors.tooManyPeriods', { limit: MAX_RENT_PERIODS })
      : undefined;
  },
};

const unitField: FormFieldConfig = {
  name: 'rentIntervalUnit',
  type: 'select',
  required: true,
  labelClasses: 'govuk-visually-hidden',
  translationKey: { label: 'labels.rentIntervalUnit' },
  options: [
    { value: '', translationKey: 'options.CHOOSE' },
    ...RENT_INTERVAL_UNITS.map(value => ({ value, translationKey: `options.${value}` })),
  ],
  validator: (value: unknown): boolean | string =>
    RENT_INTERVAL_UNITS.includes(value as never) ? true : 'errors.rentIntervalUnit',
};

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-interval',
  stepDir: __dirname,
  customTemplate: 'make-a-claim/templates/rentInterval.njk',
  fields: [countField, unitField],
});
