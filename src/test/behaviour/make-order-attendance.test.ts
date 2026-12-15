import { CASE_REFERENCE, type TestApp, bootApp, check, control, openPage, selectTab, type } from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

describe('make an order: attendance', () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp();
  });
  afterEach(() => app.close());

  it("needs every party's attendance, and the name of whoever attended for them, before review", async () => {
    let page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-free-form');
    // A rejected order comes back as a new page, with the answers kept.
    const submit = async (): Promise<number> => {
      const body = page.body();
      body.set('action', 'SUBMIT_FOR_REVIEW');
      const response = await app.post(PAGE, body);
      if (response.status === 400) {
        page = await openPage(response.text);
      }
      return response.status;
    };

    expect(await submit()).toBe(400);
    const summary = control('#make-order-error-summary');
    expect(summary.textContent).toContain('Select how Claimant 1: Example Housing attended');
    expect(summary.textContent).toContain('Select how Defendant 1: Alex Example attended');
    // The summary takes the judge to the party's row, which can take focus and describes the error.
    for (const party of ['claimant-claimant-id', 'defendant-defendant-id']) {
      const row = control(`#${party}-attendance`);
      expect(control(`a[href="#${party}-attendance"]`)).toBeTruthy();
      expect(row.tabIndex).toBe(-1);
      expect(control(`#${row.getAttribute('aria-describedby')}`).textContent).toContain('Select how');
    }

    check('claimant-claimant-id-attendance', 'housing-officer');
    check('defendant-defendant-id-attendance', 'letter-only');
    // The name of whoever attended is optional; the order then names their role alone.
    expect(page.orderText()).toContain(
      'The Court heard from the housing officer on behalf of the Claimant and read a letter from the Defendant.'
    );

    type('claimant-claimant-id-name', 'x'.repeat(121));
    expect(await submit()).toBe(400);
    expect(control('#claimant-claimant-id-name-error').textContent).toContain(
      'Name for Claimant 1: Example Housing must be 120 characters or less'
    );

    type('claimant-claimant-id-name', 'Harriet Officer');
    // The order names the parties by role, not by the names the screen shows.
    expect(page.orderText()).toContain(
      'The Court heard from Harriet Officer, the housing officer on behalf of the Claimant and read a letter from the Defendant.'
    );
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    const submitted = await app.post(PAGE, body);
    expect(submitted.status).toBe(302);
    expect(submitted.location).toBe(`${PAGE}/sent-for-review`);
  });

  it('only accepts the attendance a party can have', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-free-form');
    const body = page.body();
    // A defendant has no housing officer.
    body.set('claimant-claimant-id-attendance', 'litigant-in-person');
    body.set('defendant-defendant-id-attendance', 'housing-officer');
    body.set('defendant-defendant-id-name', 'Harriet Officer');
    body.set('action', 'SUBMIT_FOR_REVIEW');
    const rejected = await app.post(PAGE, body);
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select how Defendant 1: Alex Example attended');
  });

  it('names no representative for a party in person, by letter or absent, until one is chosen again', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    const name = control<HTMLInputElement>('#defendant-defendant-id-name');
    check('defendant-defendant-id-attendance', 'counsel');
    type('defendant-defendant-id-name', 'Sam Counsel');
    expect(page.orderText()).toContain('Sam Counsel, Counsel for the Defendant');

    for (const unrepresented of ['litigant-in-person', 'letter-only', 'not-present']) {
      check('defendant-defendant-id-attendance', unrepresented);
      expect(name.disabled).toBe(true);
      expect(page.orderText()).not.toContain('Sam Counsel');
    }
    expect(page.orderText()).toContain('The Defendant did not attend.');

    check('defendant-defendant-id-attendance', 'solicitor');
    expect(name.disabled).toBe(false);
    expect(page.orderText()).toContain('Sam Counsel, the solicitor for the Defendant');

    // A saved draft opens with the name disabled for a party who did not attend.
    check('defendant-defendant-id-attendance', 'not-present');
    check('claimant-claimant-id-attendance', 'counsel');
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);
    await openPage((await app.get(PAGE)).text);
    expect(control<HTMLInputElement>('#defendant-defendant-id-name').disabled).toBe(true);
  });

  it('names several defendants by role, and a representative for two of them once', async () => {
    await app.close();
    app = await bootApp({
      defendants: [
        { id: 'defendant-1', name: 'Alex Example' },
        { id: 'defendant-2', name: 'Sam Example' },
        { id: 'defendant-3', name: 'Jo Example' },
      ],
    });
    const page = await openPage((await app.get(PAGE)).text);
    check('claimant-claimant-id-attendance', 'counsel');
    check('defendant-defendant-1-attendance', 'solicitor');
    type('defendant-defendant-1-name', 'Pat Solicitor');
    check('defendant-defendant-2-attendance', 'solicitor');
    type('defendant-defendant-2-name', 'Pat Solicitor');
    check('defendant-defendant-3-attendance', 'not-present');
    expect(page.orderText().split('\n')[0]).toBe(
      'The Court heard from Counsel for the Claimant and Pat Solicitor, the solicitor for the First Defendant and the Second Defendant and the Third Defendant did not attend.'
    );

    check('defendant-defendant-1-attendance', 'litigant-in-person');
    check('defendant-defendant-2-attendance', 'letter-only');
    expect(page.orderText().split('\n')[0]).toBe(
      'The Court heard from Counsel for the Claimant and the First Defendant in person, read a letter from the Second Defendant and the Third Defendant did not attend.'
    );
  });
});
