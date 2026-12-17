import { createSectionSummaryStep } from '../sectionSummaryStep';
import { rentStatementCard } from '../summary';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createSectionSummaryStep({
  stepName: 'arrears-cya',
  stepDir: __dirname,
  cards: req => [rentStatementCard(req)],
});
