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
    welshCompliance: { tenancyType: 'ASSURED', tenancyStartDate: '2018-01-15', tenancyAgreementAvailable: 'NO' },
    notice: {
      noticeServed: 'YES',
      noticeType: 'NOTICE_SEEKING_POSSESSION',
      noticeMethods: ['PERSONALLY_HANDED'],
      handedToName: 'Brad Dolan',
      handedDate: '2026-06-09',
      noticeAvailable: 'NO',
    },
    rentDetails_CurrentRent: '100000',
    rentDetails_Frequency: 'MONTHLY',
    rentArrears_ArrearsAtNoticeDate: '300000',
    rentArrears_Total: '300000',
    rentArrears_TotalDate: '2026-11-06',
    arrearsJudgmentWanted: 'NO',
    rentArrears_RecoveryAttemptDetails: 'Sent two letters',
    circumstances: { defendantCircumstances: '', claimantCircumstances: '' },
    otherInformation: {
      otherDocuments: [],
      hasOtherReasons: 'NO',
      generalApplicationIntent: 'NO',
      languageUsed: 'ENGLISH',
    },
  },
  { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
);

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
  const withStatement = (claim: Record<string, unknown> = {}, statement: Record<string, unknown> = {}) => ({
    ...ANSWERED_CLAIM,
    rentArrears_ProofType: 'TABLE',
    ...claim,
    rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentDueDay: 1, rentHistoryTable: PERIODS, ...statement },
  });
  const OTHER = { rentDetails_Frequency: 'OTHER' };
  const FIXED = {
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
    ['arrears-proof', { proofType: 'UPLOAD_STATEMENT' }, {}, {}],
    ['rent-payment-pattern', { rentPaymentPattern: 'INFORMAL' }, OTHER, FIXED],
  ] as const)('warns instead of saving the change on %s, and saves nothing', async (step, answer, claim, statement) => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(claim, statement));
    const before = storedClaim();
    const response = await app.post(claimPath(step), answer);
    expect(response.location).toBe(warningPath(step));
    expect(storedClaim()).toEqual(before);
  });

  describe('answering No to being owed rent (HDPI-10623)', () => {
    const NO = { hasRentArrearsGrounds: 'no' };

    it('warns instead of saving the No, and saves nothing', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement());
      const before = storedClaim();
      const response = await app.post(claimPath('rent-arrears-claim'), NO);
      expect(response.location).toBe(warningPath('rent-arrears-claim'));
      expect(storedClaim()).toEqual(before);
    });

    it('deletes the statement, rent and start date and saves the No once the claimant confirms', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement());
      const { action, body } = await confirmation(warningPath('rent-arrears-claim'));
      expect(body).toMatchObject({ hasRentArrearsGrounds: 'no', confirmDeleteStatement: 'yes' });
      const saved = await app.post(action, body);
      expect(storedClaim().rentStatement?.rentHistoryTable).toBeUndefined();
      expect(storedClaim().rentDetails_CurrentRent).toBeUndefined();
      expect(storedClaim().claimDueToRentArrears).toBe('No');
      expect(saved.location).toBe(`${claimPath('other-grounds')}?nav=1`);
    });

    it('carries Save for later through the warning, and saves the No when it is confirmed', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement());
      const post = await app.post(claimPath('rent-arrears-claim'), { ...NO, action: 'saveForLater' });
      expect(post.location).toBe(`${warningPath('rent-arrears-claim')}&action=saveForLater`);
      const { action, body, page } = await confirmation(post.location!);
      expect(body).toMatchObject({ hasRentArrearsGrounds: 'no', confirmDeleteStatement: 'yes' });
      const button = page.querySelector('form button')!;
      expect(button.textContent?.trim()).toBe('Delete my rent statement and save for later');
      expect(button.getAttribute('value')).toBe('saveForLater');
      await app.post(action, { ...body, action: 'saveForLater' });
      expect(storedClaim().claimDueToRentArrears).toBe('No');
      expect(storedClaim().rentStatement?.rentHistoryTable).toBeUndefined();
    });

    it('goes on to the summary page it was reached from once confirmed', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement());
      const { action, body } = await confirmation(warningPath('rent-arrears-claim', 'arrears-cya'));
      expect((await app.post(action, body)).location).toBe(`${claimPath('other-grounds')}?returnTo=arrears-cya`);
    });

    it('does not warn when the claim no longer claims arrears, though the statement still has rows', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement({ claimDueToRentArrears: 'No' }));
      expect((await app.post(claimPath('rent-arrears-claim'), NO)).location).not.toContain('delete-rent-statement');
    });

    describe('on a regulated tenancy with Ground 1 (HDPI-10623)', () => {
      const regulated = () =>
        withStatement({
          welshCompliance: undefined,
          tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY',
          claimDueToRentArrears: undefined,
          plGrounds_RegulatedDiscretionaryGrounds: ['REGULATED_GROUND_1'],
          plGrounds_RegulatedOwedRent: 'YES',
        });

      it('warns on No, deletes on confirm, and keeps the statement on Go back', async () => {
        app = await bootMakeAClaim();
        givenClaim(regulated());
        const before = storedClaim();
        expect((await app.post(claimPath('rent-arrears-claim'), NO)).location).toBe(warningPath('rent-arrears-claim'));
        expect(storedClaim()).toEqual(before);
        expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
        const { action, body } = await confirmation(warningPath('rent-arrears-claim'));
        await app.post(action, body);
        expect(storedClaim().rentStatement?.rentHistoryTable).toBeUndefined();
        expect(storedClaim().plGrounds_RegulatedOwedRent).toBe('NO');
      });
    });

    it('leaves the statement and the Yes answer when the claimant goes back', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement());
      await app.post(claimPath('rent-arrears-claim'), NO);
      const back = await document(claimPath('rent-arrears-claim'));
      expect(back.querySelector<HTMLInputElement>('input[name="hasRentArrearsGrounds"]:checked')?.value).toBe('yes');
      expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
    });

    it('keeps the Change link through the warning', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement());
      const post = await app.post(`${claimPath('rent-arrears-claim')}?returnTo=arrears-cya`, NO);
      expect(post.location).toBe(warningPath('rent-arrears-claim', 'arrears-cya'));
    });

    it('does not warn when there is no created statement, or the answer is Yes', async () => {
      app = await bootMakeAClaim();
      givenClaim(withStatement({}, { rentHistoryTable: [] }));
      expect((await app.post(claimPath('rent-arrears-claim'), NO)).location).not.toContain('delete-rent-statement');
      givenClaim(withStatement());
      expect(
        (await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'yes' })).location
      ).not.toContain('delete-rent-statement');
    });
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
    expect(storedClaim().rentArrears_ProofType).toBe('TABLE');
    expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
  });

  it('deletes the statement and carries on to the next page once the claimant confirms the change on arrears-proof', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement());
    const { action, body } = await confirmation(warningPath('arrears-proof'));
    const response = await app.post(action, body);
    expect(response.location).toBe(`${claimPath('upload-rent-statement')}?nav=1`);
    expect(storedClaim().rentArrears_ProofType).toBe('UPLOAD_STATEMENT');
    expect(storedClaim().rentStatement.rentHistoryTable).toBeUndefined();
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
        rentArrears_ProofType: 'TABLE',
        rentStatement: { ...ANSWERED_CLAIM.rentStatement, rentDueDay: 1 },
      });
      await app.post(claimPath('statement-period'), START);
      expect(storedClaim().rentStatement.rentHistoryTable.length).toBeGreaterThan(0);
      expect(await startFields()).toEqual(['1', '6', '2026']);
    }

    it('clears the start date with the statement, so creating one again starts empty', async () => {
      app = await bootMakeAClaim();
      await createStatement();
      const post = await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' });
      expect(post.location).toBe(warningPath('arrears-proof'));
      const { action, body } = await confirmation(post.location!);
      await app.post(action, body);
      expect(storedClaim().rentStatement.rentHistoryTable).toBeUndefined();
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
      expect(storedClaim().rentStatement.rentHistoryTable.length).toBeGreaterThan(0);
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
    expect(storedClaim().rentStatement.rentHistoryTable).toBeUndefined();
  });

  it('deletes the statement when the claimant confirms an informal arrangement, and goes where Save and continue would', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(OTHER, FIXED));
    const post = await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'INFORMAL' });
    expect(post.location).toBe(warningPath('rent-payment-pattern'));
    const { action, body } = await confirmation(post.location!);
    expect(body).toMatchObject({ rentPaymentPattern: 'INFORMAL', confirmDeleteStatement: 'yes' });
    const response = await app.post(action, body);
    expect(response.location).toBe(`${claimPath('current-arrears')}?nav=1`);
    expect(storedClaim()).toMatchObject({
      rentArrears_ProofType: 'UPLOAD_STATEMENT',
      rentStatement: { rentPaymentPattern: 'INFORMAL' },
    });
    expect(storedClaim().rentStatement.rentHistoryTable).toBeUndefined();
  });

  it('keeps the return to the summary through the informal arrangement warning', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(OTHER, FIXED));
    const post = await app.post(`${claimPath('rent-payment-pattern')}?returnTo=rent-summary`, {
      rentPaymentPattern: 'INFORMAL',
    });
    expect(post.location).toBe(warningPath('rent-payment-pattern', 'rent-summary'));
    const { action, body } = await confirmation(post.location!);
    expect((await app.post(action, body)).location).toBe(`${claimPath('upload-rent-statement')}?returnTo=rent-summary`);
  });

  it('does not warn when there is no created statement or it has no periods', async () => {
    app = await bootMakeAClaim();
    for (const [claim, statement] of [
      [{}, { rentHistoryTable: [] }],
      [{ rentArrears_ProofType: undefined }, { rentHistoryTable: undefined }],
    ]) {
      givenClaim(withStatement(claim, statement));
      expect((await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' })).location).toBe(
        `${claimPath('upload-rent-statement')}?nav=1`
      );
      expect(storedClaim().rentArrears_ProofType).toBe('UPLOAD_STATEMENT');
    }
    givenClaim(withStatement(OTHER, { ...FIXED, rentHistoryTable: [] }));
    expect((await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'INFORMAL' })).location).toBe(
      `${claimPath('current-arrears')}?nav=1`
    );
  });

  it('does not warn when the answer keeps the statement', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement(OTHER, FIXED));
    expect(
      (await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'FIXED_INTERVALS' })).location
    ).not.toContain('delete-rent-statement');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).not.toContain(
      'delete-rent-statement'
    );
    expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
  });

  it('sends the warning page back to the question when there is no statement or it is not for a known page', async () => {
    app = await bootMakeAClaim();
    givenClaim(withStatement({}, { rentHistoryTable: [] }));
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
    expect(response.location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    expect(storedClaim().rentArrears_ProofType).toBe('TABLE');
    expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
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
    expect((await app.get(post.location!)).location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    expect((await app.post(action, body)).location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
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
    expect(page.querySelector('form button[name="action"]')?.textContent?.trim()).toBe(
      'Delete my rent statement and save for later'
    );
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
    expect(response.location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    expect(storedClaim().rentArrears_ProofType).toBe('TABLE');
    expect(storedClaim().rentStatement.rentHistoryTable).toHaveLength(2);
  });
});
