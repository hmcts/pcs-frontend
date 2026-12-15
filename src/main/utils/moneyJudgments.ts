import { formatDate, formatMoney, parseDate, parseMoney } from '@utils/makeOrderFormat';
import type { FormData } from '@utils/orderCase';
import { all, first } from '@utils/orderOutcome';

/*
 * The money judgments an order makes, as court staff record them when they issue it: who owes each sum and who is
 * owed it, the sums, and how they are paid. For an order its form generated they start from the judge's money
 * judgment; for one the judge wrote, from nothing. Costs are not a money judgment: what an order says about them is
 * only in its form.
 */

export interface Option {
  value: string;
  text: string;
}

export const FREQUENCIES: readonly Option[] = [
  { value: 'WEEKLY', text: 'Weekly' },
  { value: 'FORTNIGHTLY', text: 'Fortnightly' },
  { value: 'MONTHLY', text: 'Monthly' },
];

export const MAX_MONEY_JUDGMENTS = 10;

export interface DateAnswer {
  day: string;
  month: string;
  year: string;
}

/** A money judgment as the page shows it, each answer as typed. */
export interface MoneyJudgmentAnswer {
  debtors: string[];
  creditors: string[];
  arrears: string;
  otherAmount: string;
  oneOffAmount: string;
  oneOffDate: DateAnswer;
  payBy: DateAnswer;
  instalmentAmount: string;
  instalmentFrequency: string;
  firstInstalmentDate: DateAnswer;
  suspended: boolean;
}

export interface MoneyJudgmentsAnswers {
  /** Yes once there is a judgment; no once court staff confirm the order makes none. */
  hasMoneyJudgments?: 'yes' | 'no';
  judgments: MoneyJudgmentAnswer[];
}

/** The case's parties by side, by id. */
export interface Sides {
  claimants: string[];
  defendants: string[];
}

interface Issue {
  id: string;
  message: string;
}

const BLANK_DATE: DateAnswer = { day: '', month: '', year: '' };

/** A judgment to fill in: against all the defendants, in favour of all the claimants, as most are. */
export function blankJudgment(sides: Sides): MoneyJudgmentAnswer {
  return {
    debtors: [...sides.defendants],
    creditors: [...sides.claimants],
    arrears: '',
    otherAmount: '',
    oneOffAmount: '',
    oneOffDate: { ...BLANK_DATE },
    payBy: { ...BLANK_DATE },
    instalmentAmount: '',
    instalmentFrequency: '',
    firstInstalmentDate: { ...BLANK_DATE },
    suspended: false,
  };
}

// The judge's make order form, as it holds its answers.

function dateOf(formData: FormData, prefix: string): DateAnswer {
  const [day, month, year] = ['day', 'month', 'year'].map(part => first(formData[`${prefix}-${part}`]));
  return { day, month, year };
}

/**
 * The money judgments an order its form generated makes, from the judge's answers for its type, for court staff to
 * check: the money judgment the judge chose to make, if any. The order's costs are not a money judgment.
 */
export function judgmentsFromOrder(orderType: string, formData: FormData, sides: Sides): MoneyJudgmentsAnswers {
  const judgments: MoneyJudgmentAnswer[] = [];
  if (orderType === 'OUTRIGHT_POSSESSION' && all(formData['outright-options']).includes('money-judgment')) {
    const sections = all(formData['outright-mj-sections']);
    const plan = sections.includes('payment-plan') ? all(formData['outright-mj-plan']) : [];
    const lump = plan.includes('lump');
    const instalments = plan.includes('instalments');
    judgments.push({
      ...blankJudgment(sides),
      arrears: sections.includes('arrears') ? first(formData['outright-mj-arrears']) : '',
      otherAmount: sections.includes('arrears') ? first(formData['outright-mj-interest']) : '',
      oneOffAmount: lump ? first(formData['outright-mj-lump-amount']) : '',
      oneOffDate: lump ? dateOf(formData, 'outright-mj-lump-date') : { ...BLANK_DATE },
      payBy:
        lump && all(formData['outright-mj-balance']).includes('yes')
          ? dateOf(formData, 'outright-mj-balance-date')
          : { ...BLANK_DATE },
      instalmentAmount: instalments ? first(formData['outright-mj-inst-amount']) : '',
      instalmentFrequency: instalments ? first(formData['outright-mj-inst-freq']).toUpperCase() : '',
      firstInstalmentDate: instalments ? dateOf(formData, 'outright-mj-inst-date') : { ...BLANK_DATE },
    });
  }
  if (orderType === 'SUSPENDED_POSSESSION' && all(formData['suspended-options']).includes('money-judgment-arrears')) {
    judgments.push({
      ...blankJudgment(sides),
      arrears: first(formData['suspended-arrears']),
      suspended: all(formData['suspended-mj-same-terms']).includes('yes'),
    });
  }
  return {
    hasMoneyJudgments: judgments.length ? 'yes' : 'no',
    judgments,
  };
}

// The page's own fields, a judgment's prefixed with its number.

function postedDate(body: Record<string, unknown>, prefix: string): DateAnswer {
  const [day, month, year] = ['day', 'month', 'year'].map(part => first(body[`${prefix}-${part}`]).trim());
  return { day, month, year };
}

/** The judgments on the page, as many as it showed, each only between the case's parties. */
export function postedJudgments(
  body: Record<string, unknown>,
  shown: number,
  parties: Set<string>
): MoneyJudgmentAnswer[] {
  return Array.from({ length: shown }, (_, index): MoneyJudgmentAnswer => {
    const prefix = `judgment-${index + 1}`;
    const field = (name: string) => first(body[`${prefix}-${name}`]);
    return {
      debtors: all(body[`${prefix}-debtors`]).filter(id => parties.has(id)),
      creditors: all(body[`${prefix}-creditors`]).filter(id => parties.has(id)),
      arrears: field('arrears'),
      otherAmount: field('other-amount'),
      oneOffAmount: field('one-off-amount'),
      oneOffDate: postedDate(body, `${prefix}-one-off-date`),
      payBy: postedDate(body, `${prefix}-pay-by`),
      instalmentAmount: field('instalment-amount'),
      instalmentFrequency: field('instalment-frequency'),
      firstInstalmentDate: postedDate(body, `${prefix}-first-instalment-date`),
      suspended: all(body[`${prefix}-suspended`]).includes('yes'),
    };
  });
}

const given = (date: DateAnswer) => Boolean(date.day || date.month || date.year);
const isoDate = (date: DateAnswer) =>
  /^\d{4}$/.test(date.year) ? parseDate(date.day, date.month, date.year)?.toISOString().slice(0, 10) : undefined;

export function validateMoneyJudgments(answers: MoneyJudgmentsAnswers | undefined): Issue[] {
  const issues: Issue[] = [];
  if (!answers?.hasMoneyJudgments) {
    issues.push({
      id: 'has-money-judgments',
      message: 'Add the money judgments the order makes, or select that it makes none',
    });
  }
  if (answers?.hasMoneyJudgments !== 'yes') {
    return issues;
  }
  answers.judgments.forEach((judgment, index) => {
    const n = index + 1;
    const prefix = `judgment-${n}`;
    const add = (id: string, message: string) => issues.push({ id: `${prefix}-${id}`, message });
    const amount = (id: string, value: string, name: string) => {
      if (value && parseMoney(value) === undefined) {
        add(id, `Enter a valid ${name} for money judgment ${n}`);
      }
    };
    const date = (id: string, value: DateAnswer, name: string) => {
      if (!isoDate(value)) {
        add(`${id}-day`, `Enter a real date ${name} for money judgment ${n}`);
      }
    };
    if (!judgment.debtors.length) {
      add('debtors', `Select who must pay money judgment ${n}`);
    }
    if (!judgment.creditors.length) {
      add('creditors', `Select who is paid money judgment ${n}`);
    } else if (judgment.creditors.some(id => judgment.debtors.includes(id))) {
      add('creditors', `A party cannot both pay and be paid money judgment ${n}`);
    }
    if (!judgment.arrears && !judgment.otherAmount) {
      add('amounts', `Enter at least one amount for money judgment ${n}`);
    }
    amount('arrears', judgment.arrears, 'arrears');
    amount('other-amount', judgment.otherAmount, 'interest or other sum');
    if (judgment.oneOffAmount || given(judgment.oneOffDate)) {
      if (!parseMoney(judgment.oneOffAmount)) {
        add('one-off-amount', `Enter a valid one-off payment for money judgment ${n}`);
      }
      date('one-off-date', judgment.oneOffDate, 'the one-off payment is due');
    }
    if (given(judgment.payBy)) {
      date('pay-by', judgment.payBy, 'it must be paid by');
    }
    if (judgment.instalmentAmount || judgment.instalmentFrequency || given(judgment.firstInstalmentDate)) {
      if (!parseMoney(judgment.instalmentAmount)) {
        add('instalment-amount', `Enter a valid instalment for money judgment ${n}`);
      }
      if (!FREQUENCIES.some(option => option.value === judgment.instalmentFrequency)) {
        add('instalment-frequency', `Select how often instalments of money judgment ${n} are paid`);
      }
      date('first-instalment-date', judgment.firstInstalmentDate, 'the first instalment is due');
    }
  });
  return issues;
}

const money = (value: string) => (value ? parseMoney(value) : undefined);

/** The money judgments as pcs-api records them when the order is issued. */
export function moneyJudgmentsRequest(answers: MoneyJudgmentsAnswers | undefined): Record<string, unknown> {
  const judgments = answers?.hasMoneyJudgments === 'yes' ? answers.judgments : [];
  const instalments = (judgment: MoneyJudgmentAnswer) => Boolean(judgment.instalmentAmount);
  return {
    moneyJudgments: judgments.map(judgment => ({
      arrears: money(judgment.arrears),
      otherAmount: money(judgment.otherAmount),
      oneOffAmount: money(judgment.oneOffAmount),
      oneOffDate: judgment.oneOffAmount ? isoDate(judgment.oneOffDate) : undefined,
      payBy: isoDate(judgment.payBy),
      instalmentAmount: instalments(judgment) ? money(judgment.instalmentAmount) : undefined,
      instalmentFrequency: instalments(judgment) ? judgment.instalmentFrequency : undefined,
      firstInstalmentDate: instalments(judgment) ? isoDate(judgment.firstInstalmentDate) : undefined,
      suspended: judgment.suspended,
      debtors: judgment.debtors,
      creditors: judgment.creditors,
    })),
  };
}

const label = (options: readonly Option[], value?: string) =>
  options.find(option => option.value === value)?.text ?? '';

function displayDate(date: DateAnswer): string {
  const iso = isoDate(date);
  return iso ? formatDate(new Date(iso)) : '';
}

const pounds = (value: string) => `£${formatMoney(parseMoney(value) ?? 0)}`;

/** The answers as check your answers lists them: each question and its answer, a judgment's as several lines. */
export function moneyJudgmentRows(
  answers: MoneyJudgmentsAnswers | undefined,
  partyName: (id: string) => string
): [string, string[]][] {
  const rows: [string, string[]][] = [
    ['Does the order make a money judgment?', [answers?.hasMoneyJudgments === 'yes' ? 'Yes' : 'No']],
  ];
  if (answers?.hasMoneyJudgments !== 'yes') {
    return rows;
  }
  answers.judgments.forEach((judgment, index) => {
    rows.push([`Money judgment ${index + 1}`, judgmentLines(judgment, partyName)]);
  });
  return rows;
}

/** A judgment as check your answers lists it: who pays whom, each sum, and how it is paid. */
export function judgmentLines(judgment: MoneyJudgmentAnswer, partyName: (id: string) => string): string[] {
  return [
    `Paid by: ${judgment.debtors.map(partyName).join(', ')}`,
    `Paid to: ${judgment.creditors.map(partyName).join(', ')}`,
    ...(judgment.arrears ? [`Arrears: ${pounds(judgment.arrears)}`] : []),
    ...(judgment.otherAmount ? [`Interest or other sum: ${pounds(judgment.otherAmount)}`] : []),
    ...(judgment.oneOffAmount
      ? [`One-off payment: ${pounds(judgment.oneOffAmount)} by ${displayDate(judgment.oneOffDate)}`]
      : []),
    ...(given(judgment.payBy)
      ? [`${judgment.oneOffAmount ? 'Balance' : 'To be paid in full'} by ${displayDate(judgment.payBy)}`]
      : []),
    ...(judgment.instalmentAmount
      ? [
          `Instalments: ${pounds(judgment.instalmentAmount)} ${label(FREQUENCIES, judgment.instalmentFrequency).toLowerCase()}, ` +
            `the first by ${displayDate(judgment.firstInstalmentDate)}`,
        ]
      : []),
    ...(judgment.suspended ? ['Enforcement suspended on the terms of the possession order'] : []),
  ];
}

/** A judgment in a line, as its row of the page sums it up: who pays whom, and the total. */
export function judgmentSummary(judgment: MoneyJudgmentAnswer, partyName: (id: string) => string): string {
  const total = [judgment.arrears, judgment.otherAmount].reduce((sum, value) => sum + (parseMoney(value) ?? 0), 0);
  const names = (ids: string[]) => ids.map(partyName).join(', ') || 'No one chosen';
  return `${names(judgment.debtors)} to pay ${names(judgment.creditors)} £${formatMoney(total)}`;
}
