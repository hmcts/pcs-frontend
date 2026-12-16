import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-occupation-contract',
  __dirname,
  claim => claim.occupationLicenceDetailsWales?.licenceDocuments,
  (claim, documents) => {
    claim.occupationLicenceDetailsWales = { ...claim.occupationLicenceDetailsWales, licenceDocuments: documents };
  },
  true
);
