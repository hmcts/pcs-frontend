import { RENT_PAYMENT_PATTERNS } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const question = radioQuestion('rentPaymentPattern', RENT_PAYMENT_PATTERNS, {
  validator: (value: unknown): boolean | string =>
    !value || RENT_PAYMENT_PATTERNS.includes(value as never) ? true : 'errors.rentPaymentPattern',
});

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-payment-pattern',
  stepDir: __dirname,
  walksPastRentSummary: true,
  fields: [
    {
      ...question,
      options: question.options?.map(option =>
        option.value === 'FIXED_INTERVALS' ? { ...option, hint: 'optionHints.FIXED_INTERVALS' } : option
      ),
    },
  ],
});
