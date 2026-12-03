import type { Request } from 'express';

import { type FormBody, oneOf, text } from './formValues';

import type { CcdCaseAddress } from '@services/ccdCase.interface';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

/**
 * How each make a claim page reads its answers from the saved claim and writes them back. Every translation
 * between the form and pcs-api's `citizenPossessionClaim` happens here.
 */
interface StepMapping {
  toForm?: (claim: CitizenPossessionClaim, req: Request) => FormBody;
  fromForm?: (claim: CitizenPossessionClaim, body: FormBody, req: Request) => void;
  isAnswered?: (claim: CitizenPossessionClaim, req: Request) => boolean;
}

export const ORGANISATION_TYPES = ['INDIVIDUAL', 'ORGANISATION'] as const;

export function propertyAddressOf(req: Request): CcdCaseAddress | undefined {
  const data = req.res?.locals.validatedCase?.data;
  return data?.citizenPossessionClaim?.propertyAddress ?? data?.propertyAddress;
}

function setNested<K extends keyof CitizenPossessionClaim>(
  claim: CitizenPossessionClaim,
  key: K,
  update: (value: NonNullable<CitizenPossessionClaim[K]>) => void
): void {
  const value = { ...((claim[key] ?? {}) as object) } as NonNullable<CitizenPossessionClaim[K]>;
  update(value);
  claim[key] = value;
}

export const claimMappings: Record<string, StepMapping> = {
  'individual-or-organisation': {
    toForm: claim => ({ individualOrOrganisation: claim.claimant?.individualOrOrganisation }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.individualOrOrganisation = oneOf(body.individualOrOrganisation, ORGANISATION_TYPES);
      }),
    isAnswered: claim => claim.claimant?.individualOrOrganisation !== undefined,
  },

  'claimant-name': {
    toForm: claim => ({ firstName: claim.claimant?.firstName, lastName: claim.claimant?.lastName }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.firstName = text(body.firstName);
        claimant.lastName = text(body.lastName);
      }),
    isAnswered: claim => Boolean(claim.claimant?.firstName && claim.claimant?.lastName),
  },

  'organisation-name': {
    toForm: claim => ({ organisationName: claim.claimant?.organisationName }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.organisationName = text(body.organisationName);
      }),
    isAnswered: claim => Boolean(claim.claimant?.organisationName),
  },
};
