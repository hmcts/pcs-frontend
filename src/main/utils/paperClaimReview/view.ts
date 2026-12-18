import { PAPER_CLAIM_ROUTE } from '../../constants/caseRoutes';

import { type FormAnswers, type YesNo } from './form';
import { checkedCount, formatConfidence, isConfirmable, pageLabel, pathsRelated } from './linking';
import { calculateDailyCharge } from './money';
import type { Option, PaperClaimReviewStart, ScanField } from './types';

export interface FieldView {
  key: string;
  label: string;
  formLabel?: string | null;
  outcome: ScanField['outcome'];
  tagText: string | null;
  tagClass: string | null;
  confidence: string;
  readAs: string | null;
  confirmable: boolean;
  checked: boolean;
}

export interface SelectItem {
  value: string;
  text: string;
  selected: boolean;
}

export interface RadioItem {
  value: string;
  text: string;
  checked: boolean;
}

const ROWS: readonly { id: string; paths: readonly string[] }[] = [
  { id: 'propertyAddress', paths: ['propertyAddress'] },
  { id: 'legislativeCountry', paths: ['legislativeCountry'] },
  { id: 'claimantName', paths: ['claimantName'] },
  { id: 'claimantType', paths: ['claimantType'] },
  { id: 'defendants', paths: ['defendants'] },
  {
    id: 'tenancyType',
    paths: ['tenancy.type', 'tenancy.otherTypeDetails', 'tenancy.walesType', 'tenancy.walesOtherTypeDetails'],
  },
  { id: 'tenancyStartDate', paths: ['tenancy.startDate'] },
  { id: 'rentFrequency', paths: ['rent.frequency', 'rent.otherFrequency'] },
  { id: 'rentAmount', paths: ['rent.amount', 'rent.dailyCharge'] },
  { id: 'dailyRate', paths: ['dailyRate'] },
  { id: 'arrearsTotal', paths: ['arrearsTotal'] },
];

const TAGS: Partial<Record<ScanField['outcome'], { text: string; classes: string }>> = {
  LOW_CONFIDENCE: { text: 'Check this', classes: 'govuk-tag--yellow' },
  UNREADABLE: { text: "Couldn't read", classes: 'govuk-tag--red' },
  MISSING: { text: 'Not on the form', classes: 'govuk-tag--grey' },
};

function fieldView(field: ScanField, checked: readonly string[]): FieldView {
  const tag = TAGS[field.outcome];
  const page = field.regions[0]?.page;
  const readAs = field.text ? `${field.text.split(/[\t\n]+/).join(', ')}${page ? `, page ${page}` : ''}` : null;
  return {
    key: field.key,
    label: field.label,
    formLabel: field.formLabel,
    outcome: field.outcome,
    tagText: tag?.text ?? null,
    tagClass: tag?.classes ?? null,
    confidence: field.outcome === 'EXTRACTED' ? formatConfidence(field.confidence) : '',
    readAs,
    confirmable: isConfirmable(field),
    checked: checked.includes(field.key),
  };
}

/** The fields to show under each row of the form, by row id; those with no row come last under `other`. */
function fieldsByRow(fields: readonly ScanField[], checked: readonly string[]): Record<string, FieldView[]> {
  const byRow: Record<string, FieldView[]> = { other: [] };
  for (const row of ROWS) {
    byRow[row.id] = [];
  }
  for (const field of fields) {
    const matches = (candidate: (typeof ROWS)[number]): number =>
      field.answers.filter(answer => candidate.paths.some(path => pathsRelated(answer, path))).length;
    const row = ROWS.reduce<(typeof ROWS)[number] | undefined>(
      (best, candidate) => (matches(candidate) > (best ? matches(best) : 0) ? candidate : best),
      undefined
    );
    byRow[row?.id ?? 'other'].push(fieldView(field, checked));
  }
  return byRow;
}

const select = (options: readonly Option[], value: string): SelectItem[] =>
  options.map(option => ({ value: option.value, text: option.label, selected: option.value === value }));

const radios = (options: readonly Option[], value: string): RadioItem[] =>
  options.map(option => ({ value: option.value, text: option.label, checked: option.value === value }));

const yesNoItems = (value: YesNo): RadioItem[] => [
  { value: 'YES', text: 'Yes', checked: value === 'YES' },
  { value: 'NO', text: 'No', checked: value === 'NO' },
];

const COUNTRIES: Option[] = [
  { value: 'ENGLAND', label: 'England' },
  { value: 'WALES', label: 'Wales' },
];

/** The text in a script element of type application/json, with nothing in it that could end the element early. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export interface DefendantView {
  index: number | string;
  nameKnown: RadioItem[];
  addressKnown: RadioItem[];
  addressSameAsProperty: RadioItem[];
  values: FormAnswers['defendants'][number];
}

function defendantView(values: FormAnswers['defendants'][number], index: number | string): DefendantView {
  return {
    index,
    nameKnown: yesNoItems(values.nameKnown),
    addressKnown: yesNoItems(values.addressKnown),
    addressSameAsProperty: yesNoItems(values.addressSameAsProperty),
    values,
  };
}

/** What the review page shows, from the start, what is in the form and which fields are checked. */
export function reviewViewModel(
  start: PaperClaimReviewStart,
  form: FormAnswers,
  checked: readonly string[]
): Record<string, unknown> {
  const { options } = start;
  const country = form.legislativeCountry;
  const claimantOptions =
    country === 'ENGLAND' || country === 'WALES'
      ? options.claimantTypes[country]
      : [...options.claimantTypes.ENGLAND, ...options.claimantTypes.WALES].filter(
          (option, index, all) => all.findIndex(other => other.value === option.value) === index
        );
  const counts = checkedCount(start.fields, checked);

  return {
    answers: form,
    scan: start.scan,
    scanPages: start.scan.pages.map(page => ({ number: page.number, label: pageLabel(page) })),
    documentUrl: scanDocumentUrl(start),
    calculatedDailyCharge: calculateDailyCharge(form.rentAmount, form.rentFrequency, options.dailyRentDivisors),
    extraction: start.extraction,
    failed: start.extraction.status === 'FAILED',
    fieldsByRow: fieldsByRow(start.fields, checked),
    checkedCount: counts.checked,
    confirmableCount: counts.total,
    countryItems: radios(COUNTRIES, country),
    claimantTypeItems: select(claimantOptions, form.claimantType),
    tenancyTypeItems: select(options.tenancyTypes, form.tenancyType),
    walesTypeItems: select(options.walesOccupationTypes, form.tenancyWalesType),
    showEnglandTenancy: country !== 'WALES',
    showWalesTenancy: country !== 'ENGLAND',
    frequencyItems: radios(options.rentFrequencies, form.rentFrequency),
    perDayCorrectItems: yesNoItems(form.perDayCorrect),
    defendants: form.defendants.map(defendantView),
    defendantTemplate: defendantView(
      {
        nameKnown: '',
        firstName: '',
        lastName: '',
        addressKnown: '',
        addressSameAsProperty: '',
        correspondenceAddress: emptyAddress(),
      },
      '__INDEX__'
    ),
    clientData: jsonForScript({
      documentUrl: scanDocumentUrl(start),
      pages: start.scan.pages,
      fields: start.fields.map(({ key, label, outcome, regions, answers }) => ({
        key,
        label,
        outcome,
        regions,
        answers,
      })),
      divisors: options.dailyRentDivisors,
      claimantTypes: options.claimantTypes,
    }),
  };
}

function scanDocumentUrl(start: PaperClaimReviewStart): string {
  return `${PAPER_CLAIM_ROUTE}/${encodeURIComponent(start.scanId)}/scan.pdf`;
}

function emptyAddress(): FormAnswers['propertyAddress'] {
  return { addressLine1: '', addressLine2: '', addressLine3: '', postTown: '', county: '', postCode: '' };
}
