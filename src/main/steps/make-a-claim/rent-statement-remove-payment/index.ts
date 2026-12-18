import type { Request } from 'express';

import { readClaim } from '../claimDraft';
import { rentStatementRowOf } from '../claimMapping';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const rentStatementUrl = (req: Request) => getStepUrl('rent-statement', flowConfig, req.res?.locals.validatedCase?.id);

/** Confirms the removal of one payment (?row=) as a page, so it works without JavaScript. */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-statement-remove-payment',
  stepDir: __dirname,
  fields: [],
  redirectWhen: req => {
    const rowIndex = rentStatementRowOf(req, readClaim(req));
    return rowIndex === undefined || !readClaim(req).rentStatement?.rentHistoryTable?.[rowIndex]?.value.amountPaid
      ? rentStatementUrl(req)
      : undefined;
  },
  extendGetContent: req => {
    const t = getTranslationFunction(req);
    const rowIndex = rentStatementRowOf(req, readClaim(req));
    const row = rowIndex === undefined ? undefined : readClaim(req).rentStatement?.rentHistoryTable?.[rowIndex]?.value;
    return {
      hiddenFields: [
        { name: 'removePeriod', value: row?.periodStart ?? '' },
        { name: 'removeDatePaid', value: row?.datePaid ?? '' },
        { name: 'removeAmountPaid', value: row?.amountPaid ?? '' },
      ],
      saveAndContinue: t('yesRemove'),
      saveForLater: undefined,
      cancel: t('goBack'),
      dashboardUrl: rentStatementUrl(req),
      backUrl: rentStatementUrl(req),
    };
  },
  resolveRedirectAfterPost: async req => rentStatementUrl(req),
});
