import { readClaim } from '../claimDraft';
import { LANGUAGES } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { flowConfig } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep, isRendering } from '../formStep';
import { equalityQuestionsDue } from '../handOffs';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'language-used',
  stepDir: __dirname,
  fields: [radioQuestion('languageUsed', LANGUAGES)],
  // Back mirrors where Your Support goes next: the equality questions only when they are due, else Your Support.
  // Only on a render, so a POST that redirects makes no PCQ health check.
  extendGetContent: async (req, formContent) => {
    if (!isRendering(formContent)) {
      return {};
    }
    const due = await equalityQuestionsDue(req, readClaim(req));
    return {
      backUrl: getStepUrl(due ? 'equality-and-diversity' : 'your-support', flowConfig, caseReferenceOf(req)),
    };
  },
});
