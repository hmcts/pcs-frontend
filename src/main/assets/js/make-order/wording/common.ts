import { type DocBuilder, type InlineBuilder } from '@hmcts-cft/docweave';

import {
  formatDate,
  formatMoney,
  formatTime,
  parseDate,
  parseMoney,
  parseTime,
} from '../../../../utils/makeOrderFormat';
import { type OrderData, type OrderParty } from '../data';

import { describeApplication } from './application';

export function value(data: OrderData, name: string): string {
  return data.answers[name]?.[0]?.trim() ?? '';
}

export function values(data: OrderData, name: string): readonly string[] {
  return data.answers[name] ?? [];
}

export function selected(data: OrderData, name: string, option: string): boolean {
  return values(data, name).includes(option);
}

export function selectedControlId(data: OrderData, name: string): string {
  return data.selectedControlIds[name] ?? name;
}

export function date(data: OrderData, prefix: string): string {
  const parsed = parseDate(value(data, `${prefix}-day`), value(data, `${prefix}-month`), value(data, `${prefix}-year`));
  return parsed ? formatDate(parsed) : '[date not provided]';
}

export const AMOUNT_NOT_PROVIDED = '[amount not provided]';

export function money(raw: string): string {
  const amount = parseMoney(raw);
  return amount === undefined ? AMOUNT_NOT_PROVIDED : formatMoney(amount);
}

const PERIODS: Record<string, string> = { weekly: 'week', fortnightly: 'fortnight', monthly: 'month' };

export function frequency(data: OrderData, name: string): string {
  return PERIODS[value(data, name)] ?? '[frequency not provided]';
}

export function sentenceCase(text: string): string {
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text;
}

export function possessive(text: string): string {
  return text.endsWith('s') ? `${text}'` : `${text}'s`;
}

/** "a, b and c". */
export function joinList(items: readonly string[]): string {
  if (items.length < 2) {
    return items[0] ?? '';
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export type PartyKind = 'claimant' | 'defendant';

const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

function partiesOf(data: OrderData, kind: PartyKind): readonly OrderParty[] {
  return kind === 'claimant' ? data.claimants : data.defendants;
}

/** One party by role: "the Defendant", or "the Second Defendant" where the case has more than one. */
export function partyRole(data: OrderData, kind: PartyKind, index: number): string {
  const role = kind === 'claimant' ? 'Claimant' : 'Defendant';
  if (partiesOf(data, kind).length < 2) {
    return `the ${role}`;
  }
  return `the ${ORDINALS[index] ?? `${index + 1}th`} ${role}`;
}

/** One of the claimants or defendants by role, from their id, or nothing for a party who is neither. */
export function partyRoleOf(data: OrderData, partyId: string): string | undefined {
  for (const kind of ['claimant', 'defendant'] as const) {
    const index = partiesOf(data, kind).findIndex(party => party.id === partyId);
    if (index >= 0) {
      return partyRole(data, kind, index);
    }
  }
  return undefined;
}

export function partyLabels(data: OrderData): {
  claimant: string;
  defendant: string;
  defendantVerb: (singular: string, plural: string) => string;
} {
  const multipleDefendants = data.defendants.length > 1;
  return {
    claimant: data.claimants.length > 1 ? 'the Claimants' : 'the Claimant',
    defendant: multipleDefendants ? 'the Defendants' : 'the Defendant',
    defendantVerb: (singular, plural) => (multipleDefendants ? plural : singular),
  };
}

/** Who the Court heard from for a party, as in "Counsel for the Claimant" or "the Defendant in person". */
const HEARD_FROM: Record<string, (parties: string) => string> = {
  'litigant-in-person': parties => `${parties} in person`,
  counsel: parties => `Counsel for ${parties}`,
  solicitor: parties => `the solicitor for ${parties}`,
  'solicitor-agent': parties => `the solicitor's agent for ${parties}`,
  'housing-officer': parties => `the housing officer on behalf of ${parties}`,
  'duty-adviser': parties => `the duty adviser on behalf of ${parties}`,
};

/**
 * Who the Court heard from, whose letters it read and who did not attend, in one sentence: "The Court heard from
 * Counsel for the Claimant and the Defendant did not attend." Parties are named by role. A representative named for
 * several parties in the same role is named once, for all of them.
 */
function attendanceSentence(data: OrderData): string {
  const heard = new Map<string, { representative: string; role: (parties: string) => string; parties: string[] }>();
  const letters: string[] = [];
  const absent: string[] = [];
  data.attendance.forEach((entry, index) => {
    const party = partyRole(data, entry.partyKind, entry.partyIndex);
    if (entry.choice === 'letter-only') {
      letters.push(party);
    } else if (entry.choice === 'not-present') {
      absent.push(party);
    } else if (entry.choice in HEARD_FROM) {
      // Only a named representative is known to be the same one for several parties; no one is named for a party in
      // person, who is heard from alone.
      const key = entry.representativeName ? `${entry.choice}|${entry.representativeName}` : `${index}`;
      const group = heard.get(key) ?? {
        representative: entry.representativeName,
        role: HEARD_FROM[entry.choice],
        parties: [],
      };
      group.parties.push(party);
      heard.set(key, group);
    }
  });

  const parts: string[] = [];
  if (heard.size) {
    const from = [...heard.values()].map(({ representative, role, parties }) =>
      representative ? `${representative}, ${role(joinList(parties))}` : role(joinList(parties))
    );
    parts.push(`The Court heard from ${joinList(from)}`);
  }
  if (letters.length) {
    parts.push(
      `${parts.length ? '' : 'The Court '}read ${letters.length > 1 ? 'letters' : 'a letter'} from ${joinList(letters)}`
    );
  }
  if (absent.length) {
    parts.push(`${joinList(absent)} did not attend`);
  }
  return parts.length ? `${sentenceCase(joinList(parts))}.` : '';
}

/**
 * A recital for each application the order decides:
 * "AND UPON considering the First Claimant's application dated ...", the first "UPON" unless a recital came before it.
 */
function addApplicationRecitals(order: DocBuilder, data: OrderData, after: boolean): void {
  let upon = after;
  for (const application of data.applications) {
    if (application.decision === 'none') {
      continue;
    }
    order.paragraph(
      `${application.prefix}-upon`,
      `${upon ? 'AND UPON' : 'UPON'} considering ${describeApplication(data, application)}`
    );
    upon = true;
  }
}

export function addPreamble(order: DocBuilder, data: OrderData): void {
  const { judge, court, date: madeOn } = data.before;
  order.paragraph('before', content =>
    content
      // The judge's name is text, so a wrong or missing name can be corrected on the order.
      .text(`This order is made by ${judge} on `)
      .fact('before-date', madeOn)
      .text(' at the ')
      .fact('before-court', court)
      .text('.')
  );
  if (data.withoutHearing) {
    order.paragraph('papers-considered', 'UPON the Court considering the papers without a hearing');
  }
  const attendance = attendanceSentence(data);
  if (attendance) {
    order.paragraph('attendance', attendance);
  }
  // Ticking recitals gives the opening line even before anything is typed, so the judge can write them on the order.
  if (selected(data, 'recitals', 'yes')) {
    order.paragraph('recitals-intro', 'The Court records that:');
    const recitals = value(data, 'recitals-text');
    if (recitals) {
      order.text('recital', recitals, { sourceId: 'recitals-text' });
    }
  }
  addApplicationRecitals(order, data, data.withoutHearing);
  order.paragraph('ordered-that', 'IT IS ORDERED THAT:');
}

export interface PaymentTerm {
  kind: 'one-off' | 'instalments';
  /** Text before the amount, for example "payment of £". */
  lead: string;
  /** Text between the amount and the date or frequency, for example " to the claimant". */
  afterAmount?: string;
  /** Form field id prefix: `${prefix}-amount`, `${prefix}-date` and `${prefix}-frequency`. */
  fields: { amount: string; date: string; frequency?: string };
  /** What regular payments call the first of them, unless "the first instalment to be paid". */
  first?: string;
  /** Fact id prefix within the clause. */
  facts: string;
}

/** "payment of £X [to the claimant] by DATE" or "payments of £X every week, the first instalment to be paid on or before DATE". */
export function addPaymentTerm(content: InlineBuilder, data: OrderData, term: PaymentTerm): void {
  content
    .text(term.lead)
    .fact(`${term.facts}-amount`, money(value(data, term.fields.amount)), { sourceId: term.fields.amount })
    .text(term.afterAmount ?? '');
  if (term.kind === 'one-off') {
    content.text(' by ');
  } else {
    content
      .text(' every ')
      .fact(`${term.facts}-frequency`, frequency(data, term.fields.frequency ?? ''), {
        sourceId: term.fields.frequency,
      })
      .text(`, ${term.first ?? 'the first instalment to be paid'} on or before `);
  }
  content.fact(`${term.facts}-date`, date(data, term.fields.date), { sourceId: term.fields.date });
}

/** The costs a suspended possession order can suspend with possession. */
export const SUSPENDABLE_COSTS = ['def-pay-cl-fixed', 'def-pay-cl-summary'];

/** Whether the order suspends its costs with possession. The form disables the question where it does not apply. */
export function costsSuspended(data: OrderData): boolean {
  return selected(data, 'costs', 'yes') && selected(data, 'costs-same-terms', 'yes');
}

export interface CostsWording {
  /** Choices followed by an amount: the text before "£". */
  amounts: Record<string, string>;
  /** Choices that are a complete sentence. */
  fixed: Record<string, string>;
  /** Shown when nothing usable was chosen; omit to add nothing. */
  missing?: string;
}

/**
 * The costs wording every order type uses. Fixed and summarily assessed costs are of the claim, or of the application
 * an order decides. Costs on the same terms as a suspension say so after them (see addCosts).
 */
export function caseManCosts(claimant: string, defendant: string, of: 'claim' | 'application' = 'claim'): CostsWording {
  const pays = (payer: string, payee: string) => `${sentenceCase(payer)} shall pay ${possessive(payee)}`;
  const ofApplication = of === 'application' ? 'of the application ' : '';
  const summary = (payer: string, payee: string) =>
    `${pays(payer, payee)} costs ${ofApplication}summarily assessed in the sum of £`;
  return {
    amounts: {
      'def-pay-cl-fixed': `${pays(defendant, claimant)} fixed costs ${ofApplication}of £`,
      'def-pay-cl-summary': summary(defendant, claimant),
      'cl-pay-def-summary': summary(claimant, defendant),
    },
    fixed: {
      'in-case': 'Costs in the case.',
      reserved: 'Costs reserved.',
      'no-order': 'No order for costs.',
      'public-funding': `There shall be a detailed assessment of ${possessive(defendant)} publicly funded costs.`,
    },
  };
}

/** Whether the costs answers produce a clause under the given wording. */
export function hasCosts(data: OrderData, wording: CostsWording): boolean {
  if (!selected(data, 'costs', 'yes')) {
    return false;
  }
  const choice = value(data, 'costs-choice');
  return (
    wording.missing !== undefined ||
    choice in wording.amounts ||
    choice in wording.fixed ||
    (choice === 'other' && Boolean(value(data, 'costs-other-text')))
  );
}

export function addCosts(content: InlineBuilder, data: OrderData, wording: CostsWording): void {
  const choice = value(data, 'costs-choice');
  const sourceId = selectedControlId(data, 'costs-choice');
  const amountId = `costs-${choice}-amount`;
  // Only what the judge gave on the form is a fact, so they can edit the words around it.
  if (choice in wording.amounts) {
    content
      .text(wording.amounts[choice])
      .fact('amount', money(value(data, amountId)), { sourceId: amountId })
      .text('.');
  } else if (choice === 'other') {
    content.fact('other', value(data, 'costs-other-text') || wording.missing || '', { sourceId: 'costs-other-text' });
  } else if (choice in wording.fixed) {
    content.text(wording.fixed[choice]);
  } else {
    content.fact('choice', wording.missing ?? '', { sourceId });
  }
  if (costsSuspended(data)) {
    content.text(
      ' Enforcement of this costs order is suspended on the same terms as enforcement of the possession order.'
    );
  }
}

/**
 * When possession is ordered by: the time the judge gave, if any, then the day, as in "4pm on 4 December 2026". The
 * time is a fact of its own, so it can be shown as the time field's.
 */
export function addPossessionDeadline(
  content: InlineBuilder,
  data: OrderData,
  factId: string,
  dateField: string,
  timeField: string
): void {
  const time = parseTime(value(data, timeField));
  if (time) {
    content.fact(`${factId}-time`, formatTime(time), { sourceId: timeField }).text(' on ');
  }
  content.fact(factId, date(data, dateField), { sourceId: dateField });
}
