import type { Request } from 'express';

import { MAKE_A_CLAIM_START_ROUTE } from '../../../constants/makeAClaimRoutes';
import { MAKE_A_CLAIM_JOURNEY } from '../flow.config';

import { getFormData } from '@modules/steps';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';

export { MAKE_A_CLAIM_START_ROUTE };

export const HAVE_YOU_APPLIED_URL = `${MAKE_A_CLAIM_START_ROUTE}/have-you-already-applied-for-help-with-fees`;

const answered =
  (field: string, value: string) =>
  async (_req: Request, _formData: Record<string, unknown>, currentStepData: Record<string, unknown>) =>
    currentStepData[field] === value;

/** Whether the claimant said before the claim exists that they need help paying the claim fee. */
export const startAnswersNeedHelpWithFees = (req: Request): boolean =>
  getFormData(req, 'do-you-need-help-paying-the-fee').helpWithFeesNeeded === 'yes';

/**
 * The questions asked before a claim exists: trespass, then the property, then who the claimant is, then whether they
 * need help paying the claim fee. The claimant type comes after the property check, so that a property in Wales is
 * offered the Wales claimant types. The claim is created once the claimant confirms their answers, which cannot be
 * changed after that.
 */
export const startFlowConfig: JourneyFlowConfig = {
  basePath: MAKE_A_CLAIM_START_ROUTE,
  journeyName: MAKE_A_CLAIM_JOURNEY,
  entryStepIdAtBasePath: 'start',
  stepOrder: [
    'start',
    'trespass',
    'trespass-ineligible',
    'property-address',
    'property-ineligible',
    'property-no-court',
    'property-country',
    'claimant-type',
    'not-private-landlord',
    'who-is-claiming',
    'solicitor-ineligible',
    'litigation-friend-ineligible',
    'agent-ineligible',
    'do-you-need-help-paying-the-fee',
    'have-you-already-applied-for-help-with-fees',
    'you-need-to-apply-for-help-with-your-claim-fee',
    'check-your-answers',
  ],
  steps: {
    start: { requiresAuth: false, defaultNext: 'trespass' },
    trespass: {
      previousStep: 'start',
      routes: [
        { condition: answered('isTrespass', 'yes'), nextStep: 'trespass-ineligible' },
        { nextStep: 'property-address' },
      ],
    },
    'trespass-ineligible': { previousStep: 'trespass' },
    'property-address': { dependencies: ['trespass'], previousStep: 'trespass', defaultNext: 'claimant-type' },
    'property-ineligible': { previousStep: 'property-address' },
    'property-no-court': { previousStep: 'property-address' },
    'property-country': {
      dependencies: ['property-address'],
      previousStep: 'property-address',
      defaultNext: 'claimant-type',
    },
    'claimant-type': {
      dependencies: ['property-address'],
      previousStep: (req: Request) =>
        getFormData(req, 'property-country').legislativeCountry ? 'property-country' : 'property-address',
      routes: [
        { condition: answered('claimantType', 'PRIVATE_LANDLORD'), nextStep: 'who-is-claiming' },
        { nextStep: 'not-private-landlord' },
      ],
    },
    'not-private-landlord': { previousStep: 'claimant-type' },
    'who-is-claiming': {
      dependencies: ['claimant-type'],
      previousStep: 'claimant-type',
      routes: [
        { condition: answered('whoIsClaiming', 'AGENT'), nextStep: 'agent-ineligible' },
        { condition: answered('whoIsClaiming', 'SOLICITOR'), nextStep: 'solicitor-ineligible' },
        { condition: answered('whoIsClaiming', 'LITIGATION_FRIEND'), nextStep: 'litigation-friend-ineligible' },
        { nextStep: 'do-you-need-help-paying-the-fee' },
      ],
    },
    'solicitor-ineligible': { previousStep: 'who-is-claiming' },
    'litigation-friend-ineligible': { previousStep: 'who-is-claiming' },
    'agent-ineligible': { previousStep: 'who-is-claiming' },
    'do-you-need-help-paying-the-fee': {
      dependencies: ['who-is-claiming'],
      previousStep: 'who-is-claiming',
      routes: [
        { condition: answered('helpWithFeesNeeded', 'yes'), nextStep: 'have-you-already-applied-for-help-with-fees' },
        { nextStep: 'check-your-answers' },
      ],
    },
    'have-you-already-applied-for-help-with-fees': {
      dependencies: ['do-you-need-help-paying-the-fee'],
      previousStep: 'do-you-need-help-paying-the-fee',
      routes: [
        {
          condition: answered('alreadyAppliedForHwf', 'no'),
          nextStep: 'you-need-to-apply-for-help-with-your-claim-fee',
        },
        { nextStep: 'check-your-answers' },
      ],
    },
    'you-need-to-apply-for-help-with-your-claim-fee': { previousStep: 'have-you-already-applied-for-help-with-fees' },
    'check-your-answers': {
      previousStep: (req: Request) =>
        startAnswersNeedHelpWithFees(req)
          ? 'have-you-already-applied-for-help-with-fees'
          : 'do-you-need-help-paying-the-fee',
    },
  },
};
