import { readClaim } from '../claimDraft';
import { LANGUAGES } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { flowConfig } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep, isRendering } from '../formStep';
import { equalityQuestionsRevisitable } from '../handOffs';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'language-used',
  stepDir: __dirname,
  fields: [radioQuestion('languageUsed', LANGUAGES)],
  // Back returns to the equality questions once the claimant has been through them (they may want to reconsider)
  // and PCQ is up to take them there, else to Your Support.
  // Only on a render, so a POST that redirects makes no PCQ health check.
  extendGetContent: async (req, formContent) => {
    if (!isRendering(formContent)) {
      return {};
    }
    const revisit = await equalityQuestionsRevisitable(req, readClaim(req));
    return {
      backUrl: getStepUrl(revisit ? 'equality-and-diversity' : 'your-support', flowConfig, caseReferenceOf(req)),
    };
  },
});
