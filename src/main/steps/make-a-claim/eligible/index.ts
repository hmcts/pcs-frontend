import { MAKE_A_CLAIM_JOURNEY, MAKE_A_CLAIM_ROUTE, flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, sharedPageContent } from '../formStep';

import { createFormStep, getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** Tells the claimant the claim is started and what they will need, then starts them on its task list. */
export const step: StepDefinition = createFormStep({
  stepName: 'eligible',
  stepDir: __dirname,
  fields: [],
  customTemplate: 'make-a-claim/templates/question.njk',
  extendGetContent: req => ({
    ...sharedPageContent(req, true),
    saveAndContinue: getTranslationFunction(req)('startNow'),
    // The claim has been created, so going back would start another one.
    backUrl: '',
  }),
  resolveRedirectAfterPost: async req => taskListPath(caseReferenceOf(req)),
  journeyFolder: MAKE_A_CLAIM_JOURNEY,
  basePath: MAKE_A_CLAIM_ROUTE,
  flowConfig,
});
