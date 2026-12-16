import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-epc',
  __dirname,
  claim => claim.walesDocs_EnergyPerformance,
  (claim, documents) => {
    claim.walesDocs_EnergyPerformance = documents;
  },
  true
);
