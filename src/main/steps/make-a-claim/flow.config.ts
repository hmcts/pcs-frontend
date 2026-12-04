import { MAKE_A_CLAIM_ROUTE } from '../../constants/makeAClaimRoutes';

import { MAKE_A_CLAIM_EVENT_ID } from './claimDraft';
import { isIndividual, isOrganisation } from './conditions';
import { makeAClaimSections } from './sections.config';

import { getStepUrl } from '@modules/steps/flow';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';

export { MAKE_A_CLAIM_ROUTE };

export const MAKE_A_CLAIM_JOURNEY = 'makeAClaim';

/** Leaves the additional claimant pages out of the journey's page order. */
const NOT_YET_BUILT = (): boolean => false;

/** The pages the claimant is sent to by a redirect, never as the next page in order. */
const REACHED_BY_REDIRECT_ONLY = (): boolean => false;

export const flowConfig: JourneyFlowConfig = {
  basePath: MAKE_A_CLAIM_ROUTE,
  journeyName: MAKE_A_CLAIM_JOURNEY,
  useShowConditions: true,
  useSessionFormData: false,
  eventId: MAKE_A_CLAIM_EVENT_ID,
  sections: makeAClaimSections,
  nonSectionStepOrder: ['eligible', 'task-list', 'remove-defendant'],
  hubStepName: 'task-list',
  steps: {
    'claimant-name': { showCondition: isIndividual },
    'organisation-name': { showCondition: isOrganisation },
    'additional-claimant-type': { showCondition: NOT_YET_BUILT },
    'additional-claimant-name': { showCondition: NOT_YET_BUILT },
    'additional-claimant-organisation-name': { showCondition: NOT_YET_BUILT },
    'additional-claimant-address': { showCondition: NOT_YET_BUILT },
    'additional-claimant-email': { showCondition: NOT_YET_BUILT },
    'additional-claimant-phone': { showCondition: NOT_YET_BUILT },
    'additional-claimant-text-message': { showCondition: NOT_YET_BUILT },
    'remove-defendant': { showCondition: REACHED_BY_REDIRECT_ONLY },
  },
};

export function taskListPath(caseReference: string): string {
  return getStepUrl('task-list', flowConfig, caseReference);
}
