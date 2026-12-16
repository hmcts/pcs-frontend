import {
  type CitizenPossessionClaim,
  TENANCY_TYPE_VALUES,
  claimsRentArrears,
  groundReasonsKeyOf,
  groundsNeedingReasons,
  groundsOf,
  isOtherTenancyClaim,
  isRegulatedClaim,
  withGrounds,
  writeGrounds,
} from '../../../main/services/citizenPossessionClaim.interface';

describe('groundsNeedingReasons', () => {
  it('lists the assured tenancy grounds in the grounds page order, without the rent arrears grounds or Others', () => {
    expect(
      groundsNeedingReasons(
        withGrounds({}, { otherGrounds: ['GROUND_12', 'OTHER', 'GROUND_8', 'GROUND_6', 'GROUND_10', 'GROUND_1A'] })
      )
    ).toEqual(['GROUND_1A', 'GROUND_6', 'GROUND_12']);
  });

  it('lists the regulated tenancy grounds in the grounds page order, the mandatory ones first', () => {
    expect(
      groundsNeedingReasons(
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
          { regulatedGrounds: ['REGULATED_GROUND_9', 'REGULATED_GROUND_1', 'REGULATED_GROUND_13'] }
        )
      )
    ).toEqual(['REGULATED_GROUND_13', 'REGULATED_GROUND_1', 'REGULATED_GROUND_9']);
  });

  it('lists an Other tenancy’s grounds in the grounds page order, without Rent arrears', () => {
    expect(
      groundsNeedingReasons(
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
          { otherTenancyGrounds: ['OTHER', 'RENT_ARREARS', 'ABSOLUTE_GROUNDS', 'ANTI_SOCIAL'] }
        )
      )
    ).toEqual(['ANTI_SOCIAL', 'ABSOLUTE_GROUNDS', 'OTHER']);
  });

  it('is empty when nothing is chosen', () => {
    expect(groundsNeedingReasons({})).toEqual([]);
  });
});

describe('where the reasons are kept', () => {
  it.each([
    [{ tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' }, 'groundReasons'],
    [{ tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' }, 'excludedGroundReasons'],
    [{ tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' }, 'regulatedGroundReasons'],
    [{ tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' }, 'otherTenancyGroundReasons'],
  ] as [CitizenPossessionClaim, string][])('for %j is %s', (claim, key) => {
    expect(groundReasonsKeyOf(claim)).toBe(key);
  });
});

describe('a property in Wales', () => {
  const wales = (tenancyType: 'REGULATED' | 'OTHER'): CitizenPossessionClaim => ({
    eligibility: { legislativeCountry: 'Wales' },
    tenancy_PrivateLandlordTypeOfTenancyLicence: TENANCY_TYPE_VALUES[tenancyType],
  });

  it('has neither a regulated nor an Other tenancy', () => {
    expect(isRegulatedClaim(wales('REGULATED'))).toBe(false);
    expect(isOtherTenancyClaim(wales('OTHER'))).toBe(false);
  });
});

describe('claimsRentArrears', () => {
  it.each([
    [withGrounds({}, { hasRentArrearsGrounds: 'YES' }), true],
    [withGrounds({}, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_10'] }), false],
    [withGrounds({}, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6'] }), false],
    [
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        { hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'] }
      ),
      true,
    ],
    [
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        { hasExcludedGrounds: 'NO', excludedGrounds: ['RENT_ARREARS'] }
      ),
      false,
    ],
    [
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
        { otherTenancyGrounds: ['RENT_ARREARS', 'OTHER'] }
      ),
      true,
    ],
    [
      withGrounds({ tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' }, { otherTenancyGrounds: ['ANTI_SOCIAL'] }),
      false,
    ],
    [
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        { regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'YES' }
      ),
      true,
    ],
    [
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        { regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'NO' }
      ),
      false,
    ],
    [
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        { regulatedGrounds: ['REGULATED_GROUND_13'], hasRentArrearsGrounds: 'YES' }
      ),
      false,
    ],
  ] as [CitizenPossessionClaim, boolean][])('for %j is %s', (claim, expected) => {
    expect(claimsRentArrears(claim)).toBe(expected);
  });
});

describe('the grounds as the claim holds them', () => {
  const reason = (ground: string, text: string) => ({ id: ground, value: { ground, reason: text } });
  const WALES = { eligibility: { legislativeCountry: 'Wales' as const } };

  it.each<[string, CitizenPossessionClaim, Parameters<typeof withGrounds>[1], Record<string, unknown>]>([
    [
      'an assured tenancy with rent arrears',
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
      {
        hasRentArrearsGrounds: 'YES',
        rentArrearsGrounds: ['GROUND_8', 'GROUND_11'],
        hasOtherGrounds: 'YES',
        otherGrounds: ['GROUND_1A', 'GROUND_14', 'OTHER'],
        otherGroundsDetails: 'Subletting',
        groundReasons: [reason('GROUND_1A', 'Sold'), reason('GROUND_14', 'Noise')],
      },
      {
        claimDueToRentArrears: 'Yes',
        rentArrears_RentArrearsGrounds: ['SERIOUS_RENT_ARREARS_GROUND8', 'PERSISTENT_DELAY_GROUND11'],
        hasOtherAdditionalGrounds: 'Yes',
        plGrounds_AdditionalMandatoryGrounds: ['GROUND_1A'],
        plGrounds_AdditionalDiscretionaryGrounds: ['GROUND_14'],
        plGrounds_AdditionalOtherGround: ['OTHER'],
        plGrounds_AdditionalOtherGroundDescription: 'Subletting',
        plAssuredReasons_Ground1A: 'Sold',
        plAssuredReasons_Ground14: 'Noise',
      },
    ],
    [
      'an assured tenancy without rent arrears, whose list has grounds 8, 10 and 11',
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
      { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_8', 'GROUND_10'] },
      {
        claimDueToRentArrears: 'No',
        plGrounds_NoArrearsMandatoryGrounds: ['GROUND_8'],
        plGrounds_NoArrearsDiscretionaryGrounds: ['GROUND_10'],
        plGrounds_NoArrearsOtherGround: [],
      },
    ],
    [
      'a regulated tenancy, with Others in its lists',
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
      {
        regulatedGrounds: ['REGULATED_GROUND_13', 'REGULATED_GROUND_1', 'REGULATED_GROUND_10A'],
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Holiday let',
        hasRentArrearsGrounds: 'YES',
        regulatedGroundReasons: [reason('REGULATED_GROUND_13', 'Holiday'), reason('REGULATED_GROUND_10A', 'Sublet')],
      },
      {
        plGrounds_RegulatedMandatoryGrounds: ['REGULATED_GROUND_13', 'OTHERS'],
        plGrounds_RegulatedDiscretionaryGrounds: ['REGULATED_GROUND_1', 'REGULATED_GROUND_10A'],
        plGrounds_RegulatedOtherGroundDescription: 'Holiday let',
        plGrounds_RegulatedOwedRent: 'YES',
        plRegulatedReasons_Ground13: 'Holiday',
        plRegulatedReasons_Ground10A: 'Sublet',
      },
    ],
    [
      'an excluded tenancy, with a reason for each ground',
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
      {
        hasExcludedGrounds: 'YES',
        excludedGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL', 'OTHER'],
        excludedOtherGroundDetails: 'Unlicensed',
        excludedGroundReasons: [reason('ANTI_SOCIAL', 'Noise'), reason('OTHER', 'Lodger')],
      },
      {
        introGrounds_HasIntroductoryDemotedOtherGroundsForPossession: 'YES',
        introGrounds_IntroductoryDemotedOrOtherGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL', 'OTHER'],
        introGrounds_OtherGroundDescription: 'Unlicensed',
        antiSocialBehaviourGround: 'Noise',
        otherGround: 'Lodger',
      },
    ],
    [
      'an excluded tenancy with no grounds',
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
      { hasExcludedGrounds: 'NO', excludedReason: 'Lodger' },
      { introGrounds_HasIntroductoryDemotedOtherGroundsForPossession: 'NO', noGrounds: 'Lodger' },
    ],
    [
      'an Other tenancy',
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
      {
        otherTenancyGrounds: ['BREACH_OF_THE_TENANCY', 'ABSOLUTE_GROUNDS'],
        otherTenancyGroundReasons: [reason('BREACH_OF_THE_TENANCY', 'Pets'), reason('ABSOLUTE_GROUNDS', 'Offence')],
      },
      {
        introGrounds_IntroductoryDemotedOrOtherGrounds: ['BREACH_OF_THE_TENANCY', 'ABSOLUTE_GROUNDS'],
        breachOfTheTenancyGround: 'Pets',
        absoluteGrounds: 'Offence',
      },
    ],
    [
      'a Wales standard contract',
      WALES,
      {
        walesDiscretionaryGrounds: ['ANTISOCIAL_BEHAVIOUR_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
        walesEstateManagementGrounds: ['CHARITIES'],
        walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'],
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Other breach',
        hasRentArrearsGrounds: 'YES',
        walesGroundReasons: [
          reason('ANTISOCIAL_BEHAVIOUR_S157', 'Noise'),
          reason('CHARITIES', 'Charity'),
          reason('SERIOUS_ARREARS_PERIODIC_S181', 'Arrears'),
        ],
      },
      {
        possessionGroundsWales_PrivateLandlordDiscretionaryGrounds: [
          'ANTISOCIAL_BEHAVIOUR_S157',
          'ESTATE_MANAGEMENT_GROUNDS_S160',
          'OTHERS',
        ],
        possessionGroundsWales_PrivateLandlordOtherGroundsDetails: 'Other breach',
        possessionGroundsWales_MandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'],
        possessionGroundsWales_EstateManagementGrounds: ['CHARITIES'],
        walesAntisocialBehaviourSection157Reason: 'Noise',
        walesCharitiesReason: 'Charity',
        walesSeriousArrearsPeriodicS181Reason: 'Arrears',
      },
    ],
    [
      'a Wales secure contract, whose mandatory grounds have their own names',
      { ...WALES, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'SECURE_CONTRACT' } },
      {
        walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'],
        walesMandatoryGrounds: ['LANDLORD_NOTICE_FT_END_S186', 'FAIL_TO_GIVE_UP_BREAK_NOTICE_S191'],
        hasRentArrearsGrounds: 'NO',
        walesGroundReasons: [
          reason('OTHER_BREACH_OF_CONTRACT_S157', 'Pets'),
          reason('LANDLORD_NOTICE_FT_END_S186', 'Notice'),
        ],
      },
      {
        secureGroundsWales_PrivateLandlordDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'],
        secureGroundsWales_MandatoryGrounds: ['LANDLORD_NOTICE_S186', 'FAILURE_TO_GIVE_UP_POSSESSION_S191'],
        walesSecureOtherBreachOfContractReason: 'Pets',
        walesSecureLandlordNoticeSection186Reason: 'Notice',
      },
    ],
  ])('holds %s under the legal rep journey’s ids, and reads them back', (_name, claim, grounds, fields) => {
    const written = withGrounds(claim, grounds);
    expect(written).toEqual({ ...claim, ...fields });
    expect(groundsOf(written)).toEqual(grounds);
  });

  it('replaces every grounds field the claim held, whatever type they were for', () => {
    const claim: CitizenPossessionClaim = {
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
      plGrounds_RegulatedMandatoryGrounds: ['REGULATED_GROUND_13'],
      plRegulatedReasons_Ground13: 'Holiday',
      possessionGroundsWales_MandatoryGrounds: ['LANDLORD_NOTICE_PERIODIC_S178'],
      walesLandlordNoticePeriodicS178Reason: 'Notice',
      noGrounds: 'Lodger',
      walesDocs_NoEpcReason: 'Not issued',
    };
    writeGrounds(claim, { hasRentArrearsGrounds: 'YES' });
    expect(claim).toEqual({
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
      claimDueToRentArrears: 'Yes',
      walesDocs_NoEpcReason: 'Not issued',
    });
  });
});
