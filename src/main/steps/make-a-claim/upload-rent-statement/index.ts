import { uploadShowsGuidelines } from '../conditions';
import { createUploadStep } from '../uploadStep';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createUploadStep(
  'upload-rent-statement',
  __dirname,
  claim => claim.rentArrears?.rentStatementDocuments,
  (claim, documents) => {
    claim.rentArrears = { ...claim.rentArrears, rentStatementDocuments: documents };
  },
  true,
  undefined,
  req => {
    if (!uploadShowsGuidelines(req)) {
      return {};
    }
    const t = getTranslationFunction(req);
    return {
      paragraphs: t('guidelines.paragraphs', { returnObjects: true }),
      contentBlocks: t('guidelines.contentBlocks', { returnObjects: true }),
    };
  }
);
