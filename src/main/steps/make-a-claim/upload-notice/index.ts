import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-notice',
  __dirname,
  claim => claim.notice_Documents,
  (claim, documents) => {
    claim.notice_Documents = documents;
  },
  true
);
