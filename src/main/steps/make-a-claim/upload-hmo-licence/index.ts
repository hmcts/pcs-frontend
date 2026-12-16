import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-hmo-licence',
  __dirname,
  claim => claim.welshCompliance?.hmoLicenceDocuments,
  (claim, documents) => {
    claim.welshCompliance = { ...claim.welshCompliance, hmoLicenceDocuments: documents };
  },
  true
);
