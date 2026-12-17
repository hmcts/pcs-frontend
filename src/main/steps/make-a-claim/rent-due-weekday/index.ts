import { readClaim } from '../claimDraft';
import { RENT_WEEKDAY_VALUES, rentChangeExceedsLimit } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';
import { oneOf } from '../formValues';
import { MAX_RENT_PERIODS } from '../rentHistory';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-due-weekday',
  stepDir: __dirname,
  fields: [
    radioQuestion('rentDueWeekday', RENT_WEEKDAY_VALUES, {
      validator: (value: unknown): boolean | string =>
        !value || RENT_WEEKDAY_VALUES.includes(value as never) ? true : 'errors.rentDueWeekday',
      validate: (value, _formData, _allData, req) => {
        const rentDueWeekday = oneOf(value, RENT_WEEKDAY_VALUES);
        return req && rentDueWeekday && rentChangeExceedsLimit(readClaim(req), req, { rentDueWeekday })
          ? getTranslationFunction(req)('errors.tooManyPeriods', { limit: MAX_RENT_PERIODS })
          : undefined;
      },
    }),
  ],
});
