import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  control,
  openPage,
  recordAttendance,
  selectTab,
  startWithOrder,
  submittedOrders,
  type,
  typeDate,
  uncheck,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

describe('make an order: adjournment', () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp();
  });
  afterEach(() => app.close());

  it('adjourns whichever of the claim and counterclaim is chosen', async () => {
    // What is adjourned is only asked once the case has an open counterclaim; applications have their own section.
    await openPage((await app.get(PAGE)).text);
    expect(document.querySelector('[name="adj-subjects"]')).toBeNull();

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
    selectTab('tab-adjournment');
    check('adj-type', 'generally');
    expect(page.orderText()).toContain('The claim is adjourned generally with liberty to restore');
    check('adj-subjects', 'counterclaim');
    expect(page.orderText()).toContain('The counterclaim is adjourned generally with liberty to restore');
    expect(document.querySelector('[name="adj-subjects"][value="application"]')).toBeNull();

    check('adj-gen', 'oneoff');
    check('adj-gen', 'restore');
    typeDate('adj-gen-restore-date', '1', '3', '2027');
    const order = page.orderText();
    expect(order).toContain('The counterclaim is adjourned generally on condition that');
    expect(order).toContain('The Claimant may apply to restore the counterclaim if there is a breach');
    expect(order).toContain(
      'If no application to restore the counterclaim is made by 1 March 2027 the counterclaim shall stand as struck out'
    );
  });

  it('adjourns to a specific hearing with directions', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    expect(document.querySelector('[name="adj-when"]:checked')).toBeNull();

    // Filling in a listing option's date selects that option.
    typeDate('adj-hearing-date-specific', '1', '10', '2026');
    expect(control('[name="adj-when"][value="specific"]').checked).toBe(true);
    type('adj-specific-time', '10:30am');
    // Days, hours and minutes, as HMC and List Assist take a hearing's duration.
    type('adj-time-estimate-days', '3');
    type('adj-time-estimate-hours', '4');
    type('adj-time-estimate-minutes', '30');
    check('adj-directions', 'defence');
    typeDate('adj-defence-date', '15', '9', '2026');

    expect(page.orderText()).toBe(
      [
        'IT IS ORDERED THAT:',
        'The hearing is adjourned to 1 October 2026 at 10:30am with a time estimate of 3 days, 4 hours and 30 minutes. The hearing will be in person.',
        'The Defendant must, by 4pm on 15 September 2026, submit to the Court a defence.',
      ].join('\n')
    );

    // Conflicting directions are rejected with the answers kept.
    check('adj-directions', 'counterclaim');
    typeDate('adj-counterclaim-date', '15', '9', '2026');
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    const rejected = await app.post(PAGE, body);
    expect(rejected.status).toBe(400);
    await openPage(rejected.text);
    expect(control('#make-order-error-summary').textContent).toContain(
      'Select either defence or defence and any counterclaim, not both'
    );
    expect(control('#adj-directions-error').textContent).toContain('not both');
    expect(control('[name="adj-when"][value="specific"]').checked).toBe(true);
    expect(control('[name="adj-specific-time"]').value).toBe('10:30am');
    expect(control('[name="adj-directions"][value="counterclaim"]').checked).toBe(true);
  });

  it('writes the time of hearing the same way however the judge types it', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    typeDate('adj-hearing-date-specific', '1', '10', '2026');
    const heardAt = (time: string): string => {
      type('adj-specific-time', time);
      return /to 1 October 2026 at (.+?) with/.exec(page.orderText())![1];
    };
    expect(heardAt('14:30')).toBe('2:30pm');
    expect(heardAt('09.05')).toBe('9:05am');
    expect(heardAt('10:30 A.M.')).toBe('10:30am');
    expect(heardAt('2pm')).toBe('2pm');
    expect(heardAt('12:00')).toBe('midday');
    expect(heardAt('12am')).toBe('midnight');
    expect(heardAt('after lunch')).toBe('[hearing time not provided]');
  });

  it('adjourns to a specific date without a time', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    typeDate('adj-hearing-date-specific', '1', '10', '2026');
    type('adj-time-estimate-minutes', '30');
    expect(control('[name="adj-hearing-date-specific-day"]').required).toBe(true);
    expect(control('[name="adj-specific-time"]').required).toBe(false);
    expect(page.orderText()).toContain(
      'The hearing is adjourned to 1 October 2026 with a time estimate of 30 minutes. The hearing will be in person.'
    );
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });

  it('directs a defence and any counterclaim, then a reply, to the Court', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    check('adj-directions', 'counterclaim');
    typeDate('adj-counterclaim-date', '5', '1', '2027');
    check('adj-directions', 'claimant-reply');
    typeDate('adj-claimant-reply-date', '19', '1', '2027');
    expect(page.orderText().split('\n').slice(-2)).toEqual([
      'The Defendant must, by 4pm on 5 January 2027, submit to the Court a defence and any counterclaim. The Defendant must pay any Court fees due.',
      'The Claimant must, by 4pm on 19 January 2027, submit to the Court a defence to the counterclaim and any reply to the defence.',
    ]);
  });

  it('clears the listing options the judge leaves', async () => {
    await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    const day = (option: string): string => control(`[name="adj-hearing-date-${option}-day"]`).value;
    const pill = (option: string): HTMLButtonElement =>
      control<HTMLButtonElement>(`#adj-hearing-date-${option}-pills [data-date-pill-days="14"]`);

    pill('specific').click();
    type('adj-specific-time', '10:30am');
    expect(day('specific')).not.toBe('');

    // A quick date chooses its option, which keeps the date while the one left is cleared.
    pill('next-list').click();
    expect(control('[name="adj-when"][value="next-list"]').checked).toBe(true);
    expect([day('next-list') !== '', pill('next-list').getAttribute('aria-pressed')]).toEqual([true, 'true']);
    expect([day('specific'), pill('specific').getAttribute('aria-pressed')]).toEqual(['', 'false']);
    expect(control('[name="adj-specific-time"]').value).toBe('');

    check('adj-when', 'next-date');
    expect([day('next-list'), pill('next-list').getAttribute('aria-pressed')]).toEqual(['', 'false']);
  });

  it('holds the hearing in one format or none, and keeps none on a saved draft', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    check('adj-when', 'next-list');
    expect(page.orderText()).toContain('The hearing will be in person.');
    check('adj-format', 'video');
    expect(page.orderText()).toContain('The hearing will be by video.');
    check('adj-format', 'none');
    expect(page.orderText()).not.toContain('The hearing will be');
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);

    const reopened = await openPage((await app.get(PAGE)).text);
    expect(control('[name="adj-format"]:checked').value).toBe('none');
    expect(reopened.documentText()).not.toContain('The hearing will be');
  });

  it('asks for one format on a draft saved with two', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    selectTab('tab-adjournment');
    check('adj-type', 'further-hearing');
    typeDate('adj-hearing-date-next-list', '1', '10', '2026');
    type('adj-time-estimate-minutes', '30');
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);
    const { order } = submittedOrders()[0] as { order: { formData: Record<string, unknown> } };
    startWithOrder({ formData: { ...order.formData, 'adj-format': ['in-person', 'video'] } });

    const reopened = await openPage((await app.get(PAGE)).text);
    expect(document.querySelector('[name="adj-format"]:checked')).toBeNull();
    expect(reopened.documentText()).not.toContain('The hearing will be');
    const refused = await app.post(PAGE, reopened.body('SUBMIT_FOR_REVIEW'));
    expect(refused.status).toBe(400);
    const corrected = await openPage(refused.text);
    expect(control('#adj-format-error').textContent).toContain(
      'Select in person, video hearing, telephone or not specified'
    );
    check('adj-format', 'telephone');
    expect(corrected.documentText()).toContain('The hearing will be by telephone.');
    expect((await app.post(PAGE, corrected.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });

  it('adds current rent to the conditions only when the judge chooses it', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'generally');
    check('adj-gen', 'payments');
    type('adj-gen-payments-amount', '100');
    typeDate('adj-gen-payments-date', '1', '10', '2026');
    expect(page.orderText()).toContain(
      [
        'The claim is adjourned generally on condition that the Defendant makes the following payments towards any arrears:',
        'instalment payments to the Claimant of £100.00 every month, the first instalment to be paid on or before 1 October 2026;',
      ].join('\n')
    );

    uncheck('adj-gen', 'payments');
    check('adj-gen', 'oneoff');
    type('adj-gen-oneoff-amount', '500');
    typeDate('adj-gen-oneoff-date', '1', '10', '2026');
    expect(page.orderText()).toContain(
      'The claim is adjourned generally on condition that the Defendant makes the following payments towards any arrears:'
    );
    expect(page.orderText()).not.toContain('current rent');
  });

  it('adjourns generally on payment conditions with automatic strike out', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-adjournment');
    check('adj-type', 'generally');
    check('adj-gen', 'current-rent-plus');
    type('adj-gen-current-rent-plus-amount', '50');
    typeDate('adj-gen-current-rent-plus-date', '1', '10', '2026');
    check('adj-gen', 'restore');
    typeDate('adj-gen-restore-date', '1', '3', '2027');

    expect(page.orderText()).toBe(
      [
        'IT IS ORDERED THAT:',
        'The claim is adjourned generally on condition that the Defendant makes payment of current rent as it falls due together with the following payments towards any arrears:',
        'instalment payments to the Claimant of £50.00 every month, the first instalment to be paid on or before 1 October 2026;',
        'The Claimant may apply to restore the claim if there is a breach of such condition or conditions. This application shall be made on notice to all parties. The Claimant shall set out in such application details of the alleged breach or breaches and attach any evidence relied upon in support.',
        'If no application to restore the claim is made by 1 March 2027 the claim shall stand as struck out without further application or order of the Court.',
      ].join('\n')
    );

    // Without payment conditions the claim is simply adjourned with liberty to restore.
    uncheck('adj-gen', 'current-rent-plus');
    expect(page.orderText()).toContain(
      'The claim is adjourned generally with liberty to restore by application by any party on notice to all other parties. If no application is made by 4pm on 1 March 2027 the claim shall automatically be struck out without the need for any further application or order.'
    );
  });
});
