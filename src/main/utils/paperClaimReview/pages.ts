import { pathsRelated } from './linking';
import { type FormRow, OTHER_ROW, ROWS, rowForControlId } from './rows';
import type { ScanField, ScanPage } from './types';

const DAILY_CHARGE_ANSWER = 'rent.dailyCharge';
const NEEDS_CHECK = ['LOW_CONFIDENCE', 'UNREADABLE', 'MISSING'];

/** The label under a page's thumbnail: its form and its place in that form, such as "N119 page 1". */
export function pageLabels(pages: readonly ScanPage[]): { number: number; label: string }[] {
  const seen = new Map<string, number>();
  return pages.map(page => {
    if (!page.form || page.form === 'OTHER') {
      return { number: page.number, label: `Page ${page.number}` };
    }
    const placeInForm = (seen.get(page.form) ?? 0) + 1;
    seen.set(page.form, placeInForm);
    return { number: page.number, label: `${page.form} page ${placeInForm}` };
  });
}

/**
 * The row of the form a field's answers go in: the one taking most of its answer paths. The daily rate goes with the
 * daily charge input instead of the daily rate row while the rent is another frequency.
 */
export function rowOfField(field: ScanField, rentFrequency: string, rows: readonly FormRow[] = ROWS): string {
  const matches = (paths: readonly string[]): number =>
    field.answers.filter(answer => paths.some(path => pathsRelated(answer, path))).length;
  const row = rows.reduce<FormRow | undefined>(
    (best, candidate) => (matches(candidate.paths) > (best ? matches(best.paths) : 0) ? candidate : best),
    undefined
  );
  if (row?.id === 'dailyRate' && rentFrequency === 'OTHER' && field.answers.includes(DAILY_CHARGE_ANSWER)) {
    return 'rentAmount';
  }
  return row?.id ?? OTHER_ROW;
}

export interface PagePlan {
  /** The pages of the scan each row of the form is shown on, in order; the row's one set of inputs is on all of them. */
  rowPages: Record<string, number[]>;
  /** Whether anything was located on the scan, so that answers can be shown a page at a time. */
  paged: boolean;
  /** The page to start on: the first with an answer. */
  firstPage: number;
}

/**
 * Puts each row of the form on every page of the scan its answers were read from. A row with nothing located goes where
 * the nearest related row that has something located goes, such as the claimant type with the claimants or the country
 * with the property address. Any row given is planned, so a new part of the form slots in with its answers' regions.
 */
export function planPages(
  fields: readonly ScanField[],
  pages: readonly ScanPage[],
  rentFrequency: string,
  rows: readonly FormRow[] = ROWS
): PagePlan {
  const located: Record<string, Set<number>> = {};
  for (const field of fields) {
    const row = rowOfField(field, rentFrequency, rows);
    for (const region of field.regions) {
      (located[row] ??= new Set()).add(region.page);
    }
  }
  const sorted = (set: Set<number>): number[] => [...set].sort((a, b) => a - b);

  const every = Object.values(located).flatMap(set => [...set]);
  const first = Math.min(...every, Number.POSITIVE_INFINITY);
  const firstPage = Number.isFinite(first) ? first : (pages[0]?.number ?? 1);
  const rowPages: Record<string, number[]> = {};
  for (const row of [...rows, { id: OTHER_ROW, paths: [], nearest: [] }]) {
    const own = located[row.id];
    const nearest = row.nearest.find(id => located[id] !== undefined);
    rowPages[row.id] = own ? sorted(own) : nearest ? sorted(located[nearest]) : [firstPage];
  }
  return { rowPages, paged: Number.isFinite(first), firstPage };
}

/**
 * How many answers on each page the caseworker still needs to check: low confidence, unreadable or not on the form.
 * An answer counts on each page it was read from, or, if it was not read, on the first page of its row.
 */
/** How the court fee is paid as far as the form knows: the branch chosen or read, and the payment method. */
export interface FeesChoice {
  branch?: string;
  paymentMethod?: string;
}

/**
 * Whether a field is for a branch of the court fee question that does not apply: once the question has an answer, what
 * is missing from the other branch needs no checking, and the fee account is only for paying by PBA.
 */
export function isOtherFeeBranch(field: Pick<ScanField, 'key' | 'outcome'>, fees: FeesChoice): boolean {
  if (field.outcome !== 'MISSING' || !fees.branch) {
    return false;
  }
  if (fees.branch === 'NOT_INCLUDED') {
    return field.key === 'FEE_PAYMENT_METHOD' || field.key === 'FEE_ACCOUNT';
  }
  return field.key === 'FEE_NOT_INCLUDED' || (field.key === 'FEE_ACCOUNT' && fees.paymentMethod !== 'PBA');
}

export function toCheckByPage(
  fields: readonly ScanField[],
  plan: PagePlan,
  checked: readonly string[],
  rentFrequency: string,
  fees: FeesChoice = {},
  rows: readonly FormRow[] = ROWS
): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const field of fields) {
    if (NEEDS_CHECK.includes(field.outcome) && !checked.includes(field.key) && !isOtherFeeBranch(field, fees)) {
      const read = [...new Set(field.regions.map(region => region.page))];
      const where = read.length > 0 ? read : plan.rowPages[rowOfField(field, rentFrequency, rows)].slice(0, 1);
      for (const page of where) {
        counts[page] = (counts[page] ?? 0) + 1;
      }
    }
  }
  return counts;
}

/** The page to open on: the first page of the row with the first thing to put right, or the first page with an answer. */
export function startPage(plan: PagePlan, issueIds: readonly string[]): number {
  const row = issueIds.map(rowForControlId).find((id): id is string => Boolean(id));
  return (row && plan.rowPages[row]?.[0]) || plan.firstPage;
}
