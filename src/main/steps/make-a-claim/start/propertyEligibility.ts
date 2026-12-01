import type { Request } from 'express';

import { getUserToken } from '../../utils/userRole';
import { addressFromBody } from '../formValues';

import {
  PROPERTY_COUNTRY_URL,
  PROPERTY_INELIGIBLE_URL,
  PROPERTY_NO_COURT_URL,
  WALES_CLAIMANT_TYPE_URL,
} from './createClaim';
import { PROPERTY_CHECK } from './propertyCountry';

import { getAllFormData, getFormData, setFormData } from '@modules/steps';
import { type PropertyEligibilityStatus, getPropertyEligibility } from '@services/pcsApi/pcsApiService';

const STATUS_REDIRECTS: Partial<Record<PropertyEligibilityStatus, string>> = {
  NOT_ENGLAND_OR_WALES: PROPERTY_INELIGIBLE_URL,
  NO_COURT: PROPERTY_NO_COURT_URL,
  LEGISLATIVE_COUNTRY_REQUIRED: PROPERTY_COUNTRY_URL,
};

/**
 * Checks the property with pcs-api as soon as the claimant gives it, rather than when the claim is created, and
 * keeps the country it is in, or the countries to choose between. Gives where to send a claimant whose property cannot be claimed for or needs its
 * country choosing, and the Wales questions for a property in Wales. Undefined for a property in England.
 */
export async function propertyEligibilityRedirect(
  req: Request,
  legislativeCountry?: string
): Promise<string | undefined> {
  const offeredBefore = getAllFormData(req)[PROPERTY_CHECK]?.legislativeCountries;
  const postcode = addressFromBody(getFormData(req, 'property-address'), 'property')?.PostCode;
  if (!postcode) {
    delete getAllFormData(req)[PROPERTY_CHECK];
    return undefined;
  }
  const eligibility = await getPropertyEligibility(getUserToken(req), postcode, legislativeCountry);
  delete getAllFormData(req)[PROPERTY_CHECK];
  // Asked again with the claimant's choice, the check no longer lists the countries, but going back to the question must.
  const legislativeCountries = eligibility.legislativeCountries ?? (legislativeCountry ? offeredBefore : undefined);
  if (eligibility.legislativeCountry || legislativeCountries) {
    setFormData(req, PROPERTY_CHECK, {
      ...(eligibility.legislativeCountry ? { legislativeCountry: eligibility.legislativeCountry } : {}),
      ...(legislativeCountries ? { legislativeCountries } : {}),
    });
  }
  return (
    STATUS_REDIRECTS[eligibility.status] ??
    (eligibility.legislativeCountry === 'Wales' ? WALES_CLAIMANT_TYPE_URL : undefined)
  );
}
