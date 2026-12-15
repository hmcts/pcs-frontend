import { readClaim } from '../claimDraft';
import { LANGUAGES } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep, isRendering } from '../formStep';
import { equalityQuestionsOpen } from '../handOffs';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'language-used',
  stepDir: __dirname,
  fields: [radioQuestion('languageUsed', LANGUAGES)],
  // The final check your answers page is not built, so for now Save and continue returns to the task list.
  resolveRedirectAfterPost: async req => taskListPath(caseReferenceOf(req)),
  // Back mirrors where Your Support goes next: the equality questions while they are open (PCQ up, not completed,
  // so a claimant who skipped can reconsider), else Your Support.
  // Only on a render, so a POST that redirects makes no PCQ health check.
  extendGetContent: async (req, formContent) => {
    if (!isRendering(formContent)) {
      return {};
    }
    const open = await equalityQuestionsOpen(req, readClaim(req));
    return {
      backUrl: getStepUrl(open ? 'equality-and-diversity' : 'your-support', flowConfig, caseReferenceOf(req)),
    };
  },
});
