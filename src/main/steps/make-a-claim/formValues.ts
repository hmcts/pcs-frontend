import type { CcdCaseAddress } from '@services/ccdCase.interface';
import type { YesNo } from '@services/citizenPossessionClaim.interface';

export type FormBody = Record<string, unknown>;

export function text(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function toYesNo(value: unknown): YesNo | undefined {
  if (value === 'yes') {
    return 'YES';
  }
  if (value === 'no') {
    return 'NO';
  }
  return undefined;
}

export function fromYesNo(value: YesNo | undefined): 'yes' | 'no' | undefined {
  if (value === 'YES') {
    return 'yes';
  }
  if (value === 'NO') {
    return 'no';
  }
  return undefined;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Checks an email address's format, when one is given. */
export function emailValidator(errorKey: string) {
  return (value: unknown): boolean | string =>
    typeof value === 'string' && value.trim() && !EMAIL.test(value.trim()) ? errorKey : true;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find(item => item === value);
}

export const ADDRESS_PARTS = ['addressLine1', 'addressLine2', 'town', 'county', 'postcode'] as const;

export type AddressPart = (typeof ADDRESS_PARTS)[number];

export function addressFieldName(prefix: string, part: AddressPart): string {
  return `${prefix}-${part}`;
}

export function addressFromBody(body: FormBody, prefix: string): CcdCaseAddress | undefined {
  const part = (name: AddressPart) => text(body[addressFieldName(prefix, name)]);
  const address: CcdCaseAddress = {
    AddressLine1: part('addressLine1'),
    AddressLine2: part('addressLine2'),
    PostTown: part('town'),
    County: part('county'),
    PostCode: part('postcode')?.toUpperCase(),
  };
  const defined = Object.fromEntries(Object.entries(address).filter(([, value]) => value !== undefined));
  return Object.keys(defined).length > 0 ? (defined as CcdCaseAddress) : undefined;
}

/** Whether an address has every part the address page makes mandatory. Save for later can keep a partial one. */
export function isCompleteAddress(address: CcdCaseAddress | undefined): boolean {
  return Boolean(address?.AddressLine1 && address.PostTown && address.PostCode);
}

export function addressToForm(address: CcdCaseAddress | undefined, prefix: string): FormBody {
  if (!address) {
    return {};
  }
  return {
    [addressFieldName(prefix, 'addressLine1')]: address.AddressLine1 ?? '',
    [addressFieldName(prefix, 'addressLine2')]: address.AddressLine2 ?? '',
    [addressFieldName(prefix, 'town')]: address.PostTown ?? '',
    [addressFieldName(prefix, 'county')]: address.County ?? '',
    [addressFieldName(prefix, 'postcode')]: address.PostCode ?? '',
  };
}

export function indexFromQuery(value: unknown): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^\d{1,3}$/.test(raw)) {
    return undefined;
  }
  return Number(raw);
}

/**
 * Stands in for an answer that was given but could not be read, such as a date that does not exist or an
 * amount with letters in it. Before a save it becomes the answer saved before, so a Save for later (which skips
 * validation) never wipes out a good answer. An empty answer is a cleared one and is not marked.
 */
export const UNREADABLE = '\u0000unreadable';
