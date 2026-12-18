import type { Option, PaperClaimReviewOptions, ScanField, ScanPage, ScanRegion } from './types';

const ANSWER_ROOTS = [
  'propertyAddress',
  'legislativeCountry',
  'claimantName',
  'claimantType',
  'defendants',
  'tenancy',
  'rent',
  'dailyRate',
  'arrearsTotal',
];

/**
 * The answer path a form control stands for, such as `defendants[0].firstName` for `defendants-0-firstName`,
 * or undefined for a control that is not an answer.
 */
export function answerPathForName(name: string): string | undefined {
  const path = name.replace(/-(\d+)-/, '[$1].').replace(/-/g, '.');
  return ANSWER_ROOTS.includes(path.split(/[.[]/)[0]) ? path : undefined;
}

/** Whether a field's answer path and a control's path name the same answer, or one holds the other. */
export function pathsRelated(answerPath: string, controlPath: string): boolean {
  const holds = (outer: string, inner: string): boolean =>
    inner === outer || inner.startsWith(`${outer}.`) || inner.startsWith(`${outer}[`);
  return holds(answerPath, controlPath) || holds(controlPath, answerPath);
}

export function fieldsForPath(fields: readonly ScanField[], controlPath: string): ScanField[] {
  return fields.filter(field => field.answers.some(answer => pathsRelated(answer, controlPath)));
}

/** A field with something read for the caseworker to confirm. */
export function isConfirmable(field: ScanField): boolean {
  return field.outcome === 'EXTRACTED' || field.outcome === 'LOW_CONFIDENCE';
}

export function pageLabel(page: ScanPage): string {
  return page.form ? `${page.form} ${page.number}` : `Page ${page.number}`;
}

export function firstRegion(field: ScanField): ScanRegion | undefined {
  return field.regions[0];
}

export function polygonPoints(region: ScanRegion): string {
  const pairs: string[] = [];
  for (let i = 0; i + 1 < region.polygon.length; i += 2) {
    pairs.push(`${region.polygon[i]},${region.polygon[i + 1]}`);
  }
  return pairs.join(' ');
}

/** The top of a region, normalised 0..1, for scrolling it into view. */
export function regionTop(region: ScanRegion): number {
  const ys = region.polygon.filter((_, index) => index % 2 === 1);
  return ys.length ? Math.min(...ys) : 0;
}

export function formatConfidence(confidence: number | null | undefined): string {
  return confidence === null || confidence === undefined ? '' : `${Math.round(confidence * 100)}% confident`;
}

export function checkedCount(
  fields: readonly ScanField[],
  checked: readonly string[]
): { checked: number; total: number } {
  const confirmable = fields.filter(isConfirmable);
  return { checked: confirmable.filter(field => checked.includes(field.key)).length, total: confirmable.length };
}

/** The claimant types to offer for a country, or those of both countries, each once, while it is not chosen. */
export function claimantOptionsFor(country: string, claimantTypes: PaperClaimReviewOptions['claimantTypes']): Option[] {
  if (country === 'ENGLAND' || country === 'WALES') {
    return claimantTypes[country];
  }
  return [...claimantTypes.ENGLAND, ...claimantTypes.WALES].filter(
    (option, index, all) => all.findIndex(other => other.value === option.value) === index
  );
}
