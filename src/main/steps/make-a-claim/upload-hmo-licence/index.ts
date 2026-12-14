import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-hmo-licence',
  __dirname,
  claim => claim.tenancy?.hmoLicenceDocuments,
  (claim, documents) => {
    claim.tenancy = { ...claim.tenancy, hmoLicenceDocuments: documents };
  },
  true
);
