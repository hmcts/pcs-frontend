import { helpWithFeesNeededField } from '../../utils/helpWithFeesFields';
import { needsHelpWithFees } from '../conditions';
import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * The claim's Help with Fees answer, first asked before the claim exists. Reached from a Change link or a submit error
 * on check your answers, which it returns to; needing help goes on to whether the claimant has applied.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'do-you-need-help-paying-the-fee',
  stepDir: __dirname,
  fields: [helpWithFeesNeededField()],
  extendGetContent: req => ({ backUrl: taskListPath(caseReferenceOf(req)) }),
  resolveRedirectAfterPost: async req =>
    needsHelpWithFees(req)
      ? getStepUrl('have-you-already-applied-for-help-with-fees', flowConfig, caseReferenceOf(req))
      : taskListPath(caseReferenceOf(req)),
  keepsOwnRedirectOnReturn: needsHelpWithFees,
});
