import type { Request } from 'express';

import { FIELD_LIMITS } from './fieldLimits';
import {
  type FormBody,
  addressFromBody,
  addressToForm,
  fromYesNo,
  isCompleteAddress,
  oneOf,
  text,
  toYesNo,
} from './formValues';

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

export function accountEmailOf(req: Request): string | undefined {
  return text(req.session?.user?.email);
}

/** The account's email when it is short enough for pcs-api to keep. */
export function usableAccountEmailOf(req: Request): string | undefined {
  const email = accountEmailOf(req);
  return email && email.length <= FIELD_LIMITS.emailAddress ? email : undefined;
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

  'claimant-address': {
    toForm: claim => addressToForm(claim.claimant?.address, 'claimant'),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.address = addressFromBody(body, 'claimant');
      }),
    isAnswered: claim => isCompleteAddress(claim.claimant?.address),
  },

  'claimant-email': {
    toForm: (claim, req) => {
      const { contactByEmail, emailAddress } = claim.claimant ?? {};
      return contactByEmail === 'NO' || !usableAccountEmailOf(req)
        ? { useAccountEmail: 'no', 'useAccountEmail.emailAddress': emailAddress }
        : { useAccountEmail: fromYesNo(contactByEmail) };
    },
    fromForm: (claim, body, req) =>
      setNested(claim, 'claimant', claimant => {
        claimant.contactByEmail = toYesNo(body.useAccountEmail);
        if (claimant.contactByEmail === 'YES' && !usableAccountEmailOf(req)) {
          claimant.contactByEmail = undefined;
        }
        claimant.emailAddress =
          claimant.contactByEmail === 'YES'
            ? usableAccountEmailOf(req)
            : claimant.contactByEmail === 'NO'
              ? text(body['useAccountEmail.emailAddress'])
              : undefined;
      }),
    isAnswered: claim => Boolean(claim.claimant?.emailAddress),
  },

  'claimant-phone': {
    toForm: claim => ({
      contactByPhone: fromYesNo(claim.claimant?.contactByPhone),
      'contactByPhone.phoneNumber': claim.claimant?.phoneNumber,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.contactByPhone = toYesNo(body.contactByPhone);
        claimant.phoneNumber = claimant.contactByPhone === 'YES' ? text(body['contactByPhone.phoneNumber']) : undefined;
      }),
    isAnswered: claim => {
      const { contactByPhone, phoneNumber } = claim.claimant ?? {};
      return contactByPhone === 'NO' || (contactByPhone === 'YES' && Boolean(phoneNumber));
    },
  },

  'claimant-text-message': {
    toForm: claim => ({
      contactByText: fromYesNo(claim.claimant?.contactByText),
      'contactByText.textMessageNumber': claim.claimant?.textMessageNumber,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.contactByText = toYesNo(body.contactByText);
        claimant.textMessageNumber =
          claimant.contactByText === 'YES' ? text(body['contactByText.textMessageNumber']) : undefined;
      }),
    isAnswered: claim => {
      const { contactByText, textMessageNumber } = claim.claimant ?? {};
      return contactByText === 'NO' || (contactByText === 'YES' && Boolean(textMessageNumber));
    },
  },

  'multiple-claimants': {
    toForm: claim => ({ multipleClaimants: fromYesNo(claim.claimant?.multipleClaimants) }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.multipleClaimants = toYesNo(body.multipleClaimants);
      }),
    // Yes is answered once the other claimants are, which the additional claimant pages ask about.
    isAnswered: claim => claim.claimant?.multipleClaimants === 'NO',
  },
};
