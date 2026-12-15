import type { Request } from 'express';

import type { CcdCaseAddress } from '../../../../main/services/ccdCase.interface';
import {
  type CitizenPossessionClaim,
  groundsNeedingReasons,
} from '../../../../main/services/citizenPossessionClaim.interface';
import { normaliseClaim } from '../../../../main/steps/make-a-claim/claimDraft';
import {
  additionalClaimantAnswered,
  claimMappings,
  groundForReasonOf,
  nextAdditionalClaimantIndex,
  paymentDateLimitsOf,
  removeDefendant,
  rentChangeExceedsLimit,
  rentStatementRange,
} from '../../../../main/steps/make-a-claim/claimMapping';
import { UNREADABLE } from '../../../../main/steps/make-a-claim/formValues';

const CASE = '1777027600017761';

/** The rent statement runs to today, so its tests need a fixed one. */
beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-08-31T12:00:00Z'),
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'queueMicrotask',
      'performance',
      'hrtime',
    ],
  });
});

afterEach(() => {
  jest.useRealTimers();
});
const PROPERTY = { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' };

function request(
  query: Record<string, string> = {},
  citizenPossessionClaim: CitizenPossessionClaim = {},
  caseId = CASE
): Request {
  return {
    query,
    params: { caseReference: caseId },
    session: { user: { email: 'landlord@example.test' } },
    res: {
      locals: {
        validatedCase: { id: caseId, data: { propertyAddress: PROPERTY, citizenPossessionClaim } },
      },
    },
  } as unknown as Request;
}

function requestWith(session: Record<string, unknown>): Request {
  const req = request();
  (req as unknown as { session: Record<string, unknown> }).session = { user: { email: 'a@b.test' }, ...session };
  (req as unknown as { params: Record<string, string> }).params = { caseReference: CASE };
  return req;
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

const ANSWERED_ADDITIONAL = {
  individualOrOrganisation: 'INDIVIDUAL',
  firstName: 'Jo',
  lastName: 'Smith',
  address: PROPERTY,
  emailAddress: '',
  contactByPhone: 'NO',
  contactByText: 'NO',
} as const;

describe('additional claimants', () => {
  const at = (index: number) => request({ index: String(index) });

  it('saves each page onto the claimant its ?index names, adding a new one at the end', () => {
    const first = roundTrip('additional-claimant-type', { individualOrOrganisation: 'ORGANISATION' }, {}, at(0));
    expect(first.saved.additionalClaimants).toEqual([
      { id: expect.any(String), value: { individualOrOrganisation: 'ORGANISATION' } },
    ]);
    const second = roundTrip(
      'additional-claimant-type',
      { individualOrOrganisation: 'INDIVIDUAL' },
      first.saved,
      at(7)
    );
    expect(second.saved.additionalClaimants?.map(claimant => claimant.value.individualOrOrganisation)).toEqual([
      'ORGANISATION',
      'INDIVIDUAL',
    ]);
  });

  it('reads the details back for the page', () => {
    const claim = { additionalClaimants: [{ value: { ...ANSWERED_ADDITIONAL, phoneNumber: '0123' } }] };
    expect(claimMappings['additional-claimant-name'].toForm?.(claim, at(0))).toEqual({
      firstName: 'Jo',
      lastName: 'Smith',
    });
    expect(claimMappings['additional-claimant-address'].toForm?.(claim, at(0))).toMatchObject({
      'additionalClaimant-addressLine1': '15 Garden Drive',
    });
  });

  it('keeps a blank email as an answer, so the page counts as answered', () => {
    expect(roundTrip('additional-claimant-email', { emailAddress: ' ' }, {}, at(0)).saved.additionalClaimants).toEqual([
      { id: expect.any(String), value: { emailAddress: '' } },
    ]);
  });

  it('counts a claimant answered once every question is', () => {
    expect(additionalClaimantAnswered(ANSWERED_ADDITIONAL)).toBe(true);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, contactByText: 'YES' })).toBe(false);
    expect(
      additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, contactByText: 'YES', textMessageNumber: '0123' })
    ).toBe(true);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, lastName: undefined })).toBe(false);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, emailAddress: undefined })).toBe(false);
    expect(additionalClaimantAnswered(undefined)).toBe(false);
  });

  it('counts a claimant unanswered while their address is saved for later without line 1, town and postcode', () => {
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, address: { AddressLine1: '15 Garden Drive' } })).toBe(
      false
    );
    expect(
      additionalClaimantAnswered({
        ...ANSWERED_ADDITIONAL,
        address: { AddressLine1: '15 Garden Drive', PostTown: 'Luton' },
      })
    ).toBe(false);
  });

  it('asks about the first claimant not yet answered, else a new one', () => {
    expect(nextAdditionalClaimantIndex({})).toBe(0);
    expect(nextAdditionalClaimantIndex({ additionalClaimants: [{ value: ANSWERED_ADDITIONAL }] })).toBe(1);
    expect(
      nextAdditionalClaimantIndex({
        additionalClaimants: [{ value: ANSWERED_ADDITIONAL }, { value: {} }, { value: ANSWERED_ADDITIONAL }],
      })
    ).toBe(1);
  });

  it('counts the multiple claimants question answered once there are no others, or every other claimant is answered and there are no more', () => {
    const answered = (claim: CitizenPossessionClaim) =>
      claimMappings['multiple-claimants'].isAnswered?.(claim, request());
    expect(answered({ claimant: { multipleClaimants: 'NO' } })).toBe(true);
    expect(answered({ claimant: { multipleClaimants: 'YES' } })).toBe(false);
    expect(answered({ claimant: { multipleClaimants: 'YES' }, additionalClaimantsConfirmed: 'YES' })).toBe(false);
    expect(
      answered({
        claimant: { multipleClaimants: 'YES' },
        additionalClaimants: [{ value: ANSWERED_ADDITIONAL }],
        additionalClaimantsConfirmed: 'YES',
      })
    ).toBe(true);
    for (const additionalClaimantsConfirmed of ['NO', undefined] as const) {
      expect(
        answered({
          claimant: { multipleClaimants: 'YES' },
          additionalClaimants: [{ value: ANSWERED_ADDITIONAL }],
          additionalClaimantsConfirmed,
        })
      ).toBe(false);
    }
    expect(
      answered({
        claimant: { multipleClaimants: 'YES' },
        additionalClaimants: [{ value: { firstName: 'Jo' } }],
        additionalClaimantsConfirmed: 'YES',
      })
    ).toBe(false);
  });

  it('asks the multiple claimants question afresh once a claimant has been added', () => {
    const toForm = claimMappings['multiple-claimants'].toForm!;
    expect(
      toForm(
        { claimant: { multipleClaimants: 'YES' }, additionalClaimants: [{ value: ANSWERED_ADDITIONAL }] },
        request()
      )
    ).toEqual({});
    expect(
      toForm(
        { claimant: { multipleClaimants: 'YES' }, additionalClaimants: [{ value: { firstName: 'Jo' } }] },
        request()
      )
    ).toEqual({ multipleClaimants: 'yes' });
  });

  it('shows only a No back on the multiple claimants question asked again', () => {
    const toForm = claimMappings['multiple-claimants'].toForm!;
    const added = {
      claimant: { multipleClaimants: 'YES' as const },
      additionalClaimants: [{ value: ANSWERED_ADDITIONAL }],
    };
    expect(toForm({ ...added, additionalClaimantsConfirmed: 'YES' }, request())).toEqual({ multipleClaimants: 'no' });
    expect(toForm({ ...added, additionalClaimantsConfirmed: 'NO' }, request())).toEqual({});
  });

  it('records whether there are more claimants to add from the answer to the question', () => {
    const added: CitizenPossessionClaim = {
      claimant: { multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', value: ANSWERED_ADDITIONAL }],
    };
    const no = roundTrip('multiple-claimants', { multipleClaimants: 'no' }, added);
    expect(no.saved.additionalClaimantsConfirmed).toBe('YES');
    expect(no.answered).toBe(true);
    const yes = roundTrip('multiple-claimants', { multipleClaimants: 'yes' }, no.saved);
    expect(yes.saved.additionalClaimantsConfirmed).toBe('NO');
    expect(yes.answered).toBe(false);
    expect(roundTrip('multiple-claimants', {}, no.saved).saved.additionalClaimantsConfirmed).toBe('YES');
  });

  it('reopens the claimants list when a claimant is added, but not when one is changed', () => {
    const claim: CitizenPossessionClaim = {
      claimant: { multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', value: ANSWERED_ADDITIONAL }],
      additionalClaimantsConfirmed: 'YES',
    };
    expect(
      roundTrip('additional-claimant-name', { firstName: 'Jo', lastName: 'Bloggs' }, claim, at(0)).saved
        .additionalClaimantsConfirmed
    ).toBe('YES');
    expect(
      roundTrip('additional-claimant-type', { individualOrOrganisation: 'INDIVIDUAL' }, claim, at(1)).saved
        .additionalClaimantsConfirmed
    ).toBe('NO');
    expect(
      roundTrip('additional-claimant-name', { firstName: 'Al', lastName: 'Jones' }, claim, at(1)).saved
        .additionalClaimantsConfirmed
    ).toBe('NO');
    expect(roundTrip('additional-claimant-type', {}, claim, at(1)).saved.additionalClaimantsConfirmed).toBe('YES');
  });

  it('keeps the answered claimants on No, dropping the unfinished ones, and stays Yes while any are left', () => {
    const claim: CitizenPossessionClaim = {
      claimant: { multipleClaimants: 'YES' },
      additionalClaimants: [
        { id: 'one', value: ANSWERED_ADDITIONAL },
        { id: 'two', value: { individualOrOrganisation: 'ORGANISATION' } },
      ],
    };
    const { saved, answered } = roundTrip('multiple-claimants', { multipleClaimants: 'no' }, claim);
    expect(saved.additionalClaimants?.map(item => item.id)).toEqual(['one']);
    expect(saved.claimant?.multipleClaimants).toBe('YES');
    expect(answered).toBe(true);

    const unfinished = roundTrip(
      'multiple-claimants',
      { multipleClaimants: 'no' },
      {
        claimant: { multipleClaimants: 'YES' },
        additionalClaimants: [{ id: 'two', value: { individualOrOrganisation: 'ORGANISATION' } }],
      }
    ).saved;
    expect(unfinished.claimant?.multipleClaimants).toBe('NO');
    expect(normaliseClaim(unfinished).additionalClaimants).toBeUndefined();
  });
});

describe('removing an additional claimant', () => {
  const claim: CitizenPossessionClaim = {
    claimant: { multipleClaimants: 'YES' },
    additionalClaimants: [
      { id: 'one', value: ANSWERED_ADDITIONAL },
      { id: 'two', value: { ...ANSWERED_ADDITIONAL, firstName: 'Al' } },
    ],
  };
  const remove = (answer: string, saved: CitizenPossessionClaim, id: string) =>
    roundTrip('remove-claimant', { confirmRemove: answer }, saved, request({ id })).saved;

  it('removes the claimant named by id only when confirmed, and repeating it changes nothing', () => {
    expect(remove('no', claim, 'one')).toEqual(claim);
    const once = remove('yes', claim, 'one');
    expect(once.additionalClaimants?.map(item => item.id)).toEqual(['two']);
    expect(once.claimant?.multipleClaimants).toBe('YES');
    expect(remove('yes', once, 'one')).toEqual(once);
  });

  it('answers no to multiple claimants once the last is removed, so the list is dropped', () => {
    const last = remove('yes', remove('yes', claim, 'one'), 'two');
    expect(last.claimant?.multipleClaimants).toBe('NO');
    expect(normaliseClaim(last).additionalClaimants).toBeUndefined();
  });

  it('keeps whether there are more claimants to add while any are left', () => {
    const confirmed = { ...claim, additionalClaimantsConfirmed: 'YES' as const };
    expect(remove('yes', confirmed, 'one').additionalClaimantsConfirmed).toBe('YES');
    expect(normaliseClaim(remove('yes', remove('yes', confirmed, 'one'), 'two')).additionalClaimantsConfirmed).toBe(
      undefined
    );
  });
});

describe('excluded tenancy grounds', () => {
  it('saves the grounds with the details only when Other is ticked', () => {
    const { saved, form, answered } = roundTrip('excluded-grounds', {
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER', 'NOT_A_GROUND'],
      'excludedGrounds.excludedOtherGroundDetails': ' Unlicensed occupier ',
    });
    expect(saved.grounds).toEqual({
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
      excludedOtherGroundDetails: 'Unlicensed occupier',
    });
    expect(form).toEqual({
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
      'excludedGrounds.excludedOtherGroundDetails': 'Unlicensed occupier',
    });
    expect(answered).toBe(true);
    expect(
      roundTrip('excluded-grounds', {
        excludedGrounds: ['ABSOLUTE_GROUNDS'],
        'excludedGrounds.excludedOtherGroundDetails': 'x',
      }).saved.grounds?.excludedOtherGroundDetails
    ).toBeUndefined();
  });

  it('saves whether there are grounds, and the reason', () => {
    expect(roundTrip('excluded-grounds-claim', { hasExcludedGrounds: 'no' }).saved.grounds).toEqual({
      hasExcludedGrounds: 'NO',
    });
    const { saved, answered } = roundTrip('excluded-reason', { excludedReason: 'The occupier is a lodger' });
    expect(saved.grounds).toEqual({ excludedReason: 'The occupier is a lodger' });
    expect(answered).toBe(true);
  });
});
const DOCUMENT = { document_url: 'u', document_binary_url: 'b', document_filename: 'f.pdf' };

describe('the Help with fees pages', () => {
  it('saves whether the claimant needs help paying the fee and reads it back', () => {
    const { saved, form, answered } = roundTrip('do-you-need-help-paying-the-fee', { helpWithFeesNeeded: 'yes' });
    expect(saved).toEqual({ helpWithFees: { needHwf: 'YES' } });
    expect(form).toEqual({ helpWithFeesNeeded: 'yes' });
    expect(answered).toBe(true);
  });

  it('leaves the question unanswered when it is saved for later without an answer', () => {
    const { saved, answered } = roundTrip('do-you-need-help-paying-the-fee', { action: 'saveForLater' });
    expect(saved).toEqual({ helpWithFees: { needHwf: undefined } });
    expect(answered).toBe(false);
  });

  it('saves the reference of a claimant who has applied, trimmed, and reads it back', () => {
    const { saved, form, answered } = roundTrip(
      'have-you-already-applied-for-help-with-fees',
      { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': ' HWF-A1B-23C ' },
      { helpWithFees: { needHwf: 'YES' } }
    );
    expect(saved).toEqual({ helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' } });
    expect(form).toEqual({ alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': 'HWF-A1B-23C' });
    expect(answered).toBe(true);
  });

  it('saves the reference in the format Help with Fees issues it', () => {
    const { saved } = roundTrip(
      'have-you-already-applied-for-help-with-fees',
      { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': 'hwf a1b23c' },
      { helpWithFees: { needHwf: 'YES' } }
    );
    expect(saved.helpWithFees?.hwfReference).toBe('HWF-A1B-23C');
  });

  it('drops a reference typed before No was chosen, and does not count No as answered', () => {
    const { saved, answered } = roundTrip('have-you-already-applied-for-help-with-fees', {
      alreadyAppliedForHwf: 'no',
      'alreadyAppliedForHwf.hwfReference': 'HWF-A1B-23C',
    });
    expect(saved.helpWithFees).toEqual({ appliedForHwf: 'NO', hwfReference: undefined });
    expect(answered).toBe(false);
  });

  it('does not count Yes without a reference as answered', () => {
    const { answered } = roundTrip('have-you-already-applied-for-help-with-fees', {
      action: 'saveForLater',
      alreadyAppliedForHwf: 'yes',
    });
    expect(answered).toBe(false);
  });

  it('has nothing to save on the page that tells the claimant to apply', () => {
    expect(claimMappings['you-need-to-apply-for-help-with-your-claim-fee']).toBeUndefined();
  });
});

describe('a page saved for later without the detail its choice needs', () => {
  const answered = (step: string, claim: CitizenPossessionClaim) => claimMappings[step].isAnswered!(claim, request());

  it.each([
    ['tenancy-agreement', { tenancy: { tenancyAgreementAvailable: 'NO' } }, false],
    ['tenancy-agreement', { tenancy: { tenancyAgreementAvailable: 'NO', noTenancyAgreementReason: 'Lost' } }, true],
    ['tenancy-agreement', { tenancy: { tenancyAgreementAvailable: 'YES' } }, true],
    ['tenancy-type', { tenancy: { tenancyType: 'OTHER' } }, false],
    ['tenancy-type', { tenancy: { tenancyType: 'OTHER', otherTenancyTypeDetails: 'Company let' } }, true],
    ['tenancy-type', { tenancy: { tenancyType: 'ASSURED' } }, true],
    ['excluded-grounds', { grounds: { excludedGrounds: ['OTHER'] } }, false],
    ['excluded-grounds', { grounds: { excludedGrounds: ['OTHER'], excludedOtherGroundDetails: 'x' } }, true],
    ['excluded-grounds', { grounds: { excludedGrounds: ['ANTI_SOCIAL'] } }, true],
    ['other-grounds', { grounds: { otherGrounds: ['GROUND_6', 'OTHER'] } }, false],
    ['other-grounds', { grounds: { otherGrounds: ['GROUND_6', 'OTHER'], otherGroundsDetails: 'x' } }, true],
    ['regulated-grounds', { grounds: { regulatedGrounds: ['REGULATED_GROUND_13'], otherGrounds: ['OTHER'] } }, false],
    ['regulated-grounds', { grounds: { regulatedGrounds: ['REGULATED_GROUND_13'] } }, true],
  ] as [string, CitizenPossessionClaim, boolean][])('%s with %j is answered: %s', (step, claim, expected) => {
    expect(answered(step, claim)).toBe(expected);
  });

  it('counts the grounds page unanswered when only the rent arrears grounds question has answers', () => {
    expect(
      answered('other-grounds', {
        grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' },
      })
    ).toBe(false);
  });
});

describe('claim mappings', () => {
  it('saves the claimant type and reads it back', () => {
    const { saved, form, answered } = roundTrip('individual-or-organisation', {
      individualOrOrganisation: 'INDIVIDUAL',
    });
    expect(saved).toEqual({ claimant: { individualOrOrganisation: 'INDIVIDUAL' } });
    expect(form).toEqual({ individualOrOrganisation: 'INDIVIDUAL' });
    expect(answered).toBe(true);
  });

  it('ignores a claimant type it does not know', () => {
    expect(roundTrip('individual-or-organisation', { individualOrOrganisation: 'TRUST' }).saved).toEqual({
      claimant: { individualOrOrganisation: undefined },
    });
  });

  it('keeps the other claimant answers when one page changes', () => {
    const { saved } = roundTrip(
      'claimant-name',
      { firstName: ' Billy ', lastName: 'Wright' },
      {
        claimant: { individualOrOrganisation: 'INDIVIDUAL', phoneNumber: '0123' },
      }
    );
    expect(saved.claimant).toEqual({
      individualOrOrganisation: 'INDIVIDUAL',
      phoneNumber: '0123',
      firstName: 'Billy',
      lastName: 'Wright',
    });
  });

  describe('a name saved for later that its page would refuse (HDPI-10429)', () => {
    const savedName = {
      claimant: { individualOrOrganisation: 'INDIVIDUAL', firstName: 'Jo', lastName: 'Smith' },
    } as const;
    const later = (body: Record<string, unknown>) => ({ ...body, action: 'saveForLater' });

    it.each([
      ['an emoji', { firstName: 'Jo😀', lastName: 'Smith' }],
      ['a last name over 60 characters', { firstName: 'Jo', lastName: 'X'.repeat(61) }],
      ['a first and last name over 60 characters together', { firstName: 'X'.repeat(30), lastName: 'Y'.repeat(30) }],
    ])('keeps the saved name instead of one with %s', (_case, body) => {
      expect(roundTrip('claimant-name', later(body), savedName).saved.claimant).toEqual(savedName.claimant);
    });

    it('still saves a name the page accepts, including a lone last name of 60 characters', () => {
      expect(
        roundTrip('claimant-name', later({ firstName: '', lastName: 'X'.repeat(60) }), savedName).saved.claimant
      ).toMatchObject({ firstName: undefined, lastName: 'X'.repeat(60) });
    });

    it('keeps the saved company name instead of one the page would refuse', () => {
      const company = { claimant: { individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme' } } as const;
      expect(
        roundTrip('organisation-name', later({ organisationName: 'X'.repeat(61) }), company).saved.claimant
          ?.organisationName
      ).toBe('Acme');
      expect(
        roundTrip('organisation-name', later({ organisationName: 'Acme 🏠' }), company).saved.claimant?.organisationName
      ).toBe('Acme');
    });

    it("keeps an additional claimant's saved name instead of one the page would refuse", () => {
      const claim: CitizenPossessionClaim = {
        additionalClaimants: [
          { id: 'a', value: { individualOrOrganisation: 'INDIVIDUAL', firstName: 'Al', lastName: 'Jones' } },
        ],
      };
      expect(
        roundTrip(
          'additional-claimant-name',
          later({ firstName: 'Al😀', lastName: 'Jones' }),
          claim,
          request({ index: '0' })
        ).saved.additionalClaimants?.[0].value
      ).toMatchObject({ firstName: 'Al', lastName: 'Jones' });
    });
  });

  it('saves an address from the postcode finder fields', () => {
    const { saved, form } = roundTrip('claimant-address', {
      'claimant-addressLine1': '12 High Street',
      'claimant-addressLine2': '',
      'claimant-town': 'London',
      'claimant-postcode': 'nw1 1aa',
    });
    expect(saved.claimant?.address).toEqual({
      AddressLine1: '12 High Street',
      PostTown: 'London',
      PostCode: 'NW1 1AA',
    });
    expect(form).toEqual({
      'claimant-addressLine1': '12 High Street',
      'claimant-addressLine2': '',
      'claimant-town': 'London',
      'claimant-county': '',
      'claimant-postcode': 'NW1 1AA',
    });
  });

  it.each([
    ['only the first line', { 'claimant-addressLine1': '12 High Street' }],
    ['no town', { 'claimant-addressLine1': '12 High Street', 'claimant-postcode': 'NW1 1AA' }],
    ['no postcode', { 'claimant-addressLine1': '12 High Street', 'claimant-town': 'London' }],
    ['no first line', { 'claimant-town': 'London', 'claimant-postcode': 'NW1 1AA' }],
  ])('keeps an address saved for later with %s, and does not count it as answered', (_case, body) => {
    const { saved, answered } = roundTrip('claimant-address', body);
    expect(saved.claimant?.address).toBeDefined();
    expect(answered).toBe(false);
  });

  it('uses the account email when the claimant wants updates there, and their own otherwise', () => {
    expect(roundTrip('claimant-email', { useAccountEmail: 'yes' })).toMatchObject({
      saved: { claimant: { contactByEmail: 'YES', emailAddress: 'landlord@example.test' } },
      form: { useAccountEmail: 'yes' },
    });
    expect(
      roundTrip('claimant-email', { useAccountEmail: 'no', 'useAccountEmail.emailAddress': 'other@example.test' })
    ).toMatchObject({
      saved: { claimant: { contactByEmail: 'NO', emailAddress: 'other@example.test' } },
      form: { useAccountEmail: 'no', 'useAccountEmail.emailAddress': 'other@example.test' },
    });
  });

  it('keeps the text message number even when it is the phone number', () => {
    const phone: CitizenPossessionClaim = { claimant: { phoneNumber: '07700900982' } };
    expect(
      roundTrip(
        'claimant-text-message',
        { contactByText: 'yes', 'contactByText.textMessageNumber': '07700900982' },
        phone
      ).saved.claimant?.textMessageNumber
    ).toBe('07700900982');
  });

  it('counts a Yes to text messages unanswered until a mobile number is kept', () => {
    const answered = (claimant: CitizenPossessionClaim['claimant']) =>
      claimMappings['claimant-text-message'].isAnswered!({ claimant }, {} as Request);
    expect(answered({ contactByText: 'YES', phoneNumber: '07700900982' })).toBe(false);
    expect(answered({ contactByText: 'YES', textMessageNumber: '07700900111' })).toBe(true);
    expect(answered({ contactByText: 'NO' })).toBe(true);
  });

  it('drops the phone number when the claimant does not want calls', () => {
    const { saved } = roundTrip('claimant-phone', { contactByPhone: 'no', 'contactByPhone.phoneNumber': '0123' });
    expect(saved.claimant).toEqual({ contactByPhone: 'NO', phoneNumber: undefined });
  });

  it('counts a Yes to calls unanswered until a phone number is kept', () => {
    expect(roundTrip('claimant-phone', { contactByPhone: 'yes', action: 'saveForLater' }).answered).toBe(false);
    expect(
      roundTrip('claimant-phone', { contactByPhone: 'yes', 'contactByPhone.phoneNumber': '07700 900 982' }).answered
    ).toBe(true);
    expect(roundTrip('claimant-phone', {}).answered).toBe(false);
  });

  it('saves each defendant at its own position', () => {
    const first = roundTrip('defendant-name', {
      nameKnown: 'yes',
      'nameKnown.firstName': 'Brian',
      'nameKnown.lastName': 'Springford',
    }).saved;
    const { saved, form } = roundTrip('defendant-name', { nameKnown: 'no' }, first, request({ index: '1' }));
    expect(saved.defendants).toEqual([
      { id: expect.any(String), value: { nameKnown: 'YES', firstName: 'Brian', lastName: 'Springford' } },
      { id: expect.any(String), value: { nameKnown: 'NO', firstName: undefined, lastName: undefined } },
    ]);
    expect(form).toEqual({ nameKnown: 'no', 'nameKnown.firstName': undefined, 'nameKnown.lastName': undefined });
  });

  it('counts the first defendant’s name answered for No, or Yes with both names', () => {
    expect(roundTrip('defendant-name', { nameKnown: 'no' }).answered).toBe(true);
    expect(roundTrip('defendant-name', {}).answered).toBe(false);
    expect(roundTrip('defendant-name', { nameKnown: 'yes', 'nameKnown.firstName': 'Sam' }).answered).toBe(false);
    expect(
      roundTrip('defendant-name', { nameKnown: 'yes', 'nameKnown.firstName': 'Sam', 'nameKnown.lastName': 'Smith' })
        .answered
    ).toBe(true);
  });

  it('records that the defendant’s address for service is the property', () => {
    const { saved, form } = roundTrip('defendant-address', {
      sameAsProperty: 'yes',
      'defendant-addressLine1': 'ignored',
    });
    expect(saved.defendants?.[0].value).toEqual({
      addressSameAsProperty: 'YES',
      addressKnown: 'YES',
      address: undefined,
    });
    expect(form).toEqual({ sameAsProperty: 'yes' });
  });

  it('reads a different defendant address back as a different address', () => {
    const { form } = roundTrip('defendant-address', {
      sameAsProperty: 'no',
      'defendant-addressLine1': '2 Other Road',
      'defendant-town': 'Luton',
      'defendant-postcode': 'LU2 2BB',
    });
    expect(form).toMatchObject({ sameAsProperty: 'no', 'defendant-addressLine1': '2 Other Road' });
    expect(
      roundTrip('defendant-address', { sameAsProperty: 'no' }).saved.defendants?.[0].value.addressKnown
    ).toBeUndefined();
  });

  it('counts a different address for service answered only once line 1, town and postcode are all saved', () => {
    const address = { 'defendant-addressLine1': '2 Other Road', 'defendant-town': 'Luton' };
    expect(roundTrip('defendant-address', { sameAsProperty: 'no' }).answered).toBe(false);
    expect(roundTrip('defendant-address', { sameAsProperty: 'no', ...address }).answered).toBe(false);
    expect(
      roundTrip('defendant-address', { sameAsProperty: 'no', ...address, 'defendant-postcode': 'LU2 2BB' }).answered
    ).toBe(true);
  });

  it('adds no defendant for a page saved with no answer, and leaves the list as it was', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [{ id: 'a', value: { nameKnown: 'NO' } }],
      defendantsConfirmed: 'YES',
    };
    expect(roundTrip('defendant-name', {}, claim, request({ index: '1' })).saved).toEqual(claim);
    expect(roundTrip('defendant-address', {}, claim, request({ index: '1' })).saved).toEqual(claim);
    expect(roundTrip('additional-defendants', {}, claim).saved).toEqual(claim);
  });

  it('counts the defendants list answered once confirmed with every defendant’s name and address answered', () => {
    const answered = (claim: CitizenPossessionClaim) =>
      claimMappings['additional-defendants'].isAnswered!(claim, {} as Request);
    const served = { nameKnown: 'NO', addressKnown: 'YES', addressSameAsProperty: 'YES' } as const;
    expect(answered({ defendants: [{ value: served }], defendantsConfirmed: 'YES' })).toBe(true);
    expect(answered({ defendants: [{ value: served }], defendantsConfirmed: 'NO' })).toBe(false);
    expect(
      answered({ defendants: [{ value: served }, { value: { nameKnown: 'NO' } }], defendantsConfirmed: 'YES' })
    ).toBe(false);
    expect(
      answered({
        defendants: [{ value: served }, { value: { ...served, nameKnown: 'YES' } }],
        defendantsConfirmed: 'YES',
      })
    ).toBe(false);
  });

  it('counts a later defendant’s different address for service answered only once it is complete', () => {
    const answered = (address: CcdCaseAddress) =>
      claimMappings['additional-defendants'].isAnswered!(
        {
          defendants: [
            { value: { nameKnown: 'NO', addressKnown: 'YES', addressSameAsProperty: 'YES' } },
            { value: { nameKnown: 'NO', addressKnown: 'YES', addressSameAsProperty: 'NO', address } },
          ],
          defendantsConfirmed: 'YES',
        },
        {} as Request
      );
    expect(answered({ AddressLine1: '2 Other Road' })).toBe(false);
    expect(answered({ AddressLine1: '2 Other Road', PostTown: 'Luton' })).toBe(false);
    expect(answered({ AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' })).toBe(true);
  });

  it('adds and removes defendants after the first', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [{ value: { nameKnown: 'NO' } }, { value: { nameKnown: 'YES' } }],
    };
    removeDefendant(claim, 0);
    expect(claim.defendants).toHaveLength(2);
    removeDefendant(claim, 1);
    expect(claim.defendants).toEqual([{ value: { nameKnown: 'NO' } }]);
  });

  it('saves the tenancy type with its details only for another type', () => {
    expect(
      roundTrip('tenancy-type', { tenancyType: 'OTHER', 'tenancyType.otherTenancyTypeDetails': 'Licence' }).saved
        .tenancy
    ).toEqual({ tenancyType: 'OTHER', otherTenancyTypeDetails: 'Licence' });
    expect(
      roundTrip('tenancy-type', { tenancyType: 'ASSURED', 'tenancyType.otherTenancyTypeDetails': 'Licence' }).saved
        .tenancy
    ).toEqual({ tenancyType: 'ASSURED', otherTenancyTypeDetails: undefined });
  });

  it('saves the occupation contract type with its details only for another type', () => {
    expect(
      roundTrip('occupation-contract-type', {
        occupationContractType: 'OTHER',
        'occupationContractType.otherOccupationContractDetails': 'Supported standard contract',
      }).saved.tenancy
    ).toEqual({ occupationContractType: 'OTHER', otherOccupationContractDetails: 'Supported standard contract' });
    const { saved, form } = roundTrip('occupation-contract-type', {
      occupationContractType: 'STANDARD_CONTRACT',
      'occupationContractType.otherOccupationContractDetails': 'Left behind',
    });
    expect(saved.tenancy).toEqual({
      occupationContractType: 'STANDARD_CONTRACT',
      otherOccupationContractDetails: undefined,
    });
    expect(form?.occupationContractType).toBe('STANDARD_CONTRACT');
  });

  it('saves the occupation contract start date as the tenancy start date', () => {
    const { saved, form } = roundTrip('occupation-contract-start-date', {
      occupationContractStartDate: { day: '27', month: '9', year: '2022' },
    });
    expect(saved.tenancy?.tenancyStartDate).toBe('2022-09-27');
    expect(form).toEqual({ occupationContractStartDate: { day: '27', month: '9', year: '2022' } });
  });

  it('saves dates as yyyy-MM-dd and reads them back as parts', () => {
    const { saved, form } = roundTrip('tenancy-start-date', {
      tenancyStartDate: { day: '15', month: '1', year: '2018' },
    });
    expect(saved.tenancy?.tenancyStartDate).toBe('2018-01-15');
    expect(form).toEqual({ tenancyStartDate: { day: '15', month: '1', year: '2018' } });
  });

  it('saves the grounds as pcs-api’s codes, splitting other grounds back into their groups', () => {
    const { saved, form } = roundTrip('other-grounds', {
      mandatoryGrounds: ['GROUND_1A', 'GROUND_99', 'OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      discretionaryGrounds: 'GROUND_14',
    });
    expect(saved.grounds).toMatchObject({
      otherGrounds: ['GROUND_1A', 'GROUND_14', 'OTHER'],
      otherGroundsDetails: 'Subletting',
    });
    expect(form).toEqual({
      mandatoryGrounds: ['GROUND_1A', 'OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      discretionaryGrounds: ['GROUND_14'],
      'discretionaryGrounds.otherGroundsDetails': undefined,
    });
  });

  it('answers No to whether rent is owed when every rent arrears ground is unticked', () => {
    const { saved } = roundTrip(
      'other-grounds',
      { discretionaryGrounds: ['GROUND_12'] },
      { grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' } }
    );
    expect(saved.grounds).toMatchObject({ hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_12'] });
    expect(saved.grounds?.rentArrearsGrounds).toBeUndefined();
    expect(normaliseClaim({ ...saved, rentArrears: { rentAmount: '100000' } }).rentArrears).toBeUndefined();
  });

  it('shows the details of Others once, under the first group it was ticked in, and joins the boxes on save', () => {
    const claim: CitizenPossessionClaim = { grounds: { hasRentArrearsGrounds: 'NO' } };
    const both = {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      discretionaryGrounds: ['OTHER'],
      'discretionaryGrounds.otherGroundsDetails': 'Nuisance',
    };
    const { saved, form } = roundTrip(
      'other-grounds',
      both,
      claim,
      requestWith({ otherGroundsGroups: { [CASE]: ['mandatoryGrounds', 'discretionaryGrounds'] } })
    );
    expect(saved.grounds?.otherGroundsDetails).toBe('Subletting\nNuisance');
    expect(form?.['mandatoryGrounds.otherGroundsDetails']).toBe('Subletting\nNuisance');
    expect(form?.['discretionaryGrounds.otherGroundsDetails']).toBeUndefined();
    const later = claimMappings['other-grounds'].toForm!(
      saved,
      requestWith({ otherGroundsGroups: { [CASE]: ['discretionaryGrounds'] } })
    );
    expect(later['mandatoryGrounds.otherGroundsDetails']).toBeUndefined();
    expect(later['discretionaryGrounds.otherGroundsDetails']).toBe('Subletting\nNuisance');
  });

  it('shows Others in the group it was ticked in, the first group when that is not known', () => {
    const body = { discretionaryGrounds: ['OTHER'], 'discretionaryGrounds.otherGroundsDetails': 'Pets' };
    expect(roundTrip('other-grounds', body).form).toMatchObject({
      mandatoryGrounds: [],
      discretionaryGrounds: ['OTHER'],
    });
    const { saved } = roundTrip('other-grounds', body);
    expect(claimMappings['other-grounds'].toForm?.(saved, request())).toMatchObject({
      mandatoryGrounds: ['OTHER'],
      discretionaryGrounds: [],
    });
  });

  it('keeps the details of Others ticked in both groups once each, and drops them when it is unticked', () => {
    const both = roundTrip('other-grounds', {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      discretionaryGrounds: ['OTHER'],
      'discretionaryGrounds.otherGroundsDetails': 'Subletting',
    }).saved;
    expect(both.grounds?.otherGroundsDetails).toBe('Subletting');
    const different = roundTrip('other-grounds', {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      discretionaryGrounds: ['OTHER'],
      'discretionaryGrounds.otherGroundsDetails': 'Pets',
    }).saved;
    expect(different.grounds?.otherGroundsDetails).toBe('Subletting\nPets');
    const unticked = roundTrip('other-grounds', { mandatoryGrounds: ['GROUND_1A'] }, both).saved;
    expect(unticked.grounds?.otherGrounds).toEqual(['GROUND_1A']);
    expect(unticked.grounds?.otherGroundsDetails).toBeUndefined();
  });

  it('keeps the rent arrears grounds ticked on the grounds page apart when the claimant is owed rent', () => {
    const owed: CitizenPossessionClaim = {
      grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'] },
    };
    const { saved, form } = roundTrip(
      'other-grounds',
      { mandatoryGrounds: ['GROUND_8', 'GROUND_1A'], discretionaryGrounds: ['GROUND_10'] },
      owed
    );
    expect(saved.grounds).toMatchObject({ rentArrearsGrounds: ['GROUND_8', 'GROUND_10'], otherGrounds: ['GROUND_1A'] });
    expect(form).toMatchObject({ mandatoryGrounds: ['GROUND_1A', 'GROUND_8'], discretionaryGrounds: ['GROUND_10'] });
  });

  it('files the rent arrears grounds with the other grounds when the claimant said they are not owed rent', () => {
    const { saved } = roundTrip(
      'other-grounds',
      { discretionaryGrounds: ['GROUND_11'] },
      { grounds: { hasRentArrearsGrounds: 'NO' } }
    );
    expect(saved.grounds?.otherGrounds).toEqual(['GROUND_11']);
    expect(groundsNeedingReasons(saved)).toEqual([]);
  });

  describe('ground reasons', () => {
    const chosen = roundTrip('other-grounds', {
      mandatoryGrounds: ['GROUND_1A', 'GROUND_2'],
      discretionaryGrounds: ['GROUND_14'],
    }).saved;

    it('asks for a reason for every chosen ground but the rent arrears ones and other grounds, first one first', () => {
      expect(groundForReasonOf(request(), chosen)).toBe('GROUND_1A');
      expect(groundForReasonOf(request({ ground: 'GROUND_14' }), chosen)).toBe('GROUND_14');
      expect(groundForReasonOf(request({ ground: 'OTHER' }), chosen)).toBeUndefined();
      expect(groundForReasonOf(request({ ground: 'GROUND_8' }), chosen)).toBeUndefined();
    });

    it('names the first ground still without a reason', () => {
      const mapping = claimMappings['ground-reason'];
      expect(mapping.unansweredQuery?.(chosen)).toBe('?ground=GROUND_1A');
      const first = roundTrip('ground-reason', { groundReason: 'Selling' }, chosen, request({ ground: 'GROUND_1A' }));
      expect(mapping.unansweredQuery?.(first.saved)).toBe('?ground=GROUND_2');
      expect(first.answered).toBe(false);
    });

    it('asks in the order the grounds page lists them, whatever order the claim holds them in', () => {
      const reordered: CitizenPossessionClaim = { grounds: { otherGrounds: ['GROUND_14', 'OTHER', 'GROUND_1A'] } };
      expect(groundForReasonOf(request(), reordered)).toBe('GROUND_1A');
    });

    it('saves each reason against its ground in the order the grounds were chosen', () => {
      const second = roundTrip(
        'ground-reason',
        { groundReason: 'Mortgage default' },
        chosen,
        request({ ground: 'GROUND_2' })
      );
      const first = roundTrip(
        'ground-reason',
        { groundReason: 'Selling' },
        second.saved,
        request({ ground: 'GROUND_1A' })
      );
      expect(first.saved.grounds?.groundReasons).toEqual([
        { id: expect.any(String), value: { ground: 'GROUND_1A', reason: 'Selling' } },
        { id: expect.any(String), value: { ground: 'GROUND_2', reason: 'Mortgage default' } },
      ]);
      expect(first.form).toEqual({ groundReason: 'Selling' });
      expect(first.answered).toBe(false);
      const all = roundTrip(
        'ground-reason',
        { groundReason: 'Nuisance' },
        first.saved,
        request({ ground: 'GROUND_14' })
      );
      expect(all.answered).toBe(true);
    });

    it('drops the reasons and details of grounds no longer chosen', () => {
      const reasoned = roundTrip(
        'ground-reason',
        { groundReason: 'Selling' },
        chosen,
        request({ ground: 'GROUND_1A' })
      ).saved;
      const dropped = roundTrip('other-grounds', { mandatoryGrounds: ['GROUND_2'] }, reasoned).saved;
      expect(dropped.grounds).toMatchObject({
        otherGrounds: ['GROUND_2'],
        otherGroundsDetails: undefined,
        groundReasons: [],
      });
    });
  });

  describe('regulated tenancy grounds', () => {
    const regulated: CitizenPossessionClaim = {
      eligibility: { legislativeCountry: 'England' },
      tenancy: { tenancyType: 'REGULATED' },
    };
    const chosen = roundTrip(
      'regulated-grounds',
      {
        mandatoryGrounds: ['REGULATED_GROUND_13', 'OTHER', 'GROUND_6'],
        'mandatoryGrounds.otherGroundsDetails': 'Subletting',
        discretionaryGrounds: ['REGULATED_GROUND_9', 'REGULATED_GROUND_1', 'GROUND_12'],
      },
      regulated
    );

    it('saves only the regulated grounds as pcs-api’s codes, keeping Others with its details', () => {
      expect(chosen.saved.grounds).toEqual({
        regulatedGrounds: ['REGULATED_GROUND_13', 'REGULATED_GROUND_9', 'REGULATED_GROUND_1'],
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Subletting',
        regulatedGroundReasons: [],
      });
      expect(chosen.form).toEqual({
        mandatoryGrounds: ['REGULATED_GROUND_13', 'OTHER'],
        'mandatoryGrounds.otherGroundsDetails': 'Subletting',
        discretionaryGrounds: ['REGULATED_GROUND_9', 'REGULATED_GROUND_1'],
        'discretionaryGrounds.otherGroundsDetails': undefined,
      });
      expect(chosen.answered).toBe(true);
    });

    it('asks a reason for every regulated ground but Others, mandatory grounds first, in the page order', () => {
      expect(groundsNeedingReasons(chosen.saved)).toEqual([
        'REGULATED_GROUND_13',
        'REGULATED_GROUND_1',
        'REGULATED_GROUND_9',
      ]);
      expect(groundForReasonOf(request({ ground: 'OTHER' }), chosen.saved)).toBeUndefined();
    });

    it('keeps the reasons with the regulated grounds, and drops those of grounds no longer chosen', () => {
      const reason = roundTrip(
        'ground-reason',
        { groundReason: 'Let as a holiday home' },
        chosen.saved,
        request({ ground: 'REGULATED_GROUND_13' })
      );
      expect(reason.saved.grounds?.regulatedGroundReasons).toEqual([
        { id: expect.any(String), value: { ground: 'REGULATED_GROUND_13', reason: 'Let as a holiday home' } },
      ]);
      expect(reason.saved.grounds?.groundReasons).toBeUndefined();

      const dropped = roundTrip('regulated-grounds', { discretionaryGrounds: ['REGULATED_GROUND_1'] }, reason.saved);
      expect(dropped.saved.grounds?.regulatedGroundReasons).toEqual([]);
    });

    it('deletes the owed rent answer when Ground 1 is unticked', () => {
      const owed = { ...chosen.saved, grounds: { ...chosen.saved.grounds, hasRentArrearsGrounds: 'YES' as const } };
      expect(
        roundTrip('regulated-grounds', { discretionaryGrounds: ['REGULATED_GROUND_1'] }, owed).saved.grounds
          ?.hasRentArrearsGrounds
      ).toBe('YES');
      expect(
        roundTrip('regulated-grounds', { mandatoryGrounds: ['REGULATED_GROUND_13'] }, owed).saved.grounds
          ?.hasRentArrearsGrounds
      ).toBeUndefined();
    });

    it.each([
      ['ASSURED', 'REGULATED'],
      ['REGULATED', 'ASSURED'],
      ['REGULATED', 'EXCLUDED'],
      ['ASSURED', 'OTHER'],
      ['OTHER', 'REGULATED'],
      ['OTHER', 'ASSURED'],
    ] as const)('forgets the grounds, reasons, owed rent and rent arrears on changing from %s to %s', (from, to) => {
      const claim: CitizenPossessionClaim = {
        tenancy: { tenancyType: from },
        grounds: {
          hasRentArrearsGrounds: 'YES',
          rentArrearsGrounds: ['GROUND_8'],
          hasOtherGrounds: 'YES',
          otherGrounds: ['GROUND_6', 'OTHER'],
          otherGroundsDetails: 'Subletting',
          groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } }],
          regulatedGrounds: ['REGULATED_GROUND_1'],
          regulatedGroundReasons: [{ id: 'b', value: { ground: 'REGULATED_GROUND_1', reason: 'Arrears' } }],
          otherTenancyGrounds: ['ANTI_SOCIAL'],
          otherTenancyGroundReasons: [{ id: 'c', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } }],
          hasExcludedGrounds: 'YES',
        },
        rentArrears: { rentAmount: '100000' },
      };
      const { saved } = roundTrip('tenancy-type', { tenancyType: to }, claim);
      expect(saved.grounds).toEqual({ hasExcludedGrounds: 'YES' });
      expect(saved.rentArrears).toBeUndefined();
    });

    it('keeps the grounds when the tenancy type is unchanged', () => {
      const claim: CitizenPossessionClaim = {
        tenancy: { tenancyType: 'ASSURED' },
        grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6'] },
      };
      expect(roundTrip('tenancy-type', { tenancyType: 'ASSURED' }, claim).saved.grounds).toEqual(claim.grounds);
    });

    it.each([
      ['EXCLUDED', 'ASSURED'],
      ['ASSURED', 'EXCLUDED'],
    ])('forgets the grounds and the rent arrears answers when the type changes from %s to %s', (before, after) => {
      const claim: CitizenPossessionClaim = {
        tenancy: { tenancyType: before as 'ASSURED' | 'EXCLUDED' },
        grounds: { hasExcludedGrounds: 'YES', hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'] },
        rentArrears: { rentAmount: '100000' },
      };
      const { saved } = roundTrip('tenancy-type', { tenancyType: after }, claim);
      expect(saved.grounds?.hasRentArrearsGrounds).toBeUndefined();
      expect(saved.grounds?.rentArrearsGrounds).toBeUndefined();
      expect(saved.rentArrears).toBeUndefined();
    });

    it('keeps the grounds when the tenancy type page is saved for later without a type', () => {
      const claim: CitizenPossessionClaim = {
        tenancy: { tenancyType: 'OTHER' },
        grounds: { otherTenancyGrounds: ['OTHER'] },
      };
      expect(roundTrip('tenancy-type', {}, claim).saved.grounds).toEqual(claim.grounds);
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
      expect(chosen.saved.grounds).toMatchObject({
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
      expect(roundTrip('wales-grounds', body, wales).saved.grounds?.hasRentArrearsGrounds).toBe(expected);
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
      expect(first.saved.grounds?.walesGroundReasons).toEqual([
        { id: expect.any(String), value: { ground: 'BUILDING_WORKS', reason: 'Building works' } },
      ]);
      expect(first.saved.grounds?.groundReasons).toBeUndefined();
      expect(first.form).toEqual({ groundReason: 'Building works' });
      expect(first.answered).toBe(false);

      const dropped = roundTrip(
        'wales-grounds',
        { walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] },
        first.saved
      );
      expect(dropped.saved.grounds?.walesGroundReasons).toEqual([]);
    });

    it('keeps the estate management grounds only with section 160, and drops their reasons with them', () => {
      const withReasons: CitizenPossessionClaim = {
        ...chosen.saved,
        grounds: {
          ...chosen.saved.grounds,
          walesGroundReasons: [
            { id: 'a', value: { ground: 'BUILDING_WORKS', reason: 'Works' } },
            { id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
          ],
        },
      };
      const unticked = roundTrip(
        'wales-grounds',
        {
          walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'],
          'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['BUILDING_WORKS'],
          walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
        },
        withReasons
      );
      expect(unticked.saved.grounds?.walesEstateManagementGrounds).toEqual([]);
      expect(unticked.saved.grounds?.walesGroundReasons).toEqual([
        { id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
      ]);
    });

    it('saves only the mandatory grounds a secure contract offers', () => {
      const secure: CitizenPossessionClaim = { ...wales, tenancy: { occupationContractType: 'SECURE_CONTRACT' } };
      expect(
        roundTrip(
          'wales-grounds',
          { walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181', 'LANDLORD_BREAK_CLAUSE_S199'] },
          secure
        ).saved.grounds
      ).toMatchObject({ walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'], hasRentArrearsGrounds: 'NO' });
    });

    it.each([
      ['STANDARD_CONTRACT', 'OTHER'],
      ['SECURE_CONTRACT', 'OTHER'],
      ['OTHER', 'STANDARD_CONTRACT'],
      ['OTHER', 'SECURE_CONTRACT'],
    ] as const)('forgets the grounds, reasons and rent arrears on changing the contract from %s to %s', (from, to) => {
      const claim: CitizenPossessionClaim = {
        ...wales,
        tenancy: { occupationContractType: from },
        grounds: {
          hasRentArrearsGrounds: 'YES',
          walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
          walesEstateManagementGrounds: ['BUILDING_WORKS'],
          walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
          walesGroundReasons: [{ id: 'a', value: { ground: 'BUILDING_WORKS', reason: 'Works' } }],
          otherGrounds: ['OTHER'],
          otherGroundsDetails: 'Subletting',
          otherTenancyGrounds: ['RENT_ARREARS', 'OTHER'],
          otherTenancyGroundReasons: [{ id: 'b', value: { ground: 'OTHER', reason: 'Subletting' } }],
        },
        rentArrears: { rentAmount: '100000' },
      };
      const { saved } = roundTrip('occupation-contract-type', { occupationContractType: to }, claim);
      expect(saved.grounds).toEqual({});
      expect(saved.rentArrears).toBeUndefined();
    });

    it('keeps the grounds on changing between a standard and a secure contract, for the draft save to reduce', () => {
      const claim: CitizenPossessionClaim = {
        ...wales,
        tenancy: { occupationContractType: 'STANDARD_CONTRACT' },
        grounds: { walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'] },
      };
      expect(
        roundTrip('occupation-contract-type', { occupationContractType: 'SECURE_CONTRACT' }, claim).saved.grounds
      ).toEqual(claim.grounds);
    });
  });

  describe('Other tenancy grounds', () => {
    const other: CitizenPossessionClaim = { tenancy: { tenancyType: 'OTHER', otherTenancyTypeDetails: 'Company let' } };

    it('saves the grounds chosen from the short list, and drops the reasons of grounds no longer chosen', () => {
      const chosen = roundTrip(
        'other-tenancy-grounds',
        { otherTenancyGrounds: ['OTHER', 'RENT_ARREARS', 'NOT_A_GROUND'] },
        {
          ...other,
          grounds: {
            otherTenancyGroundReasons: [
              { id: 'a', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } },
              { id: 'b', value: { ground: 'OTHER', reason: 'Subletting' } },
            ],
          },
        }
      );
      expect(chosen.saved.grounds).toEqual({
        otherTenancyGrounds: ['OTHER', 'RENT_ARREARS'],
        otherTenancyGroundReasons: [{ id: 'b', value: { ground: 'OTHER', reason: 'Subletting' } }],
      });
      expect(chosen.form).toEqual({ otherTenancyGrounds: ['OTHER', 'RENT_ARREARS'] });
      expect(chosen.answered).toBe(true);
      expect(roundTrip('other-tenancy-grounds', {}, other).answered).toBe(false);
    });

    it("saves each ground's reason from its own page, in the grounds page order, keeping their ids", () => {
      const claim: CitizenPossessionClaim = {
        ...other,
        grounds: {
          otherTenancyGrounds: ['OTHER', 'RENT_ARREARS', 'BREACH_OF_THE_TENANCY'],
          otherTenancyGroundReasons: [{ id: 'kept', value: { ground: 'OTHER', reason: 'Old' } }],
        },
      };
      const other1 = roundTrip(
        'ground-reason',
        { groundReason: 'Unlicensed occupier' },
        claim,
        request({ ground: 'OTHER' })
      );
      expect(other1.answered).toBe(false);
      const both = roundTrip(
        'ground-reason',
        { groundReason: 'Pets' },
        other1.saved,
        request({ ground: 'BREACH_OF_THE_TENANCY' })
      );
      expect(both.saved.grounds?.otherTenancyGroundReasons).toEqual([
        { id: expect.any(String), value: { ground: 'BREACH_OF_THE_TENANCY', reason: 'Pets' } },
        { id: 'kept', value: { ground: 'OTHER', reason: 'Unlicensed occupier' } },
      ]);
      expect(both.form).toEqual({ groundReason: 'Pets' });
      expect(both.answered).toBe(true);
    });
  });

  it.each([
    ['epc-available', 'hasEnergyPerformanceCertificate', 'noEnergyPerformanceCertificateReason'],
    ['gas-safety-available', 'hasGasSafetyReport', 'noGasSafetyReportReason'],
    ['eicr-available', 'hasElectricalInstallationConditionReport', 'noElectricalInstallationConditionReason'],
  ] as const)('asks %s why not on a no, and forgets it on a yes', (step, field, reason) => {
    const no = roundTrip(step, { [field]: 'no', [`${field}.${reason}`]: 'Not to hand' });
    expect(no.saved.tenancy).toEqual({ [field]: 'NO', [reason]: 'Not to hand' });
    expect(no.answered).toBe(true);
    const yes = roundTrip(step, { [field]: 'yes', [`${field}.${reason}`]: 'Stale' });
    expect(yes.saved.tenancy).toEqual({ [field]: 'YES', [reason]: undefined });
  });

  it.each([
    ['upload-epc', 'energyPerformanceDocuments'],
    ['upload-gas-safety', 'gasSafetyReportDocuments'],
    ['upload-eicr', 'electricalInstallationDocuments'],
  ] as const)('answers %s once a document is uploaded', (step, field) => {
    const answered = claimMappings[step].isAnswered!;
    expect(answered({}, request())).toBe(false);
    expect(answered({ tenancy: { [field]: [{ id: 'a', value: DOCUMENT }] } }, request())).toBe(true);
  });

  it.each([
    ['tenancy-agreement', 'tenancyAgreementAvailable', 'noTenancyAgreementReason', 'tenancy'],
    ['notice-served', 'noticeServed', 'noNoticeReason', 'notice'],
    ['notice-available', 'noticeAvailable', 'noticeUnavailableReason', 'notice'],
  ] as const)('asks %s why not on a no, and forgets it on a yes', (step, field, reason, group) => {
    const no = roundTrip(step, { [field]: 'no', [`${field}.${reason}`]: 'Lost it' });
    expect((no.saved as Record<string, Record<string, unknown>>)[group]).toEqual({
      [field]: 'NO',
      [reason]: 'Lost it',
    });
    expect(no.form).toEqual({ [field]: 'no', [`${field}.${reason}`]: 'Lost it' });
    const yes = roundTrip(step, { [field]: 'yes', [`${field}.${reason}`]: 'Lost it' }, no.saved);
    expect((yes.saved as Record<string, Record<string, unknown>>)[group][reason]).toBeUndefined();
  });

  it('saves the date and details of each way notice was served, and clears the others', () => {
    const { saved, form } = roundTrip(
      'notice-method',
      {
        noticeMethods: ['PERSONALLY_HANDED', 'EMAIL'],
        'noticeMethods.handedToName': 'Brad Dolan',
        'noticeMethods.handedDate-day': '9',
        'noticeMethods.handedDate-month': '6',
        'noticeMethods.handedDate-year': '2026',
        'noticeMethods.emailedTo': 'tenant@example.test',
        'noticeMethods.emailedDate-day': '10',
        'noticeMethods.emailedDate-month': '6',
        'noticeMethods.emailedDate-year': '2026',
      },
      { notice: { noticeServed: 'YES', postedDate: '2026-01-01' } }
    );
    expect(saved.notice).toEqual(
      expect.objectContaining({
        noticeServed: 'YES',
        noticeMethods: ['PERSONALLY_HANDED', 'EMAIL'],
        handedToName: 'Brad Dolan',
        handedDate: '2026-06-09',
        emailedTo: 'tenant@example.test',
        emailedDate: '2026-06-10',
        postedDate: undefined,
      })
    );
    expect(form).toMatchObject({
      noticeMethods: ['PERSONALLY_HANDED', 'EMAIL'],
      'noticeMethods.handedToName': 'Brad Dolan',
      'noticeMethods.handedDate': { day: '9', month: '6', year: '2026' },
    });
  });

  it('counts how notice was served as answered only when each way chosen has its date and details', () => {
    const answered = (notice: NonNullable<CitizenPossessionClaim['notice']>) =>
      claimMappings['notice-method'].isAnswered!({ notice }, {} as Request);
    expect(answered({})).toBe(false);
    expect(answered({ noticeMethods: ['FIRST_CLASS_POST'] })).toBe(false);
    expect(answered({ noticeMethods: ['FIRST_CLASS_POST'], postedDate: '2026-01-01' })).toBe(true);
    expect(answered({ noticeMethods: ['EMAIL'], emailedDate: '2026-01-01' })).toBe(false);
    expect(answered({ noticeMethods: ['EMAIL'], emailedDate: '2026-01-01', emailedTo: 'a@b.test' })).toBe(true);
    expect(answered({ noticeMethods: ['FIRST_CLASS_POST', 'PERSONALLY_HANDED'], postedDate: '2026-01-01' })).toBe(
      false
    );
  });

  it('saves money as pence and reads it back as pounds', () => {
    const { saved, form } = roundTrip('rent-amount', { rentAmount: '1,250.5' });
    expect(saved.rentArrears?.rentAmount).toBe('125050');
    expect(form).toEqual({ rentAmount: '1250.50' });
  });

  it('dates the current arrears today', () => {
    const { saved } = roundTrip('current-arrears', { currentArrears: '3000' });
    expect(saved.rentArrears).toEqual({
      currentArrears: '300000',
      currentArrearsDate: new Date().toISOString().slice(0, 10),
    });
  });

  it('takes upload, or create for rent paid weekly, fortnightly or monthly', () => {
    expect(roundTrip('arrears-proof', { proofType: 'UPLOAD_STATEMENT' }).saved.rentArrears?.proofType).toBe(
      'UPLOAD_STATEMENT'
    );
    expect(roundTrip('arrears-proof', { proofType: 'LEDGER' }).saved.rentArrears?.proofType).toBeUndefined();
    const monthly: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'MONTHLY' } };
    const table = request({}, monthly);
    expect(roundTrip('arrears-proof', { proofType: 'TABLE' }, monthly, table).saved.rentArrears?.proofType).toBe(
      'TABLE'
    );
    const other = request({}, { rentArrears: { rentFrequency: 'OTHER' } });
    expect(roundTrip('arrears-proof', { proofType: 'TABLE' }, {}, other).saved.rentArrears?.proofType).toBeUndefined();
  });

  it('counts creating a rent statement as not answered once the rent is paid at some other frequency', () => {
    const other: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'OTHER', proofType: 'TABLE' } };
    expect(claimMappings['arrears-proof'].isAnswered!(other, request({}, other))).toBe(false);
  });

  it('generates the rent statement from the start date to today, then regenerates it when the rent changes', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY', rentDueDay: 1 },
    };
    const { saved, form } = roundTrip(
      'statement-period',
      { statementStart: { day: '1', month: '6', year: '2026' } },
      claim
    );
    expect(saved.rentArrears?.rentHistoryTable).toEqual([
      { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
      { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
      { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
    ]);
    expect(form).toEqual({ statementStart: { day: '1', month: '6', year: '2026' } });
    const { saved: rentRise } = roundTrip('rent-amount', { rentAmount: '1100' }, saved);
    expect(rentRise.rentArrears?.rentHistoryTable?.map(row => row.value.amountDue)).toEqual([
      '110000',
      '110000',
      '110000',
    ]);
  });

  it('lays weekly rent out from the first due weekday on or after the start date', () => {
    const claim: CitizenPossessionClaim = { rentArrears: { rentAmount: '15000', rentFrequency: 'WEEKLY' } };
    const req = request();
    const { saved: withWeekday } = roundTrip('rent-due-weekday', { rentDueWeekday: 'MONDAY' }, claim, req);
    expect(withWeekday.rentArrears?.rentDueWeekday).toBe('MONDAY');
    const { saved } = roundTrip(
      'statement-period',
      { statementStart: { day: '3', month: '6', year: '2026' } },
      withWeekday,
      req
    );
    expect(saved.rentArrears?.rentHistoryTable?.map(row => row.value.dateDue)).toEqual([
      '2026-06-08',
      '2026-06-15',
      '2026-06-22',
      '2026-06-29',
      '2026-07-06',
      '2026-07-13',
      '2026-07-20',
      '2026-07-27',
      '2026-08-03',
      '2026-08-10',
      '2026-08-17',
      '2026-08-24',
      '2026-08-31',
    ]);
    const { saved: tuesdays } = roundTrip('rent-due-weekday', { rentDueWeekday: 'TUESDAY' }, saved, req);
    expect(tuesdays.rentArrears?.rentHistoryTable?.[0].value.dateDue).toBe('2026-06-09');
    expect(
      roundTrip('rent-due-weekday', { rentDueWeekday: 'FUNDAY' }, claim).saved.rentArrears?.rentDueWeekday
    ).toBeUndefined();
  });

  it('asks how rent is paid only as one of the two patterns', () => {
    expect(
      roundTrip('rent-payment-pattern', { rentPaymentPattern: 'INFORMAL' }).saved.rentArrears?.rentPaymentPattern
    ).toBe('INFORMAL');
    expect(
      roundTrip('rent-payment-pattern', { rentPaymentPattern: 'DAILY' }).saved.rentArrears?.rentPaymentPattern
    ).toBeUndefined();
    expect(roundTrip('rent-payment-pattern', {}).answered).toBe(false);
  });

  it('asks the proof type again when rent paid at fixed intervals replaces an informal arrangement', () => {
    const informal: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL', proofType: 'UPLOAD_STATEMENT' },
    };
    expect(
      roundTrip('rent-payment-pattern', { rentPaymentPattern: 'FIXED_INTERVALS' }, informal).saved.rentArrears
        ?.proofType
    ).toBeUndefined();
  });

  describe('the rent interval', () => {
    const fixed: CitizenPossessionClaim = {
      rentArrears: {
        rentAmount: '300000',
        rentFrequency: 'OTHER',
        rentPaymentPattern: 'FIXED_INTERVALS',
        proofType: 'TABLE',
      },
    };

    it('saves a whole number and a unit, and shows them again', () => {
      const { saved, form, answered } = roundTrip(
        'rent-interval',
        { rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' },
        fixed
      );
      expect(saved.rentArrears).toMatchObject({ rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' });
      expect(form).toEqual({ rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' });
      expect(answered).toBe(true);
    });

    it('is unanswered without both, and drops a unit that is not one of the four', () => {
      expect(roundTrip('rent-interval', { rentIntervalCount: '3' }, fixed).answered).toBe(false);
      expect(
        roundTrip('rent-interval', { rentIntervalCount: '3', rentIntervalUnit: 'DECADES' }, fixed).saved.rentArrears
          ?.rentIntervalUnit
      ).toBeUndefined();
    });

    it('marks a count that cannot be read, so a save for later keeps the saved one', () => {
      expect(
        roundTrip('rent-interval', { rentIntervalCount: 'abc', rentIntervalUnit: 'DAYS' }, fixed).saved.rentArrears
          ?.rentIntervalCount
      ).toBe(UNREADABLE);
    });

    it('lays the statement out again, keeping payments, when the interval changes', () => {
      const req = request();
      const { saved: every3Months } = roundTrip(
        'rent-interval',
        { rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' },
        fixed,
        req
      );
      const { saved: started } = roundTrip(
        'statement-period',
        { statementStart: { day: '1', month: '3', year: '2026' } },
        every3Months,
        req
      );
      const dueDates = (claim: CitizenPossessionClaim) =>
        claim.rentArrears?.rentHistoryTable?.filter(row => row.value.amountDue).map(row => row.value.dateDue);
      expect(dueDates(started)).toEqual(['2026-03-01', '2026-06-01']);
      const { saved: monthly } = roundTrip(
        'rent-interval',
        { rentIntervalCount: '1', rentIntervalUnit: 'MONTHS' },
        started,
        req
      );
      expect(dueDates(monthly)).toEqual([
        '2026-03-01',
        '2026-04-01',
        '2026-05-01',
        '2026-06-01',
        '2026-07-01',
        '2026-08-01',
      ]);
    });
  });

  it('no longer offers fortnightly rent, and no longer writes the other frequency details', () => {
    expect(
      roundTrip('rent-frequency', { rentFrequency: 'FORTNIGHTLY' }).saved.rentArrears?.rentFrequency
    ).toBeUndefined();
    const { saved, form } = roundTrip(
      'rent-frequency',
      { rentFrequency: 'OTHER', 'rentFrequency.otherFrequencyDetails': 'Every 3 weeks' },
      { rentArrears: { otherFrequencyDetails: 'old' } }
    );
    expect(saved.rentArrears?.rentFrequency).toBe('OTHER');
    expect(form).toEqual({ rentFrequency: 'OTHER' });
  });

  it('forgets the way of proving the arrears chosen for another frequency when it changes back', () => {
    const other: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'OTHER', proofType: 'UPLOAD_STATEMENT' } };
    expect(
      roundTrip('rent-frequency', { rentFrequency: 'WEEKLY' }, other).saved.rentArrears?.proofType
    ).toBeUndefined();
    const weekly: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'WEEKLY', proofType: 'UPLOAD_STATEMENT' } };
    expect(roundTrip('rent-frequency', { rentFrequency: 'MONTHLY' }, weekly).saved.rentArrears?.proofType).toBe(
      'UPLOAD_STATEMENT'
    );
  });

  describe('changing the due day of a rent statement', () => {
    const monthly: CitizenPossessionClaim = {
      rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY', rentDueDay: 1 },
    };
    const period = { statementStart: { day: '1', month: '6', year: '2026' } };
    const dueDates = (claim: CitizenPossessionClaim) =>
      claim.rentArrears?.rentHistoryTable?.filter(row => row.value.amountDue).map(row => row.value.dateDue);

    it('lays the periods out again from the same start date to today', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      expect(dueDates(saved)).toEqual(['2026-06-01', '2026-07-01', '2026-08-01']);
      const { saved: moved } = roundTrip('rent-due-day', { rentDueDay: '15' }, saved, req);
      expect(dueDates(moved)).toEqual(['2026-06-15', '2026-07-15', '2026-08-15']);
    });

    it('keeps a period’s changed amount and date due when the same start date is saved again', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const changed = roundTrip(
        'rent-statement-due',
        { dateDue: { day: '3', month: '7', year: '2026' }, amountDue: '1500' },
        saved,
        request({ period: '2026-07-01' })
      ).saved;
      const { saved: again } = roundTrip('statement-period', period, changed, req);
      expect(again.rentArrears?.rentHistoryTable?.map(row => row.value)).toEqual(
        changed.rentArrears?.rentHistoryTable?.map(row => row.value)
      );
      const { saved: earlier } = roundTrip(
        'statement-period',
        { statementStart: { day: '1', month: '5', year: '2026' } },
        changed,
        req
      );
      expect(dueDates(earlier)).toEqual(['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01']);
    });

    it('uses the dates given only for the claim they were given for', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const otherClaim = request({}, {}, '1777027600019999');
      otherClaim.session = req.session;
      expect(rentStatementRange({ rentArrears: { rentFrequency: 'WEEKLY' } }, otherClaim)).toBeUndefined();
      expect(rentStatementRange(saved, req)).toEqual({ statementStart: '2026-06-01', statementEnd: '2026-08-31' });
      expect(req.session.rentStatementPeriods).toEqual({ [CASE]: { statementStart: '2026-06-01' } });
    });

    it('starts from the first period its rows hold when the date given is no longer in the session', () => {
      const { saved } = roundTrip('statement-period', period, monthly);
      const { saved: moved } = roundTrip('rent-due-day', { rentDueDay: '15' }, saved, request());
      expect(dueDates(moved)).toEqual(['2026-06-15', '2026-07-15', '2026-08-15']);
    });

    it('carries the payments entered over to the new periods by date', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const paid = roundTrip(
        'rent-statement-payment',
        { datePaid: { day: '20', month: '8', year: '2026' }, amountPaid: '500' },
        saved,
        request({ period: '2026-08-01' })
      ).saved;
      const { saved: moved } = roundTrip('rent-due-day', { rentDueDay: '15' }, paid, req);
      expect(moved.rentArrears?.rentHistoryTable?.find(row => row.value.amountPaid)?.value).toMatchObject({
        periodStart: '2026-08-15',
        datePaid: '2026-08-20',
        amountPaid: '50000',
      });
    });

    it('lays weekly rent out again over the same period when the frequency changes', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const { saved: weekly } = roundTrip('rent-frequency', { rentFrequency: 'WEEKLY' }, saved, req);
      expect(dueDates(weekly)?.slice(-1)).toEqual(['2026-08-31']);
    });
  });

  describe('a statement period with as many rent periods as a statement can show', () => {
    const monthly: CitizenPossessionClaim = {
      rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY', rentDueDay: 15 },
    };
    const fullPeriod = { statementStart: { day: '20', month: '12', year: '2004' } };

    it('refuses a change of frequency or due day that would add more, rather than dropping the later ones', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', fullPeriod, monthly, req);
      expect(saved.rentArrears?.rentHistoryTable).toHaveLength(260);
      expect(rentChangeExceedsLimit(saved, req, { rentFrequency: 'WEEKLY' })).toBe(true);
      expect(rentChangeExceedsLimit(saved, req, { rentDueDay: 25 })).toBe(true);
      expect(rentChangeExceedsLimit(saved, req, { rentDueDay: 5 })).toBe(false);
      expect(rentChangeExceedsLimit(saved, req, { rentFrequency: 'OTHER' })).toBe(false);
    });

    it('keeps the rent as it was when such a change is saved for later', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', fullPeriod, monthly, req);
      expect(roundTrip('rent-frequency', { rentFrequency: 'WEEKLY' }, saved, req).saved).toEqual(saved);
      expect(roundTrip('rent-due-day', { rentDueDay: '25' }, saved, req).saved).toEqual(saved);
    });

    it('does not lay out a period with more, but remembers its start date, as Save for later keeps the answer', () => {
      const req = request();
      const { saved } = roundTrip(
        'statement-period',
        { statementStart: { day: '10', month: '12', year: '2004' } },
        monthly,
        req
      );
      expect(saved).toEqual(monthly);
      expect(Object.values(req.session.rentStatementPeriods ?? {})).toEqual([{ statementStart: '2004-12-10' }]);
    });
  });

  describe('payments on a rent statement', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: {
        rentFrequency: 'MONTHLY',
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000', amountPaid: '5000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    };

    it('takes a payment made in the period, or before the first or after the last', () => {
      expect(paymentDateLimitsOf(request({ period: '2026-06-01' }), claim)).toEqual({ latest: '2026-06-30' });
      expect(paymentDateLimitsOf(request({ period: '2026-07-01' }), claim)).toEqual({
        earliest: '2026-07-01',
        latest: '2026-07-31',
      });
      expect(paymentDateLimitsOf(request({ period: '2026-08-01' }), claim)).toEqual({ earliest: '2026-08-01' });
      expect(paymentDateLimitsOf(request({ period: '2026-09-01' }), claim)).toEqual({});
    });
  });

  it('removes an item by its id, so repeating the removal changes nothing', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [
        { id: 'first', value: { nameKnown: 'NO' } },
        { id: 'second', value: { nameKnown: 'YES' } },
        { id: 'third', value: { nameKnown: 'YES' } },
      ],
    };
    const once = roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, request({ id: 'second' })).saved;
    expect(once.defendants?.map(item => item.id)).toEqual(['first', 'third']);
    const twice = roundTrip('remove-defendant', { confirmRemove: 'yes' }, once, request({ id: 'second' })).saved;
    expect(twice.defendants?.map(item => item.id)).toEqual(['first', 'third']);
    expect(roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, request({ id: 'first' })).saved).toEqual(
      claim
    );
    expect(roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, request({ index: '1' })).saved).toEqual(
      claim
    );
  });

  it('keeps an unreadable date or amount as the saved one, and a cleared answer cleared', () => {
    const saved: CitizenPossessionClaim = { rentArrears: { rentAmount: '100000', recoverySteps: 'Letters' } };
    expect(roundTrip('rent-amount', { rentAmount: 'lots' }, saved).saved.rentArrears?.rentAmount).toBe(UNREADABLE);
    expect(roundTrip('rent-amount', { rentAmount: '' }, saved).saved.rentArrears?.rentAmount).toBeUndefined();
    expect(
      roundTrip('tenancy-start-date', { tenancyStartDate: { day: '31', month: '2', year: '2020' } }).saved.tenancy
        ?.tenancyStartDate
    ).toBe(UNREADABLE);
  });

  it('removes a defendant after the first only when confirmed', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [{ value: { nameKnown: 'NO' } }, { value: { nameKnown: 'YES' } }],
    };
    expect(roundTrip('remove-defendant', { confirmRemove: 'no' }, claim, request({ index: '1' })).saved).toEqual(claim);
    expect(
      roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, request({ index: '1' })).saved.defendants
    ).toEqual([{ value: { nameKnown: 'NO' } }]);
    expect(
      roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, request({ index: '0' })).saved.defendants
    ).toHaveLength(2);
  });

  it('records a payment against a rent period and edits it by row', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: {
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } }],
      },
    };
    const body = { datePaid: { day: '5', month: '6', year: '2026' }, amountPaid: '50' };
    const { saved } = roundTrip('rent-statement-payment', body, claim, request({ period: '2026-06-01' }));
    expect(saved.rentArrears?.rentHistoryTable?.[0].value).toMatchObject({
      datePaid: '2026-06-05',
      amountPaid: '5000',
    });
    const { saved: edited, form } = roundTrip(
      'rent-statement-payment',
      { ...body, amountPaid: '75' },
      saved,
      request({ row: '0' })
    );
    expect(edited.rentArrears?.rentHistoryTable?.[0].value.amountPaid).toBe('7500');
    expect(form).toEqual({ datePaid: { day: '5', month: '6', year: '2026' }, amountPaid: '75.00' });
    expect(roundTrip('rent-statement-payment', body, claim, request({ period: '1999-01-01' })).saved).toEqual(claim);
  });

  const shown = (periodStart: string, datePaid: string, amountPaid: string) => ({
    removePeriod: periodStart,
    removeDatePaid: datePaid,
    removeAmountPaid: amountPaid,
  });

  it('removes a payment by its row, moving the period’s next payment up onto its own row', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: {
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-06-01', datePaid: '2026-06-20', amountPaid: '2500' } },
        ],
      },
    };
    expect(
      roundTrip(
        'rent-statement-remove-payment',
        shown('2026-06-01', '2026-06-05', '5000'),
        claim,
        request({ row: '0' })
      ).saved.rentArrears?.rentHistoryTable
    ).toEqual([
      {
        value: {
          periodStart: '2026-06-01',
          dateDue: '2026-06-01',
          amountDue: '100000',
          datePaid: '2026-06-20',
          amountPaid: '2500',
        },
      },
    ]);
    expect(
      roundTrip(
        'rent-statement-remove-payment',
        shown('2026-06-01', '2026-06-20', '2500'),
        claim,
        request({ row: '1' })
      ).saved.rentArrears?.rentHistoryTable
    ).toEqual([claim.rentArrears!.rentHistoryTable![0]]);
  });

  it('removes a payment once: a repeat, or a different payment shown, removes nothing', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: {
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-06-01', datePaid: '2026-06-20', amountPaid: '2500' } },
        ],
      },
    };
    const body = shown('2026-06-01', '2026-06-05', '5000');
    const once = roundTrip('rent-statement-remove-payment', body, claim, request({ row: '0' })).saved;
    expect(once.rentArrears?.rentHistoryTable).toHaveLength(1);
    expect(roundTrip('rent-statement-remove-payment', body, once, request({ row: '0' })).saved).toEqual(once);
    for (const mismatch of [
      shown('2026-06-01', '2026-06-05', '4000'),
      shown('2026-06-01', '2026-06-06', '5000'),
      shown('2026-07-01', '2026-06-05', '5000'),
      {},
    ]) {
      expect(roundTrip('rent-statement-remove-payment', mismatch, claim, request({ row: '0' })).saved).toEqual(claim);
    }
  });

  it('removes nothing for a row the statement does not have or that holds no payment', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: {
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } }],
      },
    };
    expect(roundTrip('rent-statement-remove-payment', {}, claim, request({ row: '0' })).saved).toEqual(claim);
    expect(roundTrip('rent-statement-remove-payment', {}, claim, request({ row: '7' })).saved).toEqual(claim);
    expect(roundTrip('rent-statement-remove-payment', {}, claim, request()).saved).toEqual(claim);
  });

  describe('changing the rent due in a period', () => {
    const claim: CitizenPossessionClaim = {
      rentArrears: {
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-06',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    };
    const body = { amountDue: '1,500', dateDue: { day: '3', month: '7', year: '2026' } };

    it('saves the amount and date into the period’s own row and reads them back', () => {
      const { saved, form } = roundTrip('rent-statement-due', body, claim, request({ period: '2026-07-01' }));
      expect(saved.rentArrears?.rentHistoryTable).toEqual([
        {
          value: {
            periodStart: '2026-07-01',
            dateDue: '2026-07-03',
            amountDue: '150000',
            datePaid: '2026-07-06',
            amountPaid: '5000',
          },
        },
        claim.rentArrears!.rentHistoryTable![1],
      ]);
      expect(form).toEqual({ amountDue: '1500.00', dateDue: { day: '3', month: '7', year: '2026' } });
    });

    it('changes nothing for a period the statement does not have, or an amount or date it cannot read', () => {
      expect(roundTrip('rent-statement-due', body, claim, request({ period: '1999-01-01' })).saved).toEqual(claim);
      expect(
        roundTrip('rent-statement-due', { ...body, amountDue: 'lots' }, claim, request({ period: '2026-07-01' })).saved
      ).toEqual(claim);
      expect(
        roundTrip(
          'rent-statement-due',
          { ...body, dateDue: { day: '31', month: '2', year: '2026' } },
          claim,
          request({ period: '2026-07-01' })
        ).saved
      ).toEqual(claim);
    });
  });

  it.each([
    ['defendant-circumstances', 'defendantCircumstances', 'defendantCircumstancesAnswered'],
    ['claimant-circumstances', 'claimantCircumstances', 'claimantCircumstancesAnswered'],
  ] as const)('answers %s on Save and continue even when it is blank', (step, field, marker) => {
    const { saved, answered } = roundTrip(step, { [field]: '   ' });
    expect(saved.circumstances?.[field]).toBe('');
    expect(saved.circumstances?.[marker]).toBe('YES');
    expect(answered).toBe(true);
  });

  it.each([
    ['defendant-circumstances', 'defendantCircumstances', 'defendantCircumstancesAnswered'],
    ['claimant-circumstances', 'claimantCircumstances', 'claimantCircumstancesAnswered'],
  ] as const)('does not answer %s on Save for later, and keeps it answered when it was', (step, field, marker) => {
    const later = roundTrip(step, { [field]: 'Half written', action: 'saveForLater' });
    expect(later.saved.circumstances?.[field]).toBe('Half written');
    expect(later.answered).toBe(false);
    const kept = roundTrip(
      step,
      { [field]: '', action: 'saveForLater' },
      { circumstances: { [field]: '', [marker]: 'YES' } }
    );
    expect(kept.saved.circumstances?.[marker]).toBe('YES');
    expect(kept.answered).toBe(true);
  });

  it('leaves the steps taken to recover the arrears unanswered when blank', () => {
    const { saved, answered } = roundTrip('recovery-steps', { recoverySteps: '   ' });
    expect(saved.rentArrears?.recoverySteps).toBeUndefined();
    expect(answered).toBe(false);
  });

  it('marks the other files page visited even without an upload', () => {
    expect(roundTrip('upload-other-documents', {}).saved.otherInformation).toEqual({ otherDocuments: [] });
  });

  it('agrees the statement of truth only when both parts are confirmed', () => {
    expect(
      roundTrip('check-your-answers', { statementOfTruth: ['belief'] }).saved.submission?.statementOfTruthAgreed
    ).toBeUndefined();
    expect(
      roundTrip('check-your-answers', {
        statementOfTruth: ['contempt', 'belief'],
        statementOfTruthFullName: 'Billy Wright',
      }).saved.submission
    ).toEqual({
      statementOfTruthAgreed: 'YES',
      statementOfTruthFullName: 'Billy Wright',
      statementOfTruthPosition: undefined,
    });
  });

  it.each([
    ['claimant-text-message', 'contactByText', 'claimant'],
    ['multiple-claimants', 'multipleClaimants', 'claimant'],
    ['rent-arrears-claim', 'hasRentArrearsGrounds', 'grounds'],
    ['other-grounds-claim', 'hasOtherGrounds', 'grounds'],
    ['money-judgment', 'moneyJudgmentWanted', 'rentArrears'],
    ['general-application', 'generalApplicationIntent', 'otherInformation'],
  ] as const)('saves the %s yes or no answer', (step, field, group) => {
    const { saved, form, answered } = roundTrip(step, { [field]: 'no' });
    expect((saved as Record<string, Record<string, unknown>>)[group][field]).toBe('NO');
    expect(form).toEqual({ [field]: 'no' });
    expect(answered).toBe(true);
  });
});

describe('the upload files and other information pages', () => {
  it('marks the upload files page answered with nothing to upload when saved and continued without a file', () => {
    const { saved, answered } = roundTrip('upload-other-documents', {});
    expect(saved.otherInformation).toEqual({ otherDocuments: [] });
    expect(answered).toBe(true);
  });

  it('keeps the files already uploaded when the upload files page is saved again', () => {
    const files = [{ id: 'f1', value: { document_filename: 'a.pdf', document_url: 'u', document_binary_url: 'b' } }];
    expect(roundTrip('upload-other-documents', {}, { otherInformation: { otherDocuments: files } }).saved).toEqual({
      otherInformation: { otherDocuments: files },
    });
  });

  it('leaves the upload files page unanswered when saved for later', () => {
    const { saved, answered } = roundTrip('upload-other-documents', { action: 'saveForLater' });
    expect(saved.otherInformation).toBeUndefined();
    expect(answered).toBe(false);
  });

  it('saves Yes to other reasons with its details, and reads both back', () => {
    const { saved, form, answered } = roundTrip('other-reasons', {
      hasOtherReasons: 'yes',
      'hasOtherReasons.otherReasonsDetail': ' The tenant sublet ',
    });
    expect(saved.otherInformation).toEqual({ hasOtherReasons: 'YES', otherReasonsDetail: 'The tenant sublet' });
    expect(form).toEqual({ hasOtherReasons: 'yes', 'hasOtherReasons.otherReasonsDetail': 'The tenant sublet' });
    expect(answered).toBe(true);
  });

  it('drops the details when the answer to other reasons is No', () => {
    const { saved, answered } = roundTrip(
      'other-reasons',
      { hasOtherReasons: 'no', 'hasOtherReasons.otherReasonsDetail': 'Left over' },
      { otherInformation: { hasOtherReasons: 'YES', otherReasonsDetail: 'The tenant sublet' } }
    );
    expect(saved.otherInformation).toEqual({ hasOtherReasons: 'NO', otherReasonsDetail: undefined });
    expect(answered).toBe(true);
  });

  it('leaves other reasons unanswered until an answer is chosen', () => {
    expect(roundTrip('other-reasons', {}).answered).toBe(false);
  });

  it('leaves other reasons unanswered for Yes until the details are given', () => {
    expect(roundTrip('other-reasons', { hasOtherReasons: 'yes' }).answered).toBe(false);
  });

  it('keeps the Wales checklist when the other reasons are saved', () => {
    const { saved } = roundTrip(
      'other-reasons',
      { hasOtherReasons: 'no' },
      { otherInformation: { uploadedDocumentChecklist: ['DEPOSIT_SCHEME'] } }
    );
    expect(saved.otherInformation?.uploadedDocumentChecklist).toEqual(['DEPOSIT_SCHEME']);
  });
});
