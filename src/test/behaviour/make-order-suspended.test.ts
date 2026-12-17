import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  control,
  openPage,
  recordAttendance,
  selectTab,
  type,
  typeDate,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

describe('make an order: suspended possession', () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp();
  });
  afterEach(() => app.close());

  it('suspends possession on the current rent alone when no payments are chosen, with no arrears needed', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-suspended');
    typeDate('suspended-by-date', '1', '12', '2026');
    type('suspended-arrears', '');

    expect(page.orderText()).toBe(
      [
        'IT IS ORDERED THAT:',
        'The Defendant must leave and give up possession of 10 Test Street, Bristol, BS1 1AA to the Claimant on or before 1 December 2026.',
        'The Claimant may not enforce the possession order for as long as the Defendant pays the current rent when it is due.',
        'Once the Defendant has paid all the sums ordered, the Claimant may no longer enforce this order.',
      ].join('\n')
    );

    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, body)).status).toBe(302);
  });

  it('names standalone arrears in the condition, and needs arrears only for a money judgment', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-suspended');
    type('suspended-arrears', '900');
    check('suspended-payment-terms', 'one-off');
    type('suspended-oneoff-amount', '300');
    typeDate('suspended-oneoff-date', '1', '10', '2026');
    expect(page.orderText()).toContain(
      [
        'for as long as the Defendant pays the current rent when it is due and makes the following payments towards the arrears of £900.00:',
        'payment of £300.00 to the Claimant by 1 October 2026;',
        'Once the Defendant has paid',
      ].join('\n')
    );

    recordAttendance();
    const submit = async (changes: Record<string, string>): Promise<{ status: number; text: string }> => {
      const body = page.body();
      body.set('action', 'SUBMIT_FOR_REVIEW');
      for (const [name, answer] of Object.entries(changes)) {
        body.set(name, answer);
      }
      return app.post(PAGE, body);
    };
    const invalid = await submit({ 'suspended-arrears': 'lots' });
    expect(invalid.status).toBe(400);
    expect(invalid.text).toContain('Enter valid arrears');
    const judgmentWithout = await submit({ 'suspended-arrears': '', 'suspended-options': 'money-judgment-arrears' });
    expect(judgmentWithout.status).toBe(400);
    expect(judgmentWithout.text).toContain('Enter valid arrears for the money judgment');
    const oneOffWithout = await submit({ 'suspended-oneoff-amount': '' });
    expect(oneOffWithout.status).toBe(400);
    expect(oneOffWithout.text).toContain('Enter a valid one-off payment amount');
    expect((await submit({ 'suspended-arrears': '' })).status).toBe(302);
  });

  it('suspends possession, the money judgment and costs on payment terms', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-suspended');
    expect(control('#order-type').value).toBe('SUSPENDED_POSSESSION');
    expect(document.querySelector('[name="suspended-options"][value="use-occupation"]')).toBeNull();
    expect(document.querySelector('[name="suspended-options"][value="transfer-high-court"]')).toBeNull();
    // 14 days after the hearing on 13 October 2026.
    expect(control('[name="suspended-by-date-day"]').value).toBe('27');
    expect(control('[name="suspended-by-date-month"]').value).toBe('10');
    expect(control('[name="suspended-by-date-year"]').value).toBe('2026');

    typeDate('suspended-by-date', '1', '12', '2026');
    type('suspended-arrears', '1200');
    check('suspended-payment-terms', 'instalments');
    type('suspended-instalment-amount', '100');
    typeDate('suspended-instalment-date', '1', '11', '2026');
    check('suspended-options', 'money-judgment-arrears');
    check('suspended-options', 'warrant-on-notice');
    check('costs', 'yes');
    check('costs-choice', 'def-pay-cl-fixed');
    type('costs-def-pay-cl-fixed-amount', '250');

    expect(page.orderText()).toBe(
      [
        'IT IS ORDERED THAT:',
        'The Defendant must leave and give up possession of 10 Test Street, Bristol, BS1 1AA to the Claimant on or before 1 December 2026.',
        'The Claimant may not enforce the possession order for as long as the Defendant pays the current rent when it is due and makes the following payments, first towards the arrears and then towards the costs order:',
        'payments of £100.00 to the Claimant every month, the first payment to be made on or before 1 November 2026;',
        'Judgment is entered for the Claimant against the Defendant in the sum of £1,200.00. The judgment may not be enforced while the Defendant makes the required payments set out above.',
        "The Defendant shall pay the Claimant's fixed costs of £250.00. This order for costs may not be enforced while the Defendant makes the required payments set out above.",
        'Once the Defendant has paid all the sums ordered, the Claimant may no longer enforce this order.',
        'Any application for a warrant of possession must be heard on notice to all parties unless the Court orders otherwise.',
      ].join('\n')
    );
    // Looking at another order type and coming back keeps the costs and their suspension.
    const suspendedOrder = page.orderText();
    selectTab('tab-outright');
    expect(page.orderText()).not.toContain('suspended');
    selectTab('tab-suspended');
    expect(page.orderText()).toBe(suspendedOrder);
    expect(page.documentText()).toBe(suspendedOrder);

    // Adding a one-off payment puts it first, and the instalments pay the balance.
    check('suspended-payment-terms', 'one-off');
    type('suspended-oneoff-amount', '500');
    typeDate('suspended-oneoff-date', '1', '10', '2026');
    expect(page.orderText()).toContain(
      [
        'first towards the arrears and then towards the costs order:',
        'payment of £500.00 to the Claimant by 1 October 2026;',
        'and the balance by payments of £100.00 to the Claimant every month, the first payment to be made on or before 1 November 2026;',
      ].join('\n')
    );

    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    const submitted = await app.post(PAGE, body);
    expect(submitted.status).toBe(302);
    expect(submitted.location).toBe(`${PAGE}/sent-for-review`);
  });

  it('suspends a money judgment and costs with possession unless the judge unticks them, and keeps that on a draft', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-suspended');
    const costsQuestion = (): HTMLElement => control('[data-costs-suspension]');
    const judgmentSuspended =
      'The judgment may not be enforced while the Defendant makes the required payments set out above.';
    const costsSuspended =
      'This order for costs may not be enforced while the Defendant makes the required payments set out above.';
    type('suspended-arrears', '900');
    check('suspended-options', 'money-judgment-arrears');
    check('costs', 'yes');
    expect(costsQuestion().hidden).toBe(true);
    check('costs-choice', 'def-pay-cl-summary');
    type('costs-def-pay-cl-summary-amount', '200');
    expect(costsQuestion().hidden).toBe(false);
    expect(page.orderText()).toContain(judgmentSuspended);
    expect(page.orderText()).toContain(costsSuspended);
    // With no payments set, the condition names what is suspended with possession.
    expect(page.orderText()).toContain('when it is due and pays the money judgment and the costs order.');

    control('[name="suspended-mj-same-terms"]').click();
    expect(page.orderText()).not.toContain(judgmentSuspended);
    expect(page.orderText()).toContain('when it is due and pays the costs order.');
    control('[name="costs-same-terms"]').click();
    expect(page.orderText()).not.toContain('may not be enforced while');
    expect(page.orderText()).toContain('when it is due.');

    check('suspended-payment-terms', 'one-off');
    expect(page.orderText()).toContain('makes the following payments towards the arrears:');
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);
    const reopened = await openPage((await app.get(PAGE)).text);
    expect(reopened.orderText()).toContain('costs summarily assessed in the sum of £200.00.');
    expect(reopened.orderText()).not.toContain('may not be enforced while');

    // Only the claimant's costs can be suspended with possession.
    control('[name="costs-same-terms"]').click();
    expect(reopened.orderText()).toContain(costsSuspended);
    check('costs-choice', 'cl-pay-def-summary');
    expect(costsQuestion().hidden).toBe(true);
    expect(reopened.orderText()).not.toContain('may not be enforced while');
  });

  it('takes instalments every week, fortnight or month', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-suspended');
    type('suspended-arrears', '1200');
    check('suspended-payment-terms', 'instalments');
    type('suspended-instalment-amount', '100');
    typeDate('suspended-instalment-date', '1', '11', '2026');
    expect(
      [...control<HTMLSelectElement>('[name="suspended-instalment-frequency"]').options].map(option => option.text)
    ).toEqual(['Weekly', 'Fortnightly', 'Monthly']);

    type('suspended-instalment-frequency', 'fortnightly');
    expect(page.orderText()).toContain('payments of £100.00 to the Claimant every fortnight, the first payment');

    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, body)).status).toBe(302);
    body.set('suspended-instalment-frequency', 'yearly');
    const rejected = await app.post(PAGE, body);
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select weekly, fortnightly or monthly payments');
  });

  it('treats a money judgment and an adjourned money claim as alternatives', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    selectTab('tab-suspended');
    const judgment = control('[name="suspended-options"][value="money-judgment-arrears"]');
    const adjourned = control('[name="suspended-options"][value="money-claim-adjourned"]');
    const sameTerms = control('[name="suspended-mj-same-terms"]');
    expect(sameTerms.disabled).toBe(true);
    expect(document.querySelector(`label[for="${adjourned.id}"]`)?.textContent?.trim()).toBe(
      'Money claim adjourned generally'
    );

    check('suspended-options', 'money-judgment-arrears');
    expect(sameTerms.disabled).toBe(false);

    check('suspended-options', 'money-claim-adjourned');
    expect(judgment.checked).toBe(false);
    expect(adjourned.checked).toBe(true);
    expect(sameTerms.disabled).toBe(true);
    expect(page.orderText()).toContain('The money claim is adjourned generally.');
  });
});
