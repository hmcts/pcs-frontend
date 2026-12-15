import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-tenancy-agreement',
  __dirname,
  claim => claim.tenancyLicenceDetails?.TenancyLicenceDocuments,
  (claim, documents) => {
    claim.tenancyLicenceDetails = { ...claim.tenancyLicenceDetails, TenancyLicenceDocuments: documents };
  },
  true
);
