import type { Request } from 'express';

import { otherGroundsDetailsOf } from '../claimMapping';
import { longTextField } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';

import { getStepTranslations } from '@modules/steps';
import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import {
  DISCRETIONARY_GROUNDS_LISTED,
  MANDATORY_GROUNDS_LISTED,
  OTHER_GROUND,
} from '@services/citizenPossessionClaim.interface';

const noneChosen = (...values: unknown[]): boolean =>
  values.every(value => value === undefined || (Array.isArray(value) && value.length === 0));

/** The grounds page words the rent arrears grounds, and "Others", on its own, apart from the other pages. */
const SHORT_LABELLED: readonly string[] = ['GROUND_8', 'GROUND_10', 'GROUND_11', OTHER_GROUND];

const groundOption = (ground: string) => ({
  value: ground,
  translationKey: `makeAClaim:${SHORT_LABELLED.includes(ground) ? 'groundsOnList' : 'grounds'}.${ground}`,
});

/** Each group ends with "Others", which reveals a field for the details. */
const groupOptions = (grounds: readonly string[]) => [
  ...grounds.map(groundOption),
  {
    ...groundOption(OTHER_GROUND),
    subFields: {
      otherGroundsDetails: longTextField('otherGroundsDetails', {
        required: (_formData, _allData, req) => otherBoxes(req).every(box => !box),
        maxLength: FIELD_LIMITS.otherGroundsDetails,
        errorMessage: 'errors.otherGroundsDetails',
        validate: (_value, _formData, _allData, req) => {
          const combined = req ? otherGroundsDetailsOf(req.body ?? {}) : undefined;
          return combined && combined.length > FIELD_LIMITS.otherGroundsDetails
            ? String(
                (getStepTranslations(req!).errors as Record<string, string> | undefined)?.otherGroundsCombinedTooLong ??
                  ''
              )
            : undefined;
        },
      }),
    },
  },
];

/** Both boxes for the details of Others, as submitted. One group's box may be left empty when the other's is filled. */
const otherBoxes = (req: Request | undefined): (string | undefined)[] =>
  (['mandatoryGrounds', 'discretionaryGrounds'] as const).map(group => {
    const value = req?.body?.[`${group}.otherGroundsDetails`];
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  });

const group = (name: string, translationPrefix: string, grounds: readonly string[], extra: Partial<FormFieldConfig>) =>
  ({
    name,
    type: 'checkbox',
    required: false,
    legendClasses: 'govuk-fieldset__legend--m',
    translationKey: { label: `${translationPrefix}.legend`, hint: `${translationPrefix}.hint` },
    options: groupOptions(grounds),
    ...extra,
  }) as FormFieldConfig;

/** A mandatory and a discretionary group of grounds, each ending with "Others"; one ground in either is enough. */
export const groundsPageFields = (
  mandatory: readonly string[],
  discretionary: readonly string[]
): FormFieldConfig[] => [
  group('mandatoryGrounds', 'mandatory', mandatory, {
    required: formData => noneChosen(formData.discretionaryGrounds),
  }),
  group('discretionaryGrounds', 'discretionary', discretionary, {}),
];

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'other-grounds',
  stepDir: __dirname,
  fields: groundsPageFields(MANDATORY_GROUNDS_LISTED, DISCRETIONARY_GROUNDS_LISTED),
});
