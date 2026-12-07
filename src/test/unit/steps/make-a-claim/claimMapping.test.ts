import type { Request } from 'express';

import type { CcdCaseAddress } from '../../../../main/services/ccdCase.interface';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { normaliseClaim } from '../../../../main/steps/make-a-claim/claimDraft';
import {
  additionalClaimantAnswered,
  claimMappings,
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
    expect(saved).toEqual({ claimant: { individualOrOrganisation: 'INDIVIDUAL' } });
    expect(form).toEqual({ individualOrOrganisation: 'INDIVIDUAL' });
    expect(answered).toBe(true);
  });

  it('ignores a claimant type it does not know', () => {
    const { saved, answered } = roundTrip('individual-or-organisation', { individualOrOrganisation: 'TRUST' });
    expect(saved).toEqual({ claimant: { individualOrOrganisation: undefined } });
    expect(answered).toBe(false);
  });

  it('keeps the other claimant answers when one page changes', () => {
    const { saved, form, answered } = roundTrip(
      'claimant-name',
      { firstName: ' Billy ', lastName: 'Wright' },
      { claimant: { individualOrOrganisation: 'INDIVIDUAL' } }
    );
    expect(saved.claimant).toEqual({ individualOrOrganisation: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright' });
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
      { claimant: { individualOrOrganisation: 'ORGANISATION' } }
    );
    expect(saved.claimant).toEqual({ individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' });
    expect(form).toEqual({ organisationName: 'Acme Lettings Ltd' });
    expect(answered).toBe(true);
  });

  it('clears a company name left empty, and does not count it as answered', () => {
    const { saved, answered } = roundTrip(
      'organisation-name',
      { organisationName: '  ' },
      { claimant: { individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' } }
    );
    expect(saved.claimant).toEqual({ individualOrOrganisation: 'ORGANISATION', organisationName: undefined });
    expect(answered).toBe(false);
  });
});

describe('contact details', () => {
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
    expect(saved.claimant).toEqual({ multipleClaimants: 'NO' });
    expect(form).toEqual({ multipleClaimants: 'no' });
    expect(answered).toBe(true);
  });

  it('saves Yes, but does not count it as answered until the other claimants are', () => {
    const { saved, form, answered } = roundTrip('multiple-claimants', { multipleClaimants: 'yes' });
    expect(saved.claimant).toEqual({ multipleClaimants: 'YES' });
    expect(form).toEqual({ multipleClaimants: 'yes' });
    expect(answered).toBe(false);
  });
});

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
  const at = (index: number) => request({}, undefined, { index: String(index) });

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
    expect(additionalClaimantAnswered({ ...ANSWERED_ADDITIONAL, individualOrOrganisation: 'ORGANISATION' })).toBe(
      false
    );
    expect(
      additionalClaimantAnswered({
        ...ANSWERED_ADDITIONAL,
        individualOrOrganisation: 'ORGANISATION',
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
    roundTrip('remove-claimant', { confirmRemove: answer }, saved, request({}, undefined, { id })).saved;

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
      addressSameAsProperty: 'YES',
      addressKnown: 'YES',
      address: undefined,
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
    const served = { nameKnown: 'NO', addressKnown: 'YES', addressSameAsProperty: 'YES' } as const;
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
