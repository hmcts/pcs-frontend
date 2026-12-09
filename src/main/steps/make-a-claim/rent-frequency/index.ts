import { readClaim } from '../claimDraft';
import { RENT_FREQUENCIES, rentChangeExceedsLimit } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';
import { oneOf } from '../formValues';
import { MAX_RENT_PERIODS } from '../rentHistory';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-frequency',
  stepDir: __dirname,
  walksPastRentSummary: true,
  fields: [
    radioQuestion('rentFrequency', RENT_FREQUENCIES, {
      validator: (value: unknown): boolean | string =>
        !value || RENT_FREQUENCIES.includes(value as never) ? true : 'errors.rentFrequency',
      validate: (value, _formData, _allData, req) =>
        req && rentChangeExceedsLimit(readClaim(req), req, { rentFrequency: oneOf(value, RENT_FREQUENCIES) })
          ? getTranslationFunction(req)('errors.tooManyPeriods', { limit: MAX_RENT_PERIODS })
          : undefined,
    }),
  ],
});
