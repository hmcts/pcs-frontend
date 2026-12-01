import type { Request } from 'express';

import { MAKE_A_CLAIM_START_ROUTE } from '../../../constants/makeAClaimRoutes';
import { MAKE_A_CLAIM_JOURNEY } from '../flow.config';

import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';

export { MAKE_A_CLAIM_START_ROUTE };

const answered =
  (field: string, value: string) =>
  async (_req: Request, _formData: Record<string, unknown>, currentStepData: Record<string, unknown>) =>
    currentStepData[field] === value;

/** The questions asked before a claim exists: who can use the service, then the property. */
export const startFlowConfig: JourneyFlowConfig = {
  basePath: MAKE_A_CLAIM_START_ROUTE,
  journeyName: MAKE_A_CLAIM_JOURNEY,
  entryStepIdAtBasePath: 'start',
  stepOrder: ['start', 'claimant-type', 'not-private-landlord', 'trespass', 'trespass-ineligible'],
  steps: {
    start: { requiresAuth: false, defaultNext: 'claimant-type' },
    'claimant-type': {
      requiresAuth: false,
      previousStep: 'start',
      routes: [
        { condition: answered('claimantType', 'PRIVATE_LANDLORD'), nextStep: 'trespass' },
        { nextStep: 'not-private-landlord' },
      ],
    },
    'not-private-landlord': {
      requiresAuth: false,
      previousStep: 'claimant-type',
    },
    trespass: {
      dependencies: ['claimant-type'],
      previousStep: 'claimant-type',
      routes: [
        { condition: answered('isTrespass', 'yes'), nextStep: 'trespass-ineligible' },
        { nextStep: 'property-address' },
      ],
    },
    'trespass-ineligible': { previousStep: 'trespass' },
  },
};
