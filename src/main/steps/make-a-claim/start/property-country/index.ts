import type { Request } from 'express';

import { radioQuestion } from '../../fieldBuilders';
import {
  PROPERTY_INELIGIBLE_URL,
  WALES_CLAIMANT_TYPE_URL,
  WHO_IS_CLAIMING_URL,
  createClaimFromStartAnswers,
} from '../createClaim';
import { offeredCountries, propertyCountry } from '../propertyCountry';
import { propertyEligibilityRedirect } from '../propertyEligibility';
import { createStartStep } from '../startStep';

import { getFormData, getTranslationFunction } from '@modules/steps';
import type { BuiltFormContent } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

type RadioItem = { value?: string; text?: string; checked?: boolean };

export const step: StepDefinition = createStartStep({
  stepName: 'property-country',
  stepDir: __dirname,
  fields: [
    radioQuestion('legislativeCountry', ['England', 'Wales', 'Scotland'], {
      validator: (value, _formData, _allData, req) =>
        (req !== undefined && offeredCountries(req).includes(String(value))) || 'errors.legislativeCountry',
    }),
  ],
  invalidates: ['wales-claimant-type'],
  extendGetContent: (req: Request, formContent: BuiltFormContent) => {
    const countries = offeredCountries(req);
    const t = getTranslationFunction(req);
    const question = formContent.fields?.find(field => field.name === 'legislativeCountry')?.component as
      { items?: RadioItem[] } | undefined;
    if (question?.items) {
      const items = question.items;
      const chosen = getFormData(req, 'property-country').legislativeCountry;
      question.items = countries.map(
        country =>
          items.find(item => item.value === country) ?? { value: country, text: country, checked: chosen === country }
      );
    }
    const last = countries[countries.length - 1];
    const list = countries.length > 1 ? `${countries.slice(0, -1).join(', ')} ${t('conjunction')} ${last}` : last;
    return { countries: list, pageTitle: t('pageTitle', { countries: list }) };
  },
  beforeRedirect: async req => {
    const country = req.body?.legislativeCountry;
    if (typeof country !== 'string' || !offeredCountries(req).includes(country)) {
      return;
    }
    const redirect = await propertyEligibilityRedirect(req, country);
    if (redirect && redirect !== WALES_CLAIMANT_TYPE_URL) {
      return req.res?.redirect(303, redirect);
    }
    // The journey follows the country pcs-api found, which is the claimant's choice only for a cross-border postcode
    const checked = propertyCountry(req);
    if (checked !== 'England' && checked !== 'Wales') {
      return req.res?.redirect(303, PROPERTY_INELIGIBLE_URL);
    }
    if (checked === 'Wales') {
      return req.res?.redirect(303, WALES_CLAIMANT_TYPE_URL);
    }
    const claimingForThemselves = getFormData(req, 'who-is-claiming').whoIsClaiming === 'MYSELF';
    req.res?.redirect(303, claimingForThemselves ? await createClaimFromStartAnswers(req) : WHO_IS_CLAIMING_URL);
  },
});
