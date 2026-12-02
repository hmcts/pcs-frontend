import type { CcdCaseAddress } from '@services/ccdCase.interface';

export type FormBody = Record<string, unknown>;

export function text(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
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

/**
 * Stands in for an answer that was given but could not be read, such as a date that does not exist or an
 * amount with letters in it. Before a save it becomes the answer saved before, so a Save for later (which skips
 * validation) never wipes out a good answer. An empty answer is a cleared one and is not marked.
 */
export const UNREADABLE = '\u0000unreadable';
