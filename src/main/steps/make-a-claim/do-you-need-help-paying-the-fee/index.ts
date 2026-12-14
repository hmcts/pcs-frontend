import { helpWithFeesNeededField } from '../../utils/helpWithFeesFields';
import { needsHelpWithFees } from '../conditions';
import { taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * The first page of the Help with fees task, asked as the general application's is. Not needing help ends the task;
 * needing it goes on to whether the claimant has applied.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'do-you-need-help-paying-the-fee',
  stepDir: __dirname,
  fields: [helpWithFeesNeededField()],
  resolveRedirectAfterPost: async req => (needsHelpWithFees(req) ? undefined : taskListPath(caseReferenceOf(req))),
  keepsOwnRedirectOnReturn: () => false,
});
