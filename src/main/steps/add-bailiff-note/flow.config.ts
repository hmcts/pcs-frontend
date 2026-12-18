import { StepName } from './stepRegistry';

import type { JourneyFlowConfig, StepConfig } from '@modules/steps/stepFlow.interface';

export const ADD_BAILIFF_NOTE_ROUTE = '/case/:caseReference/add-bailiff-note';

export const flowConfig: JourneyFlowConfig = {
  basePath: ADD_BAILIFF_NOTE_ROUTE,
  journeyName: 'addBailiffNote',
  useShowConditions: true,
  useSessionFormData: false,
  eventId: 'ext:addBailiffNote',
  stepOrder: ['add-note', 'confirmation'],
  steps: {} satisfies Partial<Record<StepName, StepConfig>>,
};
