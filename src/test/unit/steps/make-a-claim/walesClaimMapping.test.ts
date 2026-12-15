import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { groundsOf, withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import { claimMappings, groundForReasonOf } from '../../../../main/steps/make-a-claim/claimMapping';

const CASE = '1777027600017761';

function request(query: Record<string, string> = {}, citizenPossessionClaim: CitizenPossessionClaim = {}): Request {
  return {
    query,
    params: { caseReference: CASE },
    session: {},
    res: { locals: { validatedCase: { id: CASE, data: { citizenPossessionClaim } } } },
  } as unknown as Request;
}

/** Saves a page's answers onto a claim, then reads them back for the page, as a returning claimant would see them. */
function roundTrip(step: string, body: Record<string, unknown>, claim: CitizenPossessionClaim = {}, req = request()) {
  const mapping = claimMappings[step];
  const saved = structuredClone(claim);
  mapping.fromForm!(saved, body, req);
  return {
    saved,
    form: mapping.toForm ? mapping.toForm(saved, req) : undefined,
    answered: mapping.isAnswered?.(saved, req),
  };
}

describe('occupation contract', () => {
  it('saves the occupation contract type with its details only for another type', () => {
    expect(
      roundTrip('occupation-contract-type', {
        occupationContractType: 'OTHER',
        'occupationContractType.otherOccupationContractDetails': 'Supported standard contract',
      }).saved.occupationLicenceDetailsWales
    ).toEqual({ occupationLicenceTypeWales: 'OTHER', otherLicenceTypeDetails: 'Supported standard contract' });
    const { saved, form } = roundTrip('occupation-contract-type', {
      occupationContractType: 'STANDARD_CONTRACT',
      'occupationContractType.otherOccupationContractDetails': 'Left behind',
    });
    expect(saved.occupationLicenceDetailsWales).toEqual({
      occupationLicenceTypeWales: 'STANDARD_CONTRACT',
      otherLicenceTypeDetails: undefined,
    });
    expect(form?.occupationContractType).toBe('STANDARD_CONTRACT');
  });

  it('saves the occupation contract start date as the tenancy start date', () => {
    const { saved, form } = roundTrip('occupation-contract-start-date', {
      occupationContractStartDate: { day: '27', month: '9', year: '2022' },
    });
    expect(saved.occupationLicenceDetailsWales?.licenceStartDate).toBe('2022-09-27');
    expect(form).toEqual({ occupationContractStartDate: { day: '27', month: '9', year: '2022' } });
  });
});

describe('Wales grounds', () => {
  const wales: CitizenPossessionClaim = { eligibility: { legislativeCountry: 'Wales' } };
  const chosen = roundTrip(
    'wales-grounds',
    {
      walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160', 'OTHER', 'NOT_A_GROUND'],
      'walesDiscretionaryGrounds.otherGroundsDetails': 'Subletting',
      'walesDiscretionaryGrounds.walesEstateManagementGrounds': [
        'RESERVE_SUCCESSORS',
        'BUILDING_WORKS',
        'NOT_A_GROUND',
      ],
      walesMandatoryGrounds: ['FAILURE_TO_GIVE_UP_POSSESSION_S170', 'LANDLORD_BREAK_CLAUSE_S199'],
    },
    wales
  );

  it('saves the Wales grounds as pcs-api’s codes, keeping Others with its details', () => {
    expect(groundsOf(chosen.saved)).toMatchObject({
      walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
      walesMandatoryGrounds: ['FAILURE_TO_GIVE_UP_POSSESSION_S170', 'LANDLORD_BREAK_CLAUSE_S199'],
      walesEstateManagementGrounds: ['RESERVE_SUCCESSORS', 'BUILDING_WORKS'],
      otherGrounds: ['OTHER'],
      otherGroundsDetails: 'Subletting',
      hasRentArrearsGrounds: 'YES',
    });
    expect(chosen.form).toEqual({
      walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160', 'OTHER'],
      'walesDiscretionaryGrounds.otherGroundsDetails': 'Subletting',
      'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['RESERVE_SUCCESSORS', 'BUILDING_WORKS'],
      walesMandatoryGrounds: ['FAILURE_TO_GIVE_UP_POSSESSION_S170', 'LANDLORD_BREAK_CLAUSE_S199'],
    });
    expect(chosen.answered).toBe(true);
  });

  it.each([
    [{ walesDiscretionaryGrounds: ['RENT_ARREARS_S157'] }, 'YES'],
    [{ walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'] }, 'YES'],
    [{ walesMandatoryGrounds: ['SERIOUS_ARREARS_FIXED_TERM_S187'] }, 'YES'],
    [{ walesDiscretionaryGrounds: ['ANTISOCIAL_BEHAVIOUR_S157'] }, 'NO'],
  ])('works out from %j whether the claim is for rent arrears: %s', (body, expected) => {
    expect(groundsOf(roundTrip('wales-grounds', body, wales).saved)?.hasRentArrearsGrounds).toBe(expected);
  });

  it('asks a reason for each ground but the rent arrears ones and Others, in the order the page lists them', () => {
    expect(groundForReasonOf(request(), chosen.saved)).toBe('BUILDING_WORKS');
    expect(groundForReasonOf(request({ ground: 'RESERVE_SUCCESSORS' }), chosen.saved)).toBe('RESERVE_SUCCESSORS');
    expect(groundForReasonOf(request({ ground: 'ESTATE_MANAGEMENT_GROUNDS_S160' }), chosen.saved)).toBeUndefined();
    expect(groundForReasonOf(request({ ground: 'LANDLORD_BREAK_CLAUSE_S199' }), chosen.saved)).toBe(
      'LANDLORD_BREAK_CLAUSE_S199'
    );
    expect(groundForReasonOf(request({ ground: 'RENT_ARREARS_S157' }), chosen.saved)).toBeUndefined();
    expect(groundForReasonOf(request({ ground: 'OTHER' }), chosen.saved)).toBeUndefined();
  });

  it('keeps the reasons with the Wales grounds, and drops those of grounds no longer chosen', () => {
    const first = roundTrip(
      'ground-reason',
      { groundReason: 'Building works' },
      chosen.saved,
      request({ ground: 'BUILDING_WORKS' })
    );
    expect(groundsOf(first.saved)?.walesGroundReasons).toEqual([
      { id: expect.any(String), value: { ground: 'BUILDING_WORKS', reason: 'Building works' } },
    ]);
    expect(groundsOf(first.saved)?.groundReasons).toBeUndefined();
    expect(first.form).toEqual({ groundReason: 'Building works' });
    expect(first.answered).toBe(false);

    const dropped = roundTrip('wales-grounds', { walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] }, first.saved);
    expect(groundsOf(dropped.saved)?.walesGroundReasons).toBeUndefined();
  });

  it('keeps the estate management grounds only with section 160, and drops their reasons with them', () => {
    const withReasons: CitizenPossessionClaim = withGrounds(
      { ...chosen.saved },
      {
        ...groundsOf(chosen.saved),
        walesGroundReasons: [
          { id: 'a', value: { ground: 'BUILDING_WORKS', reason: 'Works' } },
          { id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
        ],
      }
    );
    const unticked = roundTrip(
      'wales-grounds',
      {
        walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'],
        'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['BUILDING_WORKS'],
        walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
      },
      withReasons
    );
    expect(groundsOf(unticked.saved)?.walesEstateManagementGrounds).toEqual([]);
    expect(groundsOf(unticked.saved)?.walesGroundReasons).toEqual([
      { id: 'LANDLORD_BREAK_CLAUSE_S199', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
    ]);
  });

  it('saves only the mandatory grounds a secure contract offers', () => {
    const secure: CitizenPossessionClaim = {
      ...wales,
      occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'SECURE_CONTRACT' },
    };
    expect(
      groundsOf(
        roundTrip(
          'wales-grounds',
          { walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181', 'LANDLORD_BREAK_CLAUSE_S199'] },
          secure
        ).saved
      )
    ).toMatchObject({ walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'], hasRentArrearsGrounds: 'NO' });
  });

  it.each([
    ['STANDARD_CONTRACT', 'OTHER'],
    ['SECURE_CONTRACT', 'OTHER'],
    ['OTHER', 'STANDARD_CONTRACT'],
    ['OTHER', 'SECURE_CONTRACT'],
  ] as const)('forgets the grounds, reasons and rent arrears on changing the contract from %s to %s', (from, to) => {
    const claim: CitizenPossessionClaim = withGrounds(
      {
        ...wales,
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: from },
        rentDetails_CurrentRent: '100000',
      },
      {
        hasRentArrearsGrounds: 'YES',
        walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
        walesEstateManagementGrounds: ['BUILDING_WORKS'],
        walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
        walesGroundReasons: [{ id: 'a', value: { ground: 'BUILDING_WORKS', reason: 'Works' } }],
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Subletting',
        otherTenancyGrounds: ['RENT_ARREARS', 'OTHER'],
        otherTenancyGroundReasons: [{ id: 'b', value: { ground: 'OTHER', reason: 'Subletting' } }],
      }
    );
    const { saved } = roundTrip('occupation-contract-type', { occupationContractType: to }, claim);
    expect(groundsOf(saved)).toEqual({});
    expect(saved.rentDetails_CurrentRent).toBeUndefined();
  });

  it('keeps the grounds a secure contract also offers on changing from a standard contract, with their reasons', () => {
    const claim: CitizenPossessionClaim = withGrounds(
      { ...wales, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' } },
      {
        walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181', 'LANDLORD_BREAK_CLAUSE_S199'],
        walesGroundReasons: [
          { id: 'LANDLORD_BREAK_CLAUSE_S199', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
        ],
      }
    );
    expect(
      groundsOf(roundTrip('occupation-contract-type', { occupationContractType: 'SECURE_CONTRACT' }, claim).saved)
    ).toEqual({
      hasRentArrearsGrounds: 'NO',
      walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
      walesGroundReasons: [
        { id: 'LANDLORD_BREAK_CLAUSE_S199', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
      ],
    });
  });
});
