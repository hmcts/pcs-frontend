import { step as claimantCya } from './claimant-cya';
import { step as claimantName } from './claimant-name';
import { step as eligible } from './eligible';
import { step as individualOrOrganisation } from './individual-or-organisation';
import { step as organisationName } from './organisation-name';
import { step as taskList } from './task-list';
import { step as yourDetails } from './your-details';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const stepRegistry: Record<string, StepDefinition> = {
  eligible,
  'task-list': taskList,
  'your-details': yourDetails,
  'individual-or-organisation': individualOrOrganisation,
  'claimant-name': claimantName,
  'organisation-name': organisationName,
  'claimant-cya': claimantCya,
};
