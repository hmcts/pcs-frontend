import { isWelshProperty } from '../propertyCountry';
import { EXIT_URL, INFO_TEMPLATE, createStartStep } from '../startStep';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Turns away a claimant who is not a private landlord. For a property in Wales it names a community landlord
 * instead of a registered provider of social housing. CONTENT TBC: the Wales paragraph (the design has no exit
 * frame for a community landlord; whether "private" stays is a question for the designer).
 */
export const step: StepDefinition = createStartStep({
  stepName: 'not-private-landlord',
  stepDir: __dirname,
  fields: [],
  customTemplate: INFO_TEMPLATE,
  extendGetContent: req => ({
    exitUrl: EXIT_URL,
    ...(isWelshProperty(req)
      ? {
          paragraphs: getTranslationFunction(
            req,
            'not-private-landlord',
            [],
            'makeAClaim'
          )('paragraphs_wales', { returnObjects: true }),
        }
      : {}),
  }),
});
