import { alreadyAppliedForHwfField } from '../../utils/helpWithFeesFields';
import { readClaim } from '../claimDraft';
import { mustApplyForHelpWithFees } from '../conditions';
import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Whether the claimant has applied for Help with Fees, revealing the reference, which must be in the HWF format.
 * Giving the reference returns to check your answers when reached from it; not having applied goes on to the page that
 * says they must.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'have-you-already-applied-for-help-with-fees',
  stepDir: __dirname,
  fields: [
    alreadyAppliedForHwfField(
      { isPageHeading: true, legendClasses: 'govuk-fieldset__legend--l' },
      { checksReferenceFormat: true }
    ),
  ],
  resolveRedirectAfterPost: async req =>
    readClaim(req).helpWithFees?.appliedForHwf === 'NO'
      ? getStepUrl('you-need-to-apply-for-help-with-your-claim-fee', flowConfig, caseReferenceOf(req))
      : taskListPath(caseReferenceOf(req)),
  keepsOwnRedirectOnReturn: mustApplyForHelpWithFees,
});
