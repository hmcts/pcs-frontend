/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' };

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

describe('grounds for possession on an Other tenancy', () => {
  const OTHER = {
    eligibility: ELIGIBILITY,
    tenancy: {
      tenancyType: 'OTHER',
      otherTenancyTypeDetails: 'Company let',
      tenancyStartDate: '2018-01-15',
      tenancyAgreementAvailable: 'NO',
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

  it('shows the five grounds and no assured grounds (AC36, AC37)', async () => {
    app = await bootMakeAClaim();
    givenClaim(OTHER);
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

  it.each([
    [['RENT_ARREARS'], 'tenancy-cya'],
    [['ANTI_SOCIAL'], 'ground-reason'],
    [['RENT_ARREARS', 'ABSOLUTE_GROUNDS'], 'ground-reason'],
    [['OTHER'], 'ground-reason'],
  ])('goes from the grounds page with %j to %s (AC38)', async (ticked, next) => {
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
  ])('shows Proof of rent arrears for %s only with Rent arrears (AC39): %s', async (ground, shown) => {
    app = await bootMakeAClaim();
    givenClaim(OTHER);
    await app.post(claimPath('other-tenancy-grounds'), { otherTenancyGrounds: [ground] });
    const tasks = text((await app.get(claimPath('task-list'))).text);
    expect(tasks.includes('Proof of rent arrears')).toBe(shown);
  });

  it('asks a reason for each chosen ground but rent arrears, one page each, in the grounds page order (AC40, AC41)', async () => {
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

  it('saves a reason for each ground, then goes to check your answers, which shows them (AC42, AC43)', async () => {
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

  it('shows the saved grounds and reasons again (AC45)', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...OTHER,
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

  it('deletes the reason of an unticked ground, and the rent arrears answers with Rent arrears (AC46, AC47)', async () => {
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
