import { readClaim } from '../claimDraft';
import { longTextField } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep, isRendering } from '../formStep';
import { redirectWhenBlocked } from '../walesBlocks';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import {
  ESTATE_MANAGEMENT_GROUND,
  OTHER_GROUND,
  WALES_DISCRETIONARY_GROUNDS,
  WALES_ESTATE_MANAGEMENT_GROUNDS,
  WALES_MANDATORY_GROUNDS,
  walesMandatoryGroundsOffered,
} from '@services/citizenPossessionClaim.interface';

const noneChosen = (value: unknown): boolean => value === undefined || (Array.isArray(value) && value.length === 0);

const groundOptions = (grounds: readonly string[]) =>
  grounds.map(ground => ({ value: ground, translationKey: `makeAClaim:grounds.${ground}` }));

const estateManagementGrounds = {
  walesEstateManagementGrounds: {
    name: 'walesEstateManagementGrounds',
    type: 'checkbox' as const,
    required: true,
    legendClasses: 'govuk-fieldset__legend--s',
    translationKey: { label: 'estateManagement.legend' },
    errorMessage: 'errors.walesEstateManagementGrounds',
    options: groundOptions(WALES_ESTATE_MANAGEMENT_GROUNDS),
  },
};

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'wales-grounds',
  stepDir: __dirname,
  fields: [
    {
      name: 'walesDiscretionaryGrounds',
      type: 'checkbox',
      required: formData => noneChosen(formData.walesMandatoryGrounds),
      legendClasses: 'govuk-fieldset__legend--m',
      translationKey: { label: 'discretionary.legend', hint: 'discretionary.hint' },
      options: [
        ...groundOptions(WALES_DISCRETIONARY_GROUNDS).map(option =>
          option.value === ESTATE_MANAGEMENT_GROUND ? { ...option, subFields: estateManagementGrounds } : option
        ),
        {
          value: OTHER_GROUND,
          translationKey: 'makeAClaim:grounds.WALES_OTHER',
          subFields: {
            otherGroundsDetails: longTextField('otherGroundsDetails', {
              required: true,
              maxLength: FIELD_LIMITS.otherGroundsDetails,
              errorMessage: 'errors.otherGroundsDetails',
            }),
          },
        },
      ],
    },
    {
      name: 'walesMandatoryGrounds',
      type: 'checkbox',
      required: false,
      legendClasses: 'govuk-fieldset__legend--m',
      translationKey: { label: 'mandatory.legend', hint: 'mandatory.hint' },
      // A ground the contract does not offer (a page left open before the contract changed) is refused, not dropped
      validator: (value, _formData, _allData, req) => {
        const chosen = value === undefined ? [] : ([] as unknown[]).concat(value).map(String);
        const offered: readonly string[] = req ? walesMandatoryGroundsOffered(readClaim(req)) : WALES_MANDATORY_GROUNDS;
        return chosen.every(ground => offered.includes(ground)) || 'errors.walesMandatoryGroundNotOffered';
      },
      options: groundOptions(WALES_MANDATORY_GROUNDS),
    },
  ],
  extendGetContent: (req, formContent) => {
    if (isRendering(formContent)) {
      // A secure contract offers fewer mandatory grounds than a standard contract
      const offered: readonly string[] = walesMandatoryGroundsOffered(readClaim(req));
      const mandatory = formContent.fields.find(field => field.name === 'walesMandatoryGrounds')?.component;
      if (mandatory && Array.isArray(mandatory.items)) {
        mandatory.items = mandatory.items.filter((item: { value?: string }) => offered.includes(item.value ?? ''));
      }
    }
    return {};
  },
  // Ticking section 173/178 after saying a mandatory document is missing stops the claim here
  resolveRedirectAfterPost: redirectWhenBlocked('wales-grounds', 'MANDATORY_DOCUMENT_MISSING'),
});
