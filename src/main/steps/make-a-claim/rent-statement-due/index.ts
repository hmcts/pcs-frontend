import type { Request } from 'express';

import { strictPoundsToPence } from '../../utils/currencyConversion';
import { readClaim } from '../claimDraft';
import { PERIOD_NOT_FOUND, rentPaymentPeriodOf, rentStatementPeriodOf } from '../claimMapping';
import { formatClaimDate } from '../dates';
import { dateField, moneyField } from '../fieldBuilders';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import { dateFromBody } from '../formValues';
import { rentPeriodEnd } from '../rentHistory';
import { nothingOwedUrl } from '../rentTables';
import { returnToOf } from '../returnTo';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { rentTermsOf } from '@services/citizenPossessionClaim.interface';

const rentStatementUrl = (req: Request) => getStepUrl('rent-statement', flowConfig, req.res?.locals.validatedCase?.id);

/** The period's first and last day, from ?period=, for the page's heading and the dates its rent can fall due on. */
function periodOf(req: Request): { start?: string; end?: string } {
  const claim = readClaim(req);
  const start = rentStatementPeriodOf(req, claim);
  return { start, end: start ? rentPeriodEnd(start, rentTermsOf(claim)) : undefined };
}

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-statement-due',
  stepDir: __dirname,
  fields: [
    moneyField('amountDue', {
      validator: (value: unknown): boolean | string => {
        const pence = strictPoundsToPence(value);
        if (pence === undefined) {
          return typeof value === 'string' && value.trim() === '' ? true : 'errors.amountDueInvalid';
        }
        return Number(pence) > 0 ? true : 'errors.amountDueInvalid';
      },
    }),
    dateField('dateDue', {
      validate: (_value, formData, _allData, req) => {
        const dateDue = dateFromBody(formData, 'dateDue');
        if (!req || !dateDue) {
          return undefined;
        }
        const { start, end } = periodOf(req);
        const t = getTranslationFunction(req);
        if (start && dateDue < start) {
          return t('errors.beforePeriodStart', { periodStart: formatClaimDate(start, req) });
        }
        if (end && dateDue > end) {
          return t('errors.afterPeriodEnd', { periodEnd: formatClaimDate(end, req) });
        }
        return undefined;
      },
    }),
  ],
  redirectWhen: req =>
    rentPaymentPeriodOf(req, readClaim(req)) && rentStatementPeriodOf(req, readClaim(req))
      ? undefined
      : `${rentStatementUrl(req)}?problem=${PERIOD_NOT_FOUND}`,
  extendGetContent: req => {
    const t = getTranslationFunction(req);
    const { start, end } = periodOf(req);
    const heading = t('heading', { periodStart: formatClaimDate(start, req), periodEnd: formatClaimDate(end, req) });
    return { pageTitle: heading, heading, backUrl: rentStatementUrl(req) };
  },
  resolveRedirectAfterPost: async req => (returnToOf(req) ? nothingOwedUrl(req) : undefined) ?? rentStatementUrl(req),
  keepsOwnRedirectOnReturn: req => nothingOwedUrl(req) !== undefined,
});
