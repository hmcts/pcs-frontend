import {
  type CitizenPossessionClaim,
  TENANCY_TYPE_VALUES,
  claimsRentArrears,
  groundReasonsKeyOf,
  groundsNeedingReasons,
  isOtherTenancyClaim,
  isRegulatedClaim,
} from '../../../main/services/citizenPossessionClaim.interface';

describe('groundsNeedingReasons', () => {
  it('lists the assured tenancy grounds in the grounds page order, without the rent arrears grounds or Others', () => {
    expect(
      groundsNeedingReasons({
        grounds: { otherGrounds: ['GROUND_12', 'OTHER', 'GROUND_8', 'GROUND_6', 'GROUND_10', 'GROUND_1A'] },
      })
    ).toEqual(['GROUND_1A', 'GROUND_6', 'GROUND_12']);
  });

  it('lists the regulated tenancy grounds in the grounds page order, the mandatory ones first', () => {
    expect(
      groundsNeedingReasons({
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        grounds: { regulatedGrounds: ['REGULATED_GROUND_9', 'REGULATED_GROUND_1', 'REGULATED_GROUND_13'] },
      })
    ).toEqual(['REGULATED_GROUND_13', 'REGULATED_GROUND_1', 'REGULATED_GROUND_9']);
  });

  it('lists an Other tenancy’s grounds in the grounds page order, without Rent arrears', () => {
    expect(
      groundsNeedingReasons({
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
        grounds: { otherTenancyGrounds: ['OTHER', 'RENT_ARREARS', 'ABSOLUTE_GROUNDS', 'ANTI_SOCIAL'] },
      })
    ).toEqual(['ANTI_SOCIAL', 'ABSOLUTE_GROUNDS', 'OTHER']);
  });

  it('is empty when nothing is chosen', () => {
    expect(groundsNeedingReasons({})).toEqual([]);
  });
});

describe('where the reasons are kept', () => {
  it.each([
    [{ tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' } }, 'groundReasons'],
    [{ tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' } }, 'groundReasons'],
    [{ tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' } }, 'regulatedGroundReasons'],
    [{ tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'OTHER' } }, 'otherTenancyGroundReasons'],
  ] as [CitizenPossessionClaim, string][])('for %j is %s', (claim, key) => {
    expect(groundReasonsKeyOf(claim)).toBe(key);
  });
});

describe('a property in Wales', () => {
  const wales = (tenancyType: 'REGULATED' | 'OTHER'): CitizenPossessionClaim => ({
    eligibility: { legislativeCountry: 'Wales' },
    tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: TENANCY_TYPE_VALUES[tenancyType] },
  });

  it('has neither a regulated nor an Other tenancy', () => {
    expect(isRegulatedClaim(wales('REGULATED'))).toBe(false);
    expect(isOtherTenancyClaim(wales('OTHER'))).toBe(false);
  });
});

describe('claimsRentArrears', () => {
  it.each([
    [{ grounds: { hasRentArrearsGrounds: 'YES' } }, true],
    [{ grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_10'] } }, true],
    [{ grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6'] } }, false],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        grounds: { hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'] },
      },
      true,
    ],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        grounds: { hasExcludedGrounds: 'NO', excludedGrounds: ['RENT_ARREARS'] },
      },
      false,
    ],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
        grounds: { otherTenancyGrounds: ['RENT_ARREARS', 'OTHER'] },
      },
      true,
    ],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
        grounds: { otherTenancyGrounds: ['ANTI_SOCIAL'] },
      },
      false,
    ],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        grounds: { regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'YES' },
      },
      true,
    ],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        grounds: { regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'NO' },
      },
      false,
    ],
    [
      {
        tenancyLicenceDetails: { PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        grounds: { regulatedGrounds: ['REGULATED_GROUND_13'], hasRentArrearsGrounds: 'YES' },
      },
      false,
    ],
  ] as [CitizenPossessionClaim, boolean][])('for %j is %s', (claim, expected) => {
    expect(claimsRentArrears(claim)).toBe(expected);
  });
});
