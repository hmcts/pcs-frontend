import { isWalesClaim } from '../conditions';
import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf } from '../formStep';
import { createUploadStep } from '../uploadStep';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * The first page of the Upload documents task. A claim for a property in Wales goes on to "Which documents have you
 * uploaded?"; any other claim has no more pages in the task, so Save and continue returns to the task list.
 */
export const step: StepDefinition = createUploadStep(
  'upload-other-documents',
  __dirname,
  claim => claim.otherInformation?.otherDocuments,
  (claim, documents) => {
    claim.otherInformation = { ...claim.otherInformation, otherDocuments: documents };
  },
  false,
  async req =>
    isWalesClaim(req)
      ? getStepUrl('uploaded-documents', flowConfig, caseReferenceOf(req))
      : taskListPath(caseReferenceOf(req))
);
