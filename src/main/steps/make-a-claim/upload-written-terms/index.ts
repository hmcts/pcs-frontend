import { createUploadStep } from '../uploadStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/** CONTENT TBC: the file name example follows the occupation contract upload page; the design gives none. */
export const step: StepDefinition = createUploadStep(
  'upload-written-terms',
  __dirname,
  claim => claim.welshCompliance?.writtenTermsDocuments,
  (claim, documents) => {
    claim.welshCompliance = { ...claim.welshCompliance, writtenTermsDocuments: documents };
  },
  true
);
