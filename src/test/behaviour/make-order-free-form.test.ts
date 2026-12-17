import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  openPage,
  recordAttendance,
  selectTab,
  type,
  uncheck,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

describe('make an order: free form and strike out', () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp();
  });
  afterEach(() => app.close());

  it('leaves the order itself for the judge to write in the preview', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-free-form');
    expect(document.querySelector('#tab-free-form textarea')).toBeNull();
    check('recitals', 'yes');
    type('recitals-text', 'UPON hearing the parties');
    expect(page.orderText()).toBe(
      ['The Court records that:', 'UPON hearing the parties', 'IT IS ORDERED THAT:'].join('\n')
    );

    // Nothing needs writing before review; the caseworker reviews what the judge wrote.
    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, body)).status).toBe(302);
  });

  it('records recitals as soon as they are ticked, before anything is typed', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-free-form');
    check('recitals', 'yes');
    expect(page.orderText()).toBe(['The Court records that:', 'IT IS ORDERED THAT:'].join('\n'));
  });

  it('includes the costs order, and needs a complete one before review', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-free-form');
    check('costs', 'yes');

    const noChoice = page.body();
    noChoice.set('action', 'SUBMIT_FOR_REVIEW');
    const unchosen = await app.post(PAGE, noChoice);
    expect(unchosen.status).toBe(400);
    expect(unchosen.text).toContain('Select a costs order');

    check('costs-choice', 'other');
    const noWording = page.body();
    noWording.set('action', 'SUBMIT_FOR_REVIEW');
    const unworded = await app.post(PAGE, noWording);
    expect(unworded.status).toBe(400);
    expect(unworded.text).toContain('Enter the costs order');

    check('costs-choice', 'def-pay-cl-fixed');
    type('costs-def-pay-cl-fixed-amount', '250');
    expect(page.orderText()).toBe(
      ['IT IS ORDERED THAT:', "The Defendant shall pay the Claimant's fixed costs of £250.00."].join('\n')
    );
    expect(page.documentText()).toBe(page.orderText());

    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, body)).status).toBe(302);
  });

  it('needs something struck out or dismissed, and whether each is struck out or dismissed', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-strike-out');
    const body = page.body('SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, body)).text).toContain('Select whether the claim is struck out or dismissed');

    uncheck('strike-subjects', 'claim');
    const rejected = await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'));
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select what is struck out or dismissed');
  });

  it('strikes out or dismisses whichever of the claim and counterclaim the case has open', async () => {
    // Only the claim is offered until the case has an open counterclaim; applications have their own section.
    await openPage((await app.get(PAGE)).text);
    const subjects = () =>
      [...document.querySelectorAll<HTMLInputElement>('[name="strike-subjects"][type="checkbox"]')].map(
        box => box.value
      );
    expect(subjects()).toEqual(['claim']);

    await app.close();
    app = await bootApp({
      counterclaimants: ['defendant-id'],
      applications: [
        {
          id: 'gen-app-1',
          reference: 'GA1',
          type: 'Adjourn the hearing',
          applicant: 'Alex Example',
          applicantPartyId: 'defendant-id',
          submittedOn: '2026-10-01',
          documents: [],
        },
      ],
    });
    const page = await openPage((await app.get(PAGE)).text);
    // With an application open, the claim waits behind a tick box.
    check('claim-order', 'yes');
    selectTab('tab-strike-out');
    check('strike-claim-outcome', 'struck-out');
    check('strike-subjects', 'counterclaim');
    check('strike-counterclaim-outcome', 'dismissed');
    expect(document.querySelector('[name="strike-subjects"][value="application"]')).toBeNull();
    expect(page.orderText()).toBe(
      ['IT IS ORDERED THAT:', "The Claimant's claim is struck out.", "The Defendant's counterclaim is dismissed."].join(
        '\n'
      )
    );

    uncheck('strike-subjects', 'claim');
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    body.delete('strike-counterclaim-outcome');
    const rejected = await app.post(PAGE, body);
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select whether the counterclaim is struck out or dismissed');
  });

  it('does not say whose counterclaim it is among several defendants', async () => {
    await app.close();
    app = await bootApp({
      defendants: [
        { id: 'defendant-1', name: 'Alex Example' },
        { id: 'defendant-2', name: 'Sam Example' },
      ],
      counterclaimants: ['defendant-2'],
    });
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-strike-out');
    uncheck('strike-subjects', 'claim');
    check('strike-subjects', 'counterclaim');
    check('strike-counterclaim-outcome', 'struck-out');
    expect(page.orderText()).toBe(['IT IS ORDERED THAT:', 'The counterclaim is struck out.'].join('\n'));
  });

  it('dismisses the claim with its costs order, and saves that document', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-strike-out');
    check('strike-claim-outcome', 'dismissed');
    check('costs', 'yes');
    check('costs-choice', 'reserved');
    expect(page.orderText()).toBe(
      ['IT IS ORDERED THAT:', "The Claimant's claim is dismissed.", 'Costs reserved.'].join('\n')
    );

    const body = page.body();
    body.set('action', 'SAVE_DRAFT');
    expect((await app.post(PAGE, body)).status).toBe(302);
    const reopened = await openPage((await app.get(PAGE)).text);
    expect(reopened.documentText()).toBe(
      ['IT IS ORDERED THAT:', "The Claimant's claim is dismissed.", 'Costs reserved.'].join('\n')
    );

    recordAttendance();
    const submission = reopened.body();
    submission.set('action', 'SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, submission)).status).toBe(302);
  });
});
