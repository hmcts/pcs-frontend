import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-gas-safety',
  __dirname,
  claim => claim.walesDocs_GasSafetyReport,
  (claim, documents) => {
    claim.walesDocs_GasSafetyReport = documents;
  },
  true
);
