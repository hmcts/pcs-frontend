import { pathsRelated } from './linking';
import { OTHER_ROW, ROWS, rowForControlId } from './rows';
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
export function rowOfField(field: ScanField, rentFrequency: string): string {
  const matches = (paths: readonly string[]): number =>
    field.answers.filter(answer => paths.some(path => pathsRelated(answer, path))).length;
  const row = ROWS.reduce<(typeof ROWS)[number] | undefined>(
    (best, candidate) => (matches(candidate.paths) > (best ? matches(best.paths) : 0) ? candidate : best),
    undefined
  );
  if (row?.id === 'dailyRate' && rentFrequency === 'OTHER' && field.answers.includes(DAILY_CHARGE_ANSWER)) {
    return 'rentAmount';
  }
  return row?.id ?? OTHER_ROW;
}

export interface PagePlan {
  /** The scan page each row of the form is shown on. */
  rowPages: Record<string, number>;
  /** Whether anything was located on the scan, so that answers can be shown a page at a time. */
  paged: boolean;
  /** The page to start on: the first with an answer. */
  firstPage: number;
}

/**
 * Puts each row of the form on one page of the scan: the page of its first field that has a region, at that field's first
 * region. A row with nothing located goes where the nearest related row that has something located goes, such as the
 * claimant type with the claimants or the country with the property address.
 */
export function planPages(fields: readonly ScanField[], pages: readonly ScanPage[], rentFrequency: string): PagePlan {
  const located: Record<string, number> = {};
  for (const field of fields) {
    const page = field.regions[0]?.page;
    const row = rowOfField(field, rentFrequency);
    if (page !== undefined && located[row] === undefined) {
      located[row] = page;
    }
  }

  const first = Math.min(...Object.values(located), Number.POSITIVE_INFINITY);
  const firstPage = Number.isFinite(first) ? first : (pages[0]?.number ?? 1);
  const rowPages: Record<string, number> = {};
  for (const row of ROWS) {
    const nearest = row.nearest.find(id => located[id] !== undefined);
    rowPages[row.id] = located[row.id] ?? (nearest ? located[nearest] : firstPage);
  }
  rowPages[OTHER_ROW] = located[OTHER_ROW] ?? firstPage;
  return { rowPages, paged: Number.isFinite(first), firstPage };
}

/** How many answers on each page the caseworker still needs to check: low confidence, unreadable or not on the form. */
export function toCheckByPage(
  fields: readonly ScanField[],
  rowPages: Record<string, number>,
  checked: readonly string[],
  rentFrequency: string
): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const field of fields) {
    if (NEEDS_CHECK.includes(field.outcome) && !checked.includes(field.key)) {
      const page = rowPages[rowOfField(field, rentFrequency)];
      counts[page] = (counts[page] ?? 0) + 1;
    }
  }
  return counts;
}

/** The page to open on: that of the first thing to put right, or the first page with an answer. */
export function startPage(plan: PagePlan, issueIds: readonly string[]): number {
  const row = issueIds.map(rowForControlId).find((id): id is string => Boolean(id));
  return row ? (plan.rowPages[row] ?? plan.firstPage) : plan.firstPage;
}
