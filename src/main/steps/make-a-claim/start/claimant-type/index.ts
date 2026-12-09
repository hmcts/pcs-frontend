import type { Request } from 'express';

import { radioQuestion } from '../../fieldBuilders';
import { isWelshProperty } from '../propertyCountry';
import { createStartStep } from '../startStep';

import type { BuiltFormContent } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

type RadioItem = { value?: string };

/**
 * The claimant types offered for the country the property is in. A property in Wales is offered a registered
 * community landlord, the Welsh equivalent of a registered provider of social housing (HDPI-10222).
 */
const CLAIMANT_TYPES = {
  England: ['PRIVATE_LANDLORD', 'SOCIAL_LANDLORD', 'MORTGAGE_LENDER'],
  Wales: ['PRIVATE_LANDLORD', 'COMMUNITY_LANDLORD', 'MORTGAGE_LENDER'],
};

export const offeredClaimantTypes = (req: Request): string[] =>
  isWelshProperty(req) ? CLAIMANT_TYPES.Wales : CLAIMANT_TYPES.England;

export const step: StepDefinition = createStartStep({
  stepName: 'claimant-type',
  stepDir: __dirname,
  fields: [
    radioQuestion('claimantType', ['PRIVATE_LANDLORD', 'SOCIAL_LANDLORD', 'COMMUNITY_LANDLORD', 'MORTGAGE_LENDER'], {
      validator: (value, _formData, _allData, req) =>
        (req !== undefined && offeredClaimantTypes(req).includes(String(value))) || 'errors.claimantType',
    }),
  ],
  extendGetContent: (req: Request, formContent: BuiltFormContent) => {
    const question = formContent.fields?.find(field => field.name === 'claimantType')?.component as
      | { items?: RadioItem[] }
      | undefined;
    if (question?.items) {
      const offered = offeredClaimantTypes(req);
      question.items = question.items.filter(item => offered.includes(String(item.value)));
    }
    return {};
  },
});
