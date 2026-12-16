import type { Request } from 'express';

import type { CcdCaseAddress } from '../../../../main/services/ccdCase.interface';
import {
  type CitizenPossessionClaim,
  TENANCY_TYPE_VALUES,
} from '../../../../main/services/citizenPossessionClaim.interface';
import { groundsOf, withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import { normaliseClaim } from '../../../../main/steps/make-a-claim/claimDraft';
import {
  additionalClaimantAnswered,
  claimMappings,
  groundForReasonOf,
  nextAdditionalClaimantIndex,
  propertyAddressOf,
} from '../../../../main/steps/make-a-claim/claimMapping';

const CASE = '1777027600017761';
const PROPERTY = { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' };

function request(
  citizenPossessionClaim: CitizenPossessionClaim = {},
  email = 'landlord@example.test',
  query: Record<string, string> = {}
): Request {
  return {
    query,
    session: { user: { email } },
    res: { locals: { validatedCase: { id: CASE, data: { propertyAddress: PROPERTY, citizenPossessionClaim } } } },
  } as unknown as Request;
}

function requestWith(session: Record<string, unknown>): Request {
  const req = request();
  (req as unknown as { session: Record<string, unknown> }).session = { user: { email: 'a@b.test' }, ...session };
  (req as unknown as { params: Record<string, string> }).params = { caseReference: CASE };
  return req;
}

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

describe('claim mappings', () => {
  it('saves the claimant type and reads it back', () => {
    const { saved, form, answered } = roundTrip('individual-or-organisation', {
      individualOrOrganisation: 'INDIVIDUAL',
    });
    expect(saved).toEqual({ claimant: { clientClaimantType: 'INDIVIDUAL' } });
    expect(form).toEqual({ individualOrOrganisation: 'INDIVIDUAL' });
    expect(answered).toBe(true);
  });

  it('ignores a claimant type it does not know', () => {
    const { saved, answered } = roundTrip('individual-or-organisation', { individualOrOrganisation: 'TRUST' });
    expect(saved).toEqual({ claimant: { clientClaimantType: undefined } });
    expect(answered).toBe(false);
  });

  it('keeps the other claimant answers when one page changes', () => {
    const { saved, form, answered } = roundTrip(
      'claimant-name',
      { firstName: ' Billy ', lastName: 'Wright' },
      { claimant: { clientClaimantType: 'INDIVIDUAL' } }
    );
    expect(saved.claimant).toEqual({ clientClaimantType: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright' });
    expect(form).toEqual({ firstName: 'Billy', lastName: 'Wright' });
    expect(answered).toBe(true);
  });

  it('clears a name left empty, and counts the name as answered only with both parts', () => {
    const { saved, answered } = roundTrip(
      'claimant-name',
      { firstName: '  ', lastName: 'Wright' },
      { claimant: { firstName: 'Billy', lastName: 'Wright' } }
    );
    expect(saved.claimant).toEqual({ firstName: undefined, lastName: 'Wright' });
    expect(answered).toBe(false);
  });

  it('saves a registered company’s name and reads it back', () => {
    const { saved, form, answered } = roundTrip(
      'organisation-name',
      { organisationName: ' Acme Lettings Ltd ' },
      { claimant: { clientClaimantType: 'ORGANISATION' } }
    );
    expect(saved.claimant).toEqual({ clientClaimantType: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' });
    expect(form).toEqual({ organisationName: 'Acme Lettings Ltd' });
    expect(answered).toBe(true);
  });

  it('clears a company name left empty, and does not count it as answered', () => {
    const { saved, answered } = roundTrip(
      'organisation-name',
      { organisationName: '  ' },
      { claimant: { clientClaimantType: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' } }
    );
    expect(saved.claimant).toEqual({ clientClaimantType: 'ORGANISATION', organisationName: undefined });
    expect(answered).toBe(false);
  });
});

describe('contact details', () => {
  describe('a name saved for later that its page would refuse (HDPI-10429)', () => {
    const savedName = {
      claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'Jo', lastName: 'Smith' },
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
      const company = { claimant: { clientClaimantType: 'ORGANISATION', organisationName: 'Acme' } } as const;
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
        additionalClaimants: [{ id: 'a', value: { claimantType: 'INDIVIDUAL', firstName: 'Al', lastName: 'Jones' } }],
      };
      expect(
        roundTrip(
          'additional-claimant-name',
          later({ firstName: 'Al😀', lastName: 'Jones' }),
          claim,
          request({}, undefined, { index: '0' })
        ).saved.additionalClaimants?.[0].value
      ).toMatchObject({ firstName: 'Al', lastName: 'Jones' });
    });
  });

  it('saves an address from the postcode finder fields', () => {
    const { saved, form, answered } = roundTrip('claimant-address', {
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
    expect(answered).toBe(true);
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
      answered: true,
    });
    expect(
      roundTrip('claimant-email', { useAccountEmail: 'no', 'useAccountEmail.emailAddress': 'other@example.test' })
    ).toMatchObject({
      saved: { claimant: { contactByEmail: 'NO', emailAddress: 'other@example.test' } },
      form: { useAccountEmail: 'no', 'useAccountEmail.emailAddress': 'other@example.test' },
    });
  });

  it('never saves an account email too long to keep, and asks for another', () => {
    const req = request({}, `pl-${'x'.repeat(250)}@example.test`);
    const { saved, form, answered } = roundTrip('claimant-email', { useAccountEmail: 'yes' }, {}, req);
    expect(saved.claimant).toEqual({ contactByEmail: undefined, emailAddress: undefined });
    expect(form).toEqual({ useAccountEmail: 'no', 'useAccountEmail.emailAddress': undefined });
    expect(answered).toBe(false);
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
    const { saved, answered } = roundTrip('claimant-phone', {
      contactByPhone: 'no',
      'contactByPhone.phoneNumber': '0123',
    });
    expect(saved.claimant).toEqual({ contactByPhone: 'NO', phoneNumber: undefined });
    expect(answered).toBe(true);
  });

  it('counts a Yes to calls unanswered until a phone number is kept', () => {
    expect(roundTrip('claimant-phone', { contactByPhone: 'yes', action: 'saveForLater' }).answered).toBe(false);
    expect(
      roundTrip('claimant-phone', { contactByPhone: 'yes', 'contactByPhone.phoneNumber': '07700 900 982' }).answered
    ).toBe(true);
    expect(roundTrip('claimant-phone', {}).answered).toBe(false);
  });
});

describe('other claimants', () => {
  it('saves No and counts it as answered', () => {
    const { saved, form, answered } = roundTrip('multiple-claimants', { multipleClaimants: 'no' });
    expect(saved.hasAdditionalClaimants).toBe('NO');
    expect(form).toEqual({ multipleClaimants: 'no' });
    expect(answered).toBe(true);
  });

  it('saves Yes, but does not count it as answered until the other claimants are', () => {
    const { saved, form, answered } = roundTrip('multiple-claimants', { multipleClaimants: 'yes' });
    expect(saved.hasAdditionalClaimants).toBe('YES');
    expect(form).toEqual({ multipleClaimants: 'yes' });
    expect(answered).toBe(false);
  });
});

const ANSWERED_ADDITIONAL = {
  claimantType: 'INDIVIDUAL',
  firstName: 'Jo',
  lastName: 'Smith',
  address: PROPERTY,
  emailAddress: '',
  contactByPhone: 'NO',
  contactByText: 'NO',
} as const;

describe('additional claimants', () => {
  const at = (index: number) => request({}, undefined, { index: String(index) });

  it('saves each page onto the claimant its ?index names, adding a new one at the end', () => {
    const first = roundTrip('additional-claimant-type', { individualOrOrganisation: 'ORGANISATION' }, {}, at(0));
    expect(first.saved.additionalClaimants).toEqual([
      { id: expect.any(String), value: { claimantType: 'ORGANISATION' } },
    ]);
    const second = roundTrip(
      'additional-claimant-type',
      { individualOrOrganisation: 'INDIVIDUAL' },
      first.saved,
      at(7)
    );
    expect(second.saved.additionalClaimants?.map(claimant => claimant.value.claimantType)).toEqual([
      'ORGANISATION',
      'INDIVIDUAL',
    ]);
  });

  it('adds no claimant for a page saved with no answer', () => {
    expect(roundTrip('additional-claimant-type', {}, {}, at(0)).saved).toEqual({});
    expect(roundTrip('additional-claimant-phone', { action: 'saveForLater' }, {}, at(0)).saved).toEqual({});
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

  it('keeps a blank email as an answer, so the page counts as answered, but not on Save for later', () => {
    expect(roundTrip('additional-claimant-email', { emailAddress: ' ' }, {}, at(0)).saved.additionalClaimants).toEqual([
      { id: expect.any(String), value: { emailAddress: '' } },
    ]);
    expect(
      roundTrip('additional-claimant-email', { emailAddress: ' ', action: 'saveForLater' }, {}, at(0)).saved
    ).toEqual({});
  });

  it('drops the phone number when they do not want calls', () => {
    const claim = { additionalClaimants: [{ id: 'one', value: { contactByPhone: 'YES', phoneNumber: '0123' } }] };
    expect(
      roundTrip('additional-claimant-phone', { contactByPhone: 'no' }, claim as CitizenPossessionClaim, at(0)).saved
        .additionalClaimants
    ).toEqual([{ id: 'one', value: { contactByPhone: 'NO', phoneNumber: undefined } }]);
  });

  it('counts a claimant answered once every question is', () => {
    expect(additionalClaimantAnswered(ANSWERED_ADDITIONAL)).toBe(true);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, contactByText: 'YES' })).toBe(false);
    expect(
      additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, contactByText: 'YES', textMessageNumber: '0123' })
    ).toBe(true);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, contactByPhone: 'YES' })).toBe(false);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, contactByPhone: 'YES', phoneNumber: '0123' })).toBe(
      true
    );
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, lastName: undefined })).toBe(false);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, emailAddress: undefined })).toBe(false);
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, claimantType: 'ORGANISATION' })).toBe(false);
    expect(
      additionalClaimantAnswered({
        ...ANSWERED_ADDITIONAL,
        claimantType: 'ORGANISATION',
        organisationName: 'Acme Ltd',
      })
    ).toBe(true);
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
    expect(answered({ claimant: {}, hasAdditionalClaimants: 'NO' })).toBe(true);
    expect(answered({ claimant: {}, hasAdditionalClaimants: 'YES' })).toBe(false);
    expect(answered({ claimant: {}, hasAdditionalClaimants: 'YES', additionalClaimantsConfirmed: 'YES' })).toBe(false);
    expect(
      answered({
        claimant: {},
        hasAdditionalClaimants: 'YES',
        additionalClaimants: [{ value: ANSWERED_ADDITIONAL }],
        additionalClaimantsConfirmed: 'YES',
      })
    ).toBe(true);
    for (const additionalClaimantsConfirmed of ['NO', undefined] as const) {
      expect(
        answered({
          claimant: {},
          hasAdditionalClaimants: 'YES',
          additionalClaimants: [{ value: ANSWERED_ADDITIONAL }],
          additionalClaimantsConfirmed,
        })
      ).toBe(false);
    }
    expect(
      answered({
        claimant: {},
        hasAdditionalClaimants: 'YES',
        additionalClaimants: [{ value: { firstName: 'Jo' } }],
        additionalClaimantsConfirmed: 'YES',
      })
    ).toBe(false);
  });

  it('asks the multiple claimants question afresh once a claimant has been added', () => {
    const toForm = claimMappings['multiple-claimants'].toForm!;
    expect(
      toForm(
        { claimant: {}, hasAdditionalClaimants: 'YES', additionalClaimants: [{ value: ANSWERED_ADDITIONAL }] },
        request()
      )
    ).toEqual({});
    expect(
      toForm(
        { claimant: {}, hasAdditionalClaimants: 'YES', additionalClaimants: [{ value: { firstName: 'Jo' } }] },
        request()
      )
    ).toEqual({ multipleClaimants: 'yes' });
  });

  it('shows only a No back on the multiple claimants question asked again', () => {
    const toForm = claimMappings['multiple-claimants'].toForm!;
    const added = {
      claimant: {},
      hasAdditionalClaimants: 'YES' as const,
      additionalClaimants: [{ value: ANSWERED_ADDITIONAL }],
    };
    expect(toForm({ ...added, additionalClaimantsConfirmed: 'YES' }, request())).toEqual({ multipleClaimants: 'no' });
    expect(toForm({ ...added, additionalClaimantsConfirmed: 'NO' }, request())).toEqual({});
  });

  it('records whether there are more claimants to add from the answer to the question', () => {
    const added: CitizenPossessionClaim = {
      claimant: {},
      hasAdditionalClaimants: 'YES',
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
      claimant: {},
      hasAdditionalClaimants: 'YES',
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
      claimant: {},
      hasAdditionalClaimants: 'YES',
      additionalClaimants: [
        { id: 'one', value: ANSWERED_ADDITIONAL },
        { id: 'two', value: { claimantType: 'ORGANISATION' } },
      ],
    };
    const { saved, answered } = roundTrip('multiple-claimants', { multipleClaimants: 'no' }, claim);
    expect(saved.additionalClaimants?.map(item => item.id)).toEqual(['one']);
    expect(saved.hasAdditionalClaimants).toBe('YES');
    expect(answered).toBe(true);

    const unfinished = roundTrip(
      'multiple-claimants',
      { multipleClaimants: 'no' },
      {
        claimant: {},
        hasAdditionalClaimants: 'YES',
        additionalClaimants: [{ id: 'two', value: { claimantType: 'ORGANISATION' } }],
      }
    ).saved;
    expect(unfinished.hasAdditionalClaimants).toBe('NO');
    expect(normaliseClaim(unfinished).additionalClaimants).toBeUndefined();
  });
});

describe('removing an additional claimant', () => {
  const claim: CitizenPossessionClaim = {
    claimant: {},
    hasAdditionalClaimants: 'YES',
    additionalClaimants: [
      { id: 'one', value: ANSWERED_ADDITIONAL },
      { id: 'two', value: { ...ANSWERED_ADDITIONAL, firstName: 'Al' } },
    ],
  };
  const remove = (answer: string, saved: CitizenPossessionClaim, id: string) =>
    roundTrip('remove-claimant', { confirmRemove: answer }, saved, request({}, undefined, { id })).saved;

  it('removes the claimant named by id only when confirmed, and repeating it changes nothing', () => {
    expect(remove('no', claim, 'one')).toEqual(claim);
    const once = remove('yes', claim, 'one');
    expect(once.additionalClaimants?.map(item => item.id)).toEqual(['two']);
    expect(once.hasAdditionalClaimants).toBe('YES');
    expect(remove('yes', once, 'one')).toEqual(once);
  });

  it('answers no to multiple claimants once the last is removed, so the list is dropped', () => {
    const last = remove('yes', remove('yes', claim, 'one'), 'two');
    expect(last.hasAdditionalClaimants).toBe('NO');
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

describe('defendants', () => {
  it('saves each defendant at its own position', () => {
    const first = roundTrip('defendant-name', {
      nameKnown: 'yes',
      'nameKnown.firstName': 'Brian',
      'nameKnown.lastName': 'Springford',
    }).saved;
    const { saved, form } = roundTrip(
      'defendant-name',
      { nameKnown: 'no' },
      first,
      request({}, undefined, { index: '1' })
    );
    expect(saved.defendants).toEqual([
      { id: expect.any(String), value: { nameKnown: 'YES', firstName: 'Brian', lastName: 'Springford' } },
      { id: expect.any(String), value: { nameKnown: 'NO', firstName: undefined, lastName: undefined } },
    ]);
    expect(saved.defendants?.[0].id).not.toBe(saved.defendants?.[1].id);
    expect(form).toEqual({ nameKnown: 'no', 'nameKnown.firstName': undefined, 'nameKnown.lastName': undefined });
  });

  it('reopens the defendants list when a defendant is added, but not when one is changed', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [{ id: 'a', value: { nameKnown: 'NO' } }],
      defendantsConfirmed: 'YES',
    };
    expect(roundTrip('defendant-name', { nameKnown: 'no' }, claim).saved.defendantsConfirmed).toBe('YES');
    expect(
      roundTrip('defendant-name', { nameKnown: 'no' }, claim, request({}, undefined, { index: '1' })).saved
        .defendantsConfirmed
    ).toBe('NO');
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
    const { saved, form, answered } = roundTrip('defendant-address', {
      sameAsProperty: 'yes',
      'defendant-addressLine1': 'ignored',
    });
    expect(saved.defendants?.[0].value).toEqual({
      addressSameAsPossession: 'YES',
      addressKnown: 'YES',
      correspondenceAddress: undefined,
    });
    expect(form).toEqual({ sameAsProperty: 'yes' });
    expect(answered).toBe(true);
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
});

describe('the defendants list', () => {
  const at = (query: Record<string, string>) => request({}, undefined, query);

  it('confirms the list on No only, and shows only No when the claimant comes back', () => {
    const no = roundTrip('additional-defendants', { additionalDefendants: 'no' });
    expect(no.saved.defendantsConfirmed).toBe('YES');
    expect(no.form).toEqual({ additionalDefendants: 'no' });
    const yes = roundTrip('additional-defendants', { additionalDefendants: 'yes' }, no.saved);
    expect(yes.saved.defendantsConfirmed).toBe('NO');
    expect(yes.form).toEqual({});
  });

  it('adds no defendant for a page saved with no answer, and leaves the list as it was', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [{ id: 'a', value: { nameKnown: 'NO' } }],
      defendantsConfirmed: 'YES',
    };
    expect(roundTrip('defendant-name', {}, claim, at({ index: '1' })).saved).toEqual(claim);
    expect(roundTrip('defendant-address', {}, claim, at({ index: '1' })).saved).toEqual(claim);
    expect(roundTrip('additional-defendants', {}, claim).saved).toEqual(claim);
  });

  it('counts the list answered once confirmed with every defendant’s address for service answered', () => {
    const answered = (claim: CitizenPossessionClaim) =>
      claimMappings['additional-defendants'].isAnswered!(claim, {} as Request);
    const served = { nameKnown: 'NO', addressKnown: 'YES', addressSameAsPossession: 'YES' } as const;
    expect(answered({ defendants: [{ value: served }], defendantsConfirmed: 'YES' })).toBe(true);
    expect(answered({ defendants: [{ value: served }], defendantsConfirmed: 'NO' })).toBe(false);
    expect(answered({ defendants: [], defendantsConfirmed: 'YES' })).toBe(false);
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
            { value: { nameKnown: 'NO', addressKnown: 'YES', addressSameAsPossession: 'YES' } },
            {
              value: {
                nameKnown: 'NO',
                addressKnown: 'YES',
                addressSameAsPossession: 'NO',
                correspondenceAddress: address,
              },
            },
          ],
          defendantsConfirmed: 'YES',
        },
        {} as Request
      );
    expect(answered({ AddressLine1: '2 Other Road' })).toBe(false);
    expect(answered({ AddressLine1: '2 Other Road', PostTown: 'Luton' })).toBe(false);
    expect(answered({ AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' })).toBe(true);
  });

  it('removes an item by its id, so repeating the removal changes nothing', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [
        { id: 'first', value: { nameKnown: 'NO' } },
        { id: 'second', value: { nameKnown: 'YES' } },
        { id: 'third', value: { nameKnown: 'YES' } },
      ],
    };
    const once = roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, at({ id: 'second' })).saved;
    expect(once.defendants?.map(item => item.id)).toEqual(['first', 'third']);
    const twice = roundTrip('remove-defendant', { confirmRemove: 'yes' }, once, at({ id: 'second' })).saved;
    expect(twice.defendants?.map(item => item.id)).toEqual(['first', 'third']);
    expect(roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, at({ id: 'first' })).saved).toEqual(claim);
    expect(roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, at({ index: '1' })).saved).toEqual(claim);
  });

  it('removes a defendant after the first only when confirmed', () => {
    const claim: CitizenPossessionClaim = {
      defendants: [{ value: { nameKnown: 'NO' } }, { value: { nameKnown: 'YES' } }],
    };
    expect(roundTrip('remove-defendant', { confirmRemove: 'no' }, claim, at({ index: '1' })).saved).toEqual(claim);
    expect(roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, at({ index: '1' })).saved.defendants).toEqual(
      [{ value: { nameKnown: 'NO' } }]
    );
    expect(
      roundTrip('remove-defendant', { confirmRemove: 'yes' }, claim, at({ index: '0' })).saved.defendants
    ).toHaveLength(2);
  });
});

describe('propertyAddressOf', () => {
  it('reads the claim’s property address, or else the case’s', () => {
    expect(propertyAddressOf(request({ propertyAddress: { AddressLine1: '1 Claim Street' } }))).toEqual({
      AddressLine1: '1 Claim Street',
    });
    expect(propertyAddressOf(request())).toEqual(PROPERTY);
  });
});

describe('the tenancy', () => {
  it('saves the type with its details only for Other, and reads them back', () => {
    const other = roundTrip('tenancy-type', {
      tenancyType: 'OTHER',
      'tenancyType.otherTenancyTypeDetails': 'Company let',
    });
    expect(other.saved).toEqual({
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
      tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
    });
    expect(other.form).toEqual({
      tenancyType: 'OTHER',
      'tenancyType.otherTenancyTypeDetails': 'Company let',
    });
    expect(other.answered).toBe(true);

    const assured = roundTrip(
      'tenancy-type',
      { tenancyType: 'ASSURED', 'tenancyType.otherTenancyTypeDetails': 'Company let' },
      other.saved
    );
    expect(assured.saved).toEqual({
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
      tenancy_DetailsOfOtherTypeOfTenancyLicence: undefined,
    });
  });

  it('ignores a tenancy type it does not know', () => {
    const { saved, answered } = roundTrip('tenancy-type', { tenancyType: 'FREEHOLD' });
    expect(saved.tenancy_PrivateLandlordTypeOfTenancyLicence).toBeUndefined();
    expect(answered).toBe(false);
  });

  it('forgets the grounds and the rent arrears answers when the type changes to a type with other grounds', () => {
    const claim: CitizenPossessionClaim = withGrounds(
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY', rentDetails_CurrentRent: '100000' },
      {
        hasRentArrearsGrounds: 'YES',
        rentArrearsGrounds: ['GROUND_8'],
        hasOtherGrounds: 'YES',
        otherGrounds: ['GROUND_6', 'OTHER'],
        otherGroundsDetails: 'Subletting',
        groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } }],
      }
    );
    const regulated = roundTrip('tenancy-type', { tenancyType: 'REGULATED' }, claim).saved;
    expect(groundsOf(regulated)).toEqual({});
    expect(regulated.rentDetails_CurrentRent).toBeUndefined();
  });

  it('keeps the grounds when the type is unchanged, or is left unanswered', () => {
    const claim: CitizenPossessionClaim = withGrounds(
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
      { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6'] }
    );
    expect(groundsOf(roundTrip('tenancy-type', { tenancyType: 'ASSURED' }, claim).saved)).toEqual(groundsOf(claim));
    expect(groundsOf(roundTrip('tenancy-type', {}, claim).saved)).toEqual(groundsOf(claim));
  });

  it.each([
    ['EXCLUDED', 'ASSURED'],
    ['ASSURED', 'EXCLUDED'],
  ])('forgets the grounds and the rent arrears answers when the type changes from %s to %s', (before, after) => {
    const claim: CitizenPossessionClaim = withGrounds(
      {
        tenancy_PrivateLandlordTypeOfTenancyLicence: TENANCY_TYPE_VALUES[before as 'ASSURED' | 'EXCLUDED'],
        rentDetails_CurrentRent: '100000',
      },
      { hasExcludedGrounds: 'YES', hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'] }
    );
    const { saved } = roundTrip('tenancy-type', { tenancyType: after }, claim);
    expect(groundsOf(saved)?.hasRentArrearsGrounds).toBeUndefined();
    expect(groundsOf(saved)?.rentArrearsGrounds).toBeUndefined();
    expect(saved.rentDetails_CurrentRent).toBeUndefined();
  });

  it('saves the start date as a date, and reads it back as day, month and year', () => {
    const { saved, form, answered } = roundTrip('tenancy-start-date', {
      tenancyStartDate: { day: '27', month: '9', year: '2022' },
    });
    expect(saved.tenancy_TenancyLicenceDate).toBe('2022-09-27');
    expect(form).toEqual({ tenancyStartDate: { day: '27', month: '9', year: '2022' } });
    expect(answered).toBe(true);
    expect(roundTrip('tenancy-start-date', { tenancyStartDate: { day: '', month: '', year: '' } }).answered).toBe(
      false
    );
  });

  it('saves whether the agreement can be uploaded, with the reason only for No', () => {
    const no = roundTrip('tenancy-agreement', {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(no.saved).toEqual({
      tenancy_HasCopyOfTenancyLicence: 'NO',
      tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost in a flood',
    });
    expect(no.form).toEqual({
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    const yes = roundTrip(
      'tenancy-agreement',
      {
        tenancyAgreementAvailable: 'yes',
        'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
      },
      no.saved
    );
    expect(yes.saved).toEqual({
      tenancy_HasCopyOfTenancyLicence: 'YES',
      tenancy_ReasonsForNoTenancyLicenceDocuments: undefined,
    });
    expect(yes.answered).toBe(true);
  });

  it('counts the upload answered once a file is uploaded', () => {
    const answered = (claim: CitizenPossessionClaim) =>
      claimMappings['upload-tenancy-agreement'].isAnswered!(claim, request());
    expect(answered({})).toBe(false);
    expect(answered({ tenancy_TenancyLicenceDocuments: [] })).toBe(false);
    expect(
      answered({
        tenancy_TenancyLicenceDocuments: [
          { id: 'a', value: { document_url: 'u', document_binary_url: 'b', document_filename: 'a.pdf' } },
        ],
      } as CitizenPossessionClaim)
    ).toBe(true);
  });
});

describe('a page saved for later without the detail its choice needs', () => {
  const answered = (step: string, claim: CitizenPossessionClaim) => claimMappings[step].isAnswered!(claim, request());

  it.each([
    ['tenancy-agreement', { tenancy_HasCopyOfTenancyLicence: 'NO' }, false],
    [
      'tenancy-agreement',
      { tenancy_HasCopyOfTenancyLicence: 'NO', tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost' },
      true,
    ],
    ['tenancy-agreement', { tenancy_HasCopyOfTenancyLicence: 'YES' }, true],
    ['tenancy-type', { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' }, false],
    [
      'tenancy-type',
      {
        tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
        tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
      },
      true,
    ],
    ['tenancy-type', { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' }, true],
    [
      'excluded-grounds',
      withGrounds({ tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' }, { excludedGrounds: ['OTHER'] }),
      false,
    ],
    [
      'excluded-grounds',
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        { excludedGrounds: ['OTHER'], excludedOtherGroundDetails: 'x' }
      ),
      true,
    ],
    [
      'excluded-grounds',
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        { excludedGrounds: ['ANTI_SOCIAL'] }
      ),
      true,
    ],
    ['other-grounds', withGrounds({}, { otherGrounds: ['GROUND_6', 'OTHER'] }), false],
    ['other-grounds', withGrounds({}, { otherGrounds: ['GROUND_6', 'OTHER'], otherGroundsDetails: 'x' }), true],
    [
      'regulated-grounds',
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        { regulatedGrounds: ['REGULATED_GROUND_13'], otherGrounds: ['OTHER'] }
      ),
      false,
    ],
    [
      'regulated-grounds',
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        { regulatedGrounds: ['REGULATED_GROUND_13'] }
      ),
      true,
    ],
  ] as [string, CitizenPossessionClaim, boolean][])('%s with %j is answered: %s', (step, claim, expected) => {
    expect(answered(step, claim)).toBe(expected);
  });

  it('counts the grounds page unanswered when only the rent arrears grounds question has answers', () => {
    expect(
      answered(
        'other-grounds',
        withGrounds({}, { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' })
      )
    ).toBe(false);
  });
});

describe('the grounds', () => {
  it('saves whether rent is owed, and whether there are other grounds', () => {
    expect(groundsOf(roundTrip('rent-arrears-claim', { hasRentArrearsGrounds: 'yes' }).saved)).toEqual({
      hasRentArrearsGrounds: 'YES',
    });
    const other = roundTrip('other-grounds-claim', { hasOtherGrounds: 'no' });
    expect(groundsOf(other.saved)).toEqual({ hasOtherGrounds: 'NO' });
    expect(other.form).toEqual({ hasOtherGrounds: 'no' });
    expect(other.answered).toBe(true);
  });

  it('keeps only the rent arrears grounds it knows', () => {
    const { saved } = roundTrip('rent-arrears-grounds', { rentArrearsGrounds: ['GROUND_8', 'GROUND_9', 'x'] });
    expect(groundsOf(saved)?.rentArrearsGrounds).toEqual(['GROUND_8']);
  });

  it('saves the grounds of both groups, with the other grounds details once, and keeps the reasons of grounds still chosen', () => {
    const { saved, answered } = roundTrip(
      'other-grounds',
      {
        mandatoryGrounds: ['GROUND_6', 'OTHER'],
        'mandatoryGrounds.otherGroundsDetails': 'Subletting',
        discretionaryGrounds: ['GROUND_12'],
        'discretionaryGrounds.otherGroundsDetails': 'Subletting',
      },
      withGrounds(
        {},
        {
          groundReasons: [
            { id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } },
            { id: 'b', value: { ground: 'GROUND_14', reason: 'Noise' } },
          ],
        }
      )
    );
    expect(groundsOf(saved)).toEqual({
      otherGrounds: ['GROUND_6', 'GROUND_12', 'OTHER'],
      otherGroundsDetails: 'Subletting',
      groundReasons: [{ id: 'GROUND_6', value: { ground: 'GROUND_6', reason: 'Works' } }],
    });
    expect(answered).toBe(true);
  });

  it('keeps the rent arrears grounds apart from the other grounds when rent is owed, and counts them as answers', () => {
    const { saved, answered } = roundTrip(
      'other-grounds',
      { mandatoryGrounds: ['GROUND_8'], discretionaryGrounds: ['GROUND_10', 'GROUND_12'] },
      withGrounds({}, { hasRentArrearsGrounds: 'YES' })
    );
    expect(groundsOf(saved)?.rentArrearsGrounds).toEqual(['GROUND_8', 'GROUND_10']);
    expect(groundsOf(saved)?.otherGrounds).toEqual(['GROUND_12']);
    expect(answered).toBe(true);
  });

  it('answers No to whether rent is owed when every rent arrears ground is unticked', () => {
    const { saved } = roundTrip(
      'other-grounds',
      { discretionaryGrounds: ['GROUND_12'] },
      withGrounds({}, { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' })
    );
    expect(groundsOf(saved)).toMatchObject({ hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_12'] });
    expect(groundsOf(saved)?.rentArrearsGrounds).toBeUndefined();
    expect(normaliseClaim({ ...saved, rentDetails_CurrentRent: '100000' }).rentDetails_CurrentRent).toBeUndefined();
  });

  it('shows the details of Others once, under the first group it was ticked in, and joins the boxes on save', () => {
    const claim: CitizenPossessionClaim = withGrounds({}, { hasRentArrearsGrounds: 'NO' });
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
    expect(groundsOf(saved)?.otherGroundsDetails).toBe('Subletting\nNuisance');
    expect(form?.['mandatoryGrounds.otherGroundsDetails']).toBe('Subletting\nNuisance');
    expect(form?.['discretionaryGrounds.otherGroundsDetails']).toBeUndefined();
    const later = claimMappings['other-grounds'].toForm!(
      saved,
      requestWith({ otherGroundsGroups: { [CASE]: ['discretionaryGrounds'] } })
    );
    expect(later['mandatoryGrounds.otherGroundsDetails']).toBeUndefined();
    expect(later['discretionaryGrounds.otherGroundsDetails']).toBe('Subletting\nNuisance');
  });

  it('shows the rent arrears grounds on the grounds page too when rent is not owed', () => {
    const { form } = roundTrip(
      'other-grounds',
      { mandatoryGrounds: ['GROUND_8', 'GROUND_6'] },
      withGrounds({}, { hasRentArrearsGrounds: 'NO' })
    );
    expect(form?.mandatoryGrounds).toEqual(['GROUND_6', 'GROUND_8']);
  });

  it('saves the regulated tenancy grounds apart from Others, and asks whether rent is owed only with Ground 1', () => {
    const { saved, answered } = roundTrip(
      'regulated-grounds',
      {
        mandatoryGrounds: ['REGULATED_GROUND_13', 'OTHER'],
        'mandatoryGrounds.otherGroundsDetails': 'Subletting',
        discretionaryGrounds: ['REGULATED_GROUND_9', 'GROUND_6'],
      },
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
        {
          hasRentArrearsGrounds: 'YES',
          regulatedGroundReasons: [
            { id: 'a', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday' } },
            { id: 'b', value: { ground: 'REGULATED_GROUND_1', reason: 'Rent' } },
          ],
        }
      )
    );
    expect(groundsOf(saved)).toEqual({
      regulatedGrounds: ['REGULATED_GROUND_13', 'REGULATED_GROUND_9'],
      otherGrounds: ['OTHER'],
      otherGroundsDetails: 'Subletting',
      regulatedGroundReasons: [
        { id: 'REGULATED_GROUND_13', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday' } },
      ],
    });
    expect(answered).toBe(true);
  });

  it('saves the Other tenancy grounds and drops the reasons of grounds no longer chosen, and Rent arrears’', () => {
    const { saved } = roundTrip(
      'other-tenancy-grounds',
      { otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL', 'x'] },
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
        {
          otherTenancyGroundReasons: [
            { id: 'a', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } },
            { id: 'b', value: { ground: 'ABSOLUTE_GROUNDS', reason: 'Offence' } },
            { id: 'c', value: { ground: 'RENT_ARREARS', reason: 'Owed' } },
          ],
        }
      )
    );
    expect(groundsOf(saved)).toEqual({
      otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
      otherTenancyGroundReasons: [{ id: 'ANTI_SOCIAL', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } }],
    });
  });

  it('saves the excluded tenancy grounds, with the details only for Other, and the reason', () => {
    const grounds = roundTrip(
      'excluded-grounds',
      {
        excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
        'excludedGrounds.excludedOtherGroundDetails': 'Unlicensed occupier',
      },
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' }
    );
    expect(groundsOf(grounds.saved)).toEqual({
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
      excludedOtherGroundDetails: 'Unlicensed occupier',
    });
    expect(grounds.form).toEqual({
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
      'excludedGrounds.excludedOtherGroundDetails': 'Unlicensed occupier',
    });
    expect(
      groundsOf(
        roundTrip(
          'excluded-grounds',
          { excludedGrounds: ['ABSOLUTE_GROUNDS'], 'excludedGrounds.excludedOtherGroundDetails': 'x' },
          grounds.saved
        ).saved
      )?.excludedOtherGroundDetails
    ).toBeUndefined();
    const reason = roundTrip(
      'excluded-reason',
      { excludedReason: ' The occupier is a lodger ' },
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' }
    );
    expect(groundsOf(reason.saved)?.excludedReason).toBe('The occupier is a lodger');
    expect(reason.answered).toBe(true);
  });

  describe('the reason for each ground', () => {
    const claim: CitizenPossessionClaim = withGrounds(
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
      { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_12', 'GROUND_6', 'OTHER', 'GROUND_8'] }
    );
    const reasonRequest = (ground?: string) => request(claim, undefined, ground ? { ground } : {});

    it('is for the ground asked for, or else the first that needs one, and none that does not', () => {
      expect(groundForReasonOf(reasonRequest('GROUND_12'), claim)).toBe('GROUND_12');
      expect(groundForReasonOf(reasonRequest(), claim)).toBe('GROUND_6');
      expect(groundForReasonOf(reasonRequest('OTHER'), claim)).toBeUndefined();
      expect(groundForReasonOf(reasonRequest('GROUND_1'), claim)).toBeUndefined();
    });

    it('saves each reason under its ground, in the order the grounds page lists them, and reads it back', () => {
      const first = roundTrip('ground-reason', { groundReason: 'Pets' }, claim, reasonRequest('GROUND_12')).saved;
      const second = roundTrip('ground-reason', { groundReason: 'Works' }, first, reasonRequest('GROUND_6'));
      expect(groundsOf(second.saved)?.groundReasons?.map(item => item.value)).toEqual([
        { ground: 'GROUND_6', reason: 'Works' },
        { ground: 'GROUND_12', reason: 'Pets' },
      ]);
      expect(second.form).toEqual({ groundReason: 'Works' });
    });

    it('changes a reason it already has, and saves a regulated tenancy’s reasons where pcs-api keeps them', () => {
      const saved = roundTrip(
        'ground-reason',
        { groundReason: 'Changed' },
        withGrounds(
          { ...claim },
          { ...groundsOf(claim), groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } }] }
        ),
        reasonRequest('GROUND_6')
      ).saved;
      expect(groundsOf(saved)?.groundReasons).toEqual([
        { id: 'GROUND_6', value: { ground: 'GROUND_6', reason: 'Changed' } },
      ]);

      const regulated = roundTrip(
        'ground-reason',
        { groundReason: 'Rent' },
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY' },
          { regulatedGrounds: ['REGULATED_GROUND_1'] }
        ),
        request(undefined, undefined, { ground: 'REGULATED_GROUND_1' })
      ).saved;
      expect(groundsOf(regulated)?.regulatedGroundReasons?.map(item => item.value)).toEqual([
        { ground: 'REGULATED_GROUND_1', reason: 'Rent' },
      ]);
    });

    it('is answered once every ground has a reason, and asks next about the first without one', () => {
      const mapping = claimMappings['ground-reason'];
      const asked = (reasons: { ground: string; reason?: string }[]): CitizenPossessionClaim =>
        withGrounds(
          { ...claim },
          { ...groundsOf(claim), groundReasons: reasons.map((value, index) => ({ id: String(index), value })) }
        );
      expect(mapping.isAnswered!(claim, request())).toBe(false);
      expect(mapping.unansweredQuery!(claim)).toBe('?ground=GROUND_6');
      const some = asked([{ ground: 'GROUND_6', reason: 'Works' }]);
      expect(mapping.isAnswered!(some, request())).toBe(false);
      expect(mapping.unansweredQuery!(some)).toBe('?ground=GROUND_12');
      const all = asked([
        { ground: 'GROUND_6', reason: 'Works' },
        { ground: 'GROUND_12', reason: 'Pets' },
      ]);
      expect(mapping.isAnswered!(all, request())).toBe(true);
      expect(mapping.unansweredQuery!(all)).toBeUndefined();
    });
  });
});

describe('the notice', () => {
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
      { noticeServed: 'Yes', notice_PostedDate: '2026-01-01' }
    );
    expect(saved).toEqual(
      expect.objectContaining({
        noticeServed: 'Yes',
        notice_ServiceMethods: ['PERSONALLY_HANDED', 'EMAIL'],
        notice_PersonName: 'Brad Dolan',
        notice_HandedOverDate: '2026-06-09',
        notice_EmailAddress: 'tenant@example.test',
        notice_EmailSentDate: '2026-06-10',
        notice_PostedDate: undefined,
      })
    );
    expect(form).toMatchObject({
      noticeMethods: ['PERSONALLY_HANDED', 'EMAIL'],
      'noticeMethods.handedToName': 'Brad Dolan',
      'noticeMethods.handedDate': { day: '9', month: '6', year: '2026' },
    });
  });

  it('keeps the other notice type only when Other is chosen', () => {
    const other = roundTrip('notice-type', { noticeType: 'OTHER', 'noticeType.noticeTypeOther': 'Section 21' });
    expect(other.saved).toEqual(
      expect.objectContaining({ notice_NoticeType: 'OTHER', notice_OtherNoticeTypeDetails: 'Section 21' })
    );
    const quit = roundTrip(
      'notice-type',
      { noticeType: 'NOTICE_TO_QUIT', 'noticeType.noticeTypeOther': 'Section 21' },
      other.saved
    );
    expect(quit.saved.notice_OtherNoticeTypeDetails).toBeUndefined();
  });

  it('counts notice not served as answered only once the reason is given', () => {
    const isAnswered = claimMappings['notice-served'].isAnswered!;
    expect(isAnswered({ noticeServed: 'No' }, request())).toBe(false);
    expect(isAnswered({ noticeServed: 'No', noticeNotServedReason: 'Not needed' }, request())).toBe(true);
    expect(isAnswered({ noticeServed: 'Yes' }, request())).toBe(true);
  });
});

describe('a notice page saved for later without the detail its choice needs', () => {
  it.each([
    ['notice-method', { notice_ServiceMethods: ['EMAIL'] }, false],
    ['notice-method', { notice_ServiceMethods: ['EMAIL'], notice_EmailSentDate: '2026-06-10' }, false],
    [
      'notice-method',
      { notice_ServiceMethods: ['EMAIL'], notice_EmailAddress: 't@example.test', notice_EmailSentDate: '2026-06-10' },
      true,
    ],
    ['notice-method', { notice_ServiceMethods: ['FIRST_CLASS_POST'], notice_PostedDate: '2026-06-10' }, true],
    ['notice-type', { notice_NoticeType: 'OTHER' }, false],
    ['notice-type', { notice_NoticeType: 'OTHER', notice_OtherNoticeTypeDetails: 'Section 21' }, true],
    ['notice-type', { notice_NoticeType: 'NOTICE_TO_QUIT' }, true],
  ] as const)('%s with %j counts as answered: %s', (step, claim, answered) => {
    expect(claimMappings[step].isAnswered!(claim as CitizenPossessionClaim, request())).toBe(answered);
  });
});

describe('the upload files and other information pages', () => {
  it('marks the upload files page answered with nothing to upload when saved and continued without a file', () => {
    const { saved, answered } = roundTrip('upload-other-documents', {});
    expect(saved).toEqual({ otherDocuments: [] });
    expect(answered).toBe(true);
  });

  it('keeps the files already uploaded when the upload files page is saved again', () => {
    const files = [{ id: 'f1', value: { document_filename: 'a.pdf', document_url: 'u', document_binary_url: 'b' } }];
    expect(roundTrip('upload-other-documents', {}, { otherDocuments: files }).saved).toEqual({
      otherDocuments: files,
    });
  });

  it('leaves the upload files page unanswered when saved for later', () => {
    const { saved, answered } = roundTrip('upload-other-documents', { action: 'saveForLater' });
    expect(saved).toEqual({});
    expect(answered).toBe(false);
  });

  it('saves Yes to other reasons with its details, and reads both back', () => {
    const { saved, form, answered } = roundTrip('other-reasons', {
      hasOtherReasons: 'yes',
      'hasOtherReasons.otherReasonsDetail': ' The tenant sublet ',
    });
    expect(saved.additionalReasonsForPossession).toEqual({ hasReasons: 'YES', reasons: 'The tenant sublet' });
    expect(form).toEqual({ hasOtherReasons: 'yes', 'hasOtherReasons.otherReasonsDetail': 'The tenant sublet' });
    expect(answered).toBe(true);
  });

  it('drops the details when the answer to other reasons is No', () => {
    const { saved, answered } = roundTrip(
      'other-reasons',
      { hasOtherReasons: 'no', 'hasOtherReasons.otherReasonsDetail': 'Left over' },
      { additionalReasonsForPossession: { hasReasons: 'YES', reasons: 'The tenant sublet' } }
    );
    expect(saved.additionalReasonsForPossession).toEqual({ hasReasons: 'NO', reasons: undefined });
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
      { documentsYouveUploaded: ['DEPOSIT_SCHEME'] }
    );
    expect(saved.documentsYouveUploaded).toEqual(['DEPOSIT_SCHEME']);
  });
});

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

describe('the circumstances pages and the statement of truth', () => {
  const DEFENDANT_CIRCUMSTANCES = (claim: CitizenPossessionClaim) => claim.defendantCircumstancesInfo;
  const CLAIMANT_CIRCUMSTANCES = (claim: CitizenPossessionClaim) =>
    claim.claimantCircumstances?.claimantCircumstancesDetails;
  it.each([
    ['defendant-circumstances', 'defendantCircumstances', 'defendantCircumstancesAnswered', DEFENDANT_CIRCUMSTANCES],
    ['claimant-circumstances', 'claimantCircumstances', 'claimantCircumstancesAnswered', CLAIMANT_CIRCUMSTANCES],
  ] as const)('answers %s on Save and continue even when it is blank', (step, field, marker, stored) => {
    const { saved, answered } = roundTrip(step, { [field]: '   ' });
    expect(stored(saved)).toBe('');
    expect(saved[marker]).toBe('YES');
    expect(answered).toBe(true);
  });

  it.each([
    ['defendant-circumstances', 'defendantCircumstances', 'defendantCircumstancesAnswered', DEFENDANT_CIRCUMSTANCES],
    ['claimant-circumstances', 'claimantCircumstances', 'claimantCircumstancesAnswered', CLAIMANT_CIRCUMSTANCES],
  ] as const)(
    'does not answer %s on Save for later, and keeps it answered when it was',
    (step, field, marker, stored) => {
      const later = roundTrip(step, { [field]: 'Half written', action: 'saveForLater' });
      expect(stored(later.saved)).toBe('Half written');
      expect(later.answered).toBe(false);
      const kept = roundTrip(step, { [field]: '', action: 'saveForLater' }, { [marker]: 'YES' });
      expect(kept.saved[marker]).toBe('YES');
      expect(kept.answered).toBe(true);
    }
  );

  it('agrees the statement of truth only when both parts are confirmed', () => {
    expect(
      roundTrip('check-your-answers', { statementOfTruth: ['belief'] }).saved.statementOfTruth?.agreementClaimant
    ).toBeUndefined();
    expect(
      roundTrip('check-your-answers', {
        statementOfTruth: ['contempt', 'belief'],
        statementOfTruthFullName: 'Billy Wright',
      }).saved.statementOfTruth
    ).toEqual({
      agreementClaimant: ['BELIEVE_TRUE'],
      fullNameParty: 'Billy Wright',
      positionParty: undefined,
    });
  });
});
