import { ADDRESS_TEMPLATE, addressContent, addressFields } from '../../addressFields';
import { forgetUnofferedClaimantType } from '../claimant-type';
import { propertyEligibilityRedirect } from '../propertyEligibility';
import { createStartStep } from '../startStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createStartStep({
  stepName: 'property-address',
  stepDir: __dirname,
  customTemplate: ADDRESS_TEMPLATE,
  invalidates: ['property-country'],
  fields: addressFields('property'),
  beforeRedirect: async req => {
    const redirect = await propertyEligibilityRedirect(req);
    forgetUnofferedClaimantType(req);
    if (redirect) {
      req.res?.redirect(303, redirect);
    }
  },
  extendGetContent: (req, formContent) => addressContent(req, 'property', formContent),
});
