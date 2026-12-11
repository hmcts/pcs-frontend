import type { Request } from 'express';

import { radioQuestion } from '../../fieldBuilders';
import { forgetUnofferedClaimantType } from '../claimant-type';
import { CHECK_YOUR_ANSWERS_URL, CLAIMANT_TYPE_URL, PROPERTY_INELIGIBLE_URL } from '../createClaim';
import { offeredCountries, offeredCountriesText, propertyCountry } from '../propertyCountry';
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
    const list = offeredCountriesText(req, t);
    return { countries: list, pageTitle: t('pageTitle', { countries: list }) };
  },
  beforeRedirect: async req => {
    const country = req.body?.legislativeCountry;
    if (typeof country !== 'string' || !offeredCountries(req).includes(country)) {
      return;
    }
    const redirect = await propertyEligibilityRedirect(req, country);
    if (redirect) {
      return req.res?.redirect(303, redirect);
    }
    // The journey follows the country pcs-api found, which is the claimant's choice only for a cross-border postcode
    const checked = propertyCountry(req);
    if (checked !== 'England' && checked !== 'Wales') {
      return req.res?.redirect(303, PROPERTY_INELIGIBLE_URL);
    }
    forgetUnofferedClaimantType(req);
    // The claimant type is asked after the country, since a property in Wales is offered other types
    const answeredAfter =
      getFormData(req, 'claimant-type').claimantType === 'PRIVATE_LANDLORD' &&
      getFormData(req, 'who-is-claiming').whoIsClaiming === 'MYSELF';
    req.res?.redirect(303, answeredAfter ? CHECK_YOUR_ANSWERS_URL : CLAIMANT_TYPE_URL);
  },
});
