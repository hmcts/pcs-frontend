import { readClaim } from '../claimDraft';
import { NOTHING_OWED, PERIOD_NOT_FOUND } from '../claimMapping';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import { rentStatementTotal } from '../rentHistory';
import { rentStatementView } from '../rentTables';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const PROBLEMS = [PERIOD_NOT_FOUND, NOTHING_OWED];

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-statement',
  stepDir: __dirname,
  customTemplate: 'make-a-claim/templates/rentTable.njk',
  fields: [],
  // A statement that shows nothing owed is no proof of rent arrears, so the claimant can't continue from it.
  resolveRedirectAfterPost: async req =>
    rentStatementTotal(readClaim(req).rentStatement?.rentHistoryTable) > 0
      ? undefined
      : `${getStepUrl('rent-statement', flowConfig, req.res?.locals.validatedCase?.id)}?problem=${NOTHING_OWED}`,
  extendGetContent: (req, formContent) => {
    const t = getTranslationFunction(req, ['makeAClaim', 'common']);
    const stepT = getTranslationFunction(req);
    return {
      rentStatement: readClaim(req).rentStatement?.rentHistoryTable?.length ? rentStatementView(req) : undefined,
      ...(PROBLEMS.includes(String(req.query?.problem)) && !formContent.errorSummary
        ? {
            errorSummary: {
              titleText: t('makeAClaim:summary.problem'),
              errorList: [{ text: stepT(`problems.${req.query.problem}`), href: '#rent-statement' }],
            },
          }
        : {}),
    };
  },
});
