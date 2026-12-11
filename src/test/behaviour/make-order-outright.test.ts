import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  control,
  openPage,
  recordAttendance,
  submittedOrders,
  type,
  typeDate,
} from './harness';

import { judgmentsFromOrder, moneyJudgmentsRequest } from '@utils/moneyJudgments';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

describe('make an order: outright possession', () => {
  let app: TestApp;
  afterEach(() => app.close());

  it.each([
    ['someone who is not a judge', { judge: false }],
    ['anyone while its feature flag is off', { makeOrderEnabled: false }],
    ['a caseworker, whom CCD does not let make an order', { caseworker: true }],
  ])('does not exist for %s', async (_who, options) => {
    app = await bootApp(options);
    expect((await app.get(PAGE)).status).toBe(404);
  });

  it('serves the order templates to neither a citizen nor anyone while the flag is off', async () => {
    for (const options of [{ judge: false }, { makeOrderEnabled: false }]) {
      app = await bootApp(options);
      expect((await app.get('/docweave/templates')).status).toBe(404);
      await app.close();
    }
    app = await bootApp();
  });

  it("shows a judge XUI's judicial header, which XUI chooses from their role assignments", async () => {
    app = await bootApp();
    // The header renders in a shadow root, which jsdom does not attach.
    expect((await app.get(PAGE)).text).toContain('xui-header--judicial');
  });

  it("signs out through this service, as XUI's own script is not on the page", async () => {
    app = await bootApp();
    await openPage((await app.get(PAGE)).text);
    const header = document.querySelector<HTMLTemplateElement>('hmcts-xui-header template')!.content;
    const signOut = [...header.querySelectorAll('a, button')].find(link => link.textContent?.trim() === 'Sign out');
    expect(signOut?.getAttribute('href')).toBe('/logout');
  });

  it('offers a way back to the document from the arrears and interest behind a judgment total', async () => {
    app = await bootApp();
    await openPage((await app.get(PAGE)).text);
    check('outright-options', 'money-judgment');
    check('outright-mj-sections', 'arrears');
    type('outright-mj-arrears', '400');
    type('outright-mj-interest', '45');

    const fact = (): HTMLElement =>
      [...document.querySelectorAll<HTMLElement>('[data-generated-text]')].find(
        element => element.textContent === '445.00'
      )!;
    expect(fact().getAttribute('aria-description')).toBe('Arrears and interest');
    fact().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(document.activeElement?.id).toBe('outright-mj-arrears');
    expect(control('#outright-mj-amounts').nextElementSibling?.textContent).toBe('Return to document');
  });

  it('leaves the judgment total unknown while the interest is not an amount the order can take', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    check('outright-options', 'money-judgment');
    check('outright-mj-sections', 'arrears');
    type('outright-mj-arrears', '500');
    type('outright-mj-interest', '2,000,000,000');
    expect(page.orderText()).toContain(
      'There is judgment for the Claimant against the Defendant in the sum of £[amount not provided].'
    );
    type('outright-mj-interest', '');
    expect(page.orderText()).toContain(
      'There is judgment for the Claimant against the Defendant in the sum of £500.00.'
    );
  });

  /** An outright order with costs the claimant pays the defendant, and a payment plan. */
  function claimantPaysCostsWithPaymentPlan(): void {
    recordAttendance();
    check('outright-possession', 'forthwith');
    check('outright-grounds-type', 'mandatory');
    check('outright-options', 'money-judgment');
    check('outright-mj-sections', 'payment-plan');
    check('outright-mj-plan', 'lump');
    type('outright-mj-lump-amount', '100');
    typeDate('outright-mj-lump-date', '1', '10', '2026');
    check('costs', 'yes');
    check('costs-choice', 'cl-pay-def-summary');
    type('costs-cl-pay-def-summary-amount', '100');
  }

  it('has no payment plan for the defendant when the only sum is costs the claimant pays them', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    claimantPaysCostsWithPaymentPlan();

    const rejected = await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'));
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select judgment for arrears');
    expect(submittedOrders()).toEqual([]);
  });

  it('leaves the defendant costs out of the plan when the claimant pays them', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    claimantPaysCostsWithPaymentPlan();
    check('outright-mj-sections', 'arrears');
    type('outright-mj-arrears', '500');

    const text = page.orderText();
    expect(text).toContain('There is judgment for the Claimant against the Defendant in the sum of £500.00.');
    expect(text).toContain("The Claimant shall pay the Defendant's costs summarily assessed in the sum of £100.00.");
    expect(text).toContain(
      'The sums ordered above, other than costs, are to be paid by the Defendant to the Claimant by a payment of £100.00'
    );
    expect(text).not.toContain('The sums ordered above are');

    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
    // Court staff start from judgments that agree with the wording: the plan is the arrears', the costs paid the other way.
    const [submitted] = submittedOrders() as { order: { formData: Record<string, string | string[]> } }[];
    const sides = { claimants: ['claimant-id'], defendants: ['defendant-id'] };
    expect(moneyJudgmentsRequest(judgmentsFromOrder('OUTRIGHT_POSSESSION', submitted.order.formData, sides))).toEqual({
      costs: 'CLAIMANT_PAYS_SUMMARY',
      moneyJudgments: [
        expect.objectContaining({
          arrears: 500,
          costs: undefined,
          oneOffAmount: 100,
          debtors: ['defendant-id'],
          creditors: ['claimant-id'],
        }),
        expect.objectContaining({
          costs: 100,
          oneOffAmount: undefined,
          instalmentAmount: undefined,
          debtors: ['claimant-id'],
          creditors: ['defendant-id'],
        }),
      ],
    });
  });

  it('pays the arrears and the costs the defendant pays by the same plan', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    claimantPaysCostsWithPaymentPlan();
    check('outright-mj-sections', 'arrears');
    type('outright-mj-arrears', '500');
    check('costs-choice', 'def-pay-cl-summary');
    type('costs-def-pay-cl-summary-amount', '100');

    expect(page.orderText()).toContain(
      'The sums ordered above are to be paid by the Defendant to the Claimant by a payment of £100.00'
    );
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });

  it('words a pasted decimal comma as no amount, and a grouped amount as it was typed', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    check('costs', 'yes');
    check('costs-choice', 'def-pay-cl-fixed');
    type('costs-def-pay-cl-fixed-amount', '100,00');
    expect(page.orderText()).toContain("The Defendant shall pay the Claimant's fixed costs of £[amount not provided].");
    type('costs-def-pay-cl-fixed-amount', '1,250.00');
    expect(page.orderText()).toContain("The Defendant shall pay the Claimant's fixed costs of £1,250.00.");
    type('costs-def-pay-cl-fixed-amount', '12.50');
    expect(page.orderText()).toContain("The Defendant shall pay the Claimant's fixed costs of £12.50.");
  });

  it('takes the arrears from arrears today until the judge enters their own', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    check('outright-options', 'money-judgment');
    check('outright-mj-sections', 'arrears');
    // A keystroke alone fires input, so the preview must follow without a change event.
    const arrearsToday = control('[name="hearing-1-arrears-today"]');
    arrearsToday.value = '5000';
    arrearsToday.dispatchEvent(new Event('input', { bubbles: true }));
    expect(page.documentText()).toContain(
      'There is judgment for the Claimant against the Defendant in the sum of £5,000.00.'
    );
    expect(control('[name="suspended-arrears"]').value).toBe('5000');

    type('outright-mj-arrears', '4000');
    type('hearing-1-arrears-today', '6000');
    expect(control('[name="outright-mj-arrears"]').value).toBe('4000');
    expect(control('[name="suspended-arrears"]').value).toBe('6000');

    // A saved draft keeps the judge's own figure.
    const body = page.body();
    body.set('action', 'SAVE_DRAFT');
    expect((await app.post(PAGE, body)).status).toBe(302);
    await openPage((await app.get(PAGE)).text);
    type('hearing-1-arrears-today', '7000');
    expect(control('[name="outright-mj-arrears"]').value).toBe('4000');
    expect(control('[name="suspended-arrears"]').value).toBe('7000');
  });

  it('works out the daily rate for damages from the rent until the judge enters their own', async () => {
    app = await bootApp();
    await openPage((await app.get(PAGE)).text);
    type('hearing-1-rent-frequency', 'WEEKLY');
    type('hearing-1-current-rent', '102.50');
    expect(control('[name="outright-use-occupation-rate"]').value).toBe('14.64');
    type('hearing-1-rent-frequency', 'MONTHLY');
    expect(control('[name="outright-use-occupation-rate"]').value).toBe('3.37');

    type('outright-use-occupation-rate', '15');
    type('hearing-1-current-rent', '900');
    expect(control('[name="outright-use-occupation-rate"]').value).toBe('15');
  });

  it('leaves out possession and grounds until the judge chooses them', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    expect(page.orderText()).toBe('IT IS ORDERED THAT:');
    check('outright-possession', 'forthwith');
    expect(page.orderText()).toContain('to the Claimant immediately.');
    expect(page.orderText()).not.toContain('grounds');
    check('outright-grounds-type', 'mandatory');
    expect(page.orderText()).toContain('This order for possession was made on mandatory grounds.');
  });

  it('gives possession 14 days after the hearing unless the judge chooses 28 or 42 days or a date of their own', async () => {
    // The order is made at the hearing on 13 October 2026.
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    const pill = (days: number): HTMLButtonElement =>
      control<HTMLButtonElement>(`#outright-by-date-pills [data-date-pill-days="${days}"]`);

    check('outright-possession', 'by');
    expect(page.orderText()).toContain('on or before 27 October 2026.');

    pill(28).click();
    expect(page.orderText()).toContain('on or before 10 November 2026.');
    pill(42).click();
    expect(page.orderText()).toContain('on or before 24 November 2026.');

    // A date of the judge's own, past or future, is not overwritten.
    typeDate('outright-by-date', '1', '9', '2026');
    expect(page.orderText()).toContain('on or before 1 September 2026.');
    check('outright-possession', 'forthwith');
    check('outright-possession', 'by');
    expect(page.orderText()).toContain('on or before 1 September 2026.');
  });

  it('counts the quick possession dates from the hearing the judge chooses to make the order at', async () => {
    app = await bootApp({ hearings: [{ id: 2, date: '2026-11-20T14:00:00', caseFacts: {} }] });
    const page = await openPage((await app.get(PAGE)).text);
    check('outright-possession', 'by');
    expect(page.orderText()).toContain('on or before 27 October 2026.');
    check('made-at', '2');
    expect(page.orderText()).toContain('on or before 4 December 2026.');

    // Moves again from there, but a date of the judge's own stays as they gave it.
    check('made-at', '1');
    expect(page.orderText()).toContain('on or before 27 October 2026.');
    typeDate('outright-by-date', '1', '11', '2026');
    check('made-at', '2');
    expect(page.orderText()).toContain('on or before 1 November 2026.');

    // Even a typed date that a quick date would have given, 28 days after the first hearing.
    check('made-at', '1');
    typeDate('outright-by-date', '10', '11', '2026');
    check('made-at', '2');
    expect(page.orderText()).toContain('on or before 10 November 2026.');
  });

  it('requires judgment for arrears with a money judgment, and the payment terms only if the judge gives them', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    check('outright-possession', 'forthwith');
    check('outright-grounds-type', 'mandatory');
    check('outright-options', 'money-judgment');
    check('outright-mj-sections', 'payment-plan');
    check('outright-mj-plan', 'instalments');
    type('outright-mj-inst-amount', '50');
    typeDate('outright-mj-inst-date', '8', '10', '2026');
    const rejected = await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'));
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select judgment for arrears');
  });

  it('lets the judge edit the costs wording, keeping only the amount as the form gives it', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    check('outright-possession', 'forthwith');
    check('costs', 'yes');
    check('costs-choice', 'def-pay-cl-fixed');
    type('costs-def-pay-cl-fixed-amount', '300');
    const clause = [...document.querySelectorAll('#order-editor .ProseMirror li p')].find(paragraph =>
      paragraph.textContent?.includes('fixed costs')
    )!;
    const wording = [...clause.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
    expect(wording?.textContent).toBe("The Defendant shall pay the Claimant's fixed costs of £");

    // As typing does, this changes the text on the page, which the editor then reads.
    wording!.textContent = "The Defendant shall pay the Claimant's fixed costs of the claim of £";
    await new Promise(resolve => setTimeout(resolve, 50));
    type('costs-def-pay-cl-fixed-amount', '350');
    expect(page.documentText()).toContain(
      "The Defendant shall pay the Claimant's fixed costs of the claim of £350.00."
    );
  });

  it('gives possession by a day, and by a time on it only if the judge gives one', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    check('outright-possession', 'by');
    typeDate('outright-by-date', '1', '10', '2026');
    expect(control('[name="outright-by-time"]').value).toBe('');
    expect(page.orderText()).toContain('on or before 1 October 2026.');

    type('outright-by-time', '10:30');
    expect(page.orderText()).toContain('on or before 10:30am on 1 October 2026.');
    type('outright-by-time', '');
    expect(page.orderText()).toContain('on or before 1 October 2026.');

    type('outright-by-time', '25:00');
    check('outright-grounds-type', 'mandatory');
    const rejected = await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'));
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Enter a valid time possession is ordered by, like 16:00');
  });

  it('keeps a time the judge cleared when the draft is opened again', async () => {
    app = await bootApp({
      order: {
        id: 'order-saved',
        version: 1,
        orderType: 'OUTRIGHT_POSSESSION',
        formData: { 'outright-possession': 'by', 'outright-by-time': '' },
      },
    });
    await openPage((await app.get(`${PAGE}?orderId=order-saved`)).text);
    expect(control('[name="outright-by-time"]').value).toBe('');
  });

  it('starts a blank draft, builds the order from the form and sends it for review', async () => {
    app = await bootApp();
    const response = await app.get(PAGE);
    expect(response.status).toBe(200);
    const page = await openPage(response.text);

    expect(document.querySelector('h1')?.textContent).toContain('Make an order');
    expect(document.body.textContent).toContain('10 Test Street, Bristol, BS1 1AA');
    expect(document.body.textContent).toContain('Example Housing vs Alex Example');
    expect(control('[name="hearing-1-current-rent"]').value).toBe('750');
    // The judge works out the arrears on issue for themselves, even if pcs-api sends the claim's.
    expect(control('[name="hearing-1-arrears-issue"]').value).toBe('');
    expect(control('[name="hearing-1-date-tenancy-day"]').value).toBe('9');
    expect(control('[name="hearing-1-date-tenancy-month"]').value).toBe('1');
    expect(control('[name="hearing-1-date-tenancy-year"]').value).toBe('2024');

    check('claimant-claimant-id-attendance', 'solicitor');
    type('claimant-claimant-id-name', 'Sam Solicitor');
    check('defendant-defendant-id-attendance', 'not-present');
    check('outright-possession', 'by');
    typeDate('outright-by-date', '1', '10', '2026');
    check('outright-grounds-type', 'mandatory');
    type('outright-grounds-details', 'Ground 8');
    check('outright-options', 'money-judgment');
    check('outright-mj-sections', 'arrears');
    type('outright-mj-arrears', '2,400');
    type('outright-mj-interest', '100');
    check('outright-mj-sections', 'payment-plan');
    check('outright-mj-plan', 'instalments');
    type('outright-mj-inst-amount', '50');
    type('outright-mj-inst-freq', 'weekly');
    typeDate('outright-mj-inst-date', '8', '10', '2026');
    check('costs', 'yes');
    check('costs-choice', 'def-pay-cl-fixed');

    // A costs order with no amount is not ready for review.
    const incomplete = page.body();
    incomplete.set('action', 'SUBMIT_FOR_REVIEW');
    const rejected = await app.post(PAGE, incomplete);
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Enter a valid costs amount');
    type('costs-def-pay-cl-fixed-amount', '300');

    expect(page.orderText()).toBe(
      [
        'The Court heard from Sam Solicitor, the solicitor for the Claimant and the Defendant did not attend.',
        'IT IS ORDERED THAT:',
        'The Defendant must leave and give up possession of 10 Test Street, Bristol, BS1 1AA to the Claimant on or before 1 October 2026.',
        'This order for possession was made on mandatory grounds, namely Ground 8.',
        'There is judgment for the Claimant against the Defendant in the sum of £2,500.00.',
        "The Defendant shall pay the Claimant's fixed costs of £300.00.",
        'The sums ordered above are to be paid by the Defendant to the Claimant by payments of £50.00 every week, the first payment to be made on or before 8 October 2026.',
      ].join('\n')
    );

    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    const submitted = await app.post(PAGE, body);
    expect(submitted.status).toBe(302);
    expect(submitted.location).toBe(`${PAGE}/sent-for-review`);
  });
});
