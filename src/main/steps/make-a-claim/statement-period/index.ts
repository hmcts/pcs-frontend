import type { Request } from 'express';

import { readClaim } from '../claimDraft';
import { dateField } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';
import { type FormBody, dateFromBody, isReadable } from '../formValues';
import { MAX_RENT_PERIODS, rentPeriodsWithinLimit } from '../rentHistory';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { rentTermsOf } from '@services/citizenPossessionClaim.interface';
import { todayInLondon } from '@utils/formatLocalisedDate';

/**
 * Refuses a start date the statement can't be laid out from: one with more rent periods up to today than the
 * statement can show (rather than dropping the later ones), or one with no rent due yet, since a claim for rent
 * arrears needs rent that has fallen due.
 */
function statementStartError(formData: FormBody, req: Request | undefined): string | undefined {
  const statementStart = dateFromBody(formData, 'statementStart');
  const rentArrears = req ? rentTermsOf(readClaim(req)) : undefined;
  if (!req || !statementStart || !rentArrears?.rentFrequency || !isReadable(rentArrears.rentAmount)) {
    return undefined;
  }
  const periods = rentPeriodsWithinLimit({
    rentAmount: rentArrears.rentAmount,
    rentFrequency: rentArrears.rentFrequency,
    rentDueDay: rentArrears.rentDueDay,
    rentDueWeekday: rentArrears.rentDueWeekday,
    rentIntervalCount: rentArrears.rentIntervalCount,
    rentIntervalUnit: rentArrears.rentIntervalUnit,
    statementStart,
    statementEnd: todayInLondon(),
  });
  const t = getTranslationFunction(req);
  if (!periods) {
    return t('errors.tooManyPeriods', { limit: MAX_RENT_PERIODS });
  }
  return periods.length === 0 ? t('errors.noPeriods') : undefined;
}

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'statement-period',
  stepDir: __dirname,
  fields: [
    dateField('statementStart', { validate: (_value, formData, _allData, req) => statementStartError(formData, req) }),
  ],
});
