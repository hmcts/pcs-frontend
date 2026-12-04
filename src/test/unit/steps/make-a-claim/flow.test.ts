import type { Request } from 'express';

import { getNextStep } from '../../../../main/modules/steps/flow';
import { startFlowConfig } from '../../../../main/steps/make-a-claim/start/flow.config';

describe('before the claim exists', () => {
  const nextFrom = (step: string, answers: Record<string, unknown>) =>
    getNextStep({} as Request, step, startFlowConfig, {}, answers);

  it.each([
    ['claimant-type', { claimantType: 'PRIVATE_LANDLORD' }, 'trespass'],
    ['claimant-type', { claimantType: 'SOCIAL_LANDLORD' }, 'not-private-landlord'],
    ['claimant-type', { claimantType: 'MORTGAGE_LENDER' }, 'not-private-landlord'],
    ['trespass', { isTrespass: 'yes' }, 'trespass-ineligible'],
    ['trespass', { isTrespass: 'no' }, 'property-address'],
    ['property-address', {}, 'who-is-claiming'],
    ['who-is-claiming', { whoIsClaiming: 'MYSELF' }, 'check-your-answers'],
    ['who-is-claiming', { whoIsClaiming: 'SOLICITOR' }, 'solicitor-ineligible'],
    ['who-is-claiming', { whoIsClaiming: 'LITIGATION_FRIEND' }, 'litigation-friend-ineligible'],
    ['who-is-claiming', { whoIsClaiming: 'AGENT' }, 'agent-ineligible'],
    ['property-country', { legislativeCountry: 'Wales' }, 'wales-claimant-type'],
    ['property-country', { legislativeCountry: 'England' }, 'who-is-claiming'],
    ['start', {}, 'claimant-type'],
  ])('goes from %s with %j to %s', async (step, answers, expected) => {
    await expect(nextFrom(step, answers)).resolves.toBe(expected);
  });
});
