import { step as claimantAddress } from './claimant-address';
import { step as claimantCya } from './claimant-cya';
import { step as claimantEmail } from './claimant-email';
import { step as claimantName } from './claimant-name';
import { step as claimantPhone } from './claimant-phone';
import { step as claimantTextMessage } from './claimant-text-message';
import { step as eligible } from './eligible';
import { step as individualOrOrganisation } from './individual-or-organisation';
import { step as multipleClaimants } from './multiple-claimants';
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
  'claimant-address': claimantAddress,
  'claimant-email': claimantEmail,
  'claimant-phone': claimantPhone,
  'claimant-text-message': claimantTextMessage,
  'multiple-claimants': multipleClaimants,
  'claimant-cya': claimantCya,
};
