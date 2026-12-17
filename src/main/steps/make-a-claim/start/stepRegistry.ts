import { step as agentIneligible } from './agent-ineligible';
import { step as checkYourAnswers } from './check-your-answers';
import { step as claimantType } from './claimant-type';
import { step as doYouNeedHelpPayingTheFee } from './do-you-need-help-paying-the-fee';
import { step as haveYouAlreadyAppliedForHelpWithFees } from './have-you-already-applied-for-help-with-fees';
import { step as litigationFriendIneligible } from './litigation-friend-ineligible';
import { step as notPrivateLandlord } from './not-private-landlord';
import { step as propertyAddress } from './property-address';
import { step as propertyCountry } from './property-country';
import { step as propertyIneligible } from './property-ineligible';
import { step as propertyNoCourt } from './property-no-court';
import { step as solicitorIneligible } from './solicitor-ineligible';
import { step as start } from './start';
import { step as trespass } from './trespass';
import { step as trespassIneligible } from './trespass-ineligible';
import { step as whoIsClaiming } from './who-is-claiming';
import { step as youNeedToApplyForHelpWithYourClaimFee } from './you-need-to-apply-for-help-with-your-claim-fee';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const startStepRegistry: Record<string, StepDefinition> = {
  start,
  'claimant-type': claimantType,
  'not-private-landlord': notPrivateLandlord,
  trespass,
  'trespass-ineligible': trespassIneligible,
  'property-address': propertyAddress,
  'property-ineligible': propertyIneligible,
  'property-no-court': propertyNoCourt,
  'who-is-claiming': whoIsClaiming,
  'solicitor-ineligible': solicitorIneligible,
  'litigation-friend-ineligible': litigationFriendIneligible,
  'agent-ineligible': agentIneligible,
  'do-you-need-help-paying-the-fee': doYouNeedHelpPayingTheFee,
  'have-you-already-applied-for-help-with-fees': haveYouAlreadyAppliedForHelpWithFees,
  'you-need-to-apply-for-help-with-your-claim-fee': youNeedToApplyForHelpWithYourClaimFee,
  'check-your-answers': checkYourAnswers,
  'property-country': propertyCountry,
};
