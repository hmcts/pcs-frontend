import { yesNoQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';
import { redirectWhenBlocked } from '../walesBlocks';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** Not having served the written terms stops the claim, so No asks nothing more. */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'written-terms-served',
  stepDir: __dirname,
  fields: [yesNoQuestion('writtenTermsServed')],
  resolveRedirectAfterPost: redirectWhenBlocked('written-terms-served', 'WRITTEN_TERMS_NOT_SERVED'),
});
