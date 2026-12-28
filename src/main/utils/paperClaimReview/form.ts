import escapeHtml from 'escape-html';
import { DateTime } from 'luxon';

import {
  type ContactAndPaperOnlyForm,
  caseNoteHtml,
  caseNoteLines,
  contactAndPaperOnlyFromAnswers,
  contactAndPaperOnlyFromBody,
  contactAnswers,
  paperOnlyAnswers,
} from './contactAndPaperOnly';
import {
  type FeesAndTruthForm,
  feesAndTruthFromAnswers,
  feesAndTruthFromBody,
  feesAnswers,
  feesSummary,
  statementOfTruthAnswers,
  statementOfTruthSummary,
} from './feesAndTruth';
import { OTHER_GROUND_MAX_LENGTH, groundSetNameFor, groundsFor } from './grounds';
import { calculateDailyCharge, formatPounds, normaliseMoney } from './money';
import type {
  ClaimantKind,
  LegislativeCountry,
  Option,
  PaperClaimAddress,
  PaperClaimClaimant,
  PaperClaimDefendant,
  PaperClaimReviewOptions,
  PaperClaimReviewRequest,
  RentFrequency,
} from './types';

import type { ValidationIssue } from '@utils/xuiUtils';

export type YesNo = 'YES' | 'NO' | '';

export interface DefendantForm {
  nameKnown: YesNo;
  firstName: string;
  lastName: string;
  addressKnown: YesNo;
  addressSameAsProperty: YesNo;
  correspondenceAddress: PaperClaimAddress;
}

export interface ClaimantForm {
  type: ClaimantKind | '';
  firstName: string;
  lastName: string;
  organisationName: string;
  address: PaperClaimAddress;
}

export const blankClaimant = (): ClaimantForm => ({
  type: '',
  firstName: '',
  lastName: '',
  organisationName: '',
  address: blankAddress(),
});

/** What is in the form's controls: every answer as the text or choice the caseworker sees. */
export interface FormAnswers extends FeesAndTruthForm, ContactAndPaperOnlyForm {
  propertyAddress: PaperClaimAddress;
  legislativeCountry: string;
  claimant: ClaimantForm;
  additionalClaimants: ClaimantForm[];
  claimantType: string;
  grounds: string[];
  groundsChosen: boolean;
  /** The ground set the submitted page showed, so a change of set is not mistaken for the caseworker's choice. */
  shownGroundSet: string;
  otherGroundDescription: string;
  defendants: DefendantForm[];
  tenancyType: string;
  tenancyOtherTypeDetails: string;
  tenancyWalesType: string;
  tenancyWalesOtherTypeDetails: string;
  startDate: { day: string; month: string; year: string };
  rentFrequency: string;
  rentAmount: string;
  rentOtherFrequency: string;
  rentDailyCharge: string;
  dailyRateOnForm: string;
  perDayCorrect: YesNo;
  dailyRateAmended: string;
  arrearsTotal: string;
}

export interface SummaryRow {
  key: string;
  html: string;
  anchor: string;
}

export const ADDRESS_PARTS = [
  'addressLine1',
  'addressLine2',
  'addressLine3',
  'postTown',
  'county',
  'postCode',
] as const;
const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/;
const FIXED_FREQUENCIES: readonly string[] = ['WEEKLY', 'FORTNIGHTLY', 'MONTHLY'];
const OTHER = 'OTHER';
const EARLIEST_TENANCY_YEAR = 1900;
export const OTHER_FREQUENCY_MAX_LENGTH = 60;
const ADD_DEFENDANT = 'add-defendant';
const REMOVE_DEFENDANT = /^remove-defendant-(\d+)$/;
const ADD_CLAIMANT = 'add-claimant';
const REMOVE_CLAIMANT = /^remove-claimant-(\d+)$/;
export const CLAIMANT_NAME_MAX_LENGTH = 60;

export const blankAddress = (): PaperClaimAddress => ({
  addressLine1: '',
  addressLine2: '',
  addressLine3: '',
  postTown: '',
  county: '',
  postCode: '',
});

export const blankDefendant = (): DefendantForm => ({
  nameKnown: '',
  firstName: '',
  lastName: '',
  addressKnown: '',
  addressSameAsProperty: '',
  correspondenceAddress: blankAddress(),
});

const yesNo = (value: boolean | null | undefined): YesNo => (value === true ? 'YES' : value === false ? 'NO' : '');

function addressForm(address: Partial<PaperClaimAddress> | null | undefined): PaperClaimAddress {
  return Object.fromEntries(ADDRESS_PARTS.map(part => [part, address?.[part] ?? ''])) as unknown as PaperClaimAddress;
}

function claimantForm(claimant: PaperClaimClaimant | null | undefined): ClaimantForm {
  return {
    type: claimant?.type ?? '',
    firstName: claimant?.firstName ?? '',
    lastName: claimant?.lastName ?? '',
    organisationName: claimant?.organisationName ?? '',
    address: addressForm(claimant?.address),
  };
}

/** The form for what was read or saved, which may be little or nothing when the scan could not be read. */
export function formFromAnswers(read: Partial<PaperClaimReviewRequest>): FormAnswers {
  const answers = {
    ...read,
    defendants: read.defendants ?? [],
    tenancy: read.tenancy ?? {},
    rent: read.rent ?? {},
    dailyRate: read.dailyRate ?? {},
  };
  const [year = '', month = '', day = ''] = (answers.tenancy.startDate ?? '')
    .split('-')
    .map(part => String(Number(part)));
  const hasDate = Boolean(answers.tenancy.startDate);
  return {
    propertyAddress: addressForm(answers.propertyAddress),
    legislativeCountry: answers.legislativeCountry ?? '',
    claimant: claimantForm(answers.claimant),
    additionalClaimants: (answers.additionalClaimants ?? []).map(claimantForm),
    claimantType: answers.claimantType ?? '',
    grounds: answers.grounds ?? [],
    groundsChosen: answers.grounds !== undefined && answers.grounds !== null,
    shownGroundSet: '',
    otherGroundDescription: answers.otherGroundDescription ?? '',
    defendants: answers.defendants.length
      ? answers.defendants.map(defendant => ({
          nameKnown: yesNo(defendant.nameKnown),
          firstName: defendant.firstName ?? '',
          lastName: defendant.lastName ?? '',
          addressKnown: yesNo(defendant.addressKnown),
          addressSameAsProperty: yesNo(defendant.addressSameAsProperty),
          correspondenceAddress: addressForm(defendant.correspondenceAddress),
        }))
      : [blankDefendant()],
    tenancyType: answers.tenancy.type ?? '',
    tenancyOtherTypeDetails: answers.tenancy.otherTypeDetails ?? '',
    tenancyWalesType: answers.tenancy.walesType ?? '',
    tenancyWalesOtherTypeDetails: answers.tenancy.walesOtherTypeDetails ?? '',
    startDate: hasDate ? { day, month, year } : { day: '', month: '', year: '' },
    rentFrequency: answers.rent.frequency ?? '',
    rentAmount: answers.rent.amount ?? '',
    rentOtherFrequency: answers.rent.otherFrequency ?? '',
    rentDailyCharge: answers.rent.dailyCharge ?? '',
    dailyRateOnForm: answers.dailyRate.onForm ?? '',
    perDayCorrect: yesNo(answers.dailyRate.perDayCorrect),
    dailyRateAmended: answers.dailyRate.amended ?? answers.dailyRate.onForm ?? '',
    arrearsTotal: answers.arrearsTotal ?? '',
    ...feesAndTruthFromAnswers(read),
    ...contactAndPaperOnlyFromAnswers(read),
  };
}

type Body = Record<string, unknown> | undefined;

function text(body: Body, name: string): string {
  const value = body?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

function choice(body: Body, name: string): YesNo {
  const value = text(body, name);
  return value === 'YES' || value === 'NO' ? value : '';
}

function addressFromBody(body: Body, prefix: string): PaperClaimAddress {
  return Object.fromEntries(
    ADDRESS_PARTS.map(part => [part, text(body, `${prefix}-${part}`)])
  ) as unknown as PaperClaimAddress;
}

function indexes(body: Body, group: string): number[] {
  const found = new Set<number>();
  for (const name of Object.keys(body ?? {})) {
    const match = new RegExp(`^${group}-(\\d+)-`).exec(name);
    if (match) {
      found.add(Number(match[1]));
    }
  }
  return [...found].sort((a, b) => a - b);
}

function claimantFromBody(body: Body, prefix: string): ClaimantForm {
  const type = text(body, `${prefix}-type`);
  return {
    type: type === 'PERSON' || type === 'ORGANISATION' ? type : '',
    firstName: text(body, `${prefix}-firstName`),
    lastName: text(body, `${prefix}-lastName`),
    organisationName: text(body, `${prefix}-organisationName`),
    address: addressFromBody(body, `${prefix}-address`),
  };
}

function groundsFromBody(body: Body): string[] {
  const value = body?.grounds;
  return (Array.isArray(value) ? value : [value]).filter((ground): ground is string => typeof ground === 'string');
}

export function formFromBody(body: Body): FormAnswers {
  return {
    propertyAddress: addressFromBody(body, 'propertyAddress'),
    legislativeCountry: text(body, 'legislativeCountry'),
    claimant: claimantFromBody(body, 'claimant'),
    additionalClaimants: indexes(body, 'additionalClaimants').map(index =>
      claimantFromBody(body, `additionalClaimants-${index}`)
    ),
    claimantType: text(body, 'claimantType'),
    grounds: groundsFromBody(body),
    groundsChosen: text(body, 'grounds-chosen') === 'YES',
    shownGroundSet: text(body, 'grounds-set'),
    otherGroundDescription: text(body, 'grounds-otherDescription'),
    defendants: indexes(body, 'defendants').map(index => ({
      nameKnown: choice(body, `defendants-${index}-nameKnown`),
      firstName: text(body, `defendants-${index}-firstName`),
      lastName: text(body, `defendants-${index}-lastName`),
      addressKnown: choice(body, `defendants-${index}-addressKnown`),
      addressSameAsProperty: choice(body, `defendants-${index}-addressSameAsProperty`),
      correspondenceAddress: addressFromBody(body, `defendants-${index}-correspondenceAddress`),
    })),
    tenancyType: text(body, 'tenancy-type'),
    tenancyOtherTypeDetails: text(body, 'tenancy-otherTypeDetails'),
    tenancyWalesType: text(body, 'tenancy-walesType'),
    tenancyWalesOtherTypeDetails: text(body, 'tenancy-walesOtherTypeDetails'),
    startDate: {
      day: text(body, 'tenancy-startDate-day'),
      month: text(body, 'tenancy-startDate-month'),
      year: text(body, 'tenancy-startDate-year'),
    },
    rentFrequency: text(body, 'rent-frequency'),
    rentAmount: text(body, 'rent-amount'),
    rentOtherFrequency: text(body, 'rent-otherFrequency'),
    rentDailyCharge: text(body, 'rent-dailyCharge'),
    dailyRateOnForm: text(body, 'dailyRate-onForm'),
    perDayCorrect: choice(body, 'dailyRate-perDayCorrect'),
    dailyRateAmended: text(body, 'dailyRate-amended'),
    arrearsTotal: text(body, 'arrearsTotal'),
    ...feesAndTruthFromBody(body),
    ...contactAndPaperOnlyFromBody(body),
  };
}

/** The ids of the fields the caseworker ticked as checked. */
export function checkedFromBody(body: Body): string[] {
  const value = body?.checked;
  const keys = Array.isArray(value) ? value : [value];
  return keys.filter((key): key is string => typeof key === 'string' && /^[A-Z0-9_]{1,64}$/.test(key));
}

/** The page's add and remove defendant buttons, for browsers without JavaScript. */
export function applyDefendantAction(form: FormAnswers, action: unknown): boolean {
  if (action === ADD_DEFENDANT) {
    form.defendants.push(blankDefendant());
    return true;
  }
  const remove = typeof action === 'string' ? REMOVE_DEFENDANT.exec(action) : null;
  if (remove) {
    form.defendants.splice(Number(remove[1]), 1);
    return true;
  }
  return false;
}

/** The page's add and remove claimant buttons, for browsers without JavaScript. */
export function applyClaimantAction(form: FormAnswers, action: unknown): boolean {
  if (action === ADD_CLAIMANT) {
    form.additionalClaimants.push(blankClaimant());
    return true;
  }
  const remove = typeof action === 'string' ? REMOVE_CLAIMANT.exec(action) : null;
  if (remove) {
    form.additionalClaimants.splice(Number(remove[1]), 1);
    return true;
  }
  return false;
}

function normalisePostcode(value: string): string {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  return POSTCODE.test(compact) ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : value;
}

function validAddress(address: PaperClaimAddress, prefix: string, name: string, issues: ValidationIssue[]): void {
  if (!address.addressLine1) {
    issues.push({ id: `${prefix}-addressLine1`, message: `Enter the first line of the ${name}` });
  }
  if (!address.postTown) {
    issues.push({ id: `${prefix}-postTown`, message: `Enter the town or city of the ${name}` });
  }
  if (!address.postCode) {
    issues.push({ id: `${prefix}-postCode`, message: `Enter the postcode of the ${name}` });
  } else if (!POSTCODE.test(address.postCode.replace(/\s+/g, '').toUpperCase())) {
    issues.push({ id: `${prefix}-postCode`, message: `Enter a real postcode for the ${name}, like M21 9TB` });
  }
}

function addressOut(address: PaperClaimAddress): PaperClaimAddress {
  return { ...address, postCode: normalisePostcode(address.postCode) };
}

function inOptions(options: readonly Option[], value: string): boolean {
  return options.some(option => option.value === value);
}

function startDate(form: FormAnswers, issues: ValidationIssue[]): string | null {
  const { day, month, year } = form.startDate;
  if (!day && !month && !year) {
    return null;
  }
  const id = (part: string) => `tenancy-startDate-${part}`;
  const missing = (['day', 'month', 'year'] as const).find(part => !form.startDate[part]);
  if (missing) {
    issues.push({ id: id(missing), message: `The tenancy start date must include a ${missing}` });
    return null;
  }
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) {
    issues.push({ id: id('day'), message: 'The tenancy start date must be a real date, like 1 3 2019' });
    return null;
  }
  if (Number(year) < EARLIEST_TENANCY_YEAR) {
    issues.push({ id: id('year'), message: `The tenancy start year must be ${EARLIEST_TENANCY_YEAR} or later` });
    return null;
  }
  const date = DateTime.fromObject({ day: Number(day), month: Number(month), year: Number(year) });
  if (!date.isValid) {
    issues.push({ id: id('day'), message: 'The tenancy start date must be a real date, like 1 3 2019' });
    return null;
  }
  if (date > DateTime.now().endOf('day')) {
    issues.push({ id: id('day'), message: 'The tenancy start date must be in the past' });
    return null;
  }
  return date.toISODate();
}

function money(
  value: string,
  id: string,
  name: string,
  required: boolean,
  issues: ValidationIssue[],
  positive = false
): string | null {
  if (!value) {
    if (required) {
      issues.push({ id, message: `Enter ${name}` });
    }
    return null;
  }
  const normalised = normaliseMoney(value);
  if (!normalised || (positive && Number(normalised) === 0)) {
    issues.push({ id, message: `${name[0].toUpperCase()}${name.slice(1)} must be an amount in pounds, like 650.00` });
    return null;
  }
  return normalised;
}

function defendantAnswers(form: DefendantForm, index: number, issues: ValidationIssue[]): PaperClaimDefendant {
  const id = (part: string) => `defendants-${index}-${part}`;
  const label = `defendant ${index + 1}`;
  const knownName = form.nameKnown === 'YES';
  if (!form.nameKnown) {
    issues.push({ id: id('nameKnown'), message: `Say whether the name of ${label} is known` });
  } else if (knownName) {
    if (!form.firstName) {
      issues.push({ id: id('firstName'), message: `Enter the first name of ${label}` });
    }
    if (!form.lastName) {
      issues.push({ id: id('lastName'), message: `Enter the last name of ${label}` });
    }
  }

  const knownAddress = form.addressKnown === 'YES';
  let sameAsProperty: boolean | null = null;
  let correspondenceAddress: PaperClaimAddress | null = null;
  if (!form.addressKnown) {
    issues.push({ id: id('addressKnown'), message: `Say whether the address of ${label} is known` });
  } else if (knownAddress) {
    if (!form.addressSameAsProperty) {
      issues.push({ id: id('addressSameAsProperty'), message: `Say whether ${label} lives at the property` });
    } else {
      sameAsProperty = form.addressSameAsProperty === 'YES';
      if (!sameAsProperty) {
        validAddress(form.correspondenceAddress, id('correspondenceAddress'), `address of ${label}`, issues);
        correspondenceAddress = addressOut(form.correspondenceAddress);
      }
    }
  }

  return {
    nameKnown: form.nameKnown ? knownName : null,
    firstName: knownName ? form.firstName : null,
    lastName: knownName ? form.lastName : null,
    addressKnown: form.addressKnown ? knownAddress : null,
    addressSameAsProperty: sameAsProperty,
    correspondenceAddress,
  };
}

/** The claimant as pcs-api takes it, with only the names of the chosen kind; `position` is 1 for the first claimant. */
function claimantAnswers(
  form: ClaimantForm,
  prefix: string,
  position: number,
  issues: ValidationIssue[]
): PaperClaimClaimant {
  const names = claimantNames(form, prefix, position, issues);
  const who = position === 1 ? 'the claimant' : `claimant ${position}`;
  return { ...names, address: claimantAddress(form.address, `${prefix}-address`, who, issues) };
}

export const ADDRESS_LINE_MAX_LENGTH = 100;

/**
 * The address of a party or for documents, checked one way: the first line, the town or city and a real postcode, and
 * no line over 100 characters. `noun` names it in the sentences, such as "the address of the claimant" or "the address
 * for documents". A required address that is empty has one error; an optional one is only checked when given.
 */
function checkedAddress(
  address: PaperClaimAddress,
  prefix: string,
  noun: string,
  required: boolean,
  issues: ValidationIssue[]
): PaperClaimAddress {
  if (ADDRESS_PARTS.every(part => !address[part])) {
    if (required) {
      issues.push({ id: `${prefix}-addressLine1`, message: `Enter ${noun}.` });
    }
    return addressOut(address);
  }
  if (!address.addressLine1) {
    issues.push({ id: `${prefix}-addressLine1`, message: `Enter the first line of ${noun}.` });
  }
  if (!address.postTown) {
    issues.push({ id: `${prefix}-postTown`, message: `Enter the town or city of ${noun}.` });
  }
  if (!address.postCode) {
    issues.push({ id: `${prefix}-postCode`, message: `Enter the postcode of ${noun}.` });
  } else if (!POSTCODE.test(address.postCode.replace(/\s+/g, '').toUpperCase())) {
    issues.push({ id: `${prefix}-postCode`, message: `Enter a valid postcode for ${noun}.` });
  }
  const tooLong = ADDRESS_PARTS.find(part => address[part].length > ADDRESS_LINE_MAX_LENGTH);
  if (tooLong) {
    issues.push({
      id: `${prefix}-${tooLong}`,
      message: `Each line of ${noun} must be ${ADDRESS_LINE_MAX_LENGTH} characters or fewer.`,
    });
  }
  return addressOut(address);
}

/** A claimant's address, which is required. */
function claimantAddress(
  address: PaperClaimAddress,
  prefix: string,
  who: string,
  issues: ValidationIssue[]
): PaperClaimAddress {
  return checkedAddress(address, prefix, `the address of ${who}`, true, issues);
}

function claimantNames(
  form: ClaimantForm,
  prefix: string,
  position: number,
  issues: ValidationIssue[]
): PaperClaimClaimant {
  const which = position === 1 ? 'the claimant' : `claimant ${position}`;
  if (!form.type) {
    issues.push({ id: `${prefix}-type`, message: `Say whether ${which} is a person or an organisation.` });
    return {};
  }
  if (form.type === 'PERSON') {
    if (!form.firstName || !form.lastName) {
      issues.push({
        id: `${prefix}-${form.firstName ? 'lastName' : 'firstName'}`,
        message: `Enter the first and last name of ${which}.`,
      });
    } else if (form.firstName.length > CLAIMANT_NAME_MAX_LENGTH || form.lastName.length > CLAIMANT_NAME_MAX_LENGTH) {
      issues.push({
        id: `${prefix}-${form.firstName.length > CLAIMANT_NAME_MAX_LENGTH ? 'firstName' : 'lastName'}`,
        message: `The first and last name of ${which} must be ${CLAIMANT_NAME_MAX_LENGTH} characters or fewer.`,
      });
    }
    return { type: 'PERSON', firstName: form.firstName, lastName: form.lastName };
  }
  const organisation = position === 1 ? 'the organisation that is the claimant' : `the organisation that is ${which}`;
  if (!form.organisationName) {
    issues.push({ id: `${prefix}-organisationName`, message: `Enter the name of ${organisation}.` });
  } else if (form.organisationName.length > CLAIMANT_NAME_MAX_LENGTH) {
    issues.push({
      id: `${prefix}-organisationName`,
      message: `The name of ${organisation} must be ${CLAIMANT_NAME_MAX_LENGTH} characters or fewer.`,
    });
  }
  return { type: 'ORGANISATION', organisationName: form.organisationName };
}

export interface ValidationResult {
  issues: ValidationIssue[];
  request?: PaperClaimReviewRequest;
  /** The grounds the page offers changed with the answers just given, so the caseworker has not seen them yet. */
  groundsChanged?: boolean;
}

export function validateForm(form: FormAnswers, options: PaperClaimReviewOptions): ValidationResult {
  const issues: ValidationIssue[] = [];
  const country =
    form.legislativeCountry === 'ENGLAND' || form.legislativeCountry === 'WALES' ? form.legislativeCountry : null;

  validAddress(form.propertyAddress, 'propertyAddress', 'property address', issues);
  if (!country) {
    issues.push({ id: 'legislativeCountry', message: 'Choose England or Wales' });
  }

  const claimant = claimantAnswers(form.claimant, 'claimant', 1, issues);
  const additionalClaimants = form.additionalClaimants.map((item, index) =>
    claimantAnswers(item, `additionalClaimants-${index}`, index + 2, issues)
  );
  let claimantTypeValid = false;
  if (!form.claimantType) {
    issues.push({ id: 'claimantType', message: 'Choose the claimant type' });
  } else if (country && !inOptions(options.claimantTypes[country] ?? [], form.claimantType)) {
    issues.push({ id: 'claimantType', message: `Choose a claimant type that applies in ${titleCase(country)}` });
  } else {
    claimantTypeValid = true;
  }

  if (form.defendants.length === 0) {
    issues.push({ id: 'add-defendant', message: 'Add at least one defendant' });
  }
  const defendants = form.defendants.map((item, index) => defendantAnswers(item, index, issues));

  const tenancy = tenancyAnswers(form, country, options, issues);
  const startDateValue = startDate(form, issues);
  const { grounds, otherGroundDescription, groundsChanged } = groundsAnswers(
    form,
    options,
    country,
    tenancy,
    claimantTypeValid,
    issues
  );

  const frequency = rentFrequency(form, options, issues);
  const amount = money(form.rentAmount, 'rent-amount', 'the rent amount', true, issues, true);
  let otherFrequency: string | null = null;
  let dailyCharge: string | null = null;
  if (frequency === OTHER) {
    if (!form.rentOtherFrequency) {
      issues.push({ id: 'rent-otherFrequency', message: 'Enter how often the rent is paid' });
    } else if (form.rentOtherFrequency.length > OTHER_FREQUENCY_MAX_LENGTH) {
      issues.push({
        id: 'rent-otherFrequency',
        message: `How often the rent is paid must be ${OTHER_FREQUENCY_MAX_LENGTH} characters or fewer`,
      });
    } else {
      otherFrequency = form.rentOtherFrequency;
    }
    dailyCharge = money(form.rentDailyCharge, 'rent-dailyCharge', 'the daily charge', true, issues, true);
  }

  let perDayCorrect: boolean | null = null;
  let amended: string | null = null;
  if (frequency && FIXED_FREQUENCIES.includes(frequency)) {
    if (!form.perDayCorrect) {
      issues.push({ id: 'dailyRate-perDayCorrect', message: 'Say whether the calculated daily charge is correct' });
    } else {
      perDayCorrect = form.perDayCorrect === 'YES';
      if (!perDayCorrect) {
        amended = money(form.dailyRateAmended, 'dailyRate-amended', 'the correct daily charge', true, issues, true);
      }
    }
  }
  const onForm = form.dailyRateOnForm ? (normaliseMoney(form.dailyRateOnForm) ?? null) : null;
  const arrearsTotal = money(form.arrearsTotal, 'arrearsTotal', 'the total arrears', false, issues);
  const contactAddress = checkedAddress(
    form.contactAddress,
    'contact-address',
    'the address for documents',
    false,
    issues
  );
  checkLength(
    form.personsInPossession,
    'paperOnly-personsInPossession',
    'The persons in possession of the property',
    500,
    issues
  );
  checkLength(form.reference, 'paperOnly-reference', 'The reference number', 250, issues);
  checkLength(form.dxNumber, 'paperOnly-dxNumber', 'The DX number', 250, issues);

  if (issues.length > 0 || groundsChanged) {
    return { issues, groundsChanged };
  }

  return {
    issues,
    request: {
      propertyAddress: addressOut(form.propertyAddress),
      legislativeCountry: country,
      claimant,
      ...(additionalClaimants.length > 0 && { additionalClaimants }),
      claimantType: form.claimantType,
      grounds,
      ...(otherGroundDescription && { otherGroundDescription }),
      defendants,
      tenancy: { ...tenancy, startDate: startDateValue },
      rent: { amount, frequency: frequency as RentFrequency, otherFrequency, dailyCharge },
      dailyRate: { onForm, perDayCorrect, amended },
      arrearsTotal,
      fees: feesAnswers(form),
      statementOfTruth: statementOfTruthAnswers(form, options),
      ...withContactAndPaperOnly(form, contactAddress),
    },
  };
}

function groundsAnswers(
  form: FormAnswers,
  options: PaperClaimReviewOptions,
  country: LegislativeCountry | null,
  tenancy: Omit<PaperClaimReviewRequest['tenancy'], 'startDate'>,
  claimantTypeValid: boolean,
  issues: ValidationIssue[]
): { grounds: string[]; otherGroundDescription?: string; groundsChanged?: boolean } {
  const tenancyChosen = Boolean(tenancy.type ?? tenancy.walesType);
  const question = {
    country: country ?? '',
    tenancyType: tenancy.type ?? '',
    tenancyWalesType: tenancy.walesType ?? '',
    claimantType: form.claimantType,
  };
  const setName = country && tenancyChosen && claimantTypeValid ? groundSetNameFor(options, question) : undefined;
  const set = setName ? groundsFor(options, question) : undefined;
  if (!set) {
    return { grounds: [] };
  }
  if (form.shownGroundSet !== setName) {
    return { grounds: [], groundsChanged: true };
  }
  if (form.grounds.length === 0) {
    issues.push({ id: 'grounds', message: 'Select at least one ground for possession.' });
    return { grounds: [] };
  }
  if (form.grounds.some(ground => !set.some(option => option.value === ground))) {
    issues.push({
      id: 'grounds',
      message: 'Select the grounds for possession from the list for this type of tenancy or contract.',
    });
    return { grounds: form.grounds };
  }
  const needsDescription = set.some(option => option.needsDescription && form.grounds.includes(option.value));
  if (!needsDescription) {
    return { grounds: form.grounds };
  }
  if (!form.otherGroundDescription) {
    issues.push({ id: 'grounds-otherDescription', message: 'Give details of the other ground for possession.' });
  } else if (form.otherGroundDescription.length > OTHER_GROUND_MAX_LENGTH) {
    issues.push({
      id: 'grounds-otherDescription',
      message: `The details of the other ground for possession must be ${OTHER_GROUND_MAX_LENGTH} characters or fewer.`,
    });
  }
  return { grounds: form.grounds, otherGroundDescription: form.otherGroundDescription };
}

function withContactAndPaperOnly(
  form: FormAnswers,
  contactAddress: PaperClaimAddress
): Pick<PaperClaimReviewRequest, 'contact' | 'paperOnly'> {
  const contact = contactAnswers({ ...form, contactAddress });
  const paperOnly = paperOnlyAnswers(form);
  return { ...(contact && { contact }), ...(paperOnly && { paperOnly }) };
}

function checkLength(value: string, id: string, what: string, max: number, issues: ValidationIssue[]): void {
  if (value.length > max) {
    issues.push({ id, message: `${what} must be ${max} characters or fewer.` });
  }
}

function titleCase(country: LegislativeCountry): string {
  return country === 'WALES' ? 'Wales' : 'England';
}

function rentFrequency(form: FormAnswers, options: PaperClaimReviewOptions, issues: ValidationIssue[]): string | null {
  if (!form.rentFrequency) {
    issues.push({ id: 'rent-frequency', message: 'Choose how often the rent is paid' });
    return null;
  }
  if (!inOptions(options.rentFrequencies, form.rentFrequency)) {
    issues.push({ id: 'rent-frequency', message: 'Choose one of the ways the rent can be paid' });
    return null;
  }
  return form.rentFrequency;
}

function tenancyAnswers(
  form: FormAnswers,
  country: LegislativeCountry | null,
  options: PaperClaimReviewOptions,
  issues: ValidationIssue[]
): Omit<PaperClaimReviewRequest['tenancy'], 'startDate'> {
  const result = { type: null, otherTypeDetails: null, walesType: null, walesOtherTypeDetails: null } as Omit<
    PaperClaimReviewRequest['tenancy'],
    'startDate'
  >;
  if (!country) {
    return result;
  }
  const wales = country === 'WALES';
  const type = wales ? form.tenancyWalesType : form.tenancyType;
  const details = wales ? form.tenancyWalesOtherTypeDetails : form.tenancyOtherTypeDetails;
  const typeId = wales ? 'tenancy-walesType' : 'tenancy-type';
  const detailsId = wales ? 'tenancy-walesOtherTypeDetails' : 'tenancy-otherTypeDetails';
  const list = wales ? options.walesOccupationTypes : options.tenancyTypes;

  if (!type) {
    issues.push({ id: typeId, message: wales ? 'Choose the occupation contract type' : 'Choose the tenancy type' });
    return result;
  }
  if (!inOptions(list, type)) {
    issues.push({ id: typeId, message: `Choose a ${wales ? 'contract' : 'tenancy'} type from the list` });
    return result;
  }
  const otherDetails = type === OTHER ? details : null;
  if (type === OTHER && !details) {
    issues.push({ id: detailsId, message: 'Give details of the type' });
  }
  return wales
    ? { ...result, walesType: type, walesOtherTypeDetails: otherDetails }
    : { ...result, type, otherTypeDetails: otherDetails };
}

function optionLabel(options: readonly Option[], value: string | null | undefined): string {
  return options.find(option => option.value === value)?.label ?? value ?? '';
}

const lines = (values: (string | null | undefined)[]): string =>
  values
    .filter((value): value is string => Boolean(value))
    .map(value => escapeHtml(value))
    .join('<br>');

const addressLines = (address: PaperClaimAddress): string => lines(ADDRESS_PARTS.map(part => address[part]));

function formatDate(iso: string | null | undefined): string {
  return iso ? DateTime.fromISO(iso).setLocale('en-GB').toFormat('d MMMM yyyy') : '';
}

function defendantLines(item: PaperClaimDefendant): string {
  const name = item.nameKnown ? `${item.firstName} ${item.lastName}` : 'Name not known';
  let address = 'Address not known';
  if (item.addressKnown) {
    address = item.addressSameAsProperty ? 'Lives at the property' : addressLines(item.correspondenceAddress!);
  }
  return `${escapeHtml(name)}<br>${address}`;
}

function claimantLines(claimant: PaperClaimClaimant | null | undefined): string {
  const kind = claimant?.type === 'ORGANISATION' ? 'Organisation' : 'Person';
  const name =
    claimant?.type === 'ORGANISATION' ? claimant.organisationName : [claimant?.firstName, claimant?.lastName].join(' ');
  return `${escapeHtml(name?.trim() ?? '')}<br>${kind}`;
}

function claimantRows(request: PaperClaimReviewRequest): SummaryRow[] {
  const claimants = [request.claimant, ...(request.additionalClaimants ?? [])];
  return claimants.flatMap((claimant, index): SummaryRow[] => {
    const prefix = index === 0 ? 'claimant' : `additionalClaimants-${index - 1}`;
    const who = index === 0 ? 'Claimant' : `Claimant ${index + 1}`;
    return [
      { key: who, html: claimantLines(claimant), anchor: `${prefix}-type` },
      {
        key: `${who} address`,
        html: claimant?.address ? addressLines(claimant.address) : '',
        anchor: `${prefix}-address-addressLine1`,
      },
    ];
  });
}

function contactRows(request: PaperClaimReviewRequest): SummaryRow[] {
  const contact = request.contact ?? {};
  const rows: SummaryRow[] = [];
  if (contact.address) {
    rows.push({
      key: 'Address for documents',
      html: addressLines(contact.address),
      anchor: 'contact-address-addressLine1',
    });
  }
  if (contact.email) {
    rows.push({ key: 'Email address', html: escapeHtml(contact.email), anchor: 'contact-email' });
  }
  if (contact.phoneNumber) {
    rows.push({ key: 'UK phone number', html: escapeHtml(contact.phoneNumber), anchor: 'contact-phoneNumber' });
  }
  return rows;
}

function caseNoteRows(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): SummaryRow[] {
  const noteLines = caseNoteLines(request, options);
  return noteLines.length > 0
    ? [{ key: 'Recorded in a case note', html: caseNoteHtml(noteLines), anchor: noteLines[0].anchor }]
    : [];
}

function groundsRow(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): SummaryRow {
  const wales = request.legislativeCountry === 'WALES';
  const set =
    groundsFor(options, {
      country: request.legislativeCountry ?? '',
      tenancyType: request.tenancy.type ?? '',
      tenancyWalesType: wales ? (request.tenancy.walesType ?? '') : '',
      claimantType: request.claimantType ?? '',
    }) ?? [];
  const labels = (request.grounds ?? []).map(value => set.find(ground => ground.value === value)?.label ?? value);
  const other = set.some(ground => ground.needsDescription && request.grounds?.includes(ground.value))
    ? request.otherGroundDescription
    : undefined;
  return { key: 'Grounds for possession', html: lines([...labels, other && `Other: ${other}`]), anchor: 'grounds' };
}

/** What the check your answers page lists, in the order of the form. */
export function summaryRows(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): SummaryRow[] {
  const { rent, dailyRate, tenancy } = request;
  const calculated =
    rent.amount && rent.frequency
      ? calculateDailyCharge(rent.amount, rent.frequency, options.dailyRentDivisors)
      : undefined;
  const wales = request.legislativeCountry === 'WALES';
  const tenancyType = wales ? tenancy.walesType : tenancy.type;
  const tenancyOther = wales ? tenancy.walesOtherTypeDetails : tenancy.otherTypeDetails;
  const tenancyOptions = wales ? options.walesOccupationTypes : options.tenancyTypes;

  const rows: SummaryRow[] = [
    { key: 'Property address', html: addressLines(request.propertyAddress), anchor: 'propertyAddress-addressLine1' },
    { key: 'Country', html: titleCase(request.legislativeCountry!), anchor: 'legislativeCountry' },
    ...claimantRows(request),
    {
      key: 'Claimant type',
      html: escapeHtml(optionLabel(options.claimantTypes[request.legislativeCountry!] ?? [], request.claimantType)),
      anchor: 'claimantType',
    },
    {
      key: 'Defendants',
      html: request.defendants.map(defendantLines).join('<br><br>'),
      anchor: 'defendants-0-nameKnown',
    },
    {
      key: wales ? 'Occupation contract type' : 'Tenancy type',
      html: lines([optionLabel(tenancyOptions, tenancyType), tenancyOther]),
      anchor: wales ? 'tenancy-walesType' : 'tenancy-type',
    },
    {
      key: 'Tenancy start date',
      html: escapeHtml(formatDate(tenancy.startDate) || 'Not given'),
      anchor: 'tenancy-startDate-day',
    },
    {
      key: 'Rent',
      html: lines([
        `${formatPounds(rent.amount)} ${rent.frequency === 'OTHER' ? (rent.otherFrequency ?? '') : optionLabel(options.rentFrequencies, rent.frequency).toLowerCase()}`,
      ]),
      anchor: 'rent-amount',
    },
  ];

  if (rent.frequency === 'OTHER') {
    rows.push({ key: 'Daily charge', html: escapeHtml(formatPounds(rent.dailyCharge)), anchor: 'rent-dailyCharge' });
  } else {
    rows.push({
      key: 'Calculated daily charge',
      html: escapeHtml(calculated ? formatPounds(calculated) : ''),
      anchor: 'dailyRate-perDayCorrect',
    });
    rows.push({
      key: 'Daily rent used',
      html: escapeHtml(
        dailyRate.perDayCorrect ? formatPounds(calculated) : `${formatPounds(dailyRate.amended)} (corrected)`
      ),
      anchor: 'dailyRate-perDayCorrect',
    });
  }
  rows.push(groundsRow(request, options));
  rows.push({
    key: 'Total arrears',
    html: escapeHtml(request.arrearsTotal ? formatPounds(request.arrearsTotal) : 'Not given'),
    anchor: 'arrearsTotal',
  });
  rows.push(...contactRows(request));
  rows.push(
    { key: 'How the court fee is paid', html: feesSummary(request, options), anchor: 'fees' },
    {
      key: 'Statement of truth',
      html: statementOfTruthSummary(request, options),
      anchor: 'statementOfTruth-completedBy',
    }
  );
  rows.push(...caseNoteRows(request, options));
  return rows;
}
