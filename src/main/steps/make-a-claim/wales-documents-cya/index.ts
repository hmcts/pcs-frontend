import { createSectionSummaryStep } from '../sectionSummaryStep';
import { walesDocumentsCard } from '../summary';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createSectionSummaryStep({
  stepName: 'wales-documents-cya',
  stepDir: __dirname,
  cards: req => [walesDocumentsCard(req)],
});
