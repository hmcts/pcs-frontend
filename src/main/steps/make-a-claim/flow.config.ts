import { MAKE_A_CLAIM_ROUTE } from '../../constants/makeAClaimRoutes';

import { MAKE_A_CLAIM_EVENT_ID } from './claimDraft';
import { isIndividual, isOrganisation } from './conditions';
import { makeAClaimSections } from './sections.config';

import { getStepUrl } from '@modules/steps/flow';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';

export { MAKE_A_CLAIM_ROUTE };

export const MAKE_A_CLAIM_JOURNEY = 'makeAClaim';

/** The pages the claimant is sent to by a redirect, never as the next page in order. */
const REACHED_BY_REDIRECT_ONLY = (): boolean => false;

export const flowConfig: JourneyFlowConfig = {
  basePath: MAKE_A_CLAIM_ROUTE,
  journeyName: MAKE_A_CLAIM_JOURNEY,
  useShowConditions: true,
  useSessionFormData: false,
  eventId: MAKE_A_CLAIM_EVENT_ID,
  sections: makeAClaimSections,
  nonSectionStepOrder: ['eligible', 'task-list', 'remove-defendant', 'remove-claimant'],
  hubStepName: 'task-list',
  steps: {
    'claimant-name': { showCondition: isIndividual },
    'organisation-name': { showCondition: isOrganisation },
    'additional-claimant-type': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'additional-claimant-name': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'additional-claimant-organisation-name': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'additional-claimant-address': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'additional-claimant-email': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'additional-claimant-phone': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'additional-claimant-text-message': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'remove-defendant': { showCondition: REACHED_BY_REDIRECT_ONLY },
    'remove-claimant': { showCondition: REACHED_BY_REDIRECT_ONLY },
  },
};

export function taskListPath(caseReference: string): string {
  return getStepUrl('task-list', flowConfig, caseReference);
}
