import { createMakeAClaimStep } from '../formStep';
import { groundsPageFields } from '../other-grounds';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import {
  REGULATED_DISCRETIONARY_GROUNDS,
  REGULATED_MANDATORY_GROUNDS,
} from '@services/citizenPossessionClaim.interface';

/** The grounds page of a regulated tenancy, which lists its own grounds in place of the assured tenancy's. */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'regulated-grounds',
  stepDir: __dirname,
  fields: groundsPageFields(REGULATED_MANDATORY_GROUNDS, REGULATED_DISCRETIONARY_GROUNDS),
});
