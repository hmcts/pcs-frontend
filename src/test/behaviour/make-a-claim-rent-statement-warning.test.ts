/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const ALL_SECTION_CYAS = ['claimant-cya', 'defendant-cya', 'tenancy-cya', 'notice-cya', 'arrears-cya', 'situation-cya'];

/** Every question answered but the proof of rent arrears, and every section summary continued from. */
const ANSWERED_CLAIM = {
  confirmedSections: ALL_SECTION_CYAS,
  eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
  claimant: {
    individualOrOrganisation: 'INDIVIDUAL',
    firstName: 'Billy',
    lastName: 'Wright',
    address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
    emailAddress: 'pl-0001@example.test',
    contactByPhone: 'YES',
    phoneNumber: '07700900982',
    contactByText: 'NO',
    multipleClaimants: 'NO',
  },
  defendants: [
    {
      value: {
        nameKnown: 'YES',
        firstName: 'Brian',
        lastName: 'Springford',
        addressKnown: 'YES',
        addressSameAsProperty: 'YES',
      },
    },
  ],
  additionalDefendants: 'NO',
  defendantsConfirmed: 'YES',
  tenancy: { tenancyType: 'ASSURED', tenancyStartDate: '2018-01-15', tenancyAgreementAvailable: 'NO' },
  grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' },
  notice: {
    noticeServed: 'YES',
    noticeType: 'NOTICE_SEEKING_POSSESSION',
    noticeMethods: ['PERSONALLY_HANDED'],
    handedToName: 'Brad Dolan',
    handedDate: '2026-06-09',
    noticeAvailable: 'NO',
  },
  rentArrears: {
    rentAmount: '100000',
    rentFrequency: 'MONTHLY',
    arrearsAtNoticeDate: '300000',
    currentArrears: '300000',
    currentArrearsDate: '2026-11-06',
    moneyJudgmentWanted: 'NO',
    recoverySteps: 'Sent two letters',
  },
  circumstances: { defendantCircumstances: '', claimantCircumstances: '' },
  otherInformation: {
    otherDocuments: [],
    hasOtherReasons: 'NO',
    generalApplicationIntent: 'NO',
    languageUsed: 'ENGLISH',
  },
};

let app: TestApp;
afterEach(() => app?.close());

describe('warning before a created rent statement is deleted (HDPI-10518)', () => {
  const PERIODS = [
    {
      value: {
        periodStart: '2026-06-01',
        dateDue: '2026-06-01',
        amountDue: '100000',
        datePaid: '2026-06-05',
        amountPaid: '5000',
      },
    },
    { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
  ];
  const withStatement = (rentArrears: Record<string, unknown> = {}) => ({
    ...ANSWERED_CLAIM,
    rentArrears: {
      ...ANSWERED_CLAIM.rentArrears,
      rentDueDay: 1,
      proofType: 'TABLE',
      rentHistoryTable: PERIODS,
      ...rentArrears,
    },
  });
  const OTHER_FIXED = {
    rentFrequency: 'OTHER',
    rentPaymentPattern: 'FIXED_INTERVALS',
    rentDueDay: undefined,
    rentIntervalCount: 2,
    rentIntervalUnit: 'WEEKS',
  };
  const document = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const warningPath = (from: string, returnTo?: string) =>
    `${claimPath('delete-rent-statement')}?from=${from}${returnTo ? `&returnTo=${returnTo}` : ''}`;

  /** What the warning page's button posts, and where it posts it to. */
  async function confirmation(path: string) {
    const page = await document(path);
    const form = page.querySelector('form')!;
    return {
      action: form.getAttribute('action')!,
      body: Object.fromEntries(
        [...form.querySelectorAll<HTMLInputElement>('input[type="hidden"]')]
          .filter(input => input.name !== '_csrf')
          .map(input => [input.name, input.value])
      ),
      page,
    };
  }

  it.each([
    ['arrears-proof', { proofType: 'UPLOAD_STATEMENT' }, {}],
    ['rent-payment-pattern', { rentPaymentPattern: 'INFORMAL' }, OTHER_FIXED],
  ] as const)('warns instead of saving the change on %s, and saves nothing', async (step, answer, rentArrears) => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(rentArrears));
    const before = storedClaim();
    const response = await app.post(claimPath(step), answer);
    expect(response.location).toBe(warningPath(step));
    expect(storedClaim()).toEqual(before);
  });

  it('shows the warning page with its text, a warning button and a Go back link to the unchanged page', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const { page, action, body } = await confirmation(warningPath('arrears-proof', 'arrears-cya'));
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Your rent statement will be deleted');
    expect(page.title).toContain('Your rent statement will be deleted');
    const paragraphs = [...page.querySelectorAll('main p.govuk-body')].map(p => p.textContent?.trim());
    expect(paragraphs).toEqual(
      expect.arrayContaining([
        'You’ve already started creating a rent statement.',
        'If you continue, all the information you’ve entered, including rent periods and payments, will be deleted.',
        'You will not be able to get this information back.',
      ])
    );
    const button = page.querySelector('form button[type="submit"], form button')!;
    expect(button.textContent?.trim()).toBe('Delete my rent statement and continue');
    expect(button.classList.contains('govuk-button--warning')).toBe(true);
    expect(page.querySelector('form a.govuk-link')?.textContent?.trim()).toBe('Go back');
    expect(page.querySelector('form a.govuk-link')?.getAttribute('href')).toBe(
      `${claimPath('arrears-proof')}?returnTo=arrears-cya`
    );
    expect(action).toBe(`${claimPath('arrears-proof')}?returnTo=arrears-cya`);
    expect(body).toMatchObject({ proofType: 'UPLOAD_STATEMENT', confirmDeleteStatement: 'yes' });
  });

  it('leaves the statement and the answer as they were when the claimant goes back', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' });
    const back = await document(claimPath('arrears-proof'));
    expect(back.querySelector<HTMLInputElement>('input[name="proofType"]:checked')?.value).toBe('TABLE');
    expect(storedClaim().rentArrears.proofType).toBe('TABLE');
    expect(storedClaim().rentArrears.rentHistoryTable).toHaveLength(2);
  });

  it('deletes the statement and carries on to the next page once the claimant confirms the change on arrears-proof', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const { action, body } = await confirmation(warningPath('arrears-proof'));
    const response = await app.post(action, body);
    expect(response.location).toBe(`${claimPath('upload-rent-statement')}?nav=1`);
    expect(storedClaim().rentArrears.proofType).toBe('UPLOAD_STATEMENT');
    expect(storedClaim().rentArrears.rentHistoryTable).toBeUndefined();
  });

  describe('the rent statement start date (HDPI-10601)', () => {
    const START = {
      'statementStart-day': '1',
      'statementStart-month': '6',
      'statementStart-year': '2026',
    };
    const startFields = async () => {
      const page = await document(claimPath('statement-period'));
      return ['day', 'month', 'year'].map(
        part => page.querySelector<HTMLInputElement>(`input[name="statementStart-${part}"]`)?.value ?? ''
      );
    };
    /** Creates a statement from the start date page, as the claimant does, so the date is the one they gave. */
    async function createStatement() {
      givenClaim({
        ...ANSWERED_CLAIM,
        rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentDueDay: 1, proofType: 'TABLE' },
      });
      await app.post(claimPath('statement-period'), START);
      expect(storedClaim().rentArrears.rentHistoryTable.length).toBeGreaterThan(0);
      expect(await startFields()).toEqual(['1', '6', '2026']);
    }

    it('clears the start date with the statement, so creating one again starts empty', async () => {
      app = await bootMakeAClaim();
      await createStatement();
      const post = await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' });
      expect(post.location).toBe(warningPath('arrears-proof'));
      const { action, body } = await confirmation(post.location!);
      await app.post(action, body);
      expect(storedClaim().rentArrears.rentHistoryTable).toBeUndefined();
      await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' });
      expect(await startFields()).toEqual(['', '', '']);
    });

    it('keeps the start date when the claimant goes back from the warning', async () => {
      app = await bootMakeAClaim();
      await createStatement();
      const post = await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' });
      expect(post.location).toBe(warningPath('arrears-proof'));
      const { page } = await confirmation(post.location!);
      expect(page.querySelector('form a.govuk-link')?.getAttribute('href')).toBe(claimPath('arrears-proof'));
      await app.get(claimPath('arrears-proof'));
      expect(storedClaim().rentArrears.rentHistoryTable.length).toBeGreaterThan(0);
      expect(await startFields()).toEqual(['1', '6', '2026']);
    });
  });

  it('returns to check your answers after confirming a change made from there', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const post = await app.post(`${claimPath('arrears-proof')}?returnTo=arrears-cya`, {
      proofType: 'UPLOAD_STATEMENT',
    });
    expect(post.location).toBe(warningPath('arrears-proof', 'arrears-cya'));
    const { action, body } = await confirmation(post.location!);
    const response = await app.post(action, body);
    expect(response.location).toBe(`${claimPath('upload-rent-statement')}?returnTo=arrears-cya`);
    expect(storedClaim().rentArrears.rentHistoryTable).toBeUndefined();
  });

  it('deletes the statement when the claimant confirms an informal arrangement, and goes where Save and continue would', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(OTHER_FIXED));
    const post = await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'INFORMAL' });
    expect(post.location).toBe(warningPath('rent-payment-pattern'));
    const { action, body } = await confirmation(post.location!);
    expect(body).toMatchObject({ rentPaymentPattern: 'INFORMAL', confirmDeleteStatement: 'yes' });
    const response = await app.post(action, body);
    expect(response.location).toBe(`${claimPath('current-arrears')}?nav=1`);
    expect(storedClaim().rentArrears).toMatchObject({ rentPaymentPattern: 'INFORMAL', proofType: 'UPLOAD_STATEMENT' });
    expect(storedClaim().rentArrears.rentHistoryTable).toBeUndefined();
  });

  it('keeps the return to the summary through the informal arrangement warning', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(OTHER_FIXED));
    const post = await app.post(`${claimPath('rent-payment-pattern')}?returnTo=rent-summary`, {
      rentPaymentPattern: 'INFORMAL',
    });
    expect(post.location).toBe(warningPath('rent-payment-pattern', 'rent-summary'));
    const { action, body } = await confirmation(post.location!);
    expect((await app.post(action, body)).location).toBe(`${claimPath('upload-rent-statement')}?returnTo=rent-summary`);
  });

  it('does not warn when there is no created statement or it has no periods', async () => {
    app = await bootMakeAClaim();
    for (const rentArrears of [{ rentHistoryTable: [] }, { proofType: undefined, rentHistoryTable: undefined }]) {
      givenClaim(withStatement(rentArrears));
      expect((await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' })).location).toBe(
        `${claimPath('upload-rent-statement')}?nav=1`
      );
      expect(storedClaim().rentArrears.proofType).toBe('UPLOAD_STATEMENT');
    }
    givenClaim(withStatement({ ...OTHER_FIXED, rentHistoryTable: [] }));
    expect((await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'INFORMAL' })).location).toBe(
      `${claimPath('current-arrears')}?nav=1`
    );
  });

  it('does not warn when the answer keeps the statement', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(OTHER_FIXED));
    expect(
      (await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'FIXED_INTERVALS' })).location
    ).not.toContain('delete-rent-statement');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).not.toContain(
      'delete-rent-statement'
    );
    expect(storedClaim().rentArrears.rentHistoryTable).toHaveLength(2);
  });

  it('sends the warning page back to the question when there is no statement or it is not for a known page', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement({ rentHistoryTable: [] }));
    expect((await app.get(warningPath('arrears-proof', 'arrears-cya'))).location).toBe(
      `${claimPath('arrears-proof')}?returnTo=arrears-cya`
    );
    givenClaim(withStatement());
    expect((await app.get(warningPath('rent-amount'))).location).toBe(claimPath('task-list'));
    expect((await app.get(claimPath('delete-rent-statement'))).location).toBe(claimPath('task-list'));
  });

  it('refuses a change made from an out-of-date page at the guard, keeping the statement saved since', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const staleVersion = String(storedClaim().draftVersion);
    ccd.changeDraftBeforeNextSave = true;
    await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright' });
    expect(storedClaim().draftVersion).not.toBe(Number(staleVersion));
    const response = await app.post(claimPath('arrears-proof'), {
      proofType: 'UPLOAD_STATEMENT',
      draftVersion: staleVersion,
    });
    expect(response.location).toContain('submitError=DRAFT_CHANGED');
    expect(storedClaim().rentArrears.proofType).toBe('TABLE');
    expect(storedClaim().rentArrears.rentHistoryTable).toHaveLength(2);
  });

  it('carries the version the change was made from through the warning, and refuses a confirm after another save', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const shown = await document(claimPath('arrears-proof'));
    const version = shown.querySelector<HTMLInputElement>('input[name="draftVersion"]')!.value;
    const post = await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT', draftVersion: version });
    expect(post.location).toBe(`${warningPath('arrears-proof')}&draftVersion=${version}`);
    const { action, body } = await confirmation(post.location!);
    expect(body.draftVersion).toBe(version);
    ccd.changeDraftBeforeNextSave = true;
    await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright' });
    expect((await app.get(post.location!)).location).toContain('submitError=DRAFT_CHANGED');
    expect((await app.post(action, body)).location).toContain('submitError=DRAFT_CHANGED');
    expect(storedClaim().rentArrears.rentHistoryTable).toHaveLength(2);
  });

  it('points the top Back link at the question as Go back does, keeping the Change link it came from', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const { page } = await confirmation(warningPath('arrears-proof', 'arrears-cya'));
    const question = `${claimPath('arrears-proof')}?returnTo=arrears-cya`;
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(question);
    expect(page.querySelector('form a.govuk-link')?.getAttribute('href')).toBe(question);
  });

  it('ends a confirmed Save for later on the page Save for later ends on, not onward', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const post = await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT', action: 'saveForLater' });
    expect(post.location).toContain('action=saveForLater');
    const { action, body, page } = await confirmation(post.location!);
    expect(page.querySelector('form button[name="action"]')?.getAttribute('value')).toBe('saveForLater');
    const confirmed = await app.post(action, { ...body, action: 'saveForLater' });
    givenClaim(ANSWERED_CLAIM);
    const plain = await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT', action: 'saveForLater' });
    expect(confirmed.location).toBe(plain.location);
    expect(confirmed.location).not.toContain('upload-rent-statement');
  });

  it('sends the warning page back when confirming would delete nothing, as for informal on monthly rent', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    expect((await app.get(warningPath('rent-payment-pattern'))).location).toBe(claimPath('rent-payment-pattern'));
  });

  it('refuses the confirmation from an out-of-date page, saving nothing', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const { action, body } = await confirmation(warningPath('arrears-proof'));
    ccd.changeDraftBeforeNextSave = true;
    const response = await app.post(action, body);
    expect(response.location).toContain('submitError=DRAFT_CHANGED');
    expect(storedClaim().rentArrears.proofType).toBe('TABLE');
    expect(storedClaim().rentArrears.rentHistoryTable).toHaveLength(2);
  });
});
