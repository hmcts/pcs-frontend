import { PAPER_CLAIM_ROUTE } from '../../constants/caseRoutes';

import { type ClaimantForm, type FormAnswers, type YesNo, blankClaimant, blankDefendant } from './form';
import { GROUND_REASON_MAX_LENGTH, reasonState } from './groundReasons';
import { groundSetNameFor, groundsFor, groundsQuestionAnswered, groundsToTick, groupGrounds } from './grounds';
import { claimantOptionsFor, formatConfidence, isConfirmable, pathsRelated } from './linking';
import { calculateDailyCharge } from './money';
import { pageLabels, planPages, rowOfField, startPage, toCheckByPage } from './pages';
import { scheduleSummary } from './particulars';
import { type ReadTable, readView } from './readAs';
import { OTHER_ROW, ROWS } from './rows';
import type { Option, PaperClaimReviewStart, ScanField } from './types';

export interface FieldView {
  key: string;
  label: string;
  formLabel?: string | null;
  outcome: ScanField['outcome'];
  tagText: string | null;
  tagClass: string | null;
  confidence: string;
  readLines: string[];
  readTable: ReadTable | null;
  readPage: number | null;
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

const TAGS: Partial<Record<ScanField['outcome'], { text: string; classes: string }>> = {
  LOW_CONFIDENCE: { text: 'Check this', classes: 'govuk-tag--yellow' },
  UNREADABLE: { text: "Couldn't read", classes: 'govuk-tag--red' },
  MISSING: { text: 'Not on the form', classes: 'govuk-tag--grey' },
};

/** What the text of a field was: the boxes ticked on the form, or what was written in its boxes. */
const READ_FROM_THE_FORM = ['FEE_ACCOUNT', 'STATEMENT_OF_TRUTH'];

function readAsLabel(field: ScanField): string {
  if (READ_FROM_THE_FORM.includes(field.key)) {
    return 'Read from the form';
  }
  return field.answers.includes('grounds') || field.answers.some(answer => answer.startsWith('fees.'))
    ? 'Ticked on the form'
    : 'Read as';
}

function fieldView(field: ScanField, checked: readonly string[]): FieldView {
  const tag =
    field.outcome === 'MISSING' && field.regions.length > 0
      ? { text: 'Not filled in', classes: 'govuk-tag--grey' }
      : TAGS[field.outcome];
  const page = field.regions[0]?.page;
  const read = readView(field);
  return {
    key: field.key,
    label: field.label,
    formLabel: field.formLabel,
    outcome: field.outcome,
    tagText: tag?.text ?? null,
    tagClass: tag?.classes ?? null,
    confidence: field.outcome === 'EXTRACTED' ? formatConfidence(field.confidence) : '',
    readLines: read.lines,
    readTable: read.table,
    readPage: page ?? null,
    readAsLabel: readAsLabel(field),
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
  const byRow: Record<string, FieldView[]> = { [OTHER_ROW]: [], rentDailyCharge: [] };
  for (const row of ROWS) {
    byRow[row.id] = [];
  }
  for (const field of fields) {
    const row = rowOfField(field, rentFrequency);
    const withDailyChargeInput =
      row === 'rentAmount' &&
      field.answers.includes(DAILY_CHARGE_ANSWER) &&
      !field.answers.some(answer => pathsRelated(answer, 'rent.amount'));
    byRow[withDailyChargeInput ? 'rentDailyCharge' : row].push(fieldView(field, checked));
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
  checked: readonly string[],
  issueIds: readonly string[] = []
): Record<string, unknown> {
  const { options } = start;
  const country = form.legislativeCountry;
  const claimantOptions = claimantOptionsFor(country, options.claimantTypes);
  const byRow = fieldsByRow(start.fields, checked, form.rentFrequency);
  const plan = planPages(start.fields, start.scan.pages, form.rentFrequency);
  const toCheck = toCheckByPage(start.fields, plan, checked, form.rentFrequency, {
    branch: form.feesBranch,
    paymentMethod: form.feesPaymentMethod,
  });
  const labels = pageLabels(start.scan.pages);
  const initialPage = startPage(plan, issueIds);
  const groundsQuestion = {
    country,
    tenancyType: form.tenancyType,
    tenancyWalesType: form.tenancyWalesType,
    claimantType: form.claimantType,
  };
  const groundSet = groundsFor(options, groundsQuestion);
  const ticked = groundSet
    ? groundsToTick(groundSet, form.grounds, form.groundsChosen, start.answers.particulars?.namedGrounds)
    : [];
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

  const chosenGrounds = groundGroups.flatMap(group =>
    group.items.filter(item => item.checked).map(item => ({ value: item.value, label: item.text }))
  );
  const reasons = groundSet
    ? reasonState(
        form,
        start.answers.particulars ?? {},
        chosenGrounds,
        groundSet.map(({ value, label }) => ({ value, label }))
      )
    : { byGround: {}, leftover: [] };
  const groundReasons = chosenGrounds.map(ground => ({
    ...ground,
    id: `particulars-groundReasons-${ground.value}`,
    text: reasons.byGround[ground.value] ?? '',
  }));

  return {
    answers: form,
    scan: start.scan,
    scanPages: labels.map(page => ({
      ...page,
      toCheck: toCheck[page.number] ?? 0,
      current: page.number === initialPage,
    })),
    rowPages: plan.rowPages,
    paged: plan.paged,
    initialPage,
    documentUrl: scanDocumentUrl(start),
    calculatedDailyCharge: calculateDailyCharge(form.rentAmount, form.rentFrequency, options.dailyRentDivisors),
    extraction: start.extraction,
    failed: start.extraction.status === 'FAILED',
    fieldsByRow: byRow,
    countryItems: radios(COUNTRIES, country),
    claimantTypeItems: select(claimantOptions, form.claimantType),
    tenancyTypeItems: select(options.tenancyTypes, form.tenancyType),
    walesTypeItems: select(options.walesOccupationTypes, form.tenancyWalesType),
    frequencyItems: radios(options.rentFrequencies, form.rentFrequency),
    perDayCorrectItems: yesNoItems(form.perDayCorrect),
    residentialPropertyItems: [
      { value: 'YES', text: 'Includes residential property', checked: form.includesResidentialProperty === 'YES' },
      {
        value: 'NO',
        text: 'Does not include residential property',
        checked: form.includesResidentialProperty === 'NO',
      },
    ],
    humanRightsActItems: yesNoItems(form.humanRightsAct),
    feeNotIncludedItems: radios(options.feeNotIncludedReasons ?? [], form.feesNotIncludedReason),
    paymentMethodItems: radios(options.paymentMethods ?? [], form.feesPaymentMethod),
    signerItems: radios(options.statementOfTruthSigners ?? [], form.signedBy),
    agreementItems: Object.entries(options.statementOfTruthAgreements ?? {}).flatMap(([signer, agreements]) =>
      agreements.slice(0, 1).map(agreement => ({
        signer,
        value: agreement.value,
        text: agreement.label,
        checked: (!form.signedBy || form.signedBy === signer) && form.agreementsTicked.includes(agreement.value),
      }))
    ),
    claimant: claimantView(options.claimantKinds, form.claimant, 'claimant'),
    additionalClaimants: form.additionalClaimants.map((claimant, index) =>
      claimantView(options.claimantKinds, claimant, index)
    ),
    claimantTemplate: claimantView(options.claimantKinds, blankClaimant(), '__INDEX__'),
    groundsShown: Boolean(groundSet),
    groundSetName: groundSetNameFor(options, groundsQuestion) ?? '',
    groundsNoSet: groundsQuestionAnswered(groundsQuestion) && !groundSet,
    groundGroups,
    groundReasons,
    groundReasonMaxLength: GROUND_REASON_MAX_LENGTH,
    unassignedReasons: reasons.leftover,
    reasonsKeyed: Boolean(groundSet),
    chosenGrounds,
    noticeServedItems: yesNoItems(form.noticeServed),
    noticeTypeItems: radios(options.noticeTypes ?? [], form.noticeType),
    noticeMethodItems: select(options.noticeServiceMethods ?? [], form.noticeServiceMethod),
    arrearsRecoveryItems: yesNoItems(form.arrearsRecoveryProvided),
    defendantCircumstancesItems: yesNoItems(form.defendantCircumstancesProvided),
    claimantCircumstancesItems: yesNoItems(form.claimantCircumstancesProvided),
    underlesseePresentItems: yesNoItems(form.underlesseePresent),
    underlesseeNameKnownItems: yesNoItems(form.underlesseeNameKnown),
    underlesseeAddressKnownItems: yesNoItems(form.underlesseeAddressKnown),
    demotionItems: yesNoItems(form.demotion),
    demotionActItems: radios(options.housingActs?.demotion ?? [], form.demotionHousingAct),
    expressTermsItems: yesNoItems(form.expressTermsServed),
    suspensionItems: yesNoItems(form.suspension),
    suspensionActItems: radios(options.housingActs?.suspension ?? [], form.suspensionHousingAct),
    schedule: scheduleSummary(start.answers.particulars?.arrears?.schedule),
    defendants: form.defendants.map(defendantView),
    defendantTemplate: defendantView(blankDefendant(), '__INDEX__'),
    clientData: {
      documentUrl: scanDocumentUrl(start),
      pages: start.scan.pages.map((page, index) => ({ ...page, label: labels[index].label })),
      paged: plan.paged,
      initialPage,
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
      groundReasons: start.answers.particulars?.groundReasons ?? [],
      unassignedReasons: start.answers.particulars?.unassignedReasons ?? [],
      namedGrounds: start.answers.particulars?.namedGrounds ?? [],
    },
  };
}

function scanDocumentUrl(start: PaperClaimReviewStart): string {
  return `${PAPER_CLAIM_ROUTE}/${encodeURIComponent(start.scanId)}/scan.pdf`;
}
