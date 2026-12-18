import config from 'config';

import { http } from '@modules/http';
import type { ClaimSummary } from '@services/ccdCase.interface';
import type { LegislativeCountry } from '@services/citizenPossessionClaim.interface';

function getBaseUrl(): string {
  return config.get('api.url');
}

export const getRootGreeting = async (): Promise<string> => {
  const pcsApiURL = getBaseUrl();
  const response = await http.get<string>(pcsApiURL);
  return response.data;
};

export type AccessCodeValidationError = 'not_found' | 'expired' | 'already_used' | 'mismatch' | 'unknown';
export type AccessCodeValidationResult =
  | { valid: true }
  | { valid: false; error: AccessCodeValidationError }
  | { valid: false; error: 'too_many_attempts'; retryAfter?: string };

export const validateAccessCode = async (
  accessToken: string,
  caseId: string,
  accessCode: string
): Promise<AccessCodeValidationResult> => {
  const pcsApiURL = getBaseUrl();
  const normalizedCaseId = caseId.trim().replace(/-/g, '');
  if (!/^\d{16,20}$/.test(normalizedCaseId)) {
    return { valid: false, error: 'not_found' };
  }
  const encodedCaseId = encodeURIComponent(normalizedCaseId);
  try {
    const response = await http.post(
      `${pcsApiURL}/cases/${encodedCaseId}/validate-access-code`,
      { accessCode },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        validateStatus: () => true,
      }
    );

    if (response.status >= 200 && response.status < 300) {
      return { valid: true };
    }

    switch (response.status) {
      case 429: {
        const retryAfter = response.headers?.['retry-after'];
        return { valid: false, error: 'too_many_attempts', retryAfter: retryAfter ? String(retryAfter) : undefined };
      }
      case 404:
        return { valid: false, error: 'not_found' };
      case 410:
        return { valid: false, error: 'expired' };
      case 409:
        return { valid: false, error: 'already_used' };
      case 422:
      case 400:
        return { valid: false, error: 'mismatch' };
      default:
        return { valid: false, error: 'unknown' };
    }
  } catch {
    return { valid: false, error: 'unknown' };
  }
};

/** Whether pcs-api can take a private landlord's claim for a property, by its postcode. */
export type PropertyEligibilityStatus =
  'ELIGIBLE' | 'NOT_ENGLAND_OR_WALES' | 'NO_COURT' | 'LEGISLATIVE_COUNTRY_REQUIRED';

const PROPERTY_ELIGIBILITY_STATUSES: PropertyEligibilityStatus[] = [
  'ELIGIBLE',
  'NOT_ENGLAND_OR_WALES',
  'NO_COURT',
  'LEGISLATIVE_COUNTRY_REQUIRED',
];

export interface PropertyEligibility {
  status: PropertyEligibilityStatus;
  /** The country an eligible property is in. */
  legislativeCountry?: LegislativeCountry;
  /** The countries a cross-border postcode covers, in the order to offer them, when the country must be chosen. */
  legislativeCountries?: string[];
}

const LEGISLATIVE_COUNTRIES: LegislativeCountry[] = ['England', 'Wales'];

export const getPropertyEligibility = async (
  accessToken: string,
  postcode: string,
  legislativeCountry?: string
): Promise<PropertyEligibility> => {
  const response = await http.get<{
    status?: PropertyEligibilityStatus;
    legislativeCountry?: LegislativeCountry;
    legislativeCountries?: unknown;
  }>(`${getBaseUrl()}/cases/citizen-claims/property-eligibility`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { postcode, ...(legislativeCountry ? { legislativeCountry } : {}) },
  });
  const status = response.data?.status;
  const country = response.data?.legislativeCountry;
  if (
    !status ||
    !PROPERTY_ELIGIBILITY_STATUSES.includes(status) ||
    (status === 'ELIGIBLE' && (!country || !LEGISLATIVE_COUNTRIES.includes(country)))
  ) {
    throw new Error('Unexpected response from property-eligibility endpoint');
  }
  if (status === 'ELIGIBLE') {
    return { status, legislativeCountry: country };
  }
  const countries = response.data?.legislativeCountries;
  if (
    status === 'LEGISLATIVE_COUNTRY_REQUIRED' &&
    Array.isArray(countries) &&
    countries.length > 0 &&
    countries.every(name => typeof name === 'string' && name.trim() !== '')
  ) {
    return { status, legislativeCountries: countries };
  }
  return { status };
};

export const getCitizenClaims = async (accessToken: string): Promise<ClaimSummary[]> => {
  const response = await http.get<ClaimSummary[]>(`${getBaseUrl()}/cases/citizen-claims`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!Array.isArray(response.data)) {
    throw new Error('Unexpected response from citizen-claims endpoint');
  }
  return response.data;
};

/** The fee to issue a possession claim, as the fees register holds it. */
export interface ClaimIssueFee {
  /** Pounds with two decimal places, e.g. 404.00. */
  amount: string;
  code: string;
  version: number;
}

/** Needs only the service token, so it works before the citizen signs in. */
export const getClaimIssueFee = async (): Promise<ClaimIssueFee> => {
  const response = await http.get<Partial<ClaimIssueFee>>(`${getBaseUrl()}/fees/claim-issue`);
  const { amount, code, version } = response.data ?? {};
  if (typeof amount !== 'string' || !/^\d+(\.\d+)?$/.test(amount) || typeof code !== 'string') {
    throw new Error('Unexpected response from claim-issue fee endpoint');
  }
  return { amount, code, version: Number(version) };
};
