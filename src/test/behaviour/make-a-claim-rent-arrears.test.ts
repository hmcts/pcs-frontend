/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';
import { withGrounds } from './makeAClaimHarness';

const ALL_SECTION_CYAS = ['claimant-cya', 'defendant-cya', 'tenancy-cya', 'notice-cya', 'arrears-cya', 'situation-cya'];

/** Every question answered but the proof of rent arrears, and every section summary continued from. */
const ANSWERED_CLAIM = withGrounds(
  {
    confirmedSections: ALL_SECTION_CYAS,
    eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
    claimant: {
      clientClaimantType: 'INDIVIDUAL',
      firstName: 'Billy',
      lastName: 'Wright',
      address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
      emailAddress: 'pl-0001@example.test',
      contactByPhone: 'YES',
      phoneNumber: '07700900982',
      contactByText: 'NO',
    },
    hasAdditionalClaimants: 'NO',
    defendants: [
      {
        value: {
          nameKnown: 'YES',
          firstName: 'Brian',
          lastName: 'Springford',
          addressKnown: 'YES',
          addressSameAsPossession: 'YES',
        },
      },
    ],
    additionalDefendants: 'NO',
    defendantsConfirmed: 'YES',
    tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
    tenancy_TenancyLicenceDate: '2018-01-15',
    tenancy_HasCopyOfTenancyLicence: 'NO',
    noticeServed: 'Yes',
    notice_NoticeType: 'NOTICE_SEEKING_POSSESSION',
    notice_ServiceMethods: ['PERSONALLY_HANDED'],
    notice_PersonName: 'Brad Dolan',
    notice_HandedOverDate: '2026-06-09',
    notice_PrivateLandlordAbleToUploadDocument: 'NO',
    rentDetails_CurrentRent: '100000',
    rentDetails_Frequency: 'MONTHLY',
    rentArrears_ArrearsAtNoticeDate: '300000',
    rentArrears_Total: '300000',
    rentArrears_TotalDate: '2026-11-06',
    arrearsJudgmentWanted: 'NO',
    rentArrears_RecoveryAttemptDetails: 'Sent two letters',
    defendantCircumstancesInfo: '',
    claimantCircumstances: { claimantCircumstancesDetails: '' },
    otherDocuments: [],
    applicationWithClaim: 'NO',
    languageUsed: 'ENGLISH',
    additionalReasonsForPossession: { hasReasons: 'NO' },
  },
  { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
);

const STATEMENT_DOCUMENTS = [{ value: { document: { document_filename: 'statement.pdf' } } }];

const COMPLETE_CLAIM = {
  ...ANSWERED_CLAIM,
  rentArrears_ProofType: 'UPLOAD_STATEMENT',
  rentArrears_StatementDocuments: STATEMENT_DOCUMENTS,
};

const WITHOUT_RENT = {
  ...ANSWERED_CLAIM,
  rentDetails_CurrentRent: undefined,
  rentDetails_Frequency: undefined,
  rentArrears_ArrearsAtNoticeDate: undefined,
  rentArrears_Total: undefined,
  rentArrears_TotalDate: undefined,
  arrearsJudgmentWanted: undefined,
  rentArrears_RecoveryAttemptDetails: undefined,
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

let app: TestApp;
afterEach(() => app?.close());

/** What the remove payment page posts back: the fields it carries naming the payment it showed. */
async function removalFor(path: string): Promise<Record<string, string>> {
  const document = new JSDOM((await app.get(path)).text).window.document;
  return Object.fromEntries(
    [...document.querySelectorAll<HTMLInputElement>('form input[type="hidden"]')]
      .filter(input => input.name !== '_csrf')
      .map(input => [input.name, input.value])
  );
}

/** A rent statement runs to today, so the tests of one fix it. Only the clock is faked. */
function fixToday(isoDate = '2026-08-31'): void {
  jest.useFakeTimers({
    now: new Date(`${isoDate}T12:00:00Z`),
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
}

afterEach(() => {
  jest.useRealTimers();
});

describe('proof of rent arrears', () => {
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const fieldNames = (document: Document) =>
    [...document.querySelectorAll('input:not([type="hidden"]), textarea')].map(field => field.getAttribute('name'));

  it('asks the rent questions in order, with Other asking how they pay rent and no free text', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITHOUT_RENT);
    expect((await app.post(claimPath('rent-arrears'), {})).location).toBe(`${claimPath('rent-amount')}?nav=1`);
    const rent = text((await app.get(claimPath('rent-amount'))).text);
    expect(rent).toContain('How much is the current rent?');
    expect(rent).toContain('This is the amount that was agreed to be paid to you by the defendant');
    expect((await app.post(claimPath('rent-amount'), { rentAmount: '1000' })).location).toBe(
      `${claimPath('rent-frequency')}?nav=1`
    );

    const frequency = await page(claimPath('rent-frequency'));
    expect(frequency.querySelector('h1, legend')?.textContent?.trim()).toBe('How often should rent be paid?');
    expect([...frequency.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Weekly',
      'Monthly',
      'Other',
    ]);
    expect(fieldNames(frequency)).toEqual(['rentFrequency', 'rentFrequency', 'rentFrequency']);
    expect((await app.post(claimPath('rent-frequency'), { rentFrequency: 'FORTNIGHTLY' })).status).toBe(400);
    expect(text((await app.post(claimPath('rent-frequency'), {})).text)).toContain(
      'Select how often the rent should be paid'
    );

    expect((await app.post(claimPath('rent-frequency'), { rentFrequency: 'OTHER' })).location).toBe(
      `${claimPath('rent-payment-pattern')}?nav=1`
    );
    const pattern = text((await app.get(claimPath('rent-payment-pattern'))).text);
    expect(pattern).toContain('How do they pay their rent?');
    expect(pattern).toContain('They pay rent at fixed intervals');
    expect(pattern).toContain('For example, every three weeks or every three months');
    expect(pattern).toContain('We have an informal arrangement where they pay at different intervals');
    expect(text((await app.post(claimPath('rent-payment-pattern'), {})).text)).toContain(
      'Select how they pay their rent'
    );
    expect((await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'INFORMAL' })).location).toBe(
      `${claimPath('current-arrears')}?nav=1`
    );
    expect(storedClaim()).toMatchObject({
      rentDetails_Frequency: 'OTHER',
      rentStatement: { rentPaymentPattern: 'INFORMAL' },
    });

    const today = text((await app.get(claimPath('current-arrears'))).text);
    expect(today).toContain('How much are the rent arrears on today’s date?');
    expect(today).toContain('Enter the total amount owed to you by the defendants');
    expect((await app.post(claimPath('current-arrears'), { currentArrears: '3600' })).location).toBe(
      `${claimPath('money-judgment')}?nav=1`
    );
    expect((await app.post(claimPath('money-judgment'), { moneyJudgmentWanted: 'yes' })).location).toBe(
      `${claimPath('recovery-steps')}?nav=1`
    );
    expect((await app.post(claimPath('recovery-steps'), { recoverySteps: 'Sent two letters' })).location).toBe(
      `${claimPath('rent-summary')}?nav=1`
    );
  });

  it('clears how they pay rent, and the way chosen to prove the arrears, when the frequency changes back', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentDetails_Frequency: 'OTHER',
      rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentPaymentPattern: 'INFORMAL' },
    });
    await app.post(claimPath('rent-frequency'), { rentFrequency: 'WEEKLY' });
    expect(storedClaim().rentStatement.rentPaymentPattern).toBeUndefined();
    expect(storedClaim().rentArrears_ProofType).toBeUndefined();
  });

  it.each([
    ['MONTHLY', {}, ['£1,000.00', 'Monthly']],
    ['WEEKLY', {}, ['£1,000.00', 'Weekly']],
    [
      'OTHER',
      { rentStatement: { rentPaymentPattern: 'FIXED_INTERVALS' } },
      ['Other', 'They pay rent at fixed intervals'],
    ],
    [
      'OTHER',
      { rentStatement: { rentPaymentPattern: 'INFORMAL' } },
      ['Other', 'We have an informal arrangement where they pay at different intervals'],
    ],
  ] as const)('checks the rent answers on the Rent arrears summary for %s %j', async (rentFrequency, extra, values) => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentDetails_Frequency: rentFrequency, ...extra });
    const summary = await page(claimPath('rent-summary'));
    expect(summary.querySelector('h1')?.textContent?.trim()).toBe('Check your answers');
    expect(summary.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Rent arrears summary');
    const keys = [...summary.querySelectorAll('.govuk-summary-list__key')].map(key => key.textContent?.trim());
    expect(keys).toEqual([
      'How much is the current rent?',
      'How often should rent be paid?',
      ...('rentStatement' in extra ? ['How do they pay their rent?'] : []),
      'How much are the rent arrears on today’s date?',
      'Do you want the court to make a money judgment for the outstanding rent arrears?',
      'What steps have you already taken to recover any arrears?',
    ]);
    expect(text(summary.body.innerHTML)).toContain(
      'What steps have you already taken to recover any arrears? Sent two letters'
    );
    expect(text(summary.body.innerHTML)).toContain(values[0]);
    expect(text(summary.body.innerHTML)).toContain(values[1]);
    const links = [...summary.querySelectorAll('.govuk-summary-list__actions a')].map(link =>
      link.getAttribute('href')
    );
    expect(links).toHaveLength(keys.length);
    expect(links.every(link => link?.endsWith('returnTo=rent-summary'))).toBe(true);
  });

  it('returns to the Rent arrears summary after changing an answer on it', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await app.post(`${claimPath('rent-amount')}?returnTo=rent-summary`, { rentAmount: '1200' })).location).toBe(
      claimPath('rent-summary')
    );
    expect(
      (await app.post(`${claimPath('rent-frequency')}?returnTo=rent-summary`, { rentFrequency: 'OTHER' })).location
    ).toBe(`${claimPath('rent-payment-pattern')}?returnTo=rent-summary`);
  });

  it('offers Upload a rent statement or Create a rent statement, and Upload asks for the statement', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await app.post(claimPath('rent-summary'), {})).location).toBe(`${claimPath('arrears-proof')}?nav=1`);
    const document = await page(claimPath('arrears-proof'));
    const proof = text(document.body.innerHTML);
    expect(document.querySelector('h1')?.textContent?.trim()).toBe('Upload or create a rent statement');
    expect(proof).toContain('You must provide 2 rent statements to prove how rent arrears have built up over time:');
    expect(proof).toContain(
      'upload the first rent statement today showing the arrears from when the issues started to where you stand today'
    );
    expect(proof).toContain(
      'you’ll need to provide the second statement 2 days before the hearing to show how the arrears have changed'
    );
    expect(proof).toContain(
      'You’ll need to provide both statements in the same way. For example, if you upload the first statement today, the second statement will also have to be uploaded.'
    );
    expect(proof).toContain('Guidelines for uploading a rent statement');
    expect(proof).toContain(
      'It must cover the period from the first date the defendant failed to pay their rent in full and on time, up to today.'
    );
    expect(proof).toContain(
      'If the arrears started more than 2 years ago, you only need to provide a rent statement covering the last 2 years.'
    );
    expect(proof).toContain('How do you want to provide proof of rent arrears?');
    expect(proof).toContain('Upload a rent statement that follows the guidelines above');
    expect(proof).toContain('Create a rent statement');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' })).location).toBe(
      `${claimPath('upload-rent-statement')}?nav=1`
    );
    expect(storedClaim().rentArrears_ProofType).toBe('UPLOAD_STATEMENT');
    const upload = text((await app.get(claimPath('upload-rent-statement'))).text);
    expect(upload).toContain('You must upload a document that follows the guidelines given on the previous page.');
    expect(upload).not.toContain('Guidelines for uploading a rent statement');
  });

  it.each(['INFORMAL'])(
    'skips the upload or create page for an informal arrangement (%s), and shows the guidelines on the upload page',
    async rentPaymentPattern => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED_CLAIM,
        rentDetails_Frequency: 'OTHER',
        rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentPaymentPattern },
      });
      expect((await app.post(claimPath('rent-summary'), {})).location).toBe(
        `${claimPath('upload-rent-statement')}?nav=1`
      );
      const document = await page(claimPath('upload-rent-statement'));
      expect(document.querySelector('.govuk-back-link')?.getAttribute('href')).toContain(claimPath('rent-summary'));
      const upload = text(document.body.innerHTML);
      expect(upload).toContain(
        'Upload a document to provide proof of how rent arrears have built up over time. This document must follow the guidelines below.'
      );
      expect(upload).toContain('Guidelines for uploading a rent statement');
      expect(upload).toContain('Your rent statement must show:');
      expect(upload).toContain('A bank statement will not be accepted.');
      expect(upload).toContain('Before you upload your files');
      expect(storedClaim().rentArrears_ProofType).toBeUndefined();
    }
  );

  it('offers rent paid at fixed intervals the upload or create page, and asks how often rent is due to create', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentDetails_CurrentRent: '300000',
      rentDetails_Frequency: 'OTHER',
      rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentPaymentPattern: 'FIXED_INTERVALS' },
    });
    fixToday('2026-08-31');
    expect((await app.post(claimPath('rent-summary'), {})).location).toBe(`${claimPath('arrears-proof')}?nav=1`);
    const proof = text((await app.get(claimPath('arrears-proof'))).text);
    expect(proof).toContain('Create a rent statement');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).toBe(
      `${claimPath('rent-interval')}?nav=1`
    );

    const interval = await page(claimPath('rent-interval'));
    expect(interval.querySelector('h1')?.textContent?.trim()).toBe('How often should the defendant pay rent?');
    expect(text(interval.body.innerHTML)).toContain('Rent is due every');
    expect(fieldNames(interval)).toContain('rentIntervalCount');
    expect(
      [...interval.querySelectorAll('select[name="rentIntervalUnit"] option')].map(option => option.textContent?.trim())
    ).toEqual(['Choose interval', 'Days', 'Weeks', 'Months', 'Years']);

    const empty = text((await app.post(claimPath('rent-interval'), {})).text);
    expect(empty).toContain('Enter how often rent is due');
    expect(empty).toContain('Select whether rent is due every number of days, weeks, months or years');
    for (const rentIntervalCount of ['0', '1.5', 'abc', '1000']) {
      expect(
        text((await app.post(claimPath('rent-interval'), { rentIntervalCount, rentIntervalUnit: 'MONTHS' })).text)
      ).toContain('Enter how often rent is due as a whole number from 1 to 999');
    }
    expect(
      (await app.post(claimPath('rent-interval'), { rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' })).location
    ).toBe(`${claimPath('statement-period')}?nav=1`);
    expect(storedClaim().rentStatement).toMatchObject({ rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' });

    await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '3',
      'statementStart-year': '2026',
    });
    expect(
      storedClaim().rentStatement.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue)
    ).toEqual(['2026-03-01', '2026-06-01']);
    const statement = text((await page(claimPath('rent-statement'))).body.innerHTML);
    expect(statement).toContain('Period 2 Add payment');
    expect(statement).toContain('The defendant owes £6,000.00 in rent arrears for 1 March 2026 to 31 August 2026.');

    const cya = text((await app.get(claimPath('arrears-cya'))).text);
    expect(cya).toContain('How often should the defendant pay rent? Rent is due every 3 months');
    expect(cya).toContain('What date should your rent statement start? 1 March 2026');
  });

  it('offers only Upload for rent paid at some other frequency', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentDetails_Frequency: 'OTHER' });
    const proof = text((await app.get(claimPath('arrears-proof'))).text);
    expect(proof).toContain('Upload a rent statement that follows the guidelines');
    expect(proof).not.toContain('Create a rent statement');
  });

  it('asks for the arrears today as an amount of money', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WITHOUT_RENT, rentDetails_CurrentRent: '100000', rentDetails_Frequency: 'MONTHLY' });

    const today = await page(claimPath('current-arrears'));
    expect(today.title).toMatch(/^How much are the rent arrears on today’s date\? – /);
    expect(text(today.body.innerHTML)).toContain('£');
    const todayEmpty = await app.post(claimPath('current-arrears'), {});
    expect(text(todayEmpty.text)).toContain('Enter the rent arrears today');
    expect(new JSDOM(todayEmpty.text).window.document.title).toMatch(/^Error: /);
    expect(text((await app.post(claimPath('current-arrears'), { currentArrears: '1.234' })).text)).toContain(
      'Enter the arrears as an amount of money, like 3000 or 3000.50'
    );
    expect(storedClaim().rentArrears_Total).toBeUndefined();
  });

  it('asks for the arrears at the time notice was served as an amount of money', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WITHOUT_RENT, rentDetails_CurrentRent: '100000', rentDetails_Frequency: 'MONTHLY' });

    const notice = await page(claimPath('arrears-at-notice'));
    expect(notice.title).toMatch(/^What were the rent arrears at the time notice was served\? – /);
    expect(notice.querySelector('h1')?.textContent?.trim()).toBe(
      'What were the rent arrears at the time notice was served?'
    );
    expect(text(notice.body.innerHTML)).toContain('£');
    expect(notice.querySelector('.govuk-hint')).toBeNull();
    expect(text((await app.post(claimPath('arrears-at-notice'), {})).text)).toContain(
      'Enter the rent arrears at the time notice was served'
    );
    expect(text((await app.post(claimPath('arrears-at-notice'), { arrearsAtNoticeDate: '12abc' })).text)).toContain(
      'Enter the arrears as an amount of money, like 3000 or 3000.50'
    );
    expect(storedClaim().rentArrears_ArrearsAtNoticeDate).toBeUndefined();
    expect((await app.post(claimPath('arrears-at-notice'), { arrearsAtNoticeDate: '3600' })).location).toBe(
      `${claimPath('notice-available')}?nav=1`
    );
    expect(storedClaim().rentArrears_ArrearsAtNoticeDate).toBe('360000');
  });

  it('shows the arrears at the time notice was served on the notice summary, not the rent arrears summary', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const label = 'What were the rent arrears at the time notice was served?';
    const keysOf = async (step: string) =>
      [...(await page(claimPath(step))).querySelectorAll('.govuk-summary-list__key')].map(key =>
        key.textContent?.trim()
      );

    const notice = await keysOf('notice-cya');
    expect(notice).toContain(label);
    expect(notice.indexOf(label)).toBeLessThan(notice.indexOf('Can you upload a copy of the notice you served?'));
    expect(await keysOf('rent-summary')).not.toContain(label);

    givenClaim({
      ...ANSWERED_CLAIM,
      noticeServed: 'No',
      noticeNotServedReason: 'Not needed',
      rentArrears_ArrearsAtNoticeDate: undefined,
    });
    expect(await keysOf('notice-cya')).not.toContain(label);
  });

  it('drops the arrears at the time notice was served when notice was not served or no rent arrears ground is claimed', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    await app.post(claimPath('notice-served'), { noticeServed: 'no', 'noticeServed.noNoticeReason': 'Not needed' });
    expect(storedClaim().noticeServed).toBe('No');
    expect(storedClaim().rentArrears_ArrearsAtNoticeDate).toBeUndefined();

    givenClaim(withGrounds({ ...ANSWERED_CLAIM }, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1A'] }));
    await app.post(claimPath('notice-served'), { noticeServed: 'yes' });
    expect(storedClaim().rentArrears_ArrearsAtNoticeDate).toBeUndefined();
  });

  describe('the notice task on the task list', () => {
    const taskList = async () => text((await app.get(claimPath('task-list'))).text);
    const notice = { notice_UnableToUploadReason: 'Lost' };

    it('is not Done until the arrears at the time notice was served are answered and the summary continued from', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED_CLAIM,
        ...notice,
        rentArrears_ArrearsAtNoticeDate: undefined,
      });
      expect(await taskList()).toContain('About the notice you served In progress');

      await app.post(claimPath('arrears-at-notice'), { arrearsAtNoticeDate: '3600' });
      expect(await taskList()).toContain('About the notice you served In progress');

      await app.post(claimPath('notice-cya'), {});
      expect(await taskList()).toContain('About the notice you served Done');
    });

    it('is Done after No, the warning and the summary, as the warning has nothing to answer', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED_CLAIM,
        noticeServed: undefined,
        noticeNotServedReason: undefined,
        walesNoticeServed: undefined,
        walesTypeOfNoticeServed: undefined,
        walesNoticeStatement: undefined,
        notice_NoticeType: undefined,
        notice_OtherNoticeTypeDetails: undefined,
        notice_ServiceMethods: undefined,
        notice_PostedDate: undefined,
        notice_DeliveredDate: undefined,
        notice_PersonName: undefined,
        notice_HandedOverDate: undefined,
        notice_EmailAddress: undefined,
        notice_EmailSentDate: undefined,
        notice_OtherElectronicExplanation: undefined,
        notice_OtherElectronicDate: undefined,
        notice_OtherExplanation: undefined,
        notice_OtherDate: undefined,
        notice_PrivateLandlordAbleToUploadDocument: undefined,
        notice_UnableToUploadReason: undefined,
        notice_Documents: undefined,
        confirmedSections: [],
      });
      await app.post(claimPath('notice-served'), { noticeServed: 'no', 'noticeServed.noNoticeReason': 'Not needed' });
      await app.post(claimPath('notice-warning'), {});
      await app.post(claimPath('notice-cya'), {});
      expect(await taskList()).toContain('About the notice you served Done');
    });

    it('is not Done while a way notice was served has no date', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ANSWERED_CLAIM, ...notice, notice_HandedOverDate: undefined });
      expect(await taskList()).toContain('About the notice you served In progress');
    });
  });

  it('asks how to prove the arrears before going on, and refuses Create for an informal arrangement', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect(text((await app.post(claimPath('arrears-proof'), {})).text)).toContain(
      'Select how you want to provide proof of rent arrears'
    );
    expect(storedClaim().rentArrears_ProofType).toBeUndefined();

    givenClaim({
      ...ANSWERED_CLAIM,
      rentDetails_Frequency: 'OTHER',
      rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentPaymentPattern: 'INFORMAL' },
    });
    expect(text((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).text)).toContain(
      'Select how you want to provide proof of rent arrears'
    );
    expect(storedClaim().rentArrears_ProofType).toBeUndefined();
  });

  it('asks for a rent statement on Save and continue when none is uploaded', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears_ProofType: 'UPLOAD_STATEMENT' });
    expect(text((await app.post(claimPath('upload-rent-statement'), {})).text)).toContain('Upload a rent statement');

    givenClaim(COMPLETE_CLAIM);
    expect((await app.post(claimPath('upload-rent-statement'), {})).location).toBe(`${claimPath('arrears-cya')}?nav=1`);
  });

  it.each([
    ['current-arrears', { rentDetails_Frequency: 'WEEKLY' }, 'rent-frequency'],
    ['current-arrears', { rentDetails_Frequency: 'MONTHLY' }, 'rent-frequency'],
    [
      'current-arrears',
      { rentDetails_Frequency: 'OTHER', rentStatement: { rentPaymentPattern: 'FIXED_INTERVALS' } },
      'rent-payment-pattern',
    ],
    ['arrears-at-notice', {}, 'notice-method'],
    ['rent-summary', {}, 'recovery-steps'],
    ['arrears-proof', {}, 'rent-summary'],
    ['upload-rent-statement', { rentArrears_ProofType: 'UPLOAD_STATEMENT' }, 'arrears-proof'],
    [
      'arrears-cya',
      { rentArrears_ProofType: 'UPLOAD_STATEMENT', rentArrears_StatementDocuments: STATEMENT_DOCUMENTS },
      'upload-rent-statement',
    ],
  ] as const)('goes back from %s (%j) to %s', async (step, extra, back) => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, ...extra });
    const href = (await page(claimPath(step))).querySelector('.govuk-back-link')?.getAttribute('href') ?? '';
    expect(href.split('?')[0]).toBe(claimPath(back));
  });

  it('asks whether the claimant wants a money judgment, and requires an answer', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, arrearsJudgmentWanted: undefined });
    const judgment = await page(claimPath('money-judgment'));
    expect(judgment.title).toMatch(/^Do you want a money judgment for the outstanding rent arrears\? – /);
    expect(judgment.querySelector('h1, legend')?.textContent?.trim()).toBe(
      'Do you want the court to make a money judgment for the outstanding rent arrears?'
    );
    expect(text(judgment.body.innerHTML)).toContain(
      'A money judgment is a court order for the defendants to pay you back the money you’re owed. It can be enforced in the same way as any county court judgment.'
    );
    expect([...judgment.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Yes',
      'No',
    ]);
    expect(judgment.querySelectorAll('input[name="moneyJudgmentWanted"]:checked')).toHaveLength(0);
    expect(text((await app.post(claimPath('money-judgment'), {})).text)).toContain(
      'Select whether you want a money judgment'
    );

    await app.post(claimPath('money-judgment'), { moneyJudgmentWanted: 'yes' });
    expect(
      (await page(claimPath('money-judgment'))).querySelector('input[name="moneyJudgmentWanted"]:checked')
    ).toHaveProperty('value', 'yes');
  });

  it('asks for the steps taken to recover the arrears, up to 500 characters', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears_RecoveryAttemptDetails: undefined });
    const steps = await page(claimPath('recovery-steps'));
    expect(steps.title).toMatch(/^What steps have you already taken to recover any arrears\? – /);
    expect(steps.querySelector('h1')?.textContent?.trim()).toBe(
      'What steps have you already taken to recover any arrears?'
    );
    expect(text(steps.body.innerHTML)).toContain(
      'Enter details of any action you’ve taken to get payment or come to an agreement to clear the arrears. If there have been previous court proceedings, include the case numbers.'
    );
    expect(steps.querySelector('[data-maxlength]')?.getAttribute('data-maxlength')).toBe('500');

    const empty = new JSDOM((await app.post(claimPath('recovery-steps'), { recoverySteps: '' })).text).window.document;
    expect(empty.title).toMatch(/^Error: What steps have you already taken to recover any arrears\? – /);
    expect(empty.querySelector('.govuk-error-summary')?.textContent).toContain(
      'Enter the steps you’ve taken to recover the arrears'
    );
    expect(storedClaim().rentArrears_RecoveryAttemptDetails).toBeUndefined();
    expect(text((await app.post(claimPath('recovery-steps'), { recoverySteps: 'a'.repeat(501) })).text)).toContain(
      'Must be 500 characters or less'
    );
    expect(text((await app.post(claimPath('recovery-steps'), { recoverySteps: 'Sent letters 😀' })).text)).toContain(
      'The steps you’ve taken to recover the arrears must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
    );

    await app.post(claimPath('recovery-steps'), { recoverySteps: 'Sent two letters and offered a payment plan' });
    expect((await page(claimPath('recovery-steps'))).querySelector('textarea')?.textContent?.trim()).toBe(
      'Sent two letters and offered a payment plan'
    );
  });

  it('shows Not answered on the Rent arrears summary for a question not yet answered', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, arrearsJudgmentWanted: undefined });
    expect(text((await app.get(claimPath('rent-summary'))).text)).toContain(
      'Do you want the court to make a money judgment for the outstanding rent arrears? Not answered'
    );
  });

  it('returns to the task list from the Proof of rent arrears check page, with the task done', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(claimPath('task-list'));
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
  });

  it('creates a statement from the due day and start date, then takes payments period by period', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    fixToday();
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).toBe(
      `${claimPath('rent-due-day')}?nav=1`
    );
    const dueDay = text((await app.get(claimPath('rent-due-day'))).text);
    expect(dueDay).toContain('Which date of the month is rent due?');
    expect(dueDay).toContain('For example, if rent is due on the 28th of each month, enter ‘28’');
    expect((await app.post(claimPath('rent-due-day'), { rentDueDay: '1' })).location).toBe(
      `${claimPath('statement-period')}?nav=1`
    );
    const periodDocument = await page(claimPath('statement-period'));
    const periodPage = text(periodDocument.body.innerHTML);
    expect(periodPage).toContain('What date should your rent statement start?');
    expect(periodPage).toContain(
      'The start date should be the first date the defendant failed to pay their rent in full and on time.'
    );
    expect(periodPage).toContain('If the arrears started more than 2 years ago, enter today’s date 2 years ago.');
    expect(periodPage).toContain('For example, 27 9 2022');
    expect(fieldNames(periodDocument)).toEqual(['statementStart-day', 'statementStart-month', 'statementStart-year']);
    expect(
      (
        await app.post(claimPath('statement-period'), {
          'statementStart-day': '1',
          'statementStart-month': '6',
          'statementStart-year': '2026',
        })
      ).location
    ).toBe(`${claimPath('rent-statement')}?nav=1`);
    expect(
      storedClaim().rentStatement.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue)
    ).toEqual(['2026-06-01', '2026-07-01', '2026-08-01']);

    const empty = await page(claimPath('rent-statement'));
    const body = text(empty.body.innerHTML);
    expect(body).toContain('A rent statement has been created based on the information you have provided.');
    expect(body).toContain(
      'If a payment has been made for a period, you can add the details of this by selecting ‘Add a payment’ in the relevant row.'
    );
    expect(body).toContain(
      'If the statement is correct and no payments have been made for any of the periods, you can select ‘Save and continue’.'
    );
    expect(empty.querySelector('table')).toBeNull();
    expect([...empty.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())).toEqual([
      'Period 1',
      'Period 2',
      'Period 3',
    ]);
    expect(
      [...empty.querySelectorAll('.govuk-summary-card__actions a')].map(link => link.getAttribute('href'))
    ).toEqual([
      `${claimPath('rent-statement-payment')}?period=2026-06-01`,
      `${claimPath('rent-statement-payment')}?period=2026-07-01`,
      `${claimPath('rent-statement-payment')}?period=2026-08-01`,
    ]);
    expect(
      [...empty.querySelectorAll('.govuk-summary-list__actions a')].map(link => link.getAttribute('href'))
    ).toEqual([
      `${claimPath('rent-statement-due')}?period=2026-06-01`,
      `${claimPath('rent-statement-due')}?period=2026-07-01`,
      `${claimPath('rent-statement-due')}?period=2026-08-01`,
    ]);
    expect(text(empty.querySelector('.govuk-inset-text')?.innerHTML ?? '')).toContain(
      'What has been calculated The defendant owes £3,000.00 in rent arrears for 1 June 2026 to 31 August 2026.'
    );

    const addPath = `${claimPath('rent-statement-payment')}?period=2026-06-01`;
    const addDocument = await page(addPath);
    const add = text(addDocument.body.innerHTML);
    expect(add).toContain('Add a payment in this period (1 June 2026 to 30 June 2026)');
    expect(fieldNames(addDocument)).toEqual([
      'amountPaid',
      'datePaid-day',
      'datePaid-month',
      'datePaid-year',
      'addAnotherPayment',
      'addAnotherPayment',
    ]);
    expect(add).toContain('Do you want to add another payment in this period?');
    const another = await app.post(addPath, {
      'datePaid-day': '5',
      'datePaid-month': '6',
      'datePaid-year': '2026',
      amountPaid: '50',
      addAnotherPayment: 'yes',
    });
    expect(another.location).toBe(addPath);
    const fresh = new JSDOM((await app.get(addPath)).text).window.document;
    expect(fresh.querySelector<HTMLInputElement>('input[name="amountPaid"]')?.value ?? '').toBe('');
    const done = await app.post(addPath, {
      'datePaid-day': '15',
      'datePaid-month': '6',
      'datePaid-year': '2026',
      amountPaid: '200',
      addAnotherPayment: 'no',
    });
    expect(done.location).toBe(claimPath('rent-statement'));

    const statement = await page(claimPath('rent-statement'));
    const cards = [...statement.querySelectorAll('.govuk-summary-card')];
    const june = text(cards[0].innerHTML);
    expect(june).toContain('Due this period £1,000.001 June 2026');
    expect(june).toContain('Payment 1 £50.005 June 2026');
    expect(june).toContain('Payment 2 £200.0015 June 2026');
    expect(june).toContain('Arrears this period £750.00');
    expect(text(cards[2].innerHTML)).toContain('Arrears this period £1,000.00');
    expect(
      [...cards[0].querySelectorAll('.govuk-summary-list__row')].map(row =>
        [...row.querySelectorAll('.govuk-summary-list__actions a')].map(link => link.textContent?.trim().split(' ')[0])
      )
    ).toEqual([['Change'], ['Remove', 'Change'], ['Remove', 'Change'], []]);
    expect(text(statement.querySelector('.govuk-inset-text')?.innerHTML ?? '')).toContain(
      'The defendant owes £2,750.00'
    );
    expect(statement.querySelector('form .govuk-button')?.textContent?.trim()).toBe('Save and continue');

    const change = await page(
      cards[0].querySelectorAll('.govuk-summary-list__actions a')[2].getAttribute('href') ?? ''
    );
    expect(change.querySelector('h1')?.textContent).toContain(
      'Change a payment received in this period (1 June 2026 to 30 June 2026)'
    );
    expect(fieldNames(change)).toEqual(['amountPaid', 'datePaid-day', 'datePaid-month', 'datePaid-year']);
    expect(text(change.body.innerHTML)).not.toContain('Do you want to remove this payment');
    expect(text(change.body.innerHTML)).not.toContain('Do you want to add another payment in this period?');
  });

  it('asks which day of the week weekly rent is due, and lays the periods out on it', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentDetails_CurrentRent: '15000',
      rentDetails_Frequency: 'WEEKLY',
    });
    fixToday('2026-06-30');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).toBe(
      `${claimPath('rent-due-weekday')}?nav=1`
    );
    const weekday = await page(claimPath('rent-due-weekday'));
    expect(weekday.querySelector('h1, legend')?.textContent?.trim()).toBe('Which day of the week is rent due?');
    expect([...weekday.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
    expect(text((await app.post(claimPath('rent-due-weekday'), {})).text)).toContain(
      'Select the day of the week rent is due'
    );
    expect((await app.post(claimPath('rent-due-weekday'), { rentDueWeekday: 'MONDAY' })).location).toBe(
      `${claimPath('statement-period')}?nav=1`
    );
    expect(storedClaim().rentStatement.rentDueWeekday).toBe('MONDAY');
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '3',
      'statementStart-month': '6',
      'statementStart-year': '2026',
    });
    expect(
      storedClaim().rentStatement.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue)
    ).toEqual(['2026-06-08', '2026-06-15', '2026-06-22', '2026-06-29']);
    const statement = text((await page(claimPath('rent-statement'))).body.innerHTML);
    expect(statement).toContain('Period 4 Add payment');
    expect(statement).toContain('The defendant owes £600.00 in rent arrears for 3 June 2026 to 30 June 2026.');
  });

  describe('changing how often rent is paid, from a summary page (HDPI-10524)', () => {
    const MONTHLY_STATEMENT = {
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    };
    const dueDates = (): string[] =>
      storedClaim().rentStatement.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue);
    const dayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

    it.each(['rent-summary', 'arrears-cya'] as const)(
      'asks the day of the week after Weekly, then lays the statement out on it, from %s',
      async returnTo => {
        app = await bootMakeAClaim();
        givenClaim(MONTHLY_STATEMENT);
        fixToday();
        const back = `returnTo=${returnTo}`;
        expect((await app.post(`${claimPath('rent-frequency')}?${back}`, { rentFrequency: 'WEEKLY' })).location).toBe(
          `${claimPath('rent-due-weekday')}?${back}`
        );
        expect(
          (await app.post(`${claimPath('rent-due-weekday')}?${back}`, { rentDueWeekday: 'THURSDAY' })).location
        ).toBe(claimPath(returnTo));
        expect(storedClaim().rentStatement.rentDueWeekday).toBe('THURSDAY');
        expect(dueDates().length).toBeGreaterThan(4);
        expect(dueDates().every((date: string) => dayOf(date) === 4)).toBe(true);
        expect(text((await app.get(claimPath('arrears-cya'))).text)).toContain(
          'Which day of the week is rent due? Thursday'
        );
        expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(
          claimPath('task-list')
        );
        expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
      }
    );

    it.each(['rent-summary', 'arrears-cya'] as const)(
      'asks the date of the month after Monthly, then lays the statement out on it, from %s',
      async returnTo => {
        app = await bootMakeAClaim();
        givenClaim({
          ...MONTHLY_STATEMENT,
          rentDetails_Frequency: 'WEEKLY',
          rentStatement: {
            ...MONTHLY_STATEMENT.rentStatement,
            rentDueDay: undefined,
            rentDueWeekday: 'MONDAY',
            rentHistoryTable: [
              { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
              { value: { periodStart: '2026-06-08', dateDue: '2026-06-08', amountDue: '100000' } },
            ],
          },
        });
        fixToday();
        const back = `returnTo=${returnTo}`;
        expect((await app.post(`${claimPath('rent-frequency')}?${back}`, { rentFrequency: 'MONTHLY' })).location).toBe(
          `${claimPath('rent-due-day')}?${back}`
        );
        expect((await app.post(`${claimPath('rent-due-day')}?${back}`, { rentDueDay: '15' })).location).toBe(
          claimPath(returnTo)
        );
        expect(storedClaim().rentStatement.rentDueDay).toBe(15);
        expect(dueDates().every((date: string) => date.endsWith('-15'))).toBe(true);
        expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(
          claimPath('task-list')
        );
        expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
      }
    );

    it.each(['rent-summary', 'arrears-cya'] as const)(
      'asks how they pay, whether to create a statement, then the interval after Other, from %s',
      async returnTo => {
        app = await bootMakeAClaim();
        givenClaim(MONTHLY_STATEMENT);
        fixToday();
        const back = `returnTo=${returnTo}`;
        expect((await app.post(`${claimPath('rent-frequency')}?${back}`, { rentFrequency: 'OTHER' })).location).toBe(
          `${claimPath('rent-payment-pattern')}?${back}`
        );
        expect(
          (await app.post(`${claimPath('rent-payment-pattern')}?${back}`, { rentPaymentPattern: 'FIXED_INTERVALS' }))
            .location
        ).toBe(`${claimPath('arrears-proof')}?${back}`);
        expect((await app.post(`${claimPath('arrears-proof')}?${back}`, { proofType: 'TABLE' })).location).toBe(
          `${claimPath('rent-interval')}?${back}`
        );
        expect(
          (
            await app.post(`${claimPath('rent-interval')}?${back}`, {
              rentIntervalCount: '2',
              rentIntervalUnit: 'WEEKS',
            })
          ).location
        ).toBe(claimPath(returnTo));
        expect(storedClaim().rentStatement.rentIntervalCount).toBe(2);
        expect(dueDates().length).toBeGreaterThan(3);
        expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(
          claimPath('task-list')
        );
        expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
      }
    );

    it('asks the interval again when the payment pattern alone is changed to fixed intervals', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...MONTHLY_STATEMENT,
        rentDetails_Frequency: 'OTHER',
        rentArrears_ProofType: undefined,
        rentStatement: {
          ...MONTHLY_STATEMENT.rentStatement,
          rentPaymentPattern: 'INFORMAL',
          rentDueDay: undefined,
          rentHistoryTable: undefined,
        },
      });
      fixToday();
      expect(
        (
          await app.post(`${claimPath('rent-payment-pattern')}?returnTo=rent-summary`, {
            rentPaymentPattern: 'FIXED_INTERVALS',
          })
        ).location
      ).toBe(`${claimPath('arrears-proof')}?returnTo=rent-summary`);
    });

    it('goes straight back to the summary when the answer already asks no new question', async () => {
      app = await bootMakeAClaim();
      givenClaim(MONTHLY_STATEMENT);
      fixToday();
      expect(
        (await app.post(`${claimPath('rent-frequency')}?returnTo=rent-summary`, { rentFrequency: 'MONTHLY' })).location
      ).toBe(claimPath('rent-summary'));
    });
  });

  it('changes the amount and date of the rent due in a period', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    });
    fixToday();
    const duePath = `${claimPath('rent-statement-due')}?period=2026-07-01`;
    const document = await page(duePath);
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(
      'Change the date or amount of rent due (1 July 2026 to 31 July 2026)'
    );
    expect(document.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(claimPath('rent-statement'));
    expect(fieldNames(document)).toEqual(['amountDue', 'dateDue-day', 'dateDue-month', 'dateDue-year']);
    expect(document.querySelector<HTMLInputElement>('input[name="amountDue"]')?.value).toBe('1000.00');
    expect(document.querySelector<HTMLInputElement>('input[name="dateDue-day"]')?.value).toBe('1');
    expect(text(document.body.innerHTML)).toContain('Amount due');
    expect(text(document.body.innerHTML)).toContain('Date due');

    const date = (day: string, month: string, year: string) => ({
      'dateDue-day': day,
      'dateDue-month': month,
      'dateDue-year': year,
    });
    expect(text((await app.post(duePath, { amountDue: '0', ...date('3', '7', '2026') })).text)).toContain(
      'Enter the amount of rent due as an amount of money more than 0'
    );
    expect(text((await app.post(duePath, { amountDue: '1500', ...date('3', '8', '2026') })).text)).toContain(
      'The date rent was due must be the same as or before 31 July 2026, the last day of this period'
    );
    expect(text((await app.post(duePath, { amountDue: '1500', ...date('30', '6', '2026') })).text)).toContain(
      'The date rent was due must be the same as or after 1 July 2026, the first day of this period'
    );
    expect(text((await app.post(duePath, { amountDue: '1500', ...date('31', '2', '2026') })).text)).toContain(
      'The date the rent was due must be a real date'
    );
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountDue).toBe('100000');

    expect((await app.post(duePath, { amountDue: '1500', ...date('3', '7', '2026') })).location).toBe(
      claimPath('rent-statement')
    );
    expect(storedClaim().rentStatement.rentHistoryTable[0].value).toEqual({
      periodStart: '2026-07-01',
      dateDue: '2026-07-03',
      amountDue: '150000',
    });
    expect((await app.get(`${claimPath('rent-statement-due')}?period=1999-01-01`)).location).toBe(
      `${claimPath('rent-statement')}?problem=periodNotFound`
    );
  });

  it('returns to the Rent statement check your answers page after changing a period or a payment on it', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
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
        ],
      },
    });
    fixToday();
    const due = {
      amountDue: '1500',
      'dateDue-day': '3',
      'dateDue-month': '7',
      'dateDue-year': '2026',
    };
    expect(
      (await app.post(`${claimPath('rent-statement-due')}?period=2026-07-01&returnTo=arrears-cya`, due)).location
    ).toBe(claimPath('arrears-cya'));
    const paid = {
      amountPaid: '60',
      'datePaid-day': '7',
      'datePaid-month': '7',
      'datePaid-year': '2026',
    };
    expect((await app.post(`${claimPath('rent-statement-payment')}?row=0&returnTo=arrears-cya`, paid)).location).toBe(
      claimPath('arrears-cya')
    );
    expect(storedClaim().rentStatement.rentHistoryTable[0].value).toMatchObject({
      dateDue: '2026-07-03',
      amountPaid: '6000',
    });
  });

  it('confirms removing a payment on a page of its own, once only', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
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
        ],
      },
    });
    fixToday();
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const confirm = await page(removePath);
    expect(confirm.querySelector('h1')?.textContent?.trim()).toBe('Are you sure you want to remove this payment?');
    expect(confirm.querySelector('form .govuk-button')?.textContent?.trim()).toBe('Yes, remove it');
    const goBack = [...confirm.querySelectorAll('a.govuk-link')].find(link => link.textContent?.trim() === 'Go back');
    expect(goBack?.getAttribute('href')).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountPaid).toBe('5000');

    expect(await removalFor(removePath)).toMatchObject({
      removePeriod: '2026-07-01',
      removeDatePaid: '2026-07-06',
      removeAmountPaid: '5000',
    });
    expect((await app.post(removePath, await removalFor(removePath))).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountPaid).toBeUndefined();
    expect(storedClaim().confirmedSections ?? []).not.toContain('arrears-cya');
    expect((await app.get(removePath)).location).toBe(claimPath('rent-statement'));
  });

  it('shows the created rent statement on the Rent statement check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      arrearsJudgmentWanted: 'NO',
      rentArrears_RecoveryAttemptDetails: 'Sent two letters',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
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
          { value: { periodStart: '2026-07-01', datePaid: '2026-07-15', amountPaid: '5000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    });
    fixToday();
    const document = await page(claimPath('arrears-cya'));
    expect(document.querySelectorAll('.govuk-summary-card')).toHaveLength(1);
    expect(document.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Rent statement');
    expect([...document.querySelectorAll('.govuk-summary-list__key')].map(key => key.textContent?.trim())).toEqual([
      'Upload or create a rent statement',
      'Which date of the month is rent due?',
      'What date should your rent statement start?',
      'Due period 1',
      'Payment 1',
      'Payment 2',
      'Arrears this period',
      'Due period 2',
      'Arrears this period',
      'Total arrears on statement',
    ]);
    const body = text(document.body.innerHTML);
    expect(body).toContain('Upload or create a rent statement Create');
    expect(body).toContain('Which date of the month is rent due? 1st');
    expect(body).toContain('What date should your rent statement start? 1 July 2026');
    expect(body).toContain('Due period 1 £1,000.001 July 2026');
    expect(body).toContain('Total arrears on statement £1,900.00');
    const hrefs = [...document.querySelectorAll('.govuk-summary-list__actions a')].map(link =>
      link.getAttribute('href')
    );
    expect(hrefs).toContain(`${claimPath('rent-statement-due')}?period=2026-07-01&returnTo=arrears-cya`);
    expect(hrefs).toContain(
      `${claimPath('rent-statement-payment')}?row=1&paid=2026-07-15&amount=5000&returnTo=arrears-cya`
    );
    expect(hrefs).toContain(`${claimPath('arrears-proof')}?returnTo=arrears-cya`);
  });

  it('shows the weekly due weekday on the Rent statement check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentDetails_Frequency: 'WEEKLY',
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueWeekday: 'MONDAY',
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '15000' } }],
      },
    });
    fixToday();
    const body = text((await app.get(claimPath('arrears-cya'))).text);
    expect(body).toContain('Which day of the week is rent due? Monday');
    expect(body).not.toContain('Which date of the month is rent due?');
  });

  it('shows the uploaded files on the Proof of rent arrears check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE_CLAIM,
      rentArrears_StatementDocuments: [{ value: { document_filename: 'rent_statement.pdf' } }],
    });
    const document = await page(claimPath('arrears-cya'));
    expect(document.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Proof of rent arrears');
    const body = text(document.body.innerHTML);
    expect(body).toContain('Upload or create a rent statement Upload');
    expect(body).toContain('Upload files rent_statement.pdf');
    expect(body).not.toContain('money judgment');
    expect(body).not.toContain('What steps have you already taken to recover any arrears?');
  });

  it('asks whether to add another payment, and keeps a payment inside its period', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
        ],
      },
    });
    const addPath = `${claimPath('rent-statement-payment')}?period=2026-06-01`;
    const unanswered = text(
      (
        await app.post(addPath, {
          'datePaid-day': '5',
          'datePaid-month': '6',
          'datePaid-year': '2026',
          amountPaid: '50',
        })
      ).text
    );
    expect(unanswered).toContain('Select whether you want to add another payment in this period');
    const late = text(
      (
        await app.post(addPath, {
          'datePaid-day': '2',
          'datePaid-month': '7',
          'datePaid-year': '2026',
          amountPaid: '50',
          addAnotherPayment: 'no',
        })
      ).text
    );
    expect(late).toContain('The date the payment was made must be the same as or before 30 June 2026');
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountPaid).toBeUndefined();
  });
});

const MB = 1024 * 1024;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const WRONG_TYPE =
  'The selected file must be a DOCX/DOTX, XLSX/XLTX, PPTX/POTX/PPSX, PDF, TXT/RTF/CSV, JPG/JPEG, PNG, BMP, TIF/TIFF';
const EMPTY_OR_DAMAGED = 'The selected file is empty or damaged. Check the file and upload it again.';
const UPLOAD_FAILED = 'The selected file could not be uploaded – try again';
const TOO_LARGE = 'The selected file must be smaller than 20MB';

const small = (name: string, type: string) => ({ name, type, content: Buffer.from('content') });

async function bootWithClaim(): Promise<void> {
  app = await bootMakeAClaim();
  givenClaim({ eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' }, rentDetails_Frequency: 'OTHER' });
}

describe('uploading a rent statement', () => {
  const upload = (file: { name: string; type: string; content: Buffer }) =>
    app.upload(`${claimPath('upload-rent-statement')}/upload`, file);

  it.each([
    ['statement.xlsm', 'application/vnd.ms-excel'],
    ['statement.docm', 'application/vnd.ms-word.document.macroEnabled.12'],
    ['statement.xlsb', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12'],
    ['statement.doc', 'application/msword'],
    ['statement.xls', 'application/vnd.ms-excel'],
    ['statement.xla', 'application/vnd.ms-excel'],
    ['statement.ppt', 'application/vnd.ms-powerpoint'],
    ['statement.ppa', 'application/vnd.ms-powerpoint'],
    ['statement.exe', 'application/octet-stream'],
    ['statement.mp4', 'video/mp4'],
    ['statement.pdf', DOCX],
    ['statement.docx', 'application/pdf'],
  ])('refuses %s sent as %s', async (name, type) => {
    await bootWithClaim();
    const response = await upload(small(name, type));
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(WRONG_TYPE);
    expect(ccd.cdamUploads).toBe(0);
  });

  it('refuses a PDF over 20MB', async () => {
    await bootWithClaim();
    const response = await upload({ name: 'statement.pdf', type: 'application/pdf', content: Buffer.alloc(21 * MB) });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(TOO_LARGE);
    expect(ccd.cdamUploads).toBe(0);
  });

  it.each([
    ['statement.pdf', 'application/pdf'],
    ['statement.docx', DOCX],
    ['statement.xlsx', XLSX],
    ['statement.csv', 'text/csv'],
    ['statement.csv', 'application/vnd.ms-excel'],
    ['statement.rtf', 'text/rtf'],
    ['statement.rtf', 'application/msword'],
    ['statement.txt', 'text/plain'],
    ['statement.jpg', 'image/jpeg'],
    ['statement.png', 'image/png'],
    ['statement.tif', 'image/tiff'],
    ['statement.tiff', 'image/x-tiff'],
    ['statement.bmp', 'image/bmp'],
    ['statement.pdf', 'application/octet-stream'],
  ])('accepts %s sent as %s', async (name, type) => {
    await bootWithClaim();
    const response = await upload(small(name, type));
    expect(response.status).toBe(200);
    expect(ccd.cdamUploads).toBe(1);
  });

  it('accepts a PDF of exactly 20MB', async () => {
    await bootWithClaim();
    const response = await upload({ name: 'statement.pdf', type: 'application/pdf', content: Buffer.alloc(20 * MB) });
    expect(response.status).toBe(200);
  });

  it('tells the user an empty file is empty or damaged, without sending it on', async () => {
    await bootWithClaim();
    const response = await upload({ name: 'statement.pdf', type: 'application/pdf', content: Buffer.alloc(0) });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(EMPTY_OR_DAMAGED);
    expect(ccd.cdamUploads).toBe(0);
  });

  it('tells the user a file the document store refuses is empty or damaged', async () => {
    await bootWithClaim();
    ccd.cdamUploadFails = 'refused';
    const response = await upload(small('statement.pdf', 'application/pdf'));
    expect(response.status).toBe(422);
    expect(JSON.parse(response.text).error.message).toBe(EMPTY_OR_DAMAGED);
  });

  it('keeps the generic try-again message when CDAM fails with a 500 of its own', async () => {
    await bootWithClaim();
    ccd.cdamUploadFails = 500;
    const response = await upload(small('statement.pdf', 'application/pdf'));
    expect(response.status).toBe(502);
    expect(JSON.parse(response.text).error.message).toBe(UPLOAD_FAILED);
  });

  it('keeps the generic try-again message when CDAM fails for another reason', async () => {
    await bootWithClaim();
    ccd.cdamUploadFails = 503;
    const response = await upload(small('statement.pdf', 'application/pdf'));
    expect(response.status).toBe(502);
    expect(JSON.parse(response.text).error.message).toBe(UPLOAD_FAILED);
  });
});

describe('the rent statement', () => {
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const backLink = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
  const TABLE_CLAIM = {
    ...ANSWERED_CLAIM,
    rentArrears_ProofType: 'TABLE',
    rentStatement: {
      ...ANSWERED_CLAIM.rentStatement,
      rentDueDay: 1,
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
        { value: { periodStart: '2026-06-01', datePaid: '2026-06-15', amountPaid: '20000' } },
        { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
      ],
    },
  };
  const changePaymentPath = (row: number) => `${claimPath('rent-statement-payment')}?row=${row}`;
  const PAYMENT = { 'datePaid-day': '7', 'datePaid-month': '6', 'datePaid-year': '2026', amountPaid: '70' };

  it('stores no rent statement date on Save for later that the page would refuse', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    const rows = [
      { value: { periodStart: '2026-10-01', dateDue: '2026-10-01', amountDue: '100000' } },
      { value: { periodStart: '2026-11-01', dateDue: '2026-11-01', amountDue: '100000' } },
      { value: { periodStart: '2026-12-01', dateDue: '2026-12-01', amountDue: '100000' } },
    ];
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentDueDay: 1, rentHistoryTable: rows },
    });
    const later = { action: 'saveForLater' };
    const date = (name: string, day: string, month: string, year: string) => ({
      [`${name}-day`]: day,
      [`${name}-month`]: month,
      [`${name}-year`]: year,
    });
    const addTo = (period: string) => `${claimPath('rent-statement-payment')}?period=${period}`;

    for (const [period, paid] of [
      ['2026-12-01', date('datePaid', '1', '1', '2030')],
      ['2026-10-01', date('datePaid', '1', '1', '1899')],
      ['2026-11-01', date('datePaid', '5', '10', '2026')],
      ['2026-11-01', date('datePaid', '1', '12', '2026')],
    ] as const) {
      await app.post(addTo(period), { amountPaid: '60', ...paid, ...later });
    }
    await app.post(`${claimPath('rent-statement-due')}?period=2026-11-01`, {
      amountDue: '1500',
      ...date('dateDue', '25', '12', '2026'),
      ...later,
    });
    await app.post(`${claimPath('rent-statement-due')}?period=2026-11-01`, {
      amountDue: '0',
      ...date('dateDue', '1', '11', '2026'),
      ...later,
    });
    expect(storedClaim().rentStatement.rentHistoryTable).toEqual(rows);

    await app.post(claimPath('statement-period'), { ...date('statementStart', '1', '1', '2030'), ...later });
    const start = await page(claimPath('statement-period'));
    expect(start.querySelector<HTMLInputElement>('input[name="statementStart-year"]')?.value).not.toBe('2030');

    await app.post(addTo('2026-11-01'), { amountPaid: '60', ...date('datePaid', '15', '11', '2026'), ...later });
    expect(storedClaim().rentStatement.rentHistoryTable[1].value).toMatchObject({
      datePaid: '2026-11-15',
      amountPaid: '6000',
    });
  });

  it('keeps a created statement and its payments when monthly rent changes to rent paid at fixed intervals', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-11-01', dateDue: '2026-11-01', amountDue: '100000' } },
          {
            value: {
              periodStart: '2026-12-01',
              dateDue: '2026-12-01',
              amountDue: '100000',
              datePaid: '2026-12-02',
              amountPaid: '30000',
            },
          },
        ],
      },
    });
    const payments = () =>
      storedClaim()
        .rentStatement.rentHistoryTable?.filter((row: { value: { amountPaid?: string } }) => row.value.amountPaid)
        .map((row: { value: { datePaid: string; amountPaid: string } }) => [row.value.datePaid, row.value.amountPaid]);

    await app.post(claimPath('rent-frequency'), { rentFrequency: 'OTHER' });
    expect(payments()).toEqual([['2026-12-02', '30000']]);

    await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'FIXED_INTERVALS' });
    expect(storedClaim().rentArrears_ProofType).toBeUndefined();
    expect(payments()).toEqual([['2026-12-02', '30000']]);

    await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' });
    await app.post(claimPath('rent-interval'), { rentIntervalCount: '1', rentIntervalUnit: 'MONTHS' });
    expect(payments()).toEqual([['2026-12-02', '30000']]);
    expect(text((await app.get(claimPath('rent-statement'))).text)).toContain('Payment 1 £300.002 December 2026');
  });

  it('removes and changes the payment a link was shown for, from a statement page left open while rows moved', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    const payment = (datePaid: string, amountPaid: string) => ({
      value: { periodStart: '2026-12-01', datePaid, amountPaid },
    });
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-12-01',
              dateDue: '2026-12-01',
              amountDue: '100000',
              datePaid: '2026-12-02',
              amountPaid: '20000',
            },
          },
          payment('2026-12-03', '5000'),
          payment('2026-12-04', '6000'),
          payment('2026-12-05', '7000'),
        ],
      },
    });
    const openPage = await page(claimPath('rent-statement'));
    const linksTo = (stepName: string) =>
      [...openPage.querySelectorAll(`a[href*="${stepName}?"]`)].map(link => link.getAttribute('href') as string);
    const [, removeFifty, removeSixty] = linksTo('rent-statement-remove-payment');
    const changeSeventy = linksTo('rent-statement-payment').at(-1) as string;
    const paid = () =>
      storedClaim()
        .rentStatement.rentHistoryTable.map((row: { value: { amountPaid?: string } }) => row.value.amountPaid)
        .filter(Boolean);

    await app.post(removeFifty, await removalFor(removeFifty));
    expect(paid()).toEqual(['20000', '6000', '7000']);

    // The £60 payment's link, from the page left open, now names a row holding the £70 one.
    await app.post(removeSixty, await removalFor(removeSixty));
    expect(paid()).toEqual(['20000', '7000']);

    expect((await app.get(removeFifty)).location).toBe(claimPath('rent-statement'));
    const change = await page(changeSeventy);
    expect(change.querySelector<HTMLInputElement>('input[name="amountPaid"]')?.value).toBe('70.00');
  });

  it('removes a rent statement payment after asking, withdrawing the rent arrears summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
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
        ],
      },
    });
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountPaid).toBe('5000');
    expect(storedClaim().confirmedSections).toContain('arrears-cya');
    expect((await app.post(removePath, removal)).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountPaid).toBeUndefined();
    expect(storedClaim().confirmedSections).not.toContain('arrears-cya');
    expect(storedClaim().confirmedSections).toContain('defendant-cya');
  });

  it('refuses a proof of arrears option it does not offer', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentDetails_Frequency: 'OTHER' });
    const refused = await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' });
    expect(text(refused.text)).toContain('Select how you want to provide proof of rent arrears');
    expect(text((await app.post(claimPath('arrears-proof'), { proofType: 'LEDGER' })).text)).toContain(
      'Select how you want to provide proof of rent arrears'
    );
  });

  it('goes back to the rent statement from the add and change payment pages', async () => {
    app = await bootMakeAClaim();
    givenClaim(TABLE_CLAIM);
    expect(backLink(await page(`${claimPath('rent-statement-payment')}?period=2026-06-01`))).toBe(
      claimPath('rent-statement')
    );
    expect(backLink(await page(changePaymentPath(0)))).toBe(claimPath('rent-statement'));
  });

  it('changes a payment from its change page, which asks nothing about removing it', async () => {
    app = await bootMakeAClaim({ email: 'pl-0006@example.test' });
    givenClaim(TABLE_CLAIM);
    expect((await app.post(changePaymentPath(0), PAYMENT)).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentStatement.rentHistoryTable[0].value).toMatchObject({
      datePaid: '2026-06-07',
      amountPaid: '7000',
    });
    const add = await page(`${claimPath('rent-statement-payment')}?period=2026-07-01`);
    expect(add.querySelector('h1')?.textContent).toContain('Add a payment');
    expect(add.querySelector('input[name="removePayment"]')).toBeNull();
  });

  it('removes the payment a Remove link names, moving the next payment of its period up, and sends a stale link back', async () => {
    app = await bootMakeAClaim({ email: 'pl-0004@example.test' });
    givenClaim(TABLE_CLAIM);
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    const removed = await app.post(removePath, removal);
    expect(removed.location).toBe(claimPath('rent-statement'));
    const rows = storedClaim().rentStatement.rentHistoryTable;
    expect(rows).toHaveLength(2);
    expect(storedClaim().confirmedSections).not.toContain('arrears-cya');
    expect(rows[0].value).toMatchObject({ dateDue: '2026-06-01', datePaid: '2026-06-15', amountPaid: '20000' });
    expect((await app.get(`${claimPath('rent-statement-remove-payment')}?row=2`)).location).toBe(
      claimPath('rent-statement')
    );
  });

  it('removes a payment once, however many times the same confirmation is posted', async () => {
    app = await bootMakeAClaim({ email: 'pl-0011@example.test' });
    givenClaim(TABLE_CLAIM);
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    await app.post(removePath, removal);
    const remaining = storedClaim().rentStatement.rentHistoryTable;
    expect(remaining).toHaveLength(2);
    const repeated = await app.post(removePath, removal);
    expect(repeated.location).toBeDefined();
    expect(storedClaim().rentStatement.rentHistoryTable).toEqual(remaining);
  });

  it('removes nothing when the payment posted is not the one on that row', async () => {
    app = await bootMakeAClaim({ email: 'pl-0012@example.test' });
    givenClaim(TABLE_CLAIM);
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    const before = storedClaim().rentStatement.rentHistoryTable;
    for (const mismatch of [
      { ...removal, removeAmountPaid: '9999' },
      { ...removal, removeDatePaid: '2026-06-06' },
      { ...removal, removePeriod: '2026-07-01' },
      {},
    ]) {
      expect((await app.post(removePath, mismatch)).location).toBe(claimPath('rent-statement'));
      expect(storedClaim().rentStatement.rentHistoryTable).toEqual(before);
    }
  });

  it('sends a payment page for a period not in the statement back to the statement with an error', async () => {
    app = await bootMakeAClaim({ email: 'pl-0005@example.test' });
    givenClaim(TABLE_CLAIM);
    const missing = await app.get(`${claimPath('rent-statement-payment')}?period=2024-01-01`);
    expect(missing.location).toBe(`${claimPath('rent-statement')}?problem=periodNotFound`);
    expect((await app.get(`${claimPath('rent-statement-payment')}?row=9`)).location).toBe(missing.location);
    const shown = await page(missing.location as string);
    expect(shown.title).toMatch(/^Error: Rent statement/);
    expect(shown.querySelector('.govuk-error-summary')?.textContent).toContain(
      'That rent period is not in the statement'
    );
  });

  it('refuses a payment made before its rent was due', async () => {
    app = await bootMakeAClaim({ email: 'pl-0006@example.test' });
    givenClaim(TABLE_CLAIM);
    const refused = await app.post(`${claimPath('rent-statement-payment')}?period=2026-07-01`, {
      'datePaid-day': '30',
      'datePaid-month': '6',
      'datePaid-year': '2026',
      amountPaid: '10',
    });
    expect(text(refused.text)).toContain(
      'The date the payment was made must be the same as or after 1 July 2026, the date this rent was due'
    );
    expect(text(refused.text)).toContain('Add a payment in this period (1 July 2026 to 31 July 2026)');
  });

  it('refuses a start date in the future or one that gives more than 260 rent periods', async () => {
    app = await bootMakeAClaim({ email: 'pl-0007@example.test' });
    givenClaim({ ...TABLE_CLAIM, rentDetails_Frequency: 'WEEKLY' });
    fixToday();
    const future = await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '1',
      'statementStart-year': '2027',
    });
    expect(text(future.text)).toContain('The date must be today or in the past');
    const tooLong = await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '1',
      'statementStart-year': '2020',
    });
    expect(text(tooLong.text)).toContain(
      'The statement would cover more than 260 rent periods. Choose a later start date'
    );

    const before = storedClaim().rentStatement.rentHistoryTable;
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '1',
      'statementStart-year': '2020',
      action: 'saveForLater',
    });
    expect(storedClaim().rentStatement.rentHistoryTable).toEqual(before);
    const kept = await page(claimPath('statement-period'));
    expect(
      ['day', 'month', 'year'].map(part =>
        kept.querySelector(`input[name="statementStart-${part}"]`)?.getAttribute('value')
      )
    ).toEqual(['1', '1', '2020']);
  });

  it('refuses a start date with no rent due yet, and Save for later keeps nothing from it', async () => {
    app = await bootMakeAClaim({ email: 'pl-0013@example.test' });
    givenClaim(TABLE_CLAIM);
    fixToday();
    const noRentDue = { 'statementStart-day': '2', 'statementStart-month': '8', 'statementStart-year': '2026' };
    const refused = await app.post(claimPath('statement-period'), noRentDue);
    expect(text(refused.text)).toContain(
      'The statement must include at least one date the rent was due. Choose an earlier start date'
    );
    const before = storedClaim().rentStatement.rentHistoryTable;
    await app.post(claimPath('statement-period'), { ...noRentDue, action: 'saveForLater' });
    expect(storedClaim().rentStatement.rentHistoryTable).toEqual(before);
    expect(text((await app.get(claimPath('rent-statement'))).text)).toContain('for 1 June 2026 to 31 August 2026');

    const dueToday = await app.post(claimPath('statement-period'), { ...noRentDue, 'statementStart-day': '1' });
    expect(dueToday.location).toBe(`${claimPath('rent-statement')}?nav=1`);
  });

  it('does not let the claimant continue from a statement that shows nothing owed', async () => {
    app = await bootMakeAClaim({ email: 'pl-0015@example.test' });
    const paidInFull = (amountPaid: string) => ({
      ...TABLE_CLAIM,
      rentStatement: {
        ...TABLE_CLAIM.rentStatement,
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid,
            },
          },
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-05',
              amountPaid,
            },
          },
        ],
      },
    });
    for (const amountPaid of ['100000', '120000']) {
      givenClaim(paidInFull(amountPaid));
      const refused = await app.post(claimPath('rent-statement'), {});
      expect(refused.location).toBe(`${claimPath('rent-statement')}?problem=nothingOwed`);
      const shown = await page(refused.location as string);
      expect(shown.title).toMatch(/^Error: Rent statement/);
      expect(shown.querySelector('.govuk-error-summary')?.textContent).toContain(
        'The statement shows no rent owed. Check the rent due and the payments in each period'
      );
      expect((await app.post(claimPath('rent-statement'), { action: 'saveForLater' })).location).not.toContain(
        'nothingOwed'
      );
    }
    givenClaim(TABLE_CLAIM);
    expect((await app.post(claimPath('rent-statement'), {})).location).not.toContain('nothingOwed');
  });

  it('keeps a period’s changed rent due when the same start date is saved again', async () => {
    app = await bootMakeAClaim({ email: 'pl-0014@example.test' });
    givenClaim(TABLE_CLAIM);
    fixToday();
    const start = { 'statementStart-day': '1', 'statementStart-month': '6', 'statementStart-year': '2026' };
    await app.post(claimPath('statement-period'), start);
    await app.post(`${claimPath('rent-statement-due')}?period=2026-07-01`, {
      amountDue: '1500',
      'dateDue-day': '1',
      'dateDue-month': '7',
      'dateDue-year': '2026',
    });
    const july = () =>
      storedClaim().rentStatement.rentHistoryTable.find(
        (row: { value: { dateDue?: string } }) => row.value.dateDue === '2026-07-01'
      )?.value.amountDue;
    expect(july()).toBe('150000');
    await app.post(claimPath('statement-period'), start);
    expect(july()).toBe('150000');
    await app.post(claimPath('statement-period'), { ...start, 'statementStart-month': '5' });
    expect(july()).toBe('100000');
  });

  it('refuses a change to how often or on which day rent is due that gives the statement more than 260 periods', async () => {
    app = await bootMakeAClaim({ email: 'pl-0008@example.test' });
    givenClaim({ ...TABLE_CLAIM, rentStatement: { ...TABLE_CLAIM.rentStatement, rentDueDay: 15 } });
    fixToday();
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '20',
      'statementStart-month': '12',
      'statementStart-year': '2004',
    });
    const laidOut = storedClaim().rentStatement.rentHistoryTable;
    expect(laidOut.filter((row: { value: { amountDue?: string } }) => row.value.amountDue)).toHaveLength(260);
    const tooMany = 'The rent statement would then cover more than 260 rent periods';
    expect(text((await app.post(claimPath('rent-frequency'), { rentFrequency: 'WEEKLY' })).text)).toContain(tooMany);
    expect(text((await app.post(claimPath('rent-due-day'), { rentDueDay: '25' })).text)).toContain(tooMany);
    expect(storedClaim()).toMatchObject({ rentDetails_Frequency: 'MONTHLY', rentStatement: { rentDueDay: 15 } });
    expect(storedClaim().rentStatement.rentHistoryTable).toEqual(laidOut);
  });

  it('refuses a rent amount that gives the statement more than 260 periods', async () => {
    app = await bootMakeAClaim({ email: 'pl-0008@example.test' });
    givenClaim({ ...TABLE_CLAIM, rentStatement: { ...TABLE_CLAIM.rentStatement, rentDueDay: 15 } });
    fixToday();
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '20',
      'statementStart-month': '12',
      'statementStart-year': '2004',
    });
    const laidOut = storedClaim().rentStatement.rentHistoryTable;
    fixToday('2026-10-31');
    const refused = await app.post(claimPath('rent-amount'), { rentAmount: '1200' });
    expect(refused.status).toBe(400);
    expect(text(refused.text)).toContain('The rent statement would then cover more than 260 rent periods');
    expect(storedClaim().rentDetails_CurrentRent).toBe('100000');
    expect(storedClaim().rentStatement.rentHistoryTable).toEqual(laidOut);
  });

  it('asks again, on a change from the check your answers page, when a payment or lower rent leaves nothing owed', async () => {
    app = await bootMakeAClaim({ email: 'pl-0016@example.test' });
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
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
        ],
      },
    });
    fixToday();
    const nothingOwed = `${claimPath('rent-statement')}?problem=nothingOwed&returnTo=arrears-cya`;
    const paid = (amountPaid: string) => ({
      amountPaid,
      'datePaid-day': '7',
      'datePaid-month': '7',
      'datePaid-year': '2026',
    });
    const paymentPath = `${claimPath('rent-statement-payment')}?row=0&returnTo=arrears-cya`;
    expect((await app.post(paymentPath, paid('1000'))).location).toBe(nothingOwed);
    expect((await app.post(paymentPath, paid('60'))).location).toBe(claimPath('arrears-cya'));
    const lowerRent = {
      amountDue: '40',
      'dateDue-day': '1',
      'dateDue-month': '7',
      'dateDue-year': '2026',
    };
    expect(
      (await app.post(`${claimPath('rent-statement-due')}?period=2026-07-01&returnTo=arrears-cya`, lowerRent)).location
    ).toBe(nothingOwed);
  });

  it('takes a payment made before the first rent was due on the first period', async () => {
    app = await bootMakeAClaim({ email: 'pl-0009@example.test' });
    givenClaim(TABLE_CLAIM);
    const saved = await app.post(`${claimPath('rent-statement-payment')}?row=0`, {
      'datePaid-day': '20',
      'datePaid-month': '5',
      'datePaid-year': '2026',
      amountPaid: '50',
    });
    expect(saved.location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentStatement.rentHistoryTable[0].value).toMatchObject({ datePaid: '2026-05-20' });
  });

  it('removes a payment that has no date', async () => {
    app = await bootMakeAClaim({ email: 'pl-0010@example.test' });
    givenClaim({
      ...TABLE_CLAIM,
      rentStatement: {
        ...TABLE_CLAIM.rentStatement,
        rentHistoryTable: [
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000', amountPaid: '5000' } },
        ],
      },
    });
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    expect((await app.post(removePath, await removalFor(removePath))).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentStatement.rentHistoryTable[0].value.amountPaid).toBeUndefined();
  });
});

describe('a rent statement start date saved from an out-of-date page', () => {
  it('is kept as it was when the save is refused because another tab saved first (HDPI-10455)', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears_ProofType: 'TABLE',
      rentStatement: {
        ...ANSWERED_CLAIM.rentStatement,
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-09-01', dateDue: '2026-09-01', amountDue: '100000' } },
          { value: { periodStart: '2026-10-01', dateDue: '2026-10-01', amountDue: '100000' } },
        ],
      },
    });
    ccd.changeDraftBeforeNextSave = true;
    const stale = await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '8',
      'statementStart-year': '2026',
    });
    expect(stale.location).toContain('submitError=DRAFT_CHANGED');
    const start = new JSDOM((await app.get(claimPath('statement-period'))).text).window.document;
    expect(start.querySelector<HTMLInputElement>('input[name="statementStart-month"]')?.value).toBe('9');
    expect(text((await app.get(claimPath('rent-statement'))).text)).toContain(
      'for 1 September 2026 to 7 December 2026'
    );
  });
});
