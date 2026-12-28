import type { PaperClaimAddress } from './types';

import type { ValidationIssue } from '@utils/xuiUtils';

export const ADDRESS_PARTS = [
  'addressLine1',
  'addressLine2',
  'addressLine3',
  'postTown',
  'county',
  'postCode',
] as const;

export const ADDRESS_LINE_MAX_LENGTH = 100;

export const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/;

export const blankAddress = (): PaperClaimAddress => ({
  addressLine1: '',
  addressLine2: '',
  addressLine3: '',
  postTown: '',
  county: '',
  postCode: '',
});

export function normalisePostcode(value: string): string {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  return POSTCODE.test(compact) ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : value;
}

/** The address as it is sent: the postcode as AA9 9AA when it is one. */
export function addressOut(address: PaperClaimAddress): PaperClaimAddress {
  return { ...address, postCode: normalisePostcode(address.postCode) };
}

export const isBlankAddress = (address: PaperClaimAddress): boolean => ADDRESS_PARTS.every(part => !address[part]);

/**
 * The address of a party or for documents, checked one way: the first line, the town or city and a real postcode, and
 * no line over 100 characters. `noun` names it in the sentences, such as "the address of the claimant" or "the address
 * for documents". A required address that is empty has one error; an optional one is only checked when given.
 */
export function checkedAddress(
  address: PaperClaimAddress,
  prefix: string,
  noun: string,
  required: boolean,
  issues: ValidationIssue[]
): PaperClaimAddress {
  if (isBlankAddress(address)) {
    if (required) {
      issues.push({ id: `${prefix}-addressLine1`, message: `Enter ${noun}.` });
    }
    return addressOut(address);
  }
  if (!address.addressLine1) {
    issues.push({ id: `${prefix}-addressLine1`, message: `Enter the first line of ${noun}.` });
  }
  if (!address.postTown) {
    issues.push({ id: `${prefix}-postTown`, message: `Enter the town or city of ${noun}.` });
  }
  if (!address.postCode) {
    issues.push({ id: `${prefix}-postCode`, message: `Enter the postcode of ${noun}.` });
  } else if (!POSTCODE.test(address.postCode.replace(/\s+/g, '').toUpperCase())) {
    issues.push({ id: `${prefix}-postCode`, message: `Enter a valid postcode for ${noun}.` });
  }
  const tooLong = ADDRESS_PARTS.find(part => address[part].length > ADDRESS_LINE_MAX_LENGTH);
  if (tooLong) {
    issues.push({
      id: `${prefix}-${tooLong}`,
      message: `Each line of ${noun} must be ${ADDRESS_LINE_MAX_LENGTH} characters or fewer.`,
    });
  }
  return addressOut(address);
}
