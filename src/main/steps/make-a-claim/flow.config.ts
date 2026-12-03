import { MAKE_A_CLAIM_ROUTE } from '../../constants/makeAClaimRoutes';

import { MAKE_A_CLAIM_EVENT_ID } from './claimDraft';
import { isIndividual, isOrganisation } from './conditions';
import { makeAClaimSections } from './sections.config';

import { getStepUrl } from '@modules/steps/flow';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';

export { MAKE_A_CLAIM_ROUTE };

export const MAKE_A_CLAIM_JOURNEY = 'makeAClaim';

/**
 * The About you pages between the claimant's name and the section's check your answers page, which later stories
 * build. Until then the section goes from the name to its check your answers page.
 */
const NOT_YET_BUILT = (): boolean => false;

export const flowConfig: JourneyFlowConfig = {
  basePath: MAKE_A_CLAIM_ROUTE,
  journeyName: MAKE_A_CLAIM_JOURNEY,
  useShowConditions: true,
  useSessionFormData: false,
  eventId: MAKE_A_CLAIM_EVENT_ID,
  sections: makeAClaimSections,
  nonSectionStepOrder: ['eligible', 'task-list'],
  hubStepName: 'task-list',
  steps: {
    'claimant-name': { showCondition: isIndividual },
    'organisation-name': { showCondition: isOrganisation },
    'claimant-address': { showCondition: NOT_YET_BUILT },
    'claimant-email': { showCondition: NOT_YET_BUILT },
    'claimant-phone': { showCondition: NOT_YET_BUILT },
    'claimant-text-message': { showCondition: NOT_YET_BUILT },
    'multiple-claimants': { showCondition: NOT_YET_BUILT },
    'additional-claimant-type': { showCondition: NOT_YET_BUILT },
    'additional-claimant-name': { showCondition: NOT_YET_BUILT },
    'additional-claimant-organisation-name': { showCondition: NOT_YET_BUILT },
    'additional-claimant-address': { showCondition: NOT_YET_BUILT },
    'additional-claimant-email': { showCondition: NOT_YET_BUILT },
    'additional-claimant-phone': { showCondition: NOT_YET_BUILT },
    'additional-claimant-text-message': { showCondition: NOT_YET_BUILT },
  },
};

export function taskListPath(caseReference: string): string {
  return getStepUrl('task-list', flowConfig, caseReference);
}
