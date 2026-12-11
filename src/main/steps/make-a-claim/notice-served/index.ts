import { isWalesClaim } from '../conditions';
import { yesNoWithReason } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * In Wales, No asks the claimant to say why they are a landlord under a tenancy or licence that is not an occupation
 * contract: the "_wales" text and error, chosen through i18next's context. CONTENT TBC: the Wales error is ours, not the
 * agreed design wording.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'notice-served',
  stepDir: __dirname,
  fields: [yesNoWithReason('noticeServed', 'noNoticeReason', FIELD_LIMITS.noNoticeReason)],
  extendGetContent: req => (isWalesClaim(req) ? { context: 'wales' } : {}),
});
