import { randomUUID } from 'crypto';

import type { Request } from 'express';

import { FIELD_LIMITS } from './fieldLimits';
import {
  type FormBody,
  addressFromBody,
  addressToForm,
  fromYesNo,
  indexFromQuery,
  isCompleteAddress,
  oneOf,
  text,
  toYesNo,
} from './formValues';

import type { CcdCaseAddress, CcdCollectionItem } from '@services/ccdCase.interface';
import type {
  CitizenAdditionalClaimant,
  CitizenDefendant,
  CitizenPossessionClaim,
} from '@services/citizenPossessionClaim.interface';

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

/** The prefix of the additional claimant address page's fields. */
export const ADDITIONAL_CLAIMANT_ADDRESS = 'additionalClaimant';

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

/** The defendant or additional claimant a page is about: ?index=n, or the first. */
export function itemIndexFromQuery(req: Request): number {
  return indexFromQuery(req.query?.index) ?? 0;
}

interface ItemTypes {
  defendants: CitizenDefendant;
  additionalClaimants: CitizenAdditionalClaimant;
}

function itemAt<K extends keyof ItemTypes>(
  claim: CitizenPossessionClaim,
  key: K,
  index: number
): ItemTypes[K] | undefined {
  return (claim[key] as CcdCollectionItem<ItemTypes[K]>[] | undefined)?.[index]?.value;
}

/**
 * Updates the item at `index`, adding a new one when `index` is past the end and the page gave it an answer.
 * Returns whether an item was added.
 */
function updateItem<K extends keyof ItemTypes>(
  claim: CitizenPossessionClaim,
  key: K,
  index: number,
  update: (item: ItemTypes[K]) => void
): boolean {
  const items = [...((claim[key] ?? []) as CcdCollectionItem<ItemTypes[K]>[])];
  const position = Math.min(index, items.length);
  const adding = position === items.length;
  const existing = items[position] ?? { id: newItemId(), value: {} as ItemTypes[K] };
  const value = { ...existing.value };
  update(value);
  if (adding && Object.values(value).every(answer => answer === undefined)) {
    return false;
  }
  items[position] = { ...existing, value };
  (claim as Record<K, unknown>)[key] = items;
  return adding;
}

/** Updates the additional claimant ?index= names; adding one means the claimant may have more to add. */
function updateAdditionalClaimant(
  claim: CitizenPossessionClaim,
  req: Request,
  update: (claimant: CitizenAdditionalClaimant) => void
): void {
  if (updateItem(claim, 'additionalClaimants', itemIndexFromQuery(req), update)) {
    claim.additionalClaimantsConfirmed = 'NO';
  }
}

export const defendantNameAnswered = (defendant: CitizenDefendant | undefined): boolean =>
  defendant?.nameKnown === 'NO' ||
  (defendant?.nameKnown === 'YES' && Boolean(defendant.firstName && defendant.lastName));

export const defendantAddressAnswered = (defendant: CitizenDefendant | undefined): boolean =>
  defendant?.addressKnown !== undefined &&
  (defendant.addressKnown === 'NO' ||
    defendant.addressSameAsProperty === 'YES' ||
    (defendant.addressSameAsProperty === 'NO' && isCompleteAddress(defendant.address)));

/** Whether every question has been answered for an additional claimant. */
export function additionalClaimantAnswered(claimant: CitizenAdditionalClaimant | undefined): boolean {
  if (!claimant?.individualOrOrganisation) {
    return false;
  }
  const named =
    claimant.individualOrOrganisation === 'INDIVIDUAL'
      ? Boolean(claimant.firstName && claimant.lastName)
      : Boolean(claimant.organisationName);
  return (
    named &&
    isCompleteAddress(claimant.address) &&
    claimant.emailAddress !== undefined &&
    (claimant.contactByPhone === 'NO' || (claimant.contactByPhone === 'YES' && Boolean(claimant.phoneNumber))) &&
    (claimant.contactByText === 'NO' || (claimant.contactByText === 'YES' && Boolean(claimant.textMessageNumber)))
  );
}

/** The additional claimant to ask about next: the first not fully answered, else a new one. */
export function nextAdditionalClaimantIndex(claim: CitizenPossessionClaim): number {
  const claimants = claim.additionalClaimants ?? [];
  const unanswered = claimants.findIndex(claimant => !additionalClaimantAnswered(claimant.value));
  return unanswered === -1 ? claimants.length : unanswered;
}

/**
 * The item a remove page is about: by ?id=, so repeating the request once it is gone changes nothing, or by
 * position for an item saved before it had an id.
 */
export function itemIndexOf(req: Request, items: CcdCollectionItem<unknown>[] | undefined): number | undefined {
  const id = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (typeof id === 'string') {
    const index = (items ?? []).findIndex(item => item.id === id);
    return index === -1 ? undefined : index;
  }
  const index = indexFromQuery(req.query?.index);
  return index !== undefined && index < (items ?? []).length && !items?.[index]?.id ? index : undefined;
}

/** Removes a defendant after the first, for the defendants list's remove link. */
export function removeDefendant(claim: CitizenPossessionClaim, index: number): void {
  if (index > 0) {
    claim.defendants = (claim.defendants ?? []).filter((_, i) => i !== index);
  }
}

/** Removes an additional claimant; once none is left the claimant has no other claimants, which they are asked. */
function removeAdditionalClaimant(claim: CitizenPossessionClaim, index: number): void {
  claim.additionalClaimants = (claim.additionalClaimants ?? []).filter((_, i) => i !== index);
  if (!claim.additionalClaimants.length) {
    delete claim.additionalClaimants;
    setNested(claim, 'claimant', claimant => {
      claimant.multipleClaimants = 'NO';
    });
  }
}

/** A new collection item's id, which pcs-api keeps, so a page can name the item rather than its position. */
function newItemId(): string {
  return randomUUID();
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

/**
 * An optional answer: Save and continue with it blank answers it with nothing to add (an empty string), while
 * Save for later with it blank leaves it unanswered.
 */
function optionalText(value: unknown, body: FormBody): string | undefined {
  return body.action === 'saveForLater' ? text(value) : (text(value) ?? '');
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
    // Once another claimant has been added the question is asked again: only a No to that is shown back.
    toForm: claim =>
      claim.additionalClaimants?.some(claimant => additionalClaimantAnswered(claimant.value))
        ? claim.additionalClaimantsConfirmed === 'YES'
          ? { multipleClaimants: 'no' }
          : {}
        : { multipleClaimants: fromYesNo(claim.claimant?.multipleClaimants) },
    // Answering No after adding claimants means there are no more to add, so the answered ones stay.
    fromForm: (claim, body) => {
      const answered = toYesNo(body.multipleClaimants);
      if (answered === 'NO') {
        claim.additionalClaimants = (claim.additionalClaimants ?? []).filter(claimant =>
          additionalClaimantAnswered(claimant.value)
        );
      }
      if (answered) {
        claim.additionalClaimantsConfirmed = answered === 'NO' ? 'YES' : 'NO';
      }
      setNested(claim, 'claimant', claimant => {
        claimant.multipleClaimants = answered === 'NO' && claim.additionalClaimants?.length ? 'YES' : answered;
      });
    },
    isAnswered: claim =>
      claim.claimant?.multipleClaimants === 'NO' ||
      (claim.claimant?.multipleClaimants === 'YES' &&
        claim.additionalClaimantsConfirmed === 'YES' &&
        Boolean(claim.additionalClaimants?.length) &&
        (claim.additionalClaimants ?? []).every(claimant => additionalClaimantAnswered(claimant.value))),
  },

  'additional-claimant-type': {
    toForm: (claim, req) => ({
      individualOrOrganisation: itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.individualOrOrganisation,
    }),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.individualOrOrganisation = oneOf(body.individualOrOrganisation, ORGANISATION_TYPES);
      }),
  },

  'additional-claimant-name': {
    toForm: (claim, req) => {
      const claimant = itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req));
      return { firstName: claimant?.firstName, lastName: claimant?.lastName };
    },
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.firstName = text(body.firstName);
        claimant.lastName = text(body.lastName);
      }),
  },

  'additional-claimant-organisation-name': {
    toForm: (claim, req) => ({
      organisationName: itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.organisationName,
    }),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.organisationName = text(body.organisationName);
      }),
  },

  'additional-claimant-address': {
    toForm: (claim, req) =>
      addressToForm(
        itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.address,
        ADDITIONAL_CLAIMANT_ADDRESS
      ),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.address = addressFromBody(body, ADDITIONAL_CLAIMANT_ADDRESS);
      }),
  },

  'additional-claimant-email': {
    toForm: (claim, req) => ({
      emailAddress: itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.emailAddress,
    }),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.emailAddress = optionalText(body.emailAddress, body);
      }),
  },

  'additional-claimant-phone': {
    toForm: (claim, req) => {
      const claimant = itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req));
      return {
        contactByPhone: fromYesNo(claimant?.contactByPhone),
        'contactByPhone.phoneNumber': claimant?.phoneNumber,
      };
    },
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.contactByPhone = toYesNo(body.contactByPhone);
        claimant.phoneNumber = claimant.contactByPhone === 'YES' ? text(body['contactByPhone.phoneNumber']) : undefined;
      }),
  },

  'additional-claimant-text-message': {
    toForm: (claim, req) => {
      const claimant = itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req));
      return {
        contactByText: fromYesNo(claimant?.contactByText),
        'contactByText.textMessageNumber': claimant?.textMessageNumber,
      };
    },
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.contactByText = toYesNo(body.contactByText);
        claimant.textMessageNumber =
          claimant.contactByText === 'YES' ? text(body['contactByText.textMessageNumber']) : undefined;
      }),
  },

  'defendant-name': {
    toForm: (claim, req) => {
      const defendant = itemAt(claim, 'defendants', itemIndexFromQuery(req));
      return {
        nameKnown: fromYesNo(defendant?.nameKnown),
        'nameKnown.firstName': defendant?.firstName,
        'nameKnown.lastName': defendant?.lastName,
      };
    },
    fromForm: (claim, body, req) => {
      const added = updateItem(claim, 'defendants', itemIndexFromQuery(req), defendant => {
        defendant.nameKnown = toYesNo(body.nameKnown);
        defendant.firstName = defendant.nameKnown === 'YES' ? text(body['nameKnown.firstName']) : undefined;
        defendant.lastName = defendant.nameKnown === 'YES' ? text(body['nameKnown.lastName']) : undefined;
      });
      if (added) {
        claim.defendantsConfirmed = 'NO';
      }
    },
    isAnswered: claim => defendantNameAnswered(itemAt(claim, 'defendants', 0)),
  },

  'defendant-address': {
    toForm: (claim, req) => {
      const defendant = itemAt(claim, 'defendants', itemIndexFromQuery(req));
      if (defendant?.addressSameAsProperty === 'YES') {
        return { sameAsProperty: 'yes' };
      }
      return defendant?.addressSameAsProperty === 'NO'
        ? { sameAsProperty: 'no', ...addressToForm(defendant.address, 'defendant') }
        : {};
    },
    fromForm: (claim, body, req) =>
      updateItem(claim, 'defendants', itemIndexFromQuery(req), defendant => {
        defendant.addressSameAsProperty = toYesNo(body.sameAsProperty);
        defendant.address = defendant.addressSameAsProperty === 'NO' ? addressFromBody(body, 'defendant') : undefined;
        defendant.addressKnown = defendant.addressSameAsProperty === 'YES' || defendant.address ? 'YES' : undefined;
      }),
    isAnswered: claim => {
      const defendant = itemAt(claim, 'defendants', 0);
      return defendant?.addressSameAsProperty === 'YES' || isCompleteAddress(defendant?.address);
    },
  },

  'additional-defendants': {
    toForm: claim => (claim.defendantsConfirmed === 'YES' ? { additionalDefendants: 'no' } : {}),
    fromForm: (claim, body) => {
      const answer = toYesNo(body.additionalDefendants);
      if (answer) {
        claim.defendantsConfirmed = answer === 'NO' ? 'YES' : 'NO';
      }
    },
    isAnswered: claim =>
      claim.defendantsConfirmed === 'YES' &&
      Boolean(claim.defendants?.length) &&
      (claim.defendants ?? []).every(
        defendant => defendantNameAnswered(defendant.value) && defendantAddressAnswered(defendant.value)
      ),
  },

  'remove-defendant': {
    fromForm: (claim, body, req) => {
      const index = itemIndexOf(req, claim.defendants);
      if (body.confirmRemove === 'yes' && index !== undefined) {
        removeDefendant(claim, index);
      }
    },
  },

  'remove-claimant': {
    fromForm: (claim, body, req) => {
      const index = itemIndexOf(req, claim.additionalClaimants);
      if (body.confirmRemove === 'yes' && index !== undefined) {
        removeAdditionalClaimant(claim, index);
      }
    },
  },
};
