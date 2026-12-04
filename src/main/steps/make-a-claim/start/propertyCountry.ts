import type { Request } from 'express';
import type { TFunction } from 'i18next';

import { getAllFormData } from '@modules/steps';
import type { LegislativeCountry } from '@services/citizenPossessionClaim.interface';

/** Where the session keeps the country pcs-api's property check found the property in. */
export const PROPERTY_CHECK = 'property-eligibility';

const DEFAULT_COUNTRIES = ['England', 'Wales'];

/** The countries the claimant chooses between for a cross-border postcode, in the order pcs-api gave them. */
export function offeredCountries(req: Request): string[] {
  const offered = getAllFormData(req)[PROPERTY_CHECK]?.legislativeCountries;
  return Array.isArray(offered) && offered.length > 0 ? (offered as string[]) : DEFAULT_COUNTRIES;
}

/** The country the property is in, as the property check found it, or as the claimant chose it. */
export function propertyCountry(req: Request): LegislativeCountry | undefined {
  const answers = getAllFormData(req);
  return (answers[PROPERTY_CHECK]?.legislativeCountry ?? answers['property-country']?.legislativeCountry) as
    LegislativeCountry | undefined;
}

export const isWelshProperty = (req: Request): boolean => propertyCountry(req) === 'Wales';

/** Whether the claimant was turned away by the Wales claimant type question rather than the England one. */
export const turnedAwayInWales = (req: Request): boolean => {
  const walesClaimantType = getAllFormData(req)['wales-claimant-type']?.walesClaimantType;
  return walesClaimantType !== undefined && walesClaimantType !== 'PRIVATE_LANDLORD';
};

/** The offered countries as the question names them, such as "England or Wales". */
export function offeredCountriesText(req: Request, t: TFunction): string {
  const countries = offeredCountries(req);
  const last = countries[countries.length - 1];
  return countries.length > 1 ? `${countries.slice(0, -1).join(', ')} ${t('conjunction')} ${last}` : last;
}
