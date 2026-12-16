import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-eicr',
  __dirname,
  claim => claim.walesDocs_ElectricalInstallation,
  (claim, documents) => {
    claim.walesDocs_ElectricalInstallation = documents;
  },
  true
);
