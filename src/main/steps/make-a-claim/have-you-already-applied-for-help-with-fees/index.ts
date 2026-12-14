import { alreadyAppliedForHwfField } from '../../utils/helpWithFeesFields';
import { readClaim } from '../claimDraft';
import { taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Whether the claimant has applied for Help with Fees, revealing the reference when they have. Giving the reference
 * ends the task; not having applied goes on to the page that says they must.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'have-you-already-applied-for-help-with-fees',
  stepDir: __dirname,
  fields: [alreadyAppliedForHwfField({ isPageHeading: true, legendClasses: 'govuk-fieldset__legend--l' })],
  resolveRedirectAfterPost: async req =>
    readClaim(req).helpWithFees?.appliedForHwf === 'NO' ? undefined : taskListPath(caseReferenceOf(req)),
  keepsOwnRedirectOnReturn: () => false,
});
