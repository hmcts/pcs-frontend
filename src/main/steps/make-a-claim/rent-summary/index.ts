import { createSectionSummaryStep } from '../sectionSummaryStep';
import { rentSummaryCard } from '../summary';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createSectionSummaryStep({
  stepName: 'rent-summary',
  stepDir: __dirname,
  cards: req => [rentSummaryCard(req)],
});
