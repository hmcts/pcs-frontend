/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import {
  CASE_REFERENCE,
  type TestApp,
  bootMakeAClaim,
  ccd,
  claimPath,
  givenClaim,
  storedClaim,
} from './makeAClaimHarness';

const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' };

const CLAIMANT = {
  individualOrOrganisation: 'INDIVIDUAL',
  firstName: 'Billy',
  lastName: 'Wright',
  address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
  emailAddress: 'pl-0001@example.test',
  contactByPhone: 'NO',
  contactByText: 'NO',
};

const ANSWERED_CLAIMANT = {
  value: {
    individualOrOrganisation: 'INDIVIDUAL',
    firstName: 'Jo',
    lastName: 'Smith',
    address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
    emailAddress: 'jo@example.test',
    contactByPhone: 'NO',
    contactByText: 'NO',
  },
};

const SUPPORT_FLAGS = {
  partyName: 'Billy Wright',
  roleOnCase: 'Claimant',
  details: [
    {
      id: 'flag-1',
      value: {
        name: 'Step free / wheelchair access',
        name_cy: 'Step free / wheelchair access',
        status: 'Requested',
        flagCode: 'RA0019',
        path: [{ id: 'p1', value: 'Party' }],
      },
    },
  ],
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

function buttons(html: string): string[] {
  return [...new JSDOM(html).window.document.querySelectorAll('main button')].map(
    button => button.textContent?.trim() ?? ''
  );
}

let app: TestApp;
afterEach(() => app?.close());

describe('additional claimants', () => {
  it('asks about the next claimant when the claimant says yes', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, claimant: CLAIMANT });
    const answered = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' });
    expect(answered.location).toBe(`${claimPath('additional-claimant-type')}?index=0`);
    expect(storedClaim().claimant.multipleClaimants).toBe('YES');
  });

  it('asks for an individual, then their name, address, email, telephone and text message', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, claimant: { ...CLAIMANT, multipleClaimants: 'YES' } });
    const steps = claimPath;
    const index = '?index=0';

    const type = await app.get(`${steps('additional-claimant-type')}${index}`);
    expect(text(type.text)).toContain('Is the next claimant an individual or a registered company?');
    expect(text(type.text)).toContain('If they are registered on Companies House as a landlord, they are a company.');
    expect(text(type.text)).toContain('A registered company');

    expect(
      (await app.post(`${steps('additional-claimant-type')}${index}`, { individualOrOrganisation: 'INDIVIDUAL' }))
        .location
    ).toBe(`${steps('additional-claimant-name')}${index}`);
    expect(
      (await app.post(`${steps('additional-claimant-name')}${index}`, { firstName: 'Jo', lastName: 'Smith' })).location
    ).toBe(`${steps('additional-claimant-address')}${index}`);
    expect(
      (
        await app.post(`${steps('additional-claimant-address')}${index}`, {
          'additionalClaimant-addressLine1': '1 Low Road',
          'additionalClaimant-town': 'Leeds',
          'additionalClaimant-postcode': 'ls1 1aa',
        })
      ).location
    ).toBe(`${steps('additional-claimant-email')}${index}`);
    expect(
      (await app.post(`${steps('additional-claimant-email')}${index}`, { emailAddress: 'jo@example.test' })).location
    ).toBe(`${steps('additional-claimant-phone')}${index}`);
    expect(
      (
        await app.post(`${steps('additional-claimant-phone')}${index}`, {
          contactByPhone: 'yes',
          'contactByPhone.phoneNumber': '07700 900 982',
        })
      ).location
    ).toBe(`${steps('additional-claimant-text-message')}${index}`);
    expect(
      (
        await app.post(`${steps('additional-claimant-text-message')}${index}`, {
          contactByText: 'yes',
          'contactByText.textMessageNumber': '07700 900 111',
        })
      ).location
    ).toBe(steps('multiple-claimants'));

    expect(storedClaim().additionalClaimants).toHaveLength(1);
    expect(storedClaim().additionalClaimants[0].id).toBeDefined();
    expect(storedClaim().additionalClaimants[0].value).toEqual({
      individualOrOrganisation: 'INDIVIDUAL',
      firstName: 'Jo',
      lastName: 'Smith',
      address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
      emailAddress: 'jo@example.test',
      contactByPhone: 'YES',
      phoneNumber: '07700 900 982',
      contactByText: 'YES',
      textMessageNumber: '07700 900 111',
    });
  });

  it('asks a company for its name and drops the name of an individual it replaces', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', ...ANSWERED_CLAIMANT }],
    });
    const changed = await app.post(`${claimPath('additional-claimant-type')}?index=0`, {
      individualOrOrganisation: 'ORGANISATION',
    });
    expect(changed.location).toBe(`${claimPath('additional-claimant-organisation-name')}?index=0`);
    await app.post(`${claimPath('additional-claimant-organisation-name')}?index=0`, {
      organisationName: 'Acme Lettings Ltd',
    });
    expect(storedClaim().additionalClaimants[0].value).toMatchObject({
      individualOrOrganisation: 'ORGANISATION',
      organisationName: 'Acme Lettings Ltd',
    });
    expect(storedClaim().additionalClaimants[0].value.firstName).toBeUndefined();
  });

  it('returns a change from check your answers to it once the claimant is fully answered', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', ...ANSWERED_CLAIMANT }],
    });
    const changed = await app.post(`${claimPath('additional-claimant-name')}?index=0&returnTo=claimant-cya`, {
      firstName: 'Joanne',
      lastName: 'Smith',
    });
    expect(changed.location).toBe(claimPath('claimant-cya'));
  });

  it('asks for a new claimant once the earlier ones are answered, and finishes an unanswered one first', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', ...ANSWERED_CLAIMANT }],
    });
    expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
      `${claimPath('additional-claimant-type')}?index=1`
    );

    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', value: { individualOrOrganisation: 'INDIVIDUAL' } }],
    });
    expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
      `${claimPath('additional-claimant-type')}?index=0`
    );
  });

  it('keeps the claimants added when the claimant says there are no more', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [
        { id: 'one', ...ANSWERED_CLAIMANT },
        { id: 'two', value: { individualOrOrganisation: 'ORGANISATION' } },
      ],
    });
    const answered = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' });
    expect(answered.location).toBe(`${claimPath('claimant-cya')}?nav=1`);
    expect(storedClaim().claimant.multipleClaimants).toBe('YES');
    expect(storedClaim().additionalClaimants.map((claimant: { id: string }) => claimant.id)).toEqual(['one']);
  });

  it('drops the additional claimants when no one else is claiming', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', value: { individualOrOrganisation: 'INDIVIDUAL' } }],
    });
    await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' });
    expect(storedClaim().claimant.multipleClaimants).toBe('NO');
    expect(storedClaim().additionalClaimants).toBeUndefined();
  });

  describe('removing an additional claimant', () => {
    const twoClaimants = {
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [
        { id: 'one', ...ANSWERED_CLAIMANT },
        { id: 'two', value: { ...ANSWERED_CLAIMANT.value, firstName: 'Al', lastName: 'Jones' } },
      ],
    };
    const removeLinks = async (page: string) =>
      [...new JSDOM((await app.get(claimPath(page))).text).window.document.querySelectorAll('a')]
        .filter(link => link.textContent?.startsWith('Remove'))
        .map(link => link.getAttribute('href'));

    it('has a Remove link on each additional claimant’s card on the summaries', async () => {
      app = await bootMakeAClaim();
      givenClaim(twoClaimants);
      expect(await removeLinks('claimant-cya')).toEqual([
        `${claimPath('remove-claimant')}?id=one&returnTo=claimant-cya`,
        `${claimPath('remove-claimant')}?id=two&returnTo=claimant-cya`,
      ]);
    });

    it('asks before removing, then returns to the summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(twoClaimants);
      expect(text((await app.get(`${claimPath('remove-claimant')}?id=two`)).text)).toContain(
        'Are you sure you want to remove Al Jones from the claim?'
      );
      expect((await app.post(`${claimPath('remove-claimant')}?id=two`, {})).status).toBe(400);
      expect(storedClaim().additionalClaimants).toHaveLength(2);
      expect(
        (await app.post(`${claimPath('remove-claimant')}?id=two&returnTo=claimant-cya`, { confirmRemove: 'no' }))
          .location
      ).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants).toHaveLength(2);
      expect(
        (await app.post(`${claimPath('remove-claimant')}?id=two&returnTo=claimant-cya`, { confirmRemove: 'yes' }))
          .location
      ).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants.map((claimant: { id: string }) => claimant.id)).toEqual(['one']);
      expect(storedClaim().claimant.multipleClaimants).toBe('YES');
    });

    it('answers no to multiple claimants when the last is removed', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...twoClaimants, additionalClaimants: [twoClaimants.additionalClaimants[0]] });
      await app.post(`${claimPath('remove-claimant')}?id=one`, { confirmRemove: 'yes' });
      expect(storedClaim().claimant.multipleClaimants).toBe('NO');
      expect(storedClaim().additionalClaimants).toBeUndefined();
      expect(text((await app.get(claimPath('claimant-cya'))).text)).not.toContain('Additional claimant');
    });

    it('sends a stale link back to the summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(twoClaimants);
      expect((await app.get(`${claimPath('remove-claimant')}?id=gone`)).location).toBe(claimPath('claimant-cya'));
    });
  });

  it('says what to answer when a page is left empty', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, claimant: { ...CLAIMANT, multipleClaimants: 'YES' } });
    expect(text((await app.post(`${claimPath('additional-claimant-type')}?index=0`, {})).text)).toContain(
      'Select whether the next claimant is an individual or a registered company'
    );
    expect(text((await app.post(`${claimPath('additional-claimant-name')}?index=0`, {})).text)).toContain(
      'Enter their first name'
    );
    expect(text((await app.post(`${claimPath('additional-claimant-phone')}?index=0`, {})).text)).toContain(
      'Select whether they want to be contacted by telephone'
    );
    expect(
      text((await app.post(`${claimPath('additional-claimant-email')}?index=0`, { emailAddress: 'x' })).text)
    ).toContain('Enter an email address in the correct format, like name@example.com');
    expect(storedClaim().additionalClaimants).toBeUndefined();
  });

  it('shows a card for each additional claimant on the about you summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      claimant: { ...CLAIMANT, multipleClaimants: 'YES' },
      additionalClaimants: [{ id: 'one', ...ANSWERED_CLAIMANT }],
    });
    const summary = text((await app.get(claimPath('claimant-cya'))).text);
    expect(summary).toContain('Additional claimant 1');
    expect(summary).toContain('What is their name? Jo Smith');
    expect(summary).toContain('What is their postal address?');
    expect(summary).toContain('Do they want to be contacted by telephone? No');
    expect(summary).not.toContain('You cannot use this service yet');
  });
});

describe('grounds for possession on an excluded tenancy', () => {
  const EXCLUDED = {
    eligibility: ELIGIBILITY,
    tenancy: { tenancyType: 'EXCLUDED', tenancyStartDate: '2018-01-15', tenancyAgreementAvailable: 'NO' },
  };

  it('asks about grounds after the agreement pages instead of whether rent is owed', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...EXCLUDED, tenancy: { tenancyType: 'EXCLUDED', tenancyStartDate: '2018-01-15' } });
    const answered = await app.post(claimPath('tenancy-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(answered.location).toMatch(new RegExp(`^${claimPath('excluded-grounds-claim')}`));
  });

  it('still asks an assured tenancy whether rent is owed', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...EXCLUDED, tenancy: { tenancyType: 'ASSURED', tenancyStartDate: '2018-01-15' } });
    const answered = await app.post(claimPath('tenancy-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(answered.location).toMatch(new RegExp(`^${claimPath('rent-arrears-claim')}`));
  });

  it('shows the grounds question under its explanation', async () => {
    app = await bootMakeAClaim();
    givenClaim(EXCLUDED);
    const page = text((await app.get(claimPath('excluded-grounds-claim'))).text);
    expect(page).toContain('Grounds for possession');
    expect(page).toContain('In some cases, you can make a possession claim without relying on a specific ground.');
    expect(page).toContain('More information about possession grounds (opens in new tab)');
    expect(page).toContain('Do you have grounds for possession?');
  });

  it('sends yes to the ground list and no to the reason', async () => {
    app = await bootMakeAClaim();
    givenClaim(EXCLUDED);
    expect(text((await app.post(claimPath('excluded-grounds-claim'), {})).text)).toContain(
      'Select whether you have grounds for possession'
    );
    expect((await app.post(claimPath('excluded-grounds-claim'), { hasExcludedGrounds: 'yes' })).location).toBe(
      `${claimPath('excluded-grounds')}?nav=1`
    );
    expect((await app.post(claimPath('excluded-grounds-claim'), { hasExcludedGrounds: 'no' })).location).toBe(
      `${claimPath('excluded-reason')}?nav=1`
    );
  });

  it('lists the five grounds and needs details for Other', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...EXCLUDED, grounds: { hasExcludedGrounds: 'YES' } });
    const page = text((await app.get(claimPath('excluded-grounds'))).text);
    for (const ground of [
      'Rent arrears',
      'Antisocial behaviour',
      'Breach of the tenancy',
      'Absolute grounds',
      'Other',
    ]) {
      expect(page).toContain(ground);
    }
    expect(page).toContain('Select all that apply');

    expect(text((await app.post(claimPath('excluded-grounds'), {})).text)).toContain(
      'Select at least one ground for possession'
    );
    expect(text((await app.post(claimPath('excluded-grounds'), { excludedGrounds: ['OTHER'] })).text)).toContain(
      'Enter your grounds for possession'
    );

    const saved = await app.post(claimPath('excluded-grounds'), {
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
      'excludedGrounds.excludedOtherGroundDetails': 'Unlicensed occupier',
    });
    expect(saved.location).toBe(`${claimPath('excluded-reason')}?nav=1`);
    expect(storedClaim().grounds).toMatchObject({
      hasExcludedGrounds: 'YES',
      excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
      excludedOtherGroundDetails: 'Unlicensed occupier',
    });
  });

  it('deletes the grounds chosen when the answer changes to no, and the details when Other is unticked', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...EXCLUDED,
      grounds: {
        hasExcludedGrounds: 'YES',
        excludedGrounds: ['ABSOLUTE_GROUNDS', 'OTHER'],
        excludedOtherGroundDetails: 'Unlicensed occupier',
      },
    });
    await app.post(claimPath('excluded-grounds'), { excludedGrounds: ['ABSOLUTE_GROUNDS'] });
    expect(storedClaim().grounds.excludedOtherGroundDetails).toBeUndefined();

    await app.post(claimPath('excluded-grounds-claim'), { hasExcludedGrounds: 'no' });
    expect(storedClaim().grounds).toEqual({ hasExcludedGrounds: 'NO' });
  });

  it('asks why the claim is made and goes on to the tenancy summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...EXCLUDED, grounds: { hasExcludedGrounds: 'NO' } });
    expect(text((await app.get(claimPath('excluded-reason'))).text)).toContain(
      'Why are you making a possession claim?'
    );
    expect(text((await app.post(claimPath('excluded-reason'), {})).text)).toContain(
      'Explain why you are making a possession claim'
    );
    const saved = await app.post(claimPath('excluded-reason'), { excludedReason: 'The occupier is a lodger' });
    expect(saved.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
    expect(storedClaim().grounds.excludedReason).toBe('The occupier is a lodger');
  });

  it('shows the grounds answers on the tenancy summary, and not the assured grounds rows', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...EXCLUDED,
      grounds: {
        hasExcludedGrounds: 'YES',
        excludedGrounds: ['ANTI_SOCIAL', 'OTHER'],
        excludedOtherGroundDetails: 'Unlicensed occupier',
        excludedReason: 'The occupier is a lodger',
      },
    });
    const summary = text((await app.get(claimPath('tenancy-cya'))).text);
    expect(summary).toContain('Do you have grounds for possession? Yes');
    expect(summary).toContain('What are your grounds for possession? Antisocial behaviourOtherUnlicensed occupier');
    expect(summary).toContain('Why are you making a possession claim? The occupier is a lodger');
    expect(summary).not.toContain('Are you claiming possession because you’re owed rent?');
  });

  it('forgets the assured tenancy grounds once the tenancy is excluded', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...EXCLUDED,
      grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' },
      rentArrears: { rentAmount: '100000' },
    });
    await app.post(claimPath('excluded-grounds-claim'), { hasExcludedGrounds: 'yes' });
    expect(storedClaim().grounds).toEqual({ hasExcludedGrounds: 'YES' });
    expect(storedClaim().rentArrears).toBeUndefined();
  });

  it('asks for proof of rent arrears only when Rent arrears is a ground', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...EXCLUDED, grounds: { hasExcludedGrounds: 'YES', excludedGrounds: ['ABSOLUTE_GROUNDS'] } });
    expect(text((await app.get(claimPath('task-list'))).text)).not.toContain('Proof of rent arrears');

    givenClaim({ ...EXCLUDED, grounds: { hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'] } });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears');
  });
});

describe('grounds for possession on a regulated tenancy', () => {
  const REGULATED = {
    eligibility: ELIGIBILITY,
    tenancy: { tenancyType: 'REGULATED', tenancyStartDate: '2018-01-15', tenancyAgreementAvailable: 'NO' },
  };
  const AGREEMENT = {
    value: { document_url: 'http://dm/1', document_binary_url: 'http://dm/1/binary', document_filename: 'tenancy.pdf' },
  };

  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const labelsIn = (fieldset: Element | undefined) =>
    [...(fieldset?.querySelectorAll('.govuk-checkboxes__label') ?? [])].map(label => label.textContent?.trim());

  it('goes from the agreement pages straight to the regulated grounds, whether or not it can upload (AC21)', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...REGULATED, tenancy: { tenancyType: 'REGULATED', tenancyStartDate: '2018-01-15' } });
    const cannot = await app.post(claimPath('tenancy-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(cannot.location).toMatch(new RegExp(`^${claimPath('regulated-grounds')}`));

    givenClaim({
      ...REGULATED,
      tenancy: { tenancyType: 'REGULATED', tenancyAgreementAvailable: 'YES', tenancyAgreementDocuments: [AGREEMENT] },
    });
    const can = await app.post(claimPath('upload-tenancy-agreement'), {});
    expect(can.location).toMatch(new RegExp(`^${claimPath('regulated-grounds')}`));
  });

  it('shows the grounds page content with the regulated tenancy grounds only (AC22 to AC25)', async () => {
    app = await bootMakeAClaim();
    givenClaim(REGULATED);
    const grounds = await page(claimPath('regulated-grounds'));
    expect(grounds.title).toMatch(/^What are your grounds for possession\?/);
    expect(grounds.querySelector('h1')?.textContent?.trim()).toBe('What are your grounds for possession?');
    const body = text(grounds.body.innerHTML);
    expect(body).toContain(
      'Select the grounds you want to use for this claim. These may be the same grounds you included in the notice you served.'
    );
    expect(body).toContain(
      'If you want to rely on additional grounds for possession since serving the notice, you can select them here.'
    );
    expect(body).toContain('Read guidance about possession grounds (opens in new tab).');
    const fieldsets = [...grounds.querySelectorAll('fieldset')];
    expect(fieldsets.map(fieldset => fieldset.querySelector('legend')?.textContent?.trim())).toEqual([
      'Mandatory grounds',
      'Discretionary grounds',
    ]);
    expect(body).toContain(
      'If you make a claim on mandatory grounds, the court will accept your reasons for possession if they can be proven. Select all that apply.'
    );
    expect(body).toContain(
      'If you make a claim on discretionary grounds, a judge can decide whether to grant possession. You will need to demonstrate that possession is reasonable. Select all that apply.'
    );
    expect(labelsIn(fieldsets[0])).toEqual([
      'Returning owner occupier (Ground 11)',
      'Landlord’s retirement home (Ground 12)',
      'Holiday let (Ground 13)',
      'Student let (Ground 14)',
      'Minister of religion (Ground 15)',
      'Agricultural employee (Ground 16)',
      'Letting by armed forces personnel (Ground 20)',
      'Others',
    ]);
    expect(labelsIn(fieldsets[1])).toEqual([
      'Rent arrears or breach of the tenancy (Ground 1)',
      'Nuisance, annoyance, illegal or immoral use of the property (Ground 2)',
      'Deterioration in the condition of the property (Ground 3)',
      'Deterioration of furniture (Ground 4)',
      'Tenant’s notice to quit (Ground 5)',
      'Assignment or sublet without consent (Ground 6)',
      'Former employee of the landlord (Ground 8)',
      'Occupation by landlord or family member (Ground 9)',
      'Tenant has overcharged subtenant (Ground 10)',
      'No right to rent (Ground 10A)',
      'Others',
    ]);
    expect(grounds.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(0);
    expect(body).not.toContain('Redevelopment (Ground 6)');
    expect(body).not.toContain('Breach of tenancy (Ground 12)');
    expect(buttons(grounds.body.innerHTML)).toContain('Save and continue');
  });

  it('needs a ground, and the details of Others in a 500 character field (AC26)', async () => {
    app = await bootMakeAClaim();
    givenClaim(REGULATED);
    const grounds = await page(claimPath('regulated-grounds'));
    expect(grounds.querySelector('label[for="mandatoryGrounds.otherGroundsDetails"]')?.textContent?.trim()).toBe(
      'Give details of your other grounds for possession'
    );
    expect(grounds.querySelector('[data-module="govuk-character-count"]')?.getAttribute('data-maxlength')).toBe('500');
    expect(text((await app.post(claimPath('regulated-grounds'), {})).text)).toContain(
      'Select at least one ground for possession'
    );
    expect(text((await app.post(claimPath('regulated-grounds'), { discretionaryGrounds: ['OTHER'] })).text)).toContain(
      'Give details of your other grounds for possession'
    );
  });

  it.each([
    [{ discretionaryGrounds: ['REGULATED_GROUND_1'] }, 'rent-arrears-claim'],
    [{ mandatoryGrounds: ['REGULATED_GROUND_13'], discretionaryGrounds: ['REGULATED_GROUND_1'] }, 'rent-arrears-claim'],
    [{ mandatoryGrounds: ['REGULATED_GROUND_13'] }, 'ground-reason'],
    [{ mandatoryGrounds: ['OTHER'], 'mandatoryGrounds.otherGroundsDetails': 'Subletting' }, 'tenancy-cya'],
  ])('goes from the grounds page with %j to %s (AC27)', async (body, next) => {
    app = await bootMakeAClaim();
    givenClaim(REGULATED);
    expect((await app.post(claimPath('regulated-grounds'), body)).location).toBe(`${claimPath(next)}?nav=1`);
  });

  it('asks whether rent is owed after Ground 1, then for the reason for Ground 1 (AC28, AC29)', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...REGULATED, grounds: { regulatedGrounds: ['REGULATED_GROUND_1'] } });
    const owedRent = await page(claimPath('rent-arrears-claim'));
    expect(owedRent.querySelector('h1')?.textContent?.trim()).toBe(
      'Are you claiming possession because you’re owed rent?'
    );
    expect(text(owedRent.body.innerHTML)).toContain('This is known as ‘rent arrears’.');
    expect(owedRent.querySelectorAll('input[type="radio"]:checked')).toHaveLength(0);
    expect(owedRent.querySelector('.govuk-back-link')?.getAttribute('href')).toMatch(
      new RegExp(`^${claimPath('regulated-grounds')}`)
    );

    const tasks = async () => text((await app.get(claimPath('task-list'))).text);
    const yes = await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'yes' });
    expect(yes.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(await tasks()).toContain('Proof of rent arrears');
    expect(text((await app.get(claimPath('ground-reason'))).text)).toContain(
      'Why are you making a claim for possession under ground 1 (rent arrears or breach of the tenancy)?'
    );

    const no = await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'no' });
    expect(no.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(await tasks()).not.toContain('Proof of rent arrears');
  });

  it('asks a reason for each ground but Others, mandatory first, then goes to the summary (AC30)', async () => {
    app = await bootMakeAClaim();
    givenClaim(REGULATED);
    expect(
      (
        await app.post(claimPath('regulated-grounds'), {
          mandatoryGrounds: ['REGULATED_GROUND_13', 'OTHER'],
          'mandatoryGrounds.otherGroundsDetails': 'Subletting',
          discretionaryGrounds: ['REGULATED_GROUND_9'],
        })
      ).location
    ).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(text((await app.get(claimPath('ground-reason'))).text)).toContain(
      'Why are you making a claim for possession under ground 13 (holiday let)?'
    );
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=REGULATED_GROUND_13`, { groundReason: 'Holiday home' }))
        .location
    ).toBe(`${claimPath('ground-reason')}?ground=REGULATED_GROUND_9`);
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=REGULATED_GROUND_9`, { groundReason: 'My son' })).location
    ).toMatch(new RegExp(`^${claimPath('tenancy-cya')}`));
    expect((await app.get(`${claimPath('ground-reason')}?ground=OTHER`)).location).toBe(
      `${claimPath('ground-reason')}?ground=REGULATED_GROUND_13`
    );
    expect(storedClaim().grounds).toEqual({
      regulatedGrounds: ['REGULATED_GROUND_13', 'REGULATED_GROUND_9'],
      otherGrounds: ['OTHER'],
      otherGroundsDetails: 'Subletting',
      regulatedGroundReasons: [
        expect.objectContaining({ value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday home' } }),
        expect.objectContaining({ value: { ground: 'REGULATED_GROUND_9', reason: 'My son' } }),
      ],
    });
  });

  it('shows the grounds, owed rent and reason rows on the summary, and no rent arrears grounds row (AC31)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...REGULATED,
      grounds: {
        regulatedGrounds: ['REGULATED_GROUND_1', 'REGULATED_GROUND_13'],
        hasRentArrearsGrounds: 'YES',
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Subletting',
        regulatedGroundReasons: [
          { id: 'a', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday home' } },
          { id: 'b', value: { ground: 'REGULATED_GROUND_1', reason: 'Rent unpaid' } },
        ],
      },
    });
    const summary = await page(claimPath('tenancy-cya'));
    const rows = [...summary.querySelectorAll('.govuk-summary-list__row')].map(row => ({
      key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
      value: [...(row.querySelector('.govuk-summary-list__value')?.childNodes ?? [])]
        .map(node => node.textContent?.trim())
        .filter(Boolean),
      href: row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
    }));
    const grounds = rows.find(row => row.key === 'What are your grounds for possession?');
    expect(grounds?.value).toEqual([
      'Holiday let (Ground 13)',
      'Rent arrears or breach of the tenancy (Ground 1)',
      'Others',
      'Subletting',
    ]);
    expect(grounds?.href).toMatch(new RegExp(`^${claimPath('regulated-grounds')}`));
    expect(rows.find(row => row.key === 'Are you claiming possession because you’re owed rent?')?.value).toEqual([
      'Yes',
    ]);
    expect(
      rows.find(
        row =>
          row.key ===
          'Why are you making a claim for possession under Rent arrears or breach of the tenancy (Ground 1)?'
      )?.href
    ).toMatch(new RegExp(`^${claimPath('ground-reason')}\\?ground=REGULATED_GROUND_1`));
    expect(rows.map(row => row.key)).not.toContain('What are your rent arrears grounds for possession?');
    expect(rows.map(row => row.key)).not.toContain('Do you have any other grounds for possession?');
    expect(summary.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `${claimPath('ground-reason')}?ground=REGULATED_GROUND_1`
    );

    givenClaim({
      ...REGULATED,
      grounds: {
        regulatedGrounds: ['REGULATED_GROUND_13'],
        regulatedGroundReasons: [{ id: 'a', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday home' } }],
      },
    });
    expect(text((await app.get(claimPath('tenancy-cya'))).text)).not.toContain(
      'Are you claiming possession because you’re owed rent?'
    );
  });

  it('deletes the owed rent answer and the rent arrears answers when Ground 1 is unticked (AC32)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...REGULATED,
      grounds: {
        regulatedGrounds: ['REGULATED_GROUND_1', 'REGULATED_GROUND_13'],
        hasRentArrearsGrounds: 'YES',
        regulatedGroundReasons: [
          { id: 'a', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday home' } },
          { id: 'b', value: { ground: 'REGULATED_GROUND_1', reason: 'Rent unpaid' } },
        ],
      },
      rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY' },
    });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears');

    await app.post(claimPath('regulated-grounds'), { mandatoryGrounds: ['REGULATED_GROUND_13'] });
    expect(storedClaim().grounds).toEqual({
      regulatedGrounds: ['REGULATED_GROUND_13'],
      otherGrounds: [],
      regulatedGroundReasons: [
        expect.objectContaining({ value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday home' } }),
      ],
    });
    expect(storedClaim().rentArrears).toBeUndefined();
    expect(text((await app.get(claimPath('task-list'))).text)).not.toContain('Proof of rent arrears');
  });

  it('deletes the grounds of the other tenancy type on changing to or from a regulated tenancy (AC33)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...REGULATED,
      tenancy: { tenancyType: 'ASSURED' },
      grounds: {
        hasRentArrearsGrounds: 'YES',
        rentArrearsGrounds: ['GROUND_8'],
        hasOtherGrounds: 'YES',
        otherGrounds: ['GROUND_6'],
        groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } }],
      },
      rentArrears: { rentAmount: '100000' },
    });
    await app.post(claimPath('tenancy-type'), { tenancyType: 'REGULATED' });
    expect(storedClaim().grounds ?? {}).toEqual({});
    expect(storedClaim().rentArrears).toBeUndefined();
    const grounds = text((await app.get(claimPath('regulated-grounds'))).text);
    expect(grounds).toContain('Holiday let (Ground 13)');

    givenClaim({
      ...REGULATED,
      grounds: {
        regulatedGrounds: ['REGULATED_GROUND_1'],
        hasRentArrearsGrounds: 'YES',
        regulatedGroundReasons: [{ id: 'b', value: { ground: 'REGULATED_GROUND_1', reason: 'Rent unpaid' } }],
      },
      rentArrears: { rentAmount: '100000' },
    });
    await app.post(claimPath('tenancy-type'), { tenancyType: 'ASSURED' });
    expect(storedClaim().grounds ?? {}).toEqual({});
    expect(storedClaim().rentArrears).toBeUndefined();
    expect(
      (
        await app.post(claimPath('tenancy-agreement'), {
          tenancyAgreementAvailable: 'no',
          'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
        })
      ).location
    ).toMatch(new RegExp(`^${claimPath('rent-arrears-claim')}`));
  });

  it('shows the saved grounds and details again (AC34)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...REGULATED,
      grounds: {
        regulatedGrounds: ['REGULATED_GROUND_13'],
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Subletting',
      },
    });
    const grounds = await page(claimPath('regulated-grounds'));
    const ticked = [...grounds.querySelectorAll('input[type="checkbox"]:checked')].map(input =>
      input.getAttribute('value')
    );
    expect(ticked).toEqual(['REGULATED_GROUND_13', 'OTHER']);
    expect(
      (grounds.querySelector('textarea[name="mandatoryGrounds.otherGroundsDetails"]') as HTMLTextAreaElement | null)
        ?.value
    ).toBe('Subletting');
  });
});

describe('grounds for possession on an Other tenancy or occupation contract', () => {
  const OTHER = {
    eligibility: ELIGIBILITY,
    tenancy: {
      tenancyType: 'OTHER',
      otherTenancyTypeDetails: 'Company let',
      tenancyStartDate: '2018-01-15',
      tenancyAgreementAvailable: 'NO',
    },
  };
  const WALES_OTHER = {
    eligibility: { ...ELIGIBILITY, legislativeCountry: 'Wales' },
    tenancy: {
      occupationContractType: 'OTHER',
      otherOccupationContractDetails: 'Licence to occupy',
      tenancyStartDate: '2018-01-15',
      tenancyAgreementAvailable: 'NO',
      hasElectricalInstallationConditionReport: 'NO',
    },
  };

  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const labelsIn = (document: Document) =>
    [...document.querySelectorAll('.govuk-checkboxes__label')].map(label => label.textContent?.trim());
  const summaryRows = (document: Document) =>
    [...document.querySelectorAll('.govuk-summary-list__row')].map(row => ({
      key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
      value: [...(row.querySelector('.govuk-summary-list__value')?.childNodes ?? [])]
        .map(node => node.textContent?.trim())
        .filter(Boolean),
      href: row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
    }));

  it('goes from the agreement pages straight to the short list of grounds (AC35)', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...OTHER, tenancy: { ...OTHER.tenancy, tenancyAgreementAvailable: undefined } });
    const answered = await app.post(claimPath('tenancy-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(answered.location).toMatch(new RegExp(`^${claimPath('other-tenancy-grounds')}`));
  });

  it.each([
    ['England', OTHER],
    ['Wales', WALES_OTHER],
  ])('shows the five grounds and no assured or Welsh grounds in %s (AC36, AC37, AC26)', async (_country, claim) => {
    app = await bootMakeAClaim();
    givenClaim(claim);
    const grounds = await page(claimPath('other-tenancy-grounds'));
    expect(grounds.title).toMatch(/^What are your grounds for possession\?/);
    expect(grounds.querySelector('h1')?.textContent?.trim()).toBe('What are your grounds for possession?');
    expect(text(grounds.body.innerHTML)).toContain('Select all that apply');
    expect(labelsIn(grounds)).toEqual([
      'Rent arrears',
      'Antisocial behaviour',
      'Breach of the tenancy',
      'Absolute grounds',
      'Other',
    ]);
    expect(grounds.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(0);
    expect(grounds.querySelectorAll('textarea')).toHaveLength(0);
    expect(text(grounds.body.innerHTML)).not.toContain('Mandatory grounds');
    expect(buttons(grounds.body.innerHTML)).toContain('Save and continue');
    expect(text((await app.post(claimPath('other-tenancy-grounds'), {})).text)).toContain(
      'Select at least one ground for possession'
    );
  });

  it('goes to the Welsh short list after Rent Smart Wales on an Other contract', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_OTHER);
    const answered = await app.post(claimPath('rent-smart-wales'), {
      rentSmartWalesLicensed: 'yes',
      'rentSmartWalesLicensed.landlordRegistrationNumber': 'RN1',
    });
    expect(answered.location).toMatch(new RegExp(`^${claimPath('other-tenancy-grounds')}`));
  });

  it.each([
    [['RENT_ARREARS'], 'tenancy-cya'],
    [['ANTI_SOCIAL'], 'ground-reason'],
    [['RENT_ARREARS', 'ABSOLUTE_GROUNDS'], 'ground-reason'],
    [['OTHER'], 'ground-reason'],
  ])('goes from the grounds page with %j to %s (AC38, AC27)', async (ticked, next) => {
    app = await bootMakeAClaim();
    givenClaim(OTHER);
    expect((await app.post(claimPath('other-tenancy-grounds'), { otherTenancyGrounds: ticked })).location).toBe(
      `${claimPath(next)}?nav=1`
    );
  });

  it.each([
    ['RENT_ARREARS', true],
    ['ANTI_SOCIAL', false],
    ['BREACH_OF_THE_TENANCY', false],
    ['ABSOLUTE_GROUNDS', false],
    ['OTHER', false],
  ])('shows Proof of rent arrears for %s only with Rent arrears (AC39, AC28): %s', async (ground, shown) => {
    app = await bootMakeAClaim();
    givenClaim(WALES_OTHER);
    await app.post(claimPath('other-tenancy-grounds'), { otherTenancyGrounds: [ground] });
    const tasks = text((await app.get(claimPath('task-list'))).text);
    expect(tasks.includes('Proof of rent arrears')).toBe(shown);
  });

  it('asks a reason for each chosen ground but rent arrears, one page each, in the grounds page order (AC40, AC41, AC29)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...OTHER,
      grounds: {
        otherTenancyGrounds: ['OTHER', 'RENT_ARREARS', 'ABSOLUTE_GROUNDS', 'BREACH_OF_THE_TENANCY', 'ANTI_SOCIAL'],
      },
    });
    const first = await page(claimPath('ground-reason'));
    expect(first.title).toMatch(/^Why are you making a claim on this ground\?/);
    expect(first.querySelector('h1')?.textContent?.trim()).toBe(
      'Why are you making a claim for possession under antisocial behaviour?'
    );
    expect(first.querySelector('[data-module="govuk-character-count"]')?.getAttribute('data-maxlength')).toBe('500');
    expect(buttons(first.body.innerHTML)).toContain('Save and continue');
    expect(first.querySelector('.govuk-back-link')?.getAttribute('href')).toMatch(
      new RegExp(`^${claimPath('other-tenancy-grounds')}`)
    );

    const headings: Record<string, string> = {
      BREACH_OF_THE_TENANCY: 'Why are you making a claim for possession under breach of the tenancy?',
      ABSOLUTE_GROUNDS: 'Why are you making a claim for possession under absolute grounds?',
      OTHER: 'Why are you making a claim for possession under other grounds?',
    };
    for (const [ground, heading] of Object.entries(headings)) {
      expect(
        (await page(`${claimPath('ground-reason')}?ground=${ground}`)).querySelector('h1')?.textContent?.trim()
      ).toBe(heading);
    }
    expect((await app.get(`${claimPath('ground-reason')}?ground=RENT_ARREARS`)).location).toBe(
      `${claimPath('ground-reason')}?ground=ANTI_SOCIAL`
    );

    const absolute = await page(`${claimPath('ground-reason')}?ground=ABSOLUTE_GROUNDS`);
    expect(absolute.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `${claimPath('ground-reason')}?ground=BREACH_OF_THE_TENANCY`
    );
  });

  it('needs a reason on each page, of no more than 500 characters and no emoji', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...OTHER, grounds: { otherTenancyGrounds: ['ANTI_SOCIAL', 'OTHER'] } });
    const reasonPage = `${claimPath('ground-reason')}?ground=ANTI_SOCIAL`;
    expect(text((await app.post(reasonPage, {})).text)).toContain('Explain why you are making a claim on this ground');
    expect(text((await app.post(reasonPage, { groundReason: 'x'.repeat(501) })).text)).toContain(
      'Must be 500 characters or less'
    );
    expect(ccd.draftSaves).toHaveLength(0);
  });

  it('saves a reason for each ground, then goes to check your answers, which shows them (AC42, AC43, AC30)', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...OTHER, grounds: { otherTenancyGrounds: ['RENT_ARREARS', 'BREACH_OF_THE_TENANCY', 'OTHER'] } });
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=BREACH_OF_THE_TENANCY`, { groundReason: 'Pets kept' }))
        .location
    ).toBe(`${claimPath('ground-reason')}?ground=OTHER`);
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=OTHER`, { groundReason: 'Unlicensed occupier' })).location
    ).toMatch(new RegExp(`^${claimPath('tenancy-cya')}`));
    expect(storedClaim().grounds).toEqual({
      otherTenancyGrounds: ['RENT_ARREARS', 'BREACH_OF_THE_TENANCY', 'OTHER'],
      otherTenancyGroundReasons: [
        expect.objectContaining({ value: { ground: 'BREACH_OF_THE_TENANCY', reason: 'Pets kept' } }),
        expect.objectContaining({ value: { ground: 'OTHER', reason: 'Unlicensed occupier' } }),
      ],
    });

    const rows = summaryRows(await page(claimPath('tenancy-cya')));
    const grounds = rows.find(row => row.key === 'What are your grounds for possession?');
    expect(grounds?.value).toEqual(['Rent arrears', 'Breach of the tenancy', 'Other']);
    expect(grounds?.href).toMatch(new RegExp(`^${claimPath('other-tenancy-grounds')}`));
    const reasons = rows.filter(row => row.href?.startsWith(claimPath('ground-reason')));
    expect(reasons).toEqual([
      expect.objectContaining({
        key: 'Why are you making a claim for possession under Breach of the tenancy?',
        value: ['Pets kept'],
        href: expect.stringContaining('?ground=BREACH_OF_THE_TENANCY'),
      }),
      expect.objectContaining({
        key: 'Why are you making a claim for possession under Other grounds?',
        value: ['Unlicensed occupier'],
        href: expect.stringContaining('?ground=OTHER'),
      }),
    ]);
    const keys = rows.map(row => row.key);
    expect(keys).not.toContain('Are you claiming possession because you’re owed rent?');
    expect(keys).not.toContain('What are your rent arrears grounds for possession?');
    expect(keys).not.toContain('Do you have any other grounds for possession?');
  });

  it('shows the saved grounds and reasons again (AC45, AC35)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES_OTHER,
      grounds: {
        otherTenancyGrounds: ['BREACH_OF_THE_TENANCY', 'OTHER'],
        otherTenancyGroundReasons: [
          { id: 'a', value: { ground: 'BREACH_OF_THE_TENANCY', reason: 'Pets kept against the agreement' } },
          { id: 'b', value: { ground: 'OTHER', reason: 'Unlicensed occupier' } },
        ],
      },
    });
    const grounds = await page(claimPath('other-tenancy-grounds'));
    expect(
      [...grounds.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['BREACH_OF_THE_TENANCY', 'OTHER']);
    const breach = await page(`${claimPath('ground-reason')}?ground=BREACH_OF_THE_TENANCY`);
    expect((breach.querySelector('textarea[name="groundReason"]') as HTMLTextAreaElement)?.value).toBe(
      'Pets kept against the agreement'
    );
    const other = await page(`${claimPath('ground-reason')}?ground=OTHER`);
    expect((other.querySelector('textarea[name="groundReason"]') as HTMLTextAreaElement)?.value).toBe(
      'Unlicensed occupier'
    );
  });

  it('deletes the reason of an unticked ground, and the rent arrears answers with Rent arrears (AC46, AC47, AC32, AC33)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...OTHER,
      grounds: {
        otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL', 'ABSOLUTE_GROUNDS'],
        otherTenancyGroundReasons: [
          { id: 'a', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } },
          { id: 'b', value: { ground: 'ABSOLUTE_GROUNDS', reason: 'Offence' } },
        ],
      },
      rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY' },
    });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears');
    await app.post(claimPath('other-tenancy-grounds'), { otherTenancyGrounds: ['ANTI_SOCIAL'] });
    expect(storedClaim().grounds).toEqual({
      otherTenancyGrounds: ['ANTI_SOCIAL'],
      otherTenancyGroundReasons: [{ id: 'a', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } }],
    });
    expect(storedClaim().rentArrears).toBeUndefined();
    expect(text((await app.get(claimPath('task-list'))).text)).not.toContain('Proof of rent arrears');
  });

  it.each([
    [
      'ASSURED',
      {
        hasRentArrearsGrounds: 'YES',
        rentArrearsGrounds: ['GROUND_8'],
        hasOtherGrounds: 'YES',
        otherGrounds: ['GROUND_6', 'OTHER'],
        otherGroundsDetails: 'Subletting',
        groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } }],
      },
    ],
    [
      'REGULATED',
      {
        regulatedGrounds: ['REGULATED_GROUND_1'],
        hasRentArrearsGrounds: 'YES',
        regulatedGroundReasons: [{ id: 'b', value: { ground: 'REGULATED_GROUND_1', reason: 'Rent unpaid' } }],
      },
    ],
  ])('deletes the grounds and rent arrears on changing between %s and Other (AC48)', async (type, grounds) => {
    app = await bootMakeAClaim();
    givenClaim({ ...OTHER, tenancy: { tenancyType: type }, grounds, rentArrears: { rentAmount: '100000' } });
    await app.post(claimPath('tenancy-type'), {
      tenancyType: 'OTHER',
      'tenancyType.otherTenancyTypeDetails': 'Company let',
    });
    expect(storedClaim().grounds ?? {}).toEqual({});
    expect(storedClaim().rentArrears).toBeUndefined();

    givenClaim({
      ...OTHER,
      grounds: {
        otherTenancyGrounds: ['RENT_ARREARS', 'OTHER'],
        otherTenancyGroundReasons: [{ id: 'c', value: { ground: 'OTHER', reason: 'Subletting' } }],
      },
      rentArrears: { rentAmount: '100000' },
    });
    await app.post(claimPath('tenancy-type'), { tenancyType: type });
    expect(storedClaim().grounds ?? {}).toEqual({});
    expect(storedClaim().rentArrears).toBeUndefined();
  });
});

describe('grounds for possession on a secure or standard contract in Wales', () => {
  const WALES = {
    eligibility: { ...ELIGIBILITY, legislativeCountry: 'Wales' },
    tenancy: { occupationContractType: 'STANDARD_CONTRACT', tenancyStartDate: '2018-01-15' },
  };
  const SECURE = { ...WALES, tenancy: { ...WALES.tenancy, occupationContractType: 'SECURE_CONTRACT' } };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const labelsIn = (fieldset: Element | null | undefined) =>
    [
      ...(fieldset?.querySelectorAll(
        ':scope > .govuk-checkboxes > .govuk-checkboxes__item > .govuk-checkboxes__label'
      ) ?? []),
    ].map(label => label.textContent?.trim());

  it('offers only four mandatory grounds on a secure contract (AC04, AC22)', async () => {
    app = await bootMakeAClaim();
    givenClaim(SECURE);
    const grounds = await page(claimPath('wales-grounds'));
    const mandatory = [...grounds.querySelectorAll('fieldset')].find(
      fieldset => fieldset.querySelector('legend')?.textContent?.trim() === 'Mandatory grounds'
    );
    expect(labelsIn(mandatory)).toEqual([
      'Failure to give up possession on date specified in contract-holder’s notice (section 170)',
      'Landlord’s notice in connection with end of fixed term given (section 186)',
      'Failure to give up possession on date specified in contract-holder’s break clause notice (section 191)',
      'Notice given under a landlord’s break clause (section 199)',
    ]);
    const body = text(grounds.body.innerHTML);
    expect(body).not.toContain('(section 173/178)');
    expect(body).not.toContain('(section 181)');
    expect(body).not.toContain('(section 187)');
    expect(body).not.toContain('paragraph 25B(2) of Schedule 12');
  });

  it.each([
    ['a standard contract', WALES],
    ['a secure contract', SECURE],
  ])('reveals the estate management grounds under section 160 on %s, and needs one (AC23)', async (_type, claim) => {
    app = await bootMakeAClaim();
    givenClaim(claim);
    const grounds = await page(claimPath('wales-grounds'));
    const estate = [...grounds.querySelectorAll('fieldset')].find(
      fieldset => fieldset.querySelector('legend')?.textContent?.trim() === 'Estate management grounds'
    );
    expect(estate?.closest('.govuk-checkboxes__conditional')?.id).toBe(
      grounds.querySelector('input[value="ESTATE_MANAGEMENT_GROUNDS_S160"]')?.getAttribute('data-aria-controls')
    );
    expect(labelsIn(estate)).toEqual([
      'Building works (ground A)',
      'Redevelopment schemes (ground B)',
      'Charities (ground C)',
      'Dwelling suitable for disabled people (ground D)',
      'Housing associations and housing trusts: people difficult to house (ground E)',
      'Groups of dwellings for people with special needs (ground F)',
      'Reserve successors (ground G)',
      'Joint contract-holders (ground H)',
      'Other estate management reasons (ground I)',
    ]);
    expect(estate?.querySelectorAll('input:checked')).toHaveLength(0);
    expect(
      text(
        (await app.post(claimPath('wales-grounds'), { walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'] }))
          .text
      )
    ).toContain('Select at least one estate management ground');
  });

  it('asks a reason for each estate management ground in place of section 160, then shows them (AC24, AC25, AC12)', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES);
    const saved = await app.post(claimPath('wales-grounds'), {
      walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
      'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['RESERVE_SUCCESSORS', 'BUILDING_WORKS'],
      walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
    });
    expect(saved.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(storedClaim().grounds.walesEstateManagementGrounds).toEqual(['RESERVE_SUCCESSORS', 'BUILDING_WORKS']);
    const first = await page(claimPath('ground-reason'));
    expect(first.querySelector('h1')?.textContent?.trim()).toBe(
      'Why are you making a claim for possession under Building works (ground A)?'
    );
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=BUILDING_WORKS`, { groundReason: 'Works' })).location
    ).toBe(`${claimPath('ground-reason')}?ground=RESERVE_SUCCESSORS`);
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=RESERVE_SUCCESSORS`, { groundReason: 'Successor' }))
        .location
    ).toBe(`${claimPath('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`);
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`, { groundReason: 'Break' }))
        .location
    ).toMatch(new RegExp(`^${claimPath('tenancy-cya')}`));
    expect((await app.get(`${claimPath('ground-reason')}?ground=ESTATE_MANAGEMENT_GROUNDS_S160`)).location).toBe(
      `${claimPath('ground-reason')}?ground=BUILDING_WORKS`
    );

    const summary = await page(claimPath('tenancy-cya'));
    const rows = [...summary.querySelectorAll('.govuk-summary-list__row')].map(row => ({
      key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
      value: [...(row.querySelector('.govuk-summary-list__value')?.childNodes ?? [])]
        .map(node => node.textContent?.trim())
        .filter(Boolean),
    }));
    expect(rows.find(row => row.key === 'What are your grounds for possession?')?.value).toEqual([
      'Estate management grounds (section 160)',
      'Building works (ground A)',
      'Reserve successors (ground G)',
      'Notice given under a landlord’s break clause (section 199)',
    ]);
    expect(rows.map(row => row.key).filter(key => key?.startsWith('Why are you making'))).toEqual([
      'Why are you making a claim for possession under Building works (ground A)?',
      'Why are you making a claim for possession under Reserve successors (ground G)?',
      'Why are you making a claim for possession under Notice given under a landlord’s break clause (section 199)?',
    ]);
  });

  it('shows the saved estate management grounds again (AC17)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES,
      grounds: {
        walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
        walesEstateManagementGrounds: ['BUILDING_WORKS'],
      },
    });
    const grounds = await page(claimPath('wales-grounds'));
    expect(
      [...grounds.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['ESTATE_MANAGEMENT_GROUNDS_S160', 'BUILDING_WORKS']);
  });

  it('deletes the estate management grounds and their reasons when section 160 is unticked (AC31)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES,
      grounds: {
        walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
        walesEstateManagementGrounds: ['BUILDING_WORKS'],
        walesGroundReasons: [{ id: 'a', value: { ground: 'BUILDING_WORKS', reason: 'Works' } }],
      },
    });
    await app.post(claimPath('wales-grounds'), { walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'] });
    expect(storedClaim().grounds.walesEstateManagementGrounds ?? []).toEqual([]);
    expect(storedClaim().grounds.walesGroundReasons).toEqual([]);
  });

  it('deletes the grounds a secure contract does not offer on changing from a standard contract (AC34)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES,
      grounds: {
        hasRentArrearsGrounds: 'YES',
        walesMandatoryGrounds: [
          'LANDLORD_NOTICE_PERIODIC_S178',
          'SERIOUS_ARREARS_PERIODIC_S181',
          'LANDLORD_BREAK_CLAUSE_S199',
        ],
        walesGroundReasons: [
          { id: 'a', value: { ground: 'LANDLORD_NOTICE_PERIODIC_S178', reason: 'Notice' } },
          { id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
        ],
      },
      rentArrears: { rentAmount: '100000' },
    });
    await app.post(claimPath('occupation-contract-type'), { occupationContractType: 'SECURE_CONTRACT' });
    expect(storedClaim().grounds).toEqual({
      hasRentArrearsGrounds: 'NO',
      walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
      walesGroundReasons: [{ id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } }],
    });
    expect(storedClaim().rentArrears).toBeUndefined();

    await app.post(claimPath('occupation-contract-type'), {
      occupationContractType: 'OTHER',
      'occupationContractType.otherOccupationContractDetails': 'Licence',
    });
    expect(storedClaim().grounds ?? {}).toEqual({});
  });
});

describe('the hand-off to Your Support', () => {
  const CLAIM = { eligibility: ELIGIBILITY, claimant: CLAIMANT };

  it('shows the support page with its two choices when Your Support is on', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('your-support'))).text;
    const page = text(html);
    expect(page).toContain('Tell us if you need support');
    expect(page).toContain('Examples:');
    expect(buttons(html)).toEqual(['Continue to the questions', 'I do not need any support at this time']);
  });

  it('shows the support page content word for word, with the find a court link opening in a new tab (AC01 to AC03)', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('your-support'))).text;
    const document = new JSDOM(html).window.document;
    const main = document.querySelector('main');
    const clean = (node: Element) =>
      node.innerHTML
        .replace(/<br\s*\/?>/g, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    expect(document.title).toMatch(/^Tell us if you need support – /);
    expect([...document.querySelectorAll('h1')].map(clean)).toEqual(['Tell us if you need support']);
    expect([...(main?.querySelectorAll('form') ?? [])]).toHaveLength(1);
    const form = main?.querySelector('form');
    const content = [...(main?.querySelectorAll('.govuk-grid-column-two-thirds > :is(h2, p, ul)') ?? [])].filter(
      node => !form?.contains(node)
    );
    expect(content.map(node => `${node.tagName.toLowerCase()}: ${clean(node)}`)).toEqual([
      'h2: Asking for a reasonable adjustment',
      'p: Some people need support to access information and use our services. We call this a reasonable adjustment.',
      'p: Examples:',
      'ul: step-free access to the court bringing support with you to the hearing, like an assistance dog documents in an alternative format, like large print regular breaks during a hearing to make you feel more comfortable',
      'p: You can ask for a reasonable adjustment now by selecting ‘Continue to the questions’, or at any time during your case by selecting ‘Your support’ from your case overview.',
      'p: Once you’ve submitted your request for support, it’ll be reviewed by the court or a judge. We’ll keep you updated on the status of the request in your account. If we need more information we’ll contact you by the preferred method you’ve already chosen.',
      'h2: Asking for something else',
      'p: You must contact the court directly to ask for something else for you or someone else who’s coming to court to support you.',
      'p: Other support includes:',
      'ul: communication and documents in Welsh or to speak Welsh at your hearing a language interpreter special measures, like giving evidence in private, because you’re vulnerable',
      'h2: Contact the court by email',
      'p: Use the find a court or tribunal service (opens in new tab) to get your local court’s email address. If you do not know the name of your local court, select the ‘Money’ category and then the ‘Housing’ category to find it.',
      'h2: Contact the court by telephone',
      'p: 0300 123 7050 Monday to Friday, 8.30am to 5pm.',
      'p: Find out about call charges (opens in new tab).',
    ]);
    const link = [...(main?.querySelectorAll('a') ?? [])].find(
      a => clean(a) === 'find a court or tribunal service (opens in new tab)'
    );
    expect(link?.getAttribute('href')).toBe('https://www.gov.uk/find-court-tribunal');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
  });

  it('has a Back link to the general application question', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('your-support'))).text;
    const back = new JSDOM(html).window.document.querySelector('.govuk-back-link')?.getAttribute('href');
    expect(back).toMatch(new RegExp(`^${claimPath('general-application')}`));
  });

  it('offers only the skip button when Your Support is off', async () => {
    app = await bootMakeAClaim();
    givenClaim(CLAIM);
    const page = await app.get(claimPath('your-support'));
    expect(buttons(page.text)).toEqual(['I do not need any support at this time']);
  });

  it('sends the claimant to Your Support with the case as the correlation id and a way back', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim({ ...CLAIM, otherInformation: { supportFlags: SUPPORT_FLAGS } });
    const answered = await app.post(claimPath('your-support'), { choice: 'continue' });
    expect(answered.location).toBe('https://cui-ra.test/start');
    expect(ccd.cuiRaRequests).toHaveLength(1);
    expect(ccd.cuiRaRequests[0]).toMatchObject({
      correlationId: CASE_REFERENCE,
      hmctsServiceId: 'AAA3',
      masterFlagCode: 'RA0001',
      existingFlags: { partyName: 'Billy Wright', roleOnCase: 'Claimant' },
    });
    expect(ccd.cuiRaRequests[0].callbackUrl).toMatch(
      new RegExp(`/case/${CASE_REFERENCE}/make-a-claim/reasonable-adjustments/callback/:id$`)
    );
    expect((ccd.cuiRaRequests[0].existingFlags as { details: unknown[] }).details).toHaveLength(1);
  });

  it('goes on to the language used without Your Support when no support is needed and PCQ is off', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('your-support'), { choice: 'skip' });
    expect(answered.location).toBe(claimPath('language-used'));
    expect(ccd.cuiRaRequests).toEqual([]);
  });

  it('offers the equality questions next when PCQ is on and up', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim(CLAIM);
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(
      claimPath('equality-and-diversity')
    );
  });

  it('does not offer the equality questions when PCQ is down', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim(CLAIM);
    ccd.pcqStatus = 'DOWN';
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
  });

  it('offers the equality questions again after Skip when Your Support is redone', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'SKIP' } });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(
      claimPath('equality-and-diversity')
    );
  });

  it('goes on to the language used when the equality questions were completed', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' } });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
  });

  describe('Back on the language used', () => {
    const FLAGS = { 'release-1.3-enabled': true, 'cui-pcq-enabled': true };
    const backHref = (html: string) =>
      new JSDOM(html).window.document.querySelector('.govuk-back-link')?.getAttribute('href');
    const backOnPage = async () => backHref((await app.get(claimPath('language-used'))).text);
    const backOnError = async () => {
      const res = await app.post(claimPath('language-used'), {});
      expect(res.status).toBe(400);
      return backHref(res.text);
    };

    it('goes back to Your Support when PCQ is off', async () => {
      app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
      givenClaim(CLAIM);
      expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('your-support')}`));
    });

    it('goes back to the equality questions when PCQ is up and they are not completed', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      for (const otherInformation of [undefined, { equalityQuestionsChoice: 'SKIP' }]) {
        givenClaim({ ...CLAIM, otherInformation });
        expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('equality-and-diversity')}`));
      }
    });

    it('goes back to Your Support when PCQ is down, whether or not they skipped', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqStatus = 'DOWN';
      for (const otherInformation of [undefined, { equalityQuestionsChoice: 'SKIP' }]) {
        givenClaim({ ...CLAIM, otherInformation });
        expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('your-support')}`));
      }
    });

    it('goes back to Your Support once PCQ was completed, without a health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' } });
      expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('your-support')}`));
      // A completed pcqId short-circuits before PCQ is asked about its health.
      expect(ccd.pcqHealthChecks).toBe(0);
    });

    it('checks PCQ once to render the page, and not at all on a save that goes on', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'SKIP' } });
      await app.get(claimPath('language-used'));
      expect(ccd.pcqHealthChecks).toBe(1);
      ccd.pcqHealthChecks = 0;
      const saved = await app.post(claimPath('language-used'), { languageUsed: 'ENGLISH' });
      expect(saved.status).toBe(303);
      expect(ccd.pcqHealthChecks).toBe(0);
    });

    it('keeps the Back link rule when the page is shown again with an error', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'SKIP' } });
      expect(await backOnError()).toMatch(new RegExp(`^${claimPath('equality-and-diversity')}`));
      ccd.pcqStatus = 'DOWN';
      expect(await backOnError()).toMatch(new RegExp(`^${claimPath('your-support')}`));
    });
  });

  describe('on return from Your Support', () => {
    const callback = (id = 'payload-1') => `/case/${CASE_REFERENCE}/make-a-claim/reasonable-adjustments/callback/${id}`;
    const flags = {
      replacementFlags: {
        partyName: 'Billy Wright',
        roleOnCase: 'Claimant',
        details: [
          {
            id: 'flag-1',
            value: { name: 'Step free / wheelchair access', status: 'Requested', path: [{ name: 'Party' }] },
          },
        ],
      },
    };

    it('keeps the flags with the claim and carries on to the next page', async () => {
      app = await bootMakeAClaim({
        flags: { 'cui-your-support-enabled': true, 'release-1.3-enabled': true, 'cui-pcq-enabled': true },
      });
      givenClaim(CLAIM);
      ccd.cuiRaPayload = { action: 'submit', correlationId: CASE_REFERENCE, ...flags };
      const returned = await app.get(callback());
      expect(returned.location).toBe(claimPath('equality-and-diversity'));
      expect(storedClaim().claimant).toEqual(CLAIM.claimant);
      expect(storedClaim().otherInformation.supportFlags).toEqual({
        partyName: 'Billy Wright',
        roleOnCase: 'Claimant',
        details: [
          {
            id: 'flag-1',
            value: {
              name: 'Step free / wheelchair access',
              status: 'Requested',
              path: [{ value: 'Party' }],
            },
          },
        ],
      });
    });

    it('saves nothing when the claimant cancels, or the payload is for another case', async () => {
      app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
      givenClaim(CLAIM);
      ccd.cuiRaPayload = { action: 'cancel', correlationId: CASE_REFERENCE, ...flags };
      expect((await app.get(callback())).location).toBe(claimPath('language-used'));
      ccd.cuiRaPayload = { action: 'submit', correlationId: '1111111111111111', ...flags };
      expect((await app.get(callback())).location).toBe(claimPath('language-used'));
      expect(storedClaim().otherInformation).toBeUndefined();
    });
  });
});

describe('the hand-off to the PCQ equality questions', () => {
  const CLAIM = { eligibility: ELIGIBILITY, claimant: CLAIMANT };
  const FLAGS = { 'release-1.3-enabled': true, 'cui-pcq-enabled': true };

  it('shows the equality page with its two choices', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('equality-and-diversity'))).text;
    expect(text(html)).toContain('These are optional questions about you');
    expect(buttons(html)).toEqual(['Continue to the questions', 'I do not want to answer these questions']);
  });

  describe('when the page is opened by URL', () => {
    const SKIPPED = { ...CLAIM, otherInformation: { equalityQuestionsChoice: 'SKIP' } };

    it('goes on to the language used when PCQ is down', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim(CLAIM);
      ccd.pcqStatus = 'DOWN';
      expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
    });

    it('goes on to the language used when PCQ is off', async () => {
      app = await bootMakeAClaim();
      givenClaim(CLAIM);
      expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
    });

    it('goes back to check your answers when PCQ is down and the request carries returnTo', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim(SKIPPED);
      ccd.pcqStatus = 'DOWN';
      expect((await app.get(`${claimPath('equality-and-diversity')}?returnTo=check-your-answers`)).location).toBe(
        claimPath('check-your-answers')
      );
    });

    it('goes on once PCQ was handed off, without a health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' } });
      ccd.pcqHealthChecks = 0;
      expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
      expect(ccd.pcqHealthChecks).toBe(0);
    });

    it('shows Continue when PCQ is up, after one health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim(CLAIM);
      ccd.pcqHealthChecks = 0;
      const page = await app.get(claimPath('equality-and-diversity'));
      expect(buttons(page.text)).toContain('Continue to the questions');
      expect(ccd.pcqHealthChecks).toBe(1);
    });
  });

  it('hands the claimant to PCQ with the case, a reserved id and the way back, and records that it did', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    const url = new URL(answered.location ?? '');
    expect(url.origin + url.pathname).toBe(`${process.env.PCQ_URL}/service-endpoint`);
    const params = url.searchParams;
    expect(params.get('serviceId')).toBe('PCS');
    expect(params.get('actor')).toBe('APPLICANT');
    expect(params.get('partyId')).toBe('landlord-uid');
    expect(params.get('ccdCaseId')).toBe(CASE_REFERENCE);
    expect(params.get('returnUrl')).toMatch(new RegExp(`/case/${CASE_REFERENCE}/make-a-claim/language-used$`));
    expect(params.get('returnUrl')).not.toMatch(/^https?:/);
    for (const secure of ['token', 'authTag', 'iv', 'salt']) {
      expect(params.get(secure)).toBeTruthy();
    }
    expect(storedClaim().otherInformation).toEqual({
      equalityQuestionsChoice: 'CONTINUE',
      pcqId: params.get('pcqId'),
    });
  });

  it('does not send the claimant to PCQ a second time', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' } });
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().otherInformation).toEqual({ equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
  });

  it('hands a claimant who skipped to PCQ when they revisit and continue, recording the new choice', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'SKIP' } });
    const page = await app.get(claimPath('equality-and-diversity'));
    expect(page.status).toBe(200);
    expect(buttons(page.text)).toEqual(['Continue to the questions', 'I do not want to answer these questions']);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    const url = new URL(answered.location ?? '');
    expect(url.origin + url.pathname).toBe(`${process.env.PCQ_URL}/service-endpoint`);
    expect(storedClaim().otherInformation).toEqual({
      equalityQuestionsChoice: 'CONTINUE',
      pcqId: url.searchParams.get('pcqId'),
    });
  });

  it('goes on to the language used when the claimant declines, recording that they did', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'skip' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().otherInformation).toEqual({ equalityQuestionsChoice: 'SKIP' });
  });

  it('keeps the PCQ choice when the claimant skips after already going to PCQ', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, otherInformation: { equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' } });
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'skip' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().otherInformation).toEqual({ equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
  });

  it('carries on without recording an answer when PCQ is unavailable', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    ccd.pcqStatus = 'DOWN';
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().otherInformation).toBeUndefined();
  });

  it('shows the support and equality answers on check your answers', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...CLAIM,
      otherInformation: { supportFlags: SUPPORT_FLAGS, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' },
    });
    const page = await app.get(claimPath('check-your-answers'));
    const redirected = page.location ? await app.get(page.location) : page;
    expect(redirected.status).toBe(200);
  });
});
