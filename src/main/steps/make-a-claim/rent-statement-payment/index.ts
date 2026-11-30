import type { Request } from 'express';

import { readClaim } from '../claimDraft';
import {
  PERIOD_NOT_FOUND,
  paymentDateLimitsOf,
  rentPaymentPeriodOf,
  rentStatementPeriodOf,
  rentStatementRowOf,
} from '../claimMapping';
import { formatClaimDate } from '../dates';
import { dateField, moneyField, yesNoQuestion } from '../fieldBuilders';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import { dateFromBody } from '../formValues';
import { rentPeriodEnd } from '../rentHistory';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const ADD_ANOTHER = 'addAnotherPayment';

const paymentUrl = (req: Request) =>
  getStepUrl('rent-statement-payment', flowConfig, req.res?.locals.validatedCase?.id);

const rentStatementUrl = (req: Request) => getStepUrl('rent-statement', flowConfig, req.res?.locals.validatedCase?.id);

/** Whether the page changes a payment already on the statement (?row=), rather than adding one (?period=). */
const isChange = (req?: Request): boolean => req !== undefined && rentStatementRowOf(req, readClaim(req)) !== undefined;

function periodDates(req: Request): { periodStart: string; periodEnd: string } {
  const claim = readClaim(req);
  const period = rentPaymentPeriodOf(req, claim);
  const end = rentPeriodEnd(period?.periodStart, claim.rentArrears ?? {});
  return { periodStart: formatClaimDate(period?.periodStart, req), periodEnd: formatClaimDate(end, req) };
}

const addsAnother = (req: Request): boolean => !isChange(req) && req.body?.[ADD_ANOTHER] === 'yes';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-statement-payment',
  stepDir: __dirname,
  fields: [
    moneyField('amountPaid'),
    dateField('datePaid', {
      validate: (_value, formData, _allData, req) => {
        const datePaid = dateFromBody(formData, 'datePaid');
        if (!req || !datePaid) {
          return undefined;
        }
        const t = getTranslationFunction(req);
        const { earliest, latest } = paymentDateLimitsOf(req, readClaim(req));
        if (earliest && datePaid < earliest) {
          return t('errors.beforeDateDue', { dateDue: formatClaimDate(earliest, req) });
        }
        if (latest && datePaid > latest) {
          return t('errors.afterPeriodEnd', { periodEnd: formatClaimDate(latest, req) });
        }
        return undefined;
      },
    }),
    yesNoQuestion(ADD_ANOTHER, {
      required: (_formData, _allData, req) => !isChange(req),
      isPageHeading: false,
      legendClasses: 'govuk-fieldset__legend--m',
      translationKey: { label: `labels.${ADD_ANOTHER}` },
    }),
  ],
  redirectWhen: req =>
    rentPaymentPeriodOf(req, readClaim(req)) ? undefined : `${rentStatementUrl(req)}?problem=${PERIOD_NOT_FOUND}`,
  keepsOwnRedirectOnReturn: addsAnother,
  extendGetContent: (req, formContent) => {
    const t = getTranslationFunction(req);
    const dates = periodDates(req);
    const change = isChange(req);
    const heading = t(change ? 'changeHeading' : 'heading', dates);
    const named = (name: string) => formContent.fields?.find(field => field.name === name);
    const fields = change
      ? [named('datePaid'), named('amountPaid')].filter(field => field !== undefined)
      : formContent.fields;
    return {
      ...dates,
      pageTitle: heading,
      heading,
      backUrl: rentStatementUrl(req),
      ...(formContent.fields?.length ? { fields } : {}),
    };
  },
  resolveRedirectAfterPost: async req => {
    const periodStart = rentStatementPeriodOf(req, readClaim(req));
    return addsAnother(req) && periodStart ? `${paymentUrl(req)}?period=${periodStart}` : rentStatementUrl(req);
  },
});
