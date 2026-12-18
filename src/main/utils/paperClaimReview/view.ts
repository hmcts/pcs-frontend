import { PAPER_CLAIM_ROUTE } from '../../constants/caseRoutes';

import { type ClaimantForm, type FormAnswers, type YesNo, blankClaimant, blankDefendant } from './form';
import { groundSetNameFor, groundsFor, groundsQuestionAnswered, groundsToTick, groupGrounds } from './grounds';
import { checkedCount, claimantOptionsFor, formatConfidence, isConfirmable, pageLabel, pathsRelated } from './linking';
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
  readAsLabel: string;
  confirmable: boolean;
  checked: boolean;
  followsFrequency: boolean;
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

const DAILY_CHARGE_ANSWER = 'rent.dailyCharge';

const ROWS: readonly { id: string; paths: readonly string[] }[] = [
  { id: 'propertyAddress', paths: ['propertyAddress'] },
  { id: 'legislativeCountry', paths: ['legislativeCountry'] },
  { id: 'claimant', paths: ['claimant', 'additionalClaimants'] },
  { id: 'claimantType', paths: ['claimantType'] },
  { id: 'defendants', paths: ['defendants'] },
  {
    id: 'tenancyType',
    paths: ['tenancy.type', 'tenancy.otherTypeDetails', 'tenancy.walesType', 'tenancy.walesOtherTypeDetails'],
  },
  { id: 'tenancyStartDate', paths: ['tenancy.startDate'] },
  { id: 'grounds', paths: ['grounds'] },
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
    readAsLabel: field.answers.includes('grounds') ? 'Ticked on the form' : 'Read as',
    confirmable: isConfirmable(field),
    checked: checked.includes(field.key),
    followsFrequency: field.answers.includes(DAILY_CHARGE_ANSWER),
  };
}

/**
 * The fields to show under each row of the form, by row id; those with no row come last under `other`. The daily rate
 * is shown with the daily charge input instead of the daily rate row while the rent is another frequency.
 */
function fieldsByRow(
  fields: readonly ScanField[],
  checked: readonly string[],
  rentFrequency: string
): Record<string, FieldView[]> {
  const byRow: Record<string, FieldView[]> = { other: [], rentDailyCharge: [] };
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
    const rowId =
      row?.id === 'dailyRate' && rentFrequency === 'OTHER' && field.answers.includes(DAILY_CHARGE_ANSWER)
        ? 'rentDailyCharge'
        : (row?.id ?? 'other');
    byRow[rowId].push(fieldView(field, checked));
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

export interface ClaimantView {
  index: number | string;
  kindItems: RadioItem[];
  values: ClaimantForm;
}

function claimantView(kinds: readonly Option[], values: ClaimantForm, index: number | string): ClaimantView {
  return { index, kindItems: radios(kinds, values.type), values };
}

export interface GroundItem {
  id: string;
  value: string;
  text: string;
  checked: boolean;
  needsDescription: boolean;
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
  const claimantOptions = claimantOptionsFor(country, options.claimantTypes);
  const byRow = fieldsByRow(start.fields, checked, form.rentFrequency);
  const counts = checkedCount(start.fields, checked);
  const groundsQuestion = {
    country,
    tenancyType: form.tenancyType,
    tenancyWalesType: form.tenancyWalesType,
    claimantType: form.claimantType,
  };
  const groundSet = groundsFor(options, groundsQuestion);
  const ticked = groundSet ? groundsToTick(groundSet, form.grounds, form.groundsChosen) : [];
  let position = 0;
  const groundGroups = groupGrounds(groundSet ?? []).map(group => ({
    heading: group.heading,
    items: group.grounds.map((ground): GroundItem => ({
      id: position++ === 0 ? 'grounds' : `grounds-${position}`,
      value: ground.value,
      text: ground.label,
      checked: ticked.includes(ground.value),
      needsDescription: Boolean(ground.needsDescription),
    })),
  }));

  return {
    answers: form,
    scan: start.scan,
    scanPages: start.scan.pages.map(page => ({ number: page.number, label: pageLabel(page) })),
    documentUrl: scanDocumentUrl(start),
    calculatedDailyCharge: calculateDailyCharge(form.rentAmount, form.rentFrequency, options.dailyRentDivisors),
    extraction: start.extraction,
    failed: start.extraction.status === 'FAILED',
    fieldsByRow: byRow,
    checkedCount: counts.checked,
    confirmableCount: counts.total,
    countryItems: radios(COUNTRIES, country),
    claimantTypeItems: select(claimantOptions, form.claimantType),
    tenancyTypeItems: select(options.tenancyTypes, form.tenancyType),
    walesTypeItems: select(options.walesOccupationTypes, form.tenancyWalesType),
    frequencyItems: radios(options.rentFrequencies, form.rentFrequency),
    perDayCorrectItems: yesNoItems(form.perDayCorrect),
    claimant: claimantView(options.claimantKinds, form.claimant, 'claimant'),
    additionalClaimants: form.additionalClaimants.map((claimant, index) =>
      claimantView(options.claimantKinds, claimant, index)
    ),
    claimantTemplate: claimantView(options.claimantKinds, blankClaimant(), '__INDEX__'),
    groundsShown: Boolean(groundSet),
    groundSetName: groundSetNameFor(options, groundsQuestion) ?? '',
    groundsNoSet: groundsQuestionAnswered(groundsQuestion) && !groundSet,
    groundGroups,
    defendants: form.defendants.map(defendantView),
    defendantTemplate: defendantView(blankDefendant(), '__INDEX__'),
    clientData: {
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
      groundSets: options.groundSets,
      groundSetFor: options.groundSetFor,
    },
  };
}

function scanDocumentUrl(start: PaperClaimReviewStart): string {
  return `${PAPER_CLAIM_ROUTE}/${encodeURIComponent(start.scanId)}/scan.pdf`;
}
