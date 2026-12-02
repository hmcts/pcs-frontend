import { MAKE_A_CLAIM_ROUTE } from '../../constants/makeAClaimRoutes';

import { MAKE_A_CLAIM_EVENT_ID } from './claimDraft';
import { makeAClaimSections } from './sections.config';

import { getStepUrl } from '@modules/steps/flow';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';

export { MAKE_A_CLAIM_ROUTE };

export const MAKE_A_CLAIM_JOURNEY = 'makeAClaim';

export const flowConfig: JourneyFlowConfig = {
  basePath: MAKE_A_CLAIM_ROUTE,
  journeyName: MAKE_A_CLAIM_JOURNEY,
  useShowConditions: true,
  useSessionFormData: false,
  eventId: MAKE_A_CLAIM_EVENT_ID,
  sections: makeAClaimSections,
  nonSectionStepOrder: ['eligible', 'task-list'],
  hubStepName: 'task-list',
  steps: {},
};

export function taskListPath(caseReference: string): string {
  return getStepUrl('task-list', flowConfig, caseReference);
}
