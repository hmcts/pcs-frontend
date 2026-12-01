import { step as claimantType } from './claimant-type';
import { step as notPrivateLandlord } from './not-private-landlord';
import { step as propertyAddress } from './property-address';
import { step as propertyCountry } from './property-country';
import { step as propertyIneligible } from './property-ineligible';
import { step as propertyNoCourt } from './property-no-court';
import { step as start } from './start';
import { step as trespass } from './trespass';
import { step as trespassIneligible } from './trespass-ineligible';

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
  'property-country': propertyCountry,
};
