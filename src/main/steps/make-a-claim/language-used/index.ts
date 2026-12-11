import { readClaim } from '../claimDraft';
import { LANGUAGES } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import { equalityPageSeen } from '../handOffs';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'language-used',
  stepDir: __dirname,
  fields: [radioQuestion('languageUsed', LANGUAGES)],
  // Back goes to the last page the claimant saw: the equality questions are skipped when PCQ is off or down.
  extendGetContent: async req => {
    const seen = await equalityPageSeen(req, readClaim(req));
    return {
      backUrl: getStepUrl(
        seen ? 'equality-and-diversity' : 'your-support',
        flowConfig,
        req.res?.locals.validatedCase?.id
      ),
    };
  },
});
