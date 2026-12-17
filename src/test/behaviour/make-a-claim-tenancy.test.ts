/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';
import { groundsOf, withGrounds } from './makeAClaimHarness';

const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' } };
const AGREEMENT = {
  value: { document_url: 'http://dm/1', document_binary_url: 'http://dm/1/binary', document_filename: 'tenancy.pdf' },
};
const ASSURED = {
  ...STARTED,
  tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
  tenancy_TenancyLicenceDate: '2022-09-27',
  tenancy_HasCopyOfTenancyLicence: 'NO',
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

let app: TestApp;
afterEach(() => app?.close());

const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
const backLink = (document: Document) =>
  document.querySelector('.govuk-back-link')?.getAttribute('href')?.split('?')[0];
const backHref = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
const buttons = (document: Document) =>
  [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
const heading = (document: Document) => document.querySelector('h1')?.textContent?.trim();
const radios = (document: Document, name: string) =>
  [...document.querySelectorAll(`input[name="${name}"] + label`)].map(label => label.textContent?.trim());
const checkedValue = (document: Document, name: string) =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value;
const rowsOf = async (path: string) =>
  [...(await page(path)).querySelectorAll('.govuk-summary-list__row')].map(row => ({
    key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
    value: row.querySelector('.govuk-summary-list__value')?.innerHTML.replace(/<br>/g, ' | ').trim(),
    href: row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
  }));
const tenancyStatus = async () =>
  text((await app.get(claimPath('task-list'))).text).match(
    /About the tenancy and your grounds for possession (Available|In progress|Done|Not available yet)/
  )?.[1];

describe('About the tenancy and your grounds for possession', () => {
  it('explains what is asked, offers only Continue and Cancel, and goes back to the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const document = await page(claimPath('tenancy-details'));
    expect(document.title).toMatch(/^About the tenancy and your grounds for possession – /);
    expect(heading(document)).toBe('About the tenancy and your grounds for possession');
    expect(
      [...document.querySelectorAll('main p.govuk-body')]
        .filter(p => !p.closest('form'))
        .map(p => p.textContent?.trim())
    ).toEqual(
      expect.arrayContaining([
        'You will now be asked questions about:',
        'You will be asked to upload a copy of the tenancy or licence agreement.',
        'The defendant will be able to see your answers and any documents you upload.',
      ])
    );
    expect([...document.querySelectorAll('main ul.govuk-list--bullet li')].map(li => li.textContent?.trim())).toEqual([
      'the tenancy or licence type',
      'the date the tenancy or licence began',
      'your grounds for possession (your reasons for making the claim)',
    ]);
    expect(buttons(document)).toEqual(['Continue']);
    expect(document.querySelector('main a.govuk-link[href$="/task-list"]')?.textContent?.trim()).toBe('Cancel');
    expect(backLink(document)).toBe(claimPath('task-list'));
    expect((await app.post(claimPath('tenancy-details'), {})).location).toBe(`${claimPath('tenancy-type')}?nav=1`);
  });

  it('opens from the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const list = await page(claimPath('task-list'));
    const link = [...list.querySelectorAll('a')].find(a =>
      a.textContent?.includes('About the tenancy and your grounds for possession')
    );
    expect(link?.getAttribute('href')).toBe(claimPath('tenancy-details'));
  });

  it('is available for a property in Wales, and continues to the occupation contract', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: { ...STARTED.eligibility, legislativeCountry: 'Wales' } });
    expect(await tenancyStatus()).toBe('Available');
    const list = await page(claimPath('task-list'));
    const link = [...list.querySelectorAll('a')].find(a =>
      a.textContent?.includes('About the tenancy and your grounds for possession')
    );
    expect(link?.getAttribute('href')).toBe(claimPath('tenancy-details'));
    expect((await app.post(claimPath('tenancy-details'), {})).location).toBe(
      `${claimPath('occupation-contract-type')}?nav=1`
    );
  });
});

describe('the tenancy or licence type', () => {
  it('asks the question as the heading, with the four types, none selected, and goes back to the introduction', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const document = await page(claimPath('tenancy-type'));
    expect(document.title).toMatch(/^What type of tenancy or licence is in place, or was in place\? – /);
    expect(heading(document)).toBe('What type of tenancy or licence is in place, or was in place?');
    expect(document.querySelector('.govuk-hint')?.textContent?.trim()).toBe(
      'If you’re not sure what type of tenancy or licence is in place, this should be written on the tenancy or licence agreement you gave to the defendants.'
    );
    expect(radios(document, 'tenancyType')).toEqual([
      'Assured or assured periodic tenancy',
      'Excluded tenancy or licence',
      'Regulated tenancy',
      'Other',
    ]);
    expect(checkedValue(document, 'tenancyType')).toBeUndefined();
    expect(text(document.body.innerHTML)).toContain('Give details of the type of tenancy or licence');
    expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
    expect(backLink(document)).toBe(claimPath('tenancy-details'));
  });

  it('saves the type and goes to the start date', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const saved = await app.post(claimPath('tenancy-type'), { tenancyType: 'ASSURED' });
    expect(saved.location).toBe(`${claimPath('tenancy-start-date')}?nav=1`);
    expect(storedClaim().tenancy_PrivateLandlordTypeOfTenancyLicence).toBe('ASSURED_TENANCY');
  });

  it.each([
    [{}, 'Select the type of tenancy or licence'],
    [{ tenancyType: 'OTHER' }, 'Enter the type of tenancy or licence'],
    [
      { tenancyType: 'OTHER', 'tenancyType.otherTenancyTypeDetails': 'x'.repeat(501) },
      'Must be 500 characters or less',
    ],
    [
      { tenancyType: 'OTHER', 'tenancyType.otherTenancyTypeDetails': 'Company let 😀' },
      'The type of tenancy or licence must only include letters a to z, and special characters such as hyphens, spaces and apostrophes',
    ],
  ])('refuses %j with “%s” and saves nothing', async (body, message) => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const refused = await app.post(claimPath('tenancy-type'), body);
    expect(refused.status).toBe(400);
    expect(text(refused.text)).toContain(message);
    expect(refused.text).toContain('<title>Error: ');
    expect(ccd.draftSaves).toEqual([]);
  });

  it('shows the saved type and details again, and deletes the details when the type changes from Other', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...STARTED,
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
      tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
    });
    const document = await page(claimPath('tenancy-type'));
    expect(checkedValue(document, 'tenancyType')).toBe('OTHER');
    expect(document.querySelector<HTMLInputElement>('[name="tenancyType.otherTenancyTypeDetails"]')?.value).toBe(
      'Company let'
    );
    await app.post(claimPath('tenancy-type'), { tenancyType: 'REGULATED' });
    expect(storedClaim().tenancy_PrivateLandlordTypeOfTenancyLicence).toBe('REGULATED_TENANCY');
    expect(storedClaim().tenancy_DetailsOfOtherTypeOfTenancyLicence).toBeUndefined();
  });
});

describe('when the tenancy or licence began', () => {
  const date = (day: string, month: string, year: string) => ({
    'tenancyStartDate-day': day,
    'tenancyStartDate-month': month,
    'tenancyStartDate-year': year,
  });
  const today = () => {
    const now = new Date();
    return date(String(now.getDate()), String(now.getMonth() + 1), String(now.getFullYear()));
  };

  it('asks for a day, month and year, and goes back to the tenancy type', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED);
    const document = await page(claimPath('tenancy-start-date'));
    expect(document.title).toMatch(/^When did the tenancy or licence begin\? – /);
    expect(heading(document)).toBe('When did the tenancy or licence begin?');
    expect(document.querySelector('.govuk-hint')?.textContent?.trim()).toBe('For example, 27 9 2022');
    expect([...document.querySelectorAll('.govuk-date-input__label')].map(label => label.textContent?.trim())).toEqual([
      'Day',
      'Month',
      'Year',
    ]);
    expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
    expect(backLink(document)).toBe(claimPath('tenancy-type'));
  });

  it('saves the date and goes to the agreement question, accepting today', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const saved = await app.post(claimPath('tenancy-start-date'), date('27', '9', '2022'));
    expect(saved.location).toBe(`${claimPath('tenancy-agreement')}?nav=1`);
    expect(storedClaim().tenancy_TenancyLicenceDate).toBe('2022-09-27');
    expect((await app.post(claimPath('tenancy-start-date'), today())).location).toBe(
      `${claimPath('tenancy-agreement')}?nav=1`
    );
  });

  it.each([
    [date('', '', ''), 'Enter the date the tenancy or licence began'],
    [date('', '9', '2022'), 'The date the tenancy or licence began must include a day'],
    [date('27', '', '2022'), 'The date the tenancy or licence began must include a month'],
    [date('27', '9', ''), 'The date the tenancy or licence began must include a year'],
    [date('', '', '2022'), 'The date the tenancy or licence began must include a day and month'],
    [date('', '9', ''), 'The date the tenancy or licence began must include a day and year'],
    [date('27', '', ''), 'The date the tenancy or licence began must include a month and year'],
    [date('32', '9', '2022'), 'The date the tenancy or licence began must be a real date'],
    [date('27', '13', '2022'), 'The date the tenancy or licence began must be a real date'],
    [date('29', '2', '2023'), 'The date the tenancy or licence began must be a real date'],
    [date('ab', '9', '2022'), 'The date the tenancy or licence began must be a real date'],
    [date('27', '9', '02022'), 'The date the tenancy or licence began must be a real date'],
    [date('27', '9', '1899'), 'The year must be the same as or after 1900'],
    [date('1', '1', '2999'), 'The date the tenancy or licence began must be today or in the past'],
  ])('refuses %j with “%s”', async (body, message) => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const refused = await app.post(claimPath('tenancy-start-date'), body);
    expect(refused.status).toBe(400);
    expect(text(refused.text)).toContain(message);
    expect(ccd.draftSaves).toEqual([]);
  });

  it('shows the saved date again', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...STARTED, tenancy_TenancyLicenceDate: '2022-09-27' });
    const document = await page(claimPath('tenancy-start-date'));
    expect(
      ['day', 'month', 'year'].map(
        part => document.querySelector<HTMLInputElement>(`[name="tenancyStartDate-${part}"]`)?.value
      )
    ).toEqual(['27', '9', '2022']);
  });
});

describe('the tenancy or licence agreement', () => {
  it('asks whether it can be uploaded, with a reason under No, and goes back to the start date', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...STARTED,
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
      tenancy_TenancyLicenceDate: '2022-09-27',
    });
    const document = await page(claimPath('tenancy-agreement'));
    expect(document.title).toMatch(/^Can you upload a copy of the tenancy or licence agreement\? – /);
    expect(heading(document)).toBe('Can you upload a copy of the tenancy or licence agreement?');
    expect(document.querySelector('[id$="-hint"]:not([id*="noTenancyAgreementReason"])')).toBeNull();
    expect(radios(document, 'tenancyAgreementAvailable')).toEqual(['Yes', 'No']);
    expect(checkedValue(document, 'tenancyAgreementAvailable')).toBeUndefined();
    expect(text(document.body.innerHTML)).toContain(
      'Why can you not upload a copy of the tenancy or licence agreement?'
    );
    expect(
      document
        .querySelector('[name="tenancyAgreementAvailable.noTenancyAgreementReason"]')
        ?.closest('[data-module="govuk-character-count"]')
        ?.getAttribute('data-maxlength')
    ).toBe('500');
    expect(backLink(document)).toBe(claimPath('tenancy-start-date'));
  });

  it.each([
    ['yes', {}, 'upload-tenancy-agreement'],
    ['no', { 'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood' }, 'rent-arrears-claim'],
  ])('goes on from %s to %s', async (answer, extra, next) => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED);
    const saved = await app.post(claimPath('tenancy-agreement'), { tenancyAgreementAvailable: answer, ...extra });
    expect(saved.location).toBe(`${claimPath(next)}?nav=1`);
  });

  it.each([
    [{}, 'Select whether you can upload a copy of the agreement'],
    [{ tenancyAgreementAvailable: 'no' }, 'Explain why you cannot upload a copy of the agreement'],
    [
      {
        tenancyAgreementAvailable: 'no',
        'tenancyAgreementAvailable.noTenancyAgreementReason': 'x'.repeat(501),
      },
      'Must be 500 characters or less',
    ],
    [
      { tenancyAgreementAvailable: 'no', 'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost 😀' },
      'Your reason for not uploading the agreement must only include letters a to z, and special characters such as hyphens, spaces and apostrophes',
    ],
  ])('refuses %j with “%s”', async (body, message) => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED);
    const refused = await app.post(claimPath('tenancy-agreement'), body);
    expect(refused.status).toBe(400);
    expect(text(refused.text)).toContain(message);
  });

  it('shows the saved answer and reason again, and deletes the other answer’s details', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ASSURED,
      tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost in a flood',
    });
    const document = await page(claimPath('tenancy-agreement'));
    expect(checkedValue(document, 'tenancyAgreementAvailable')).toBe('no');
    expect(
      document.querySelector<HTMLTextAreaElement>('[name="tenancyAgreementAvailable.noTenancyAgreementReason"]')?.value
    ).toBe('Lost in a flood');

    await app.post(claimPath('tenancy-agreement'), { tenancyAgreementAvailable: 'yes' });
    expect(storedClaim().tenancy_ReasonsForNoTenancyLicenceDocuments).toBeUndefined();

    givenClaim({
      ...ASSURED,
      tenancy_HasCopyOfTenancyLicence: 'YES',
      tenancy_TenancyLicenceDocuments: [AGREEMENT],
    });
    await app.post(claimPath('tenancy-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(storedClaim().tenancy_TenancyLicenceDocuments).toBeUndefined();
  });
});

describe('uploading the tenancy or licence agreement', () => {
  const WITH_UPLOAD = {
    ...ASSURED,
    tenancy_HasCopyOfTenancyLicence: 'YES',
  };

  it('shows the upload page, going back to the agreement question', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_UPLOAD);
    const document = await page(claimPath('upload-tenancy-agreement'));
    expect(document.title).toMatch(/^Upload tenancy or licence agreement – /);
    expect(heading(document)).toBe('Upload tenancy or licence agreement');
    const body = text(document.body.innerHTML);
    expect(body).toContain('Upload a copy of the tenancy or licence agreement.');
    expect(body).toContain('Before you upload your file');
    expect(body).toContain(
      "Give your file a name that explains what it is. For example, 'tenancy agreement - 15 Garden Drive'"
    );
    expect(body).toContain('Upload files');
    expect(buttons(document)).toContain('Save and continue');
    expect(backLink(document)).toBe(claimPath('tenancy-agreement'));
  });

  it('is not shown when the agreement cannot be uploaded', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED);
    const saved = await app.post(claimPath('tenancy-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
    });
    expect(saved.location).not.toContain('upload-tenancy-agreement');
  });

  it('asks for a file before continuing', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_UPLOAD);
    const refused = await app.post(claimPath('upload-tenancy-agreement'), {});
    expect(refused.status).toBe(400);
    expect(text(refused.text)).toContain('Upload the tenancy or licence agreement');
  });

  it('saves an uploaded file to the claim at once and lists it under Files added', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_UPLOAD);
    const uploaded = await app.upload(`${claimPath('upload-tenancy-agreement')}/upload`, {
      name: 'tenancy.pdf',
      type: 'application/pdf',
      content: Buffer.from('content'),
    });
    expect(uploaded.status).toBe(200);
    expect(storedClaim().tenancy_TenancyLicenceDocuments).toEqual([
      expect.objectContaining({ value: expect.objectContaining({ document_filename: 'statement.pdf' }) }),
    ]);
    const listed = await page(claimPath('upload-tenancy-agreement'));
    expect(text(listed.body.innerHTML)).toContain('Files added');
    expect(text(listed.body.innerHTML)).toContain('statement.pdf');
  });

  it('goes on to whether rent is owed on an assured tenancy, and to the grounds on the others', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WITH_UPLOAD,
      tenancy_TenancyLicenceDocuments: [AGREEMENT],
    });
    expect((await app.post(claimPath('upload-tenancy-agreement'), {})).location).toBe(
      `${claimPath('rent-arrears-claim')}?nav=1`
    );
  });
});

describe('the grounds for possession on an assured tenancy', () => {
  const OWED_RENT = withGrounds({ ...ASSURED }, { hasRentArrearsGrounds: 'YES' });
  const NOT_OWED_RENT = withGrounds({ ...ASSURED }, { hasRentArrearsGrounds: 'NO' });
  const labelsIn = (document: Document, group: string) =>
    [...document.querySelectorAll(`input[name="${group}"] + label`)].map(label => label.textContent?.trim());

  it('asks whether rent is owed, and goes to the rent arrears grounds on Yes and the grounds on No', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED);
    const document = await page(claimPath('rent-arrears-claim'));
    expect(document.title).toMatch(/^Are you claiming possession because you’re owed rent\? – /);
    expect(heading(document)).toBe('Are you claiming possession because you’re owed rent?');
    expect(document.querySelector('.govuk-hint')?.textContent?.trim()).toBe('This is known as ‘rent arrears’.');
    expect(radios(document, 'hasRentArrearsGrounds')).toEqual(['Yes', 'No']);
    expect(checkedValue(document, 'hasRentArrearsGrounds')).toBeUndefined();
    expect(backLink(document)).toBe(claimPath('tenancy-agreement'));
    expect((await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'yes' })).location).toBe(
      `${claimPath('rent-arrears-grounds')}?nav=1`
    );
    expect((await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'no' })).location).toBe(
      `${claimPath('other-grounds')}?nav=1`
    );
    const refused = await app.post(claimPath('rent-arrears-claim'), {});
    expect(text(refused.text)).toContain('Select whether you’re claiming possession because you’re owed rent');
  });

  it('goes back from the grounds to the upload page when the agreement can be uploaded', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...NOT_OWED_RENT,
      tenancy_HasCopyOfTenancyLicence: 'YES',
      tenancy_TenancyLicenceDocuments: [AGREEMENT],
    });
    expect(backLink(await page(claimPath('rent-arrears-claim')))).toBe(claimPath('upload-tenancy-agreement'));
  });

  it('lists the three rent arrears grounds, and goes on to whether there are other grounds', async () => {
    app = await bootMakeAClaim();
    givenClaim(OWED_RENT);
    const document = await page(claimPath('rent-arrears-grounds'));
    expect(document.title).toMatch(/^What are your rent arrears grounds for possession\? – /);
    expect(heading(document)).toBe('What are your rent arrears grounds for possession?');
    expect(document.querySelector('.govuk-hint')?.textContent?.trim()).toBe(
      'Select the grounds you want to use for this claim. These may be the same grounds you included in the notice you served. Select all that apply'
    );
    expect(labelsIn(document, 'rentArrearsGrounds')).toEqual([
      'The defendant had rent arrears of more than 13 weeks or 3 months at the date of service of notice and on the date of the hearing (depending on whether the tenancy is weekly, fortnightly or monthly) (Ground 8)',
      'The defendant has some unpaid rent (Ground 10)',
      'The defendant is persistently late paying rent (Ground 11)',
    ]);
    expect(backLink(document)).toBe(claimPath('rent-arrears-claim'));
    expect(text((await app.post(claimPath('rent-arrears-grounds'), {})).text)).toContain(
      'Select at least one rent arrears ground'
    );
    const saved = await app.post(claimPath('rent-arrears-grounds'), { rentArrearsGrounds: ['GROUND_8', 'GROUND_11'] });
    expect(saved.location).toBe(`${claimPath('other-grounds-claim')}?nav=1`);
    expect(groundsOf(storedClaim()).rentArrearsGrounds).toEqual(['GROUND_8', 'GROUND_11']);
    const again = await page(claimPath('rent-arrears-grounds'));
    expect(
      [...again.querySelectorAll('input[name="rentArrearsGrounds"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['GROUND_8', 'GROUND_11']);
  });

  it('asks whether there are other grounds, and goes to the grounds on Yes and to check your answers on No', async () => {
    app = await bootMakeAClaim();
    givenClaim(withGrounds({ ...OWED_RENT }, { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'] }));
    const document = await page(claimPath('other-grounds-claim'));
    expect(document.title).toMatch(/^Do you have any other grounds for possession\? – /);
    expect(heading(document)).toBe('Do you have any other grounds for possession?');
    expect(radios(document, 'hasOtherGrounds')).toEqual(['Yes', 'No']);
    expect(document.querySelector('.govuk-hint')).toBeNull();
    expect(backLink(document)).toBe(claimPath('rent-arrears-grounds'));
    expect(text((await app.post(claimPath('other-grounds-claim'), {})).text)).toContain(
      'Select whether you have any other grounds for possession'
    );
    expect((await app.post(claimPath('other-grounds-claim'), { hasOtherGrounds: 'yes' })).location).toBe(
      `${claimPath('other-grounds')}?nav=1`
    );
    expect((await app.post(claimPath('other-grounds-claim'), { hasOtherGrounds: 'no' })).location).toBe(
      `${claimPath('tenancy-cya')}?nav=1`
    );
  });

  it('asks neither rent arrears page when rent is not owed, and the grounds page only for other grounds', async () => {
    app = await bootMakeAClaim();
    const saved = async (claim: Record<string, unknown>) => {
      givenClaim(claim);
      return text((await app.get(claimPath('task-list'))).text);
    };
    await saved(NOT_OWED_RENT);
    expect((await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'no' })).location).toContain(
      'other-grounds'
    );
    givenClaim(
      withGrounds(
        { ...ASSURED },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
      )
    );
    expect(
      (await app.post(claimPath('rent-arrears-grounds'), { rentArrearsGrounds: ['GROUND_8'] })).location
    ).toContain('other-grounds-claim');
  });

  it('lists the mandatory and discretionary grounds, each ending with Others, with guidance', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    const document = await page(claimPath('other-grounds'));
    expect(document.title).toMatch(/^What are your grounds for possession\? – /);
    expect(heading(document)).toBe('What are your grounds for possession?');
    const body = text(document.body.innerHTML);
    expect(body).toContain(
      'Select the grounds you want to use for this claim. These may be the same grounds you included in the notice you served.'
    );
    expect(body).toContain(
      'If you want to rely on additional grounds for possession since serving the notice, you can select them here.'
    );
    const guidance = [...document.querySelectorAll('main a')].find(a =>
      a.textContent?.includes('guidance about possession grounds')
    );
    expect(guidance?.getAttribute('href')).toBe(
      'https://www.gov.uk/government/publications/grounds-for-possession-guidance-for-landlords-and-letting-agents'
    );
    expect(guidance?.getAttribute('target')).toBe('_blank');
    expect([...document.querySelectorAll('legend')].map(legend => legend.textContent?.trim())).toEqual(
      expect.arrayContaining(['Mandatory grounds', 'Discretionary grounds'])
    );
    const mandatory = labelsIn(document, 'mandatoryGrounds');
    expect(mandatory).toHaveLength(27);
    expect(mandatory.slice(0, 3)).toEqual([
      'Occupation by landlord or family (Ground 1)',
      'Sale of dwelling house (Ground 1A)',
      'Sale of dwelling house that is part of Rent to Buy (Ground 1B)',
    ]);
    expect(mandatory.slice(-2)).toEqual(['Rent arrears (Ground 8)', 'Others']);
    expect(labelsIn(document, 'discretionaryGrounds')).toEqual([
      'Suitable alternative accommodation (Ground 9)',
      'Any rent arrears (Ground 10)',
      'Persistent arrears (Ground 11)',
      'Breach of tenancy (Ground 12)',
      'Deterioration of property (Ground 13)',
      'Antisocial behaviour (Ground 14)',
      'Domestic abuse (Ground 14A)',
      'Rioting (Ground 14ZA)',
      'Deterioration of furniture (Ground 15)',
      'False statement (Ground 17)',
      'Supported accommodation (Ground 18)',
      'Others',
    ]);
    expect(document.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(0);
    expect(document.querySelectorAll('textarea[name$="otherGroundsDetails"]')).toHaveLength(2);
    expect(backLink(document)).toBe(claimPath('rent-arrears-claim'));
  });

  it('goes back from the grounds to whether there are other grounds when rent is owed', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' }
      )
    );
    expect(backLink(await page(claimPath('other-grounds')))).toBe(claimPath('other-grounds-claim'));
  });

  it('needs one ground in either group, and details for Others', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    const none = await app.post(claimPath('other-grounds'), {});
    expect(none.status).toBe(400);
    expect(text(none.text)).toContain('Select at least one ground for possession');
    const noDetails = await app.post(claimPath('other-grounds'), { discretionaryGrounds: ['OTHER'] });
    expect(text(noDetails.text)).toContain('Give details of your other grounds for possession');
    const tooLong = await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'x'.repeat(501),
    });
    expect(text(tooLong.text)).toContain('Must be 500 characters or less');
    const emoji = await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Subletting 😀',
    });
    expect(text(emoji.text)).toContain(
      'The details of your other grounds must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
    );
    expect(ccd.draftSaves).toEqual([]);
  });

  it.each([
    [{ mandatoryGrounds: ['GROUND_6'] }, 'ground-reason'],
    [{ discretionaryGrounds: ['GROUND_12'] }, 'ground-reason'],
    [{ discretionaryGrounds: ['GROUND_14ZA'] }, 'ground-reason'],
    [{ mandatoryGrounds: ['OTHER'], 'mandatoryGrounds.otherGroundsDetails': 'Subletting' }, 'tenancy-cya'],
  ])('goes on from %j to %s', async (body, next) => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    const saved = await app.post(claimPath('other-grounds'), body);
    expect(saved.location).toBe(`${claimPath(next)}?nav=1`);
  });

  it('keeps the rent arrears grounds apart when rent is owed, so only other grounds are asked a reason', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' }
      )
    );
    const saved = await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['GROUND_8'],
      discretionaryGrounds: ['GROUND_10'],
    });
    expect(saved.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
    expect(groundsOf(storedClaim())).toMatchObject({
      rentArrearsGrounds: ['GROUND_8', 'GROUND_10'],
      hasOtherGrounds: 'NO',
    });
    expect(groundsOf(storedClaim()).otherGrounds ?? []).toEqual([]);
  });

  it('keeps Yes to other grounds when the grounds page is saved for later with only rent arrears grounds', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' }
      )
    );
    await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_8'], action: 'saveForLater' });
    expect(groundsOf(storedClaim())).toMatchObject({
      hasRentArrearsGrounds: 'YES',
      rentArrearsGrounds: ['GROUND_8'],
      hasOtherGrounds: 'YES',
    });
  });

  it('keeps the other grounds newly ticked when the grounds page is saved for later after No to other grounds', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
      )
    );
    await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['GROUND_8'],
      discretionaryGrounds: ['GROUND_14'],
      action: 'saveForLater',
    });
    expect(groundsOf(storedClaim())).toMatchObject({ hasOtherGrounds: 'YES', otherGrounds: ['GROUND_14'] });
  });

  it('shows the saved grounds and details again, with Others only in the group it was ticked in', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED },
        {
          hasRentArrearsGrounds: 'NO',
          otherGrounds: ['GROUND_6', 'GROUND_12', 'OTHER'],
          otherGroundsDetails: 'Subletting',
        }
      )
    );
    const document = await page(claimPath('other-grounds'));
    expect(
      [...document.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['GROUND_6', 'OTHER', 'GROUND_12']);
    expect(
      document.querySelector<HTMLTextAreaElement>('textarea[name="mandatoryGrounds.otherGroundsDetails"]')?.value
    ).toBe('Subletting');

    await app.post(claimPath('other-grounds'), {
      discretionaryGrounds: ['OTHER'],
      'discretionaryGrounds.otherGroundsDetails': 'Nuisance',
    });
    const moved = await page(claimPath('other-grounds'));
    expect(moved.querySelector<HTMLInputElement>('input[name="mandatoryGrounds"][value="OTHER"]')?.checked).toBe(false);
    expect(moved.querySelector<HTMLInputElement>('input[name="discretionaryGrounds"][value="OTHER"]')?.checked).toBe(
      true
    );
  });

  it('deletes what an unticked ground, Others and a No answer made unreachable', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED },
        {
          hasRentArrearsGrounds: 'NO',
          otherGrounds: ['GROUND_6', 'GROUND_12', 'OTHER'],
          otherGroundsDetails: 'Subletting',
          groundReasons: [
            { id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } },
            { id: 'b', value: { ground: 'GROUND_12', reason: 'Pets' } },
          ],
        }
      )
    );
    await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_6'] });
    expect(groundsOf(storedClaim()).groundReasons).toEqual([
      { id: 'GROUND_6', value: { ground: 'GROUND_6', reason: 'Works' } },
    ]);
    expect(groundsOf(storedClaim()).otherGrounds).toEqual(['GROUND_6']);
    expect(groundsOf(storedClaim()).otherGroundsDetails).toBeUndefined();

    givenClaim(
      withGrounds(
        { ...ASSURED },
        {
          hasRentArrearsGrounds: 'YES',
          rentArrearsGrounds: ['GROUND_8'],
          hasOtherGrounds: 'YES',
          otherGrounds: ['GROUND_6', 'OTHER'],
          otherGroundsDetails: 'Subletting',
          groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Works' } }],
        }
      )
    );
    await app.post(claimPath('other-grounds-claim'), { hasOtherGrounds: 'no' });
    expect(groundsOf(storedClaim())).toEqual({
      hasRentArrearsGrounds: 'YES',
      rentArrearsGrounds: ['GROUND_8'],
      hasOtherGrounds: 'NO',
    });
  });

  it('deletes the rent arrears grounds, the other grounds question and the rent arrears answers on No', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED, rentDetails_CurrentRent: '100000' },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
      )
    );
    const owed = async () => text((await app.get(claimPath('task-list'))).text).includes('Proof of rent arrears');
    expect(await owed()).toBe(true);
    await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'no' });
    expect(groundsOf(storedClaim())).toEqual({ hasRentArrearsGrounds: 'NO' });
    expect(storedClaim().rentDetails_CurrentRent).toBeUndefined();
    expect(await owed()).toBe(false);
  });

  const owedShown = async () => text((await app.get(claimPath('task-list'))).text).includes('Proof of rent arrears');

  it('claims rent arrears, with the rent arrears section, when Ground 8 is chosen on the grounds page after No', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    expect(await owedShown()).toBe(false);
    const saved = await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_8'] });
    expect(saved.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
    expect(groundsOf(storedClaim())).toEqual({
      hasRentArrearsGrounds: 'YES',
      rentArrearsGrounds: ['GROUND_8'],
      hasOtherGrounds: 'NO',
    });
    expect(storedClaim()).toMatchObject({
      claimDueToRentArrears: 'Yes',
      rentArrears_RentArrearsGrounds: ['SERIOUS_RENT_ARREARS_GROUND8'],
    });
    expect(storedClaim().plGrounds_NoArrearsMandatoryGrounds).toBeUndefined();
    expect(await owedShown()).toBe(true);
  });

  it('asks a reason for the other grounds chosen with Ground 10 and not for Ground 10, and shows both again', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    const saved = await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['GROUND_6'],
      discretionaryGrounds: ['GROUND_10'],
    });
    expect(saved.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(groundsOf(storedClaim())).toMatchObject({
      hasRentArrearsGrounds: 'YES',
      rentArrearsGrounds: ['GROUND_10'],
      hasOtherGrounds: 'YES',
      otherGrounds: ['GROUND_6'],
    });
    const document = await page(claimPath('other-grounds'));
    expect(
      [...document.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['GROUND_6', 'GROUND_10']);
    expect(backLink(document)).toBe(claimPath('other-grounds-claim'));
    const grounds = await page(claimPath('rent-arrears-grounds'));
    expect(
      [...grounds.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['GROUND_10']);
    expect(backLink(grounds)).toBe(claimPath('rent-arrears-claim'));
  });

  it('does not claim rent arrears when only grounds that are not rent arrears are chosen after No', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_6'], discretionaryGrounds: ['GROUND_12'] });
    expect(groundsOf(storedClaim())).toEqual({ hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6', 'GROUND_12'] });
    expect(await owedShown()).toBe(false);
  });

  it('answers other grounds again from what is left when the other grounds are unticked after rent arrears were claimed', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_8', 'GROUND_6'] });
    expect(groundsOf(storedClaim())).toMatchObject({ hasOtherGrounds: 'YES', otherGrounds: ['GROUND_6'] });

    const saved = await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_8'] });
    expect(saved.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
    expect(groundsOf(storedClaim())).toEqual({
      hasRentArrearsGrounds: 'YES',
      rentArrearsGrounds: ['GROUND_8'],
      hasOtherGrounds: 'NO',
    });
  });

  it('treats a repeated save of Ground 8 after No as a repeat, not a refusal', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED_RENT);
    const version = String(storedClaim().draftVersion);
    const body = { mandatoryGrounds: ['GROUND_8'], draftVersion: version };
    const first = await app.post(claimPath('other-grounds'), body);
    const second = await app.post(claimPath('other-grounds'), body);
    expect(first.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
    expect(second.location).toBe(first.location);
    expect(groundsOf(storedClaim()).rentArrearsGrounds).toEqual(['GROUND_8']);
  });

  it('goes back to not claiming rent arrears when the rent arrears grounds are unticked', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...NOT_OWED_RENT, rentDetails_CurrentRent: '100000' });
    await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_8', 'GROUND_6'] });
    expect(groundsOf(storedClaim()).hasRentArrearsGrounds).toBe('YES');
    expect(storedClaim().rentDetails_CurrentRent).toBe('100000');
    expect(await owedShown()).toBe(true);

    await app.post(claimPath('other-grounds'), { mandatoryGrounds: ['GROUND_6'] });
    expect(groundsOf(storedClaim())).toEqual({ hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6'] });
    expect(storedClaim().claimDueToRentArrears).toBe('No');
    expect(storedClaim().rentDetails_CurrentRent).toBeUndefined();
    expect(await owedShown()).toBe(false);
  });
});

describe('the details of Others on the grounds page', () => {
  const NOT_OWED = withGrounds({ ...ASSURED }, { hasRentArrearsGrounds: 'NO' });
  const BOTH = {
    mandatoryGrounds: ['OTHER'],
    'mandatoryGrounds.otherGroundsDetails': 'a'.repeat(300),
    discretionaryGrounds: ['OTHER'],
    'discretionaryGrounds.otherGroundsDetails': 'b'.repeat(300),
  };
  const boxes = async () => {
    const document = await page(claimPath('other-grounds'));
    return ['mandatory', 'discretionary'].map(group =>
      document.querySelector<HTMLTextAreaElement>(`textarea[name="${group}Grounds.otherGroundsDetails"]`)?.value.trim()
    );
  };

  it('refuses details that together are over 500 characters, on a box that was filled', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED);
    const refused = await app.post(claimPath('other-grounds'), BOTH);
    expect(refused.status).toBe(400);
    expect(text(refused.text)).toContain('Must be 500 characters or less');
    expect(ccd.draftSaves).toEqual([]);
  });

  it('accepts one box filled when Others is ticked in both groups, and shows the details once', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED);
    const saved = await app.post(claimPath('other-grounds'), {
      ...BOTH,
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      'discretionaryGrounds.otherGroundsDetails': '',
    });
    expect(saved.status).toBe(303);
    expect(groundsOf(storedClaim()).otherGroundsDetails).toBe('Subletting');
    expect(await boxes()).toEqual(['Subletting', '']);
  });

  it('does not repeat or grow the details when the page is saved again', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED);
    await app.post(claimPath('other-grounds'), {
      ...BOTH,
      'mandatoryGrounds.otherGroundsDetails': 'Subletting',
      'discretionaryGrounds.otherGroundsDetails': 'Nuisance',
    });
    expect(groundsOf(storedClaim()).otherGroundsDetails).toBe('Subletting\nNuisance');
    const [first, second] = await boxes();
    expect(first).toBe('Subletting\nNuisance');
    expect(second).toBe('');
    await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': first ?? '',
      discretionaryGrounds: ['OTHER'],
      'discretionaryGrounds.otherGroundsDetails': second ?? '',
    });
    expect(groundsOf(storedClaim()).otherGroundsDetails).toBe('Subletting\nNuisance');
  });

  it('still needs details when Others is ticked and neither box is filled', async () => {
    app = await bootMakeAClaim();
    givenClaim(NOT_OWED);
    const refused = await app.post(claimPath('other-grounds'), {
      ...BOTH,
      'mandatoryGrounds.otherGroundsDetails': '',
      'discretionaryGrounds.otherGroundsDetails': '',
    });
    expect(text(refused.text)).toContain('Give details of your other grounds for possession');
  });
});

describe('changing an answer from the tenancy check your answers page', () => {
  const COMPLETE = withGrounds(
    { ...STARTED, welshCompliance: ASSURED.welshCompliance, confirmedSections: ['tenancy-cya'] },
    { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
  );

  it('asks the grounds page when other grounds change from No to Yes', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE);
    const changed = await app.post(`${claimPath('other-grounds-claim')}?returnTo=tenancy-cya`, {
      hasOtherGrounds: 'yes',
    });
    expect(changed.location).toBe(`${claimPath('other-grounds')}?returnTo=tenancy-cya`);
  });

  it('asks the agreement reason page again when No was saved for later without its reason', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE,
      tenancy_ReasonsForNoTenancyLicenceDocuments: undefined,
    });
    const changed = await app.post(`${claimPath('tenancy-start-date')}?returnTo=tenancy-cya`, {
      'tenancyStartDate-day': '1',
      'tenancyStartDate-month': '2',
      'tenancyStartDate-year': '2020',
    });
    expect(changed.location).toBe(`${claimPath('tenancy-agreement')}?returnTo=tenancy-cya`);
  });
});

describe('changes that leave answers behind', () => {
  it('answers No to owed rent, and drops the rent arrears answers, when every rent arrears ground is unticked', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...ASSURED, rentDetails_CurrentRent: '100000' },
        { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' }
      )
    );
    await app.post(claimPath('other-grounds'), { discretionaryGrounds: ['GROUND_12'] });
    expect(groundsOf(storedClaim())).toMatchObject({ hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_12'] });
    expect(groundsOf(storedClaim()).rentArrearsGrounds).toBeUndefined();
    expect(groundsOf(storedClaim()).hasOtherGrounds).toBeUndefined();
    expect(storedClaim().rentDetails_CurrentRent).toBeUndefined();
  });

  it('drops the rent arrears answers when an excluded tenancy changes to an assured one', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        {
          ...STARTED,
          tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY',
          rentDetails_CurrentRent: '100000',
        },
        { hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'] }
      )
    );
    await app.post(claimPath('tenancy-type'), { tenancyType: 'ASSURED' });
    expect(storedClaim().rentDetails_CurrentRent).toBeUndefined();
    expect(groundsOf(storedClaim()) ?? {}).toEqual({});
  });

  it.each([
    ['REGULATED_TENANCY', 'regulated-grounds'],
    ['EXCLUDED_TENANCY', 'excluded-grounds'],
    ['OTHER', 'other-tenancy-grounds'],
    ['ASSURED_TENANCY', 'other-grounds'],
  ])('sends a reason page with no ground to answer on a %s tenancy to %s', async (tenancyType, grounds) => {
    app = await bootMakeAClaim();
    givenClaim(withGrounds({ ...STARTED, tenancy_PrivateLandlordTypeOfTenancyLicence: tenancyType }, {}));
    expect((await app.get(claimPath('ground-reason'))).location).toBe(claimPath(grounds));
  });
});

describe('the grounds rows of the check your answers page', () => {
  it('list the grounds in the order their page lists them, whatever order they were saved in', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...STARTED, tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
        {
          hasRentArrearsGrounds: 'YES',
          rentArrearsGrounds: ['GROUND_11', 'GROUND_8'],
          hasOtherGrounds: 'YES',
          otherGrounds: ['OTHER', 'GROUND_12', 'GROUND_6'],
          otherGroundsDetails: 'Subletting',
        }
      )
    );
    const rows = await rowsOf(claimPath('tenancy-cya'));
    const value = (key: string) => rows.find(row => row.key === key)?.value;
    expect(value('What are your grounds for possession?')).toBe(
      'Redevelopment (Ground 6) | Breach of tenancy (Ground 12) | Others | Subletting'
    );
    expect(
      value('What are your rent arrears grounds for possession?')
        ?.split(' | ')
        .map(g => g.slice(-10))
    ).toEqual(['(Ground 8)', 'Ground 11)']);
    givenClaim(
      withGrounds(
        { ...STARTED, tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
        { hasExcludedGrounds: 'YES', excludedGrounds: ['OTHER', 'ANTI_SOCIAL', 'RENT_ARREARS'] }
      )
    );
    expect(
      (await rowsOf(claimPath('tenancy-cya'))).find(row => row.key === 'What are your grounds for possession?')?.value
    ).toBe('Rent arrears | Antisocial behaviour | Other');
  });
});

describe('the reason for each ground', () => {
  const GROUNDS = withGrounds(
    { ...ASSURED },
    {
      hasRentArrearsGrounds: 'NO',
      otherGrounds: ['GROUND_12', 'GROUND_6', 'OTHER'],
      otherGroundsDetails: 'Subletting',
    }
  );

  it('asks one page for each ground but Others, in the grounds page order, each at its own address', async () => {
    app = await bootMakeAClaim();
    givenClaim(GROUNDS);
    const first = await page(claimPath('ground-reason'));
    expect(first.title).toMatch(/^Why are you making a claim on this ground\? – /);
    expect(heading(first)).toBe('Why are you making a claim for possession under ground 6 (redevelopment)?');
    expect(first.querySelector('.govuk-hint')?.textContent?.trim()).toBe(
      'You should include any information that you think is relevant to your possession claim. You can upload any files that support your reasons later on.'
    );
    expect(first.querySelector('[data-module="govuk-character-count"]')?.getAttribute('data-maxlength')).toBe('500');
    expect(buttons(first)).toEqual(['Save and continue', 'Save for later']);
    expect(backLink(first)).toBe(claimPath('other-grounds'));

    const second = await page(`${claimPath('ground-reason')}?ground=GROUND_12`);
    expect(heading(second)).toBe('Why are you making a claim for possession under ground 12 (breach of tenancy)?');
    expect(backHref(second)).toBe(`${claimPath('ground-reason')}?ground=GROUND_6`);
  });

  it('shows ground 7B as "ground 7B (no right to rent)"', async () => {
    app = await bootMakeAClaim();
    givenClaim(withGrounds({ ...ASSURED }, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_7B'] }));
    expect(heading(await page(claimPath('ground-reason')))).toBe(
      'Why are you making a claim for possession under ground 7B (no right to rent)?'
    );
  });

  it('sends a ground that is not one to answer to the first ground’s page, or to the grounds when there is none', async () => {
    app = await bootMakeAClaim();
    givenClaim(GROUNDS);
    expect((await app.get(`${claimPath('ground-reason')}?ground=GROUND_1`)).location).toBe(
      `${claimPath('ground-reason')}?ground=GROUND_6`
    );
    expect((await app.get(`${claimPath('ground-reason')}?ground=OTHER`)).location).toBe(
      `${claimPath('ground-reason')}?ground=GROUND_6`
    );
    givenClaim(
      withGrounds(
        { ...ASSURED },
        { hasRentArrearsGrounds: 'NO', otherGrounds: ['OTHER'], otherGroundsDetails: 'Subletting' }
      )
    );
    expect((await app.get(claimPath('ground-reason'))).location).toBe(claimPath('other-grounds'));
  });

  it('needs a reason of no more than 500 characters without emoji', async () => {
    app = await bootMakeAClaim();
    givenClaim(GROUNDS);
    const url = `${claimPath('ground-reason')}?ground=GROUND_6`;
    expect(text((await app.post(url, {})).text)).toContain('Explain why you are making a claim on this ground');
    expect(text((await app.post(url, { groundReason: 'x'.repeat(501) })).text)).toContain(
      'Must be 500 characters or less'
    );
    expect(text((await app.post(url, { groundReason: 'Works 😀' })).text)).toContain(
      'Your reason for this ground must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
    );
    expect(ccd.draftSaves).toEqual([]);
  });

  it('moves through the grounds, then to check your answers, which goes back to the last ground', async () => {
    app = await bootMakeAClaim();
    givenClaim(GROUNDS);
    const six = await app.post(`${claimPath('ground-reason')}?ground=GROUND_6`, {
      groundReason: 'Planning permission',
    });
    expect(six.location).toBe(`${claimPath('ground-reason')}?ground=GROUND_12`);
    const twelve = await app.post(`${claimPath('ground-reason')}?ground=GROUND_12`, { groundReason: 'Pets' });
    expect(twelve.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
    expect(groundsOf(storedClaim()).groundReasons).toEqual([
      expect.objectContaining({ value: { ground: 'GROUND_6', reason: 'Planning permission' } }),
      expect.objectContaining({ value: { ground: 'GROUND_12', reason: 'Pets' } }),
    ]);
    expect(backHref(await page(claimPath('tenancy-cya')))).toBe(`${claimPath('ground-reason')}?ground=GROUND_12`);
    const reloaded = await page(`${claimPath('ground-reason')}?ground=GROUND_6`);
    expect(reloaded.querySelector<HTMLTextAreaElement>('textarea[name="groundReason"]')?.value).toBe(
      'Planning permission'
    );
  });
});

describe('the tenancy and grounds check your answers page', () => {
  const COMPLETE = withGrounds(
    {
      ...STARTED,
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
      tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
      tenancy_TenancyLicenceDate: '2022-09-27',
      tenancy_HasCopyOfTenancyLicence: 'YES',
      tenancy_TenancyLicenceDocuments: [AGREEMENT, { value: { document_filename: 'schedule.pdf' } }],
    },
    { otherTenancyGrounds: ['BREACH_OF_THE_TENANCY'] }
  );
  const ASSURED_COMPLETE = withGrounds(
    {
      ...STARTED,
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
      tenancy_TenancyLicenceDate: '2022-09-27',
      tenancy_HasCopyOfTenancyLicence: 'NO',
      tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost in a flood',
    },
    {
      hasRentArrearsGrounds: 'YES',
      rentArrearsGrounds: ['GROUND_8'],
      hasOtherGrounds: 'YES',
      otherGrounds: ['GROUND_6', 'OTHER'],
      otherGroundsDetails: 'Subletting',
      groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Planning permission' } }],
    }
  );

  it('shows one card with the answers and their Change links, and Save and continue', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED_COMPLETE);
    const document = await page(claimPath('tenancy-cya'));
    expect(document.title).toMatch(/^Check your answers – /);
    expect(heading(document)).toBe('Check your answers');
    expect(document.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe(
      'About the tenancy and your grounds for possession'
    );
    expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
    expect(await rowsOf(claimPath('tenancy-cya'))).toEqual([
      {
        key: 'What type of tenancy or licence is in place, or was in place?',
        value: 'Assured or assured periodic tenancy',
        href: `${claimPath('tenancy-type')}?returnTo=tenancy-cya`,
      },
      {
        key: 'When did the tenancy or licence begin?',
        value: '27 September 2022',
        href: `${claimPath('tenancy-start-date')}?returnTo=tenancy-cya`,
      },
      {
        key: 'Can you upload a copy of the tenancy or licence agreement?',
        value: 'No | Lost in a flood',
        href: `${claimPath('tenancy-agreement')}?returnTo=tenancy-cya`,
      },
      {
        key: 'Are you claiming possession because you’re owed rent?',
        value: 'Yes',
        href: `${claimPath('rent-arrears-claim')}?returnTo=tenancy-cya`,
      },
      {
        key: 'What are your rent arrears grounds for possession?',
        value:
          'The defendant had rent arrears of more than 13 weeks or 3 months at the date of service of notice and on the date of the hearing (depending on whether the tenancy is weekly, fortnightly or monthly) (Ground 8)',
        href: `${claimPath('rent-arrears-grounds')}?returnTo=tenancy-cya`,
      },
      {
        key: 'Do you have any other grounds for possession?',
        value: 'Yes',
        href: `${claimPath('other-grounds-claim')}?returnTo=tenancy-cya`,
      },
      {
        key: 'What are your grounds for possession?',
        value: 'Redevelopment (Ground 6) | Others | Subletting',
        href: `${claimPath('other-grounds')}?returnTo=tenancy-cya`,
      },
      {
        key: 'Why are you making a claim for possession under Redevelopment (Ground 6)?',
        value: 'Planning permission',
        href: `${claimPath('ground-reason')}?ground=GROUND_6&returnTo=tenancy-cya`,
      },
    ]);
  });

  it('lists the uploaded files under the agreement question, one per line, and leaves out questions not asked', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE);
    const rows = await rowsOf(claimPath('tenancy-cya'));
    expect(rows.map(row => row.key)).toEqual([
      'What type of tenancy or licence is in place, or was in place?',
      'When did the tenancy or licence begin?',
      'Can you upload a copy of the tenancy or licence agreement?',
      'What are your grounds for possession?',
      'Why are you making a claim for possession under Breach of the tenancy?',
    ]);
    expect(rows[0].value).toBe('Other | Company let');
    expect(rows[2].value).toBe('Yes | tenancy.pdf | schedule.pdf');
    expect(rows[3].value).toBe('Breach of the tenancy');
  });

  it('shows Not answered for a question not answered', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...STARTED, tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' });
    const rows = await rowsOf(claimPath('tenancy-cya'));
    expect(rows.find(row => row.key === 'When did the tenancy or licence begin?')?.value).toBe('Not answered');
  });

  it('is shown in Welsh', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED_COMPLETE);
    expect(text((await app.get(`${claimPath('tenancy-cya')}?lang=cy`)).text)).toContain('cyCheck your answers');
  });

  it('goes back to the task list on Save and continue, which shows the section Done once every question is answered', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED_COMPLETE);
    expect(await tenancyStatus()).toBe('In progress');
    const continued = await app.post(claimPath('tenancy-cya'), {});
    expect(continued.location).toBe(claimPath('task-list'));
    expect(storedClaim().confirmedSections).toEqual(['tenancy-cya']);
    expect(await tenancyStatus()).toBe('Done');
  });

  it('does not confirm the section on Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASSURED_COMPLETE);
    await app.post(claimPath('tenancy-cya'), { action: 'saveForLater' });
    expect(storedClaim().confirmedSections ?? []).toEqual([]);
  });

  it('withdraws the confirmation when an answer is changed, and returns to the summary after the change', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ASSURED_COMPLETE, confirmedSections: ['tenancy-cya'] });
    const changed = await app.post(`${claimPath('tenancy-start-date')}?returnTo=tenancy-cya`, {
      'tenancyStartDate-day': '1',
      'tenancyStartDate-month': '2',
      'tenancyStartDate-year': '2020',
    });
    expect(changed.location).toBe(claimPath('tenancy-cya'));
    expect(storedClaim().confirmedSections ?? []).toEqual([]);
  });

  it('asks the reason for a ground added from the summary, not one already given', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...STARTED, welshCompliance: ASSURED_COMPLETE.welshCompliance },
        {
          hasRentArrearsGrounds: 'NO',
          otherGrounds: ['GROUND_6'],
          groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Planning permission' } }],
        }
      )
    );
    const added = await app.post(`${claimPath('other-grounds')}?returnTo=tenancy-cya`, {
      mandatoryGrounds: ['GROUND_6'],
      discretionaryGrounds: ['GROUND_12'],
    });
    expect(added.location).toBe(`${claimPath('ground-reason')}?ground=GROUND_12&returnTo=tenancy-cya`);
    const answered = await app.post(`${claimPath('ground-reason')}?ground=GROUND_12&returnTo=tenancy-cya`, {
      groundReason: 'Pets',
    });
    expect(answered.location).toBe(claimPath('tenancy-cya'));
  });

  it('opens the section from a stale confirmation as In progress when a question is unanswered', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...STARTED, confirmedSections: ['tenancy-cya'] });
    expect(await tenancyStatus()).toBe('Available');
  });
});
