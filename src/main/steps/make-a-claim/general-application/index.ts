import { yesNoQuestion } from '../fieldBuilders';
import { taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Your Support, the equality questions, the language question and the final check your answers page are not built, so
 * for now Save and continue returns to the task list.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'general-application',
  stepDir: __dirname,
  resolveRedirectAfterPost: async req => taskListPath(caseReferenceOf(req)),
  fields: [
    yesNoQuestion('generalApplicationIntent', { isPageHeading: false, legendClasses: 'govuk-fieldset__legend--m' }),
  ],
});
