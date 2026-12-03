import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  control,
  futureDate,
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
    type('suspended-by-time', '');
    type('suspended-arrears', '');

    expect(page.orderText()).toBe(
      [
        'IT IS ORDERED THAT:',
        'The Defendant must leave and give up possession of 10 Test Street, Bristol, BS1 1AA to the Claimant on or before 1 December 2026.',
        'The Claimant may not enforce the possession order or any money judgment or costs order suspended on the same terms for as long as the Defendant pays the current rent when it is due and pays any money judgment or costs order suspended on those terms.',
        'Any payments made by the Defendant in addition to the current rent will first reduce the rent arrears and then any costs order suspended on those terms.',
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
        'for as long as the Defendant pays the current rent when it is due and makes the payments listed below towards the arrears of £900.00 and any costs order.',
        'payment of £300.00 to the Claimant by 1 October 2026;',
        'Any payments made by the Defendant',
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
    const column = control('[data-suspended-costs-column]');
    expect(column.hidden).toBe(true);

    selectTab('tab-suspended');
    expect(control('#order-type').value).toBe('SUSPENDED_POSSESSION');
    expect(document.querySelector('[name="suspended-options"][value="use-occupation"]')).toBeNull();
    expect(document.querySelector('[name="suspended-options"][value="transfer-high-court"]')).toBeNull();
    expect(column.hidden).toBe(false);
    const fortnight = futureDate(14);
    expect(control('[name="suspended-by-date-day"]').value).toBe(fortnight.day);
    expect(control('[name="suspended-by-date-month"]').value).toBe(fortnight.month);
    expect(control('[name="suspended-by-date-year"]').value).toBe(fortnight.year);

    typeDate('suspended-by-date', '1', '12', '2026');
    type('suspended-arrears', '1200');
    check('suspended-payment-terms', 'instalments');
    type('suspended-instalment-amount', '100');
    typeDate('suspended-instalment-date', '1', '11', '2026');
    check('suspended-options', 'money-judgment-arrears');
    check('suspended-mj-same-terms', 'yes');
    check('suspended-options', 'warrant-on-notice');
    check('costs', 'yes');
    check('costs-choice', 'fixed-same-terms');
    type('costs-fixed-same-terms-amount', '250');

    expect(page.orderText()).toBe(
      [
        'IT IS ORDERED THAT:',
        'The Defendant must leave and give up possession of 10 Test Street, Bristol, BS1 1AA to the Claimant on or before 4pm on 1 December 2026.',
        'Judgment is entered for the Claimant against the Defendant in the sum of £1,200.00. Enforcement of the money judgment is suspended on the same terms as the possession order.',
        'The Claimant may not enforce the possession order or any money judgment or costs order suspended on the same terms for as long as the Defendant pays the current rent when it is due and makes the payments listed below towards the arrears and any costs order.',
        'payments of £100.00 to the Claimant every month, the first instalment to be paid on or before 1 November 2026;',
        'Any payments made by the Defendant in addition to the current rent will first reduce the rent arrears and then any costs order suspended on those terms.',
        'Once the Defendant has paid all the sums ordered, the Claimant may no longer enforce this order.',
        "The Defendant shall pay the Claimant's fixed costs of £250.00. Enforcement of this costs order is suspended on the same terms as the possession order.",
        'Any application for a warrant of possession must be heard on notice to all parties unless the Court orders otherwise.',
      ].join('\n')
    );
    // The allocation takes no number: the condition is paragraph 3 and the end of enforcement paragraph 4, as the
    // document's lists number on from one another.
    const snapshot = JSON.parse(control<HTMLTextAreaElement>('#order-document').value);
    expect(
      snapshot.current.content
        .map((node: { type: string; content?: unknown[] }) =>
          node.type === 'ordered_list' ? `list of ${node.content?.length}` : node.type
        )
        .slice(-3)
    ).toEqual(['list of 3', 'paragraph', 'list of 3']);

    // Looking at another order type and coming back keeps the costs and their suspension.
    const suspendedOrder = page.orderText();
    selectTab('tab-outright');
    expect(control('[name="costs-choice"][value="fixed-same-terms"]').disabled).toBe(true);
    selectTab('tab-suspended');
    expect(control('[name="costs-choice"][value="fixed-same-terms"]').checked).toBe(true);
    expect(page.orderText()).toBe(suspendedOrder);
    expect(page.documentText()).toBe(suspendedOrder);

    // Adding a one-off payment puts it first, and the instalments pay the balance.
    check('suspended-payment-terms', 'one-off');
    type('suspended-oneoff-amount', '500');
    typeDate('suspended-oneoff-date', '1', '10', '2026');
    expect(page.orderText()).toContain(
      [
        'towards the arrears and any costs order.',
        'payment of £500.00 to the Claimant by 1 October 2026;',
        'and the balance by payments of £100.00 to the Claimant every month, the first instalment to be paid on or before 1 November 2026;',
      ].join('\n')
    );

    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    const submitted = await app.post(PAGE, body);
    expect(submitted.status).toBe(302);
    expect(submitted.location).toBe(`${PAGE}/sent-for-review`);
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
    expect(page.orderText()).toContain('payments of £100.00 to the Claimant every fortnight, the first instalment');

    recordAttendance();
    const body = page.body();
    body.set('action', 'SUBMIT_FOR_REVIEW');
    expect((await app.post(PAGE, body)).status).toBe(302);
    body.set('suspended-instalment-frequency', 'yearly');
    const rejected = await app.post(PAGE, body);
    expect(rejected.status).toBe(400);
    expect(rejected.text).toContain('Select weekly, fortnightly or monthly instalments');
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
    check('suspended-mj-same-terms', 'yes');

    check('suspended-options', 'money-claim-adjourned');
    expect(judgment.checked).toBe(false);
    expect(adjourned.checked).toBe(true);
    expect(sameTerms.disabled).toBe(true);
    expect(sameTerms.checked).toBe(false);
    expect(page.orderText()).toContain('The money claim is adjourned generally.');
  });
});
