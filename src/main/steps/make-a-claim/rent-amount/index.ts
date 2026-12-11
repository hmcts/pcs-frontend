import { strictPoundsToPence } from '../../utils/currencyConversion';
import { readClaim } from '../claimDraft';
import { rentChangeExceedsLimit } from '../claimMapping';
import { moneyField } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';
import { MAX_RENT_PERIODS } from '../rentHistory';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-amount',
  stepDir: __dirname,
  fields: [
    moneyField('rentAmount', {
      isPageHeading: true,
      translationKey: { label: 'question', hint: 'hint' },
      validate: (value, _formData, _allData, req) => {
        const rentAmount = strictPoundsToPence(value);
        return req && rentAmount && rentChangeExceedsLimit(readClaim(req), req, { rentAmount })
          ? getTranslationFunction(req)('errors.tooManyPeriods', { limit: MAX_RENT_PERIODS })
          : undefined;
      },
    }),
  ],
});
