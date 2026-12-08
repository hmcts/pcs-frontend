import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-written-terms',
  __dirname,
  claim => claim.tenancy?.writtenTermsDocuments,
  (claim, documents) => {
    claim.tenancy = { ...claim.tenancy, writtenTermsDocuments: documents };
  },
  true
);
