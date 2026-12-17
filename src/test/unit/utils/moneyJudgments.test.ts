import {
  blankJudgment,
  judgmentsFromOrder,
  moneyJudgmentRows,
  moneyJudgmentsRequest,
  validateMoneyJudgments,
} from '@utils/moneyJudgments';

const sides = { claimants: ['c1'], defendants: ['d1', 'd2'] };

describe('moneyJudgments', () => {
  it('starts an outright order from the judge’s judgment for arrears against all the defendants, without the costs it orders', () => {
    const answers = judgmentsFromOrder(
      'OUTRIGHT_POSSESSION',
      {
        'outright-options': ['money-judgment'],
        'outright-mj-sections': ['arrears', 'payment-plan'],
        'outright-mj-arrears': '2,450',
        'outright-mj-interest': '12.50',
        'outright-mj-plan': ['lump', 'instalments'],
        'outright-mj-lump-amount': '100',
        'outright-mj-lump-date-day': '1',
        'outright-mj-lump-date-month': '12',
        'outright-mj-lump-date-year': '2026',
        'outright-mj-inst-amount': '50',
        'outright-mj-inst-freq': 'monthly',
        'outright-mj-inst-date-day': '1',
        'outright-mj-inst-date-month': '1',
        'outright-mj-inst-date-year': '2027',
        costs: 'yes',
        'costs-choice': 'def-pay-cl-fixed',
        'costs-def-pay-cl-fixed-amount': '355',
      },
      sides
    );

    expect(moneyJudgmentsRequest(answers)).toEqual({
      moneyJudgments: [
        {
          arrears: 2450,
          otherAmount: 12.5,
          oneOffAmount: 100,
          oneOffDate: '2026-12-01',
          instalmentAmount: 50,
          instalmentFrequency: 'MONTHLY',
          firstInstalmentDate: '2027-01-01',
          suspended: false,
          debtors: ['d1', 'd2'],
          creditors: ['c1'],
        },
      ],
    });
    expect(validateMoneyJudgments(answers)).toEqual([]);
  });

  it('suspends a suspended order’s judgment on the same terms, and makes no judgment of the costs an order makes', () => {
    const suspended = judgmentsFromOrder(
      'SUSPENDED_POSSESSION',
      {
        'suspended-options': ['money-judgment-arrears'],
        'suspended-arrears': '900',
        'suspended-mj-same-terms': 'yes',
        costs: 'yes',
        'costs-choice': 'def-pay-cl-summary',
        'costs-def-pay-cl-summary-amount': '200',
        'costs-same-terms': 'yes',
      },
      sides
    );
    expect(suspended.judgments.map(judgment => [judgment.arrears, judgment.suspended])).toEqual([['900', true]]);

    const claimantPays = judgmentsFromOrder(
      'ADJOURNMENT',
      { costs: 'yes', 'costs-choice': 'cl-pay-def-summary', 'costs-cl-pay-def-summary-amount': '75' },
      sides
    );
    expect(claimantPays).toEqual({ hasMoneyJudgments: 'no', judgments: [] });
  });

  it('makes no judgment where the judge made none', () => {
    expect(judgmentsFromOrder('OUTRIGHT_POSSESSION', { 'outright-possession': 'forthwith' }, sides)).toEqual({
      hasMoneyJudgments: 'no',
      judgments: [],
    });
    expect(moneyJudgmentsRequest({ hasMoneyJudgments: 'no', judgments: [] })).toEqual({ moneyJudgments: [] });
  });

  it('asks who pays and is paid each judgment, its sum, and each way it is paid in full', () => {
    expect(validateMoneyJudgments({ judgments: [] }).map(issue => issue.message)).toEqual([
      'Add the money judgments the order makes, or select that it makes none',
    ]);

    const incomplete = {
      ...blankJudgment(sides),
      debtors: [],
      creditors: [],
      oneOffAmount: '10',
      instalmentAmount: 'lots',
    };
    const overlapping = { ...blankJudgment(sides), creditors: ['d1'], arrears: '10' };
    expect(
      validateMoneyJudgments({ hasMoneyJudgments: 'yes', judgments: [incomplete, overlapping] }).map(issue => [
        issue.id,
        issue.message,
      ])
    ).toEqual([
      ['judgment-1-debtors', 'Select who must pay money judgment 1'],
      ['judgment-1-creditors', 'Select who is paid money judgment 1'],
      ['judgment-1-amounts', 'Enter at least one amount for money judgment 1'],
      ['judgment-1-one-off-date-day', 'Enter a real date the one-off payment is due for money judgment 1'],
      ['judgment-1-instalment-amount', 'Enter a valid instalment for money judgment 1'],
      ['judgment-1-instalment-frequency', 'Select how often instalments of money judgment 1 are paid'],
      ['judgment-1-first-instalment-date-day', 'Enter a real date the first instalment is due for money judgment 1'],
      ['judgment-2-creditors', 'A party cannot both pay and be paid money judgment 2'],
    ]);
  });

  it('refuses a decimal comma in a sum court staff record, and records a grouped sum as typed', () => {
    const ambiguous = { ...blankJudgment(sides), arrears: '12,50', otherAmount: '100,00' };
    expect(
      validateMoneyJudgments({ hasMoneyJudgments: 'yes', judgments: [ambiguous] }).map(issue => issue.message)
    ).toEqual([
      'Enter a valid arrears for money judgment 1',
      'Enter a valid interest or other sum for money judgment 1',
    ]);

    const grouped = { ...blankJudgment(sides), arrears: '1,000.50', otherAmount: '12.50' };
    const answers = { hasMoneyJudgments: 'yes' as const, judgments: [grouped] };
    expect(validateMoneyJudgments(answers)).toEqual([]);
    expect(moneyJudgmentsRequest(answers).moneyJudgments).toEqual([
      expect.objectContaining({ arrears: 1000.5, otherAmount: 12.5 }),
    ]);
  });

  it('asks for the rest of the instalment terms when only how often is given', () => {
    const judgment = { ...blankJudgment(sides), arrears: '10', instalmentFrequency: 'WEEKLY' };
    expect(validateMoneyJudgments({ hasMoneyJudgments: 'yes', judgments: [judgment] }).map(issue => issue.id)).toEqual([
      'judgment-1-instalment-amount',
      'judgment-1-first-instalment-date-day',
    ]);
  });

  it('says the date after a one-off payment is for the balance', () => {
    const judgment = {
      ...blankJudgment(sides),
      arrears: '900',
      oneOffAmount: '100',
      oneOffDate: { day: '1', month: '12', year: '2026' },
      payBy: { day: '1', month: '6', year: '2027' },
    };
    expect(moneyJudgmentRows({ hasMoneyJudgments: 'yes', judgments: [judgment] }, id => id)[1][1]).toEqual(
      expect.arrayContaining(['One-off payment: £100.00 by 1 December 2026', 'Balance by 1 June 2027'])
    );
  });

  it('lists each judgment to check, naming its parties', () => {
    const names: Record<string, string> = {
      c1: 'Claimant 1: Housing Ltd',
      d1: 'Defendant 1: Jo',
      d2: 'Defendant 2: Sam',
    };
    expect(
      moneyJudgmentRows(
        {
          hasMoneyJudgments: 'yes',
          judgments: [
            {
              ...blankJudgment(sides),
              arrears: '900',
              payBy: { day: '1', month: '3', year: '2027' },
              suspended: true,
            },
          ],
        },
        id => names[id]
      )
    ).toEqual([
      ['Does the order make a money judgment?', ['Yes']],
      [
        'Money judgment 1',
        [
          'Paid by: Defendant 1: Jo, Defendant 2: Sam',
          'Paid to: Claimant 1: Housing Ltd',
          'Arrears: £900.00',
          'To be paid in full by 1 March 2027',
          'Enforcement suspended on the terms of the possession order',
        ],
      ],
    ]);
  });
});
