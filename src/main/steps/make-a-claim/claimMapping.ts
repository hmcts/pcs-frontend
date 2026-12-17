import { randomUUID } from 'crypto';

import type { Request } from 'express';
import { cloneDeep, pick } from 'lodash';

import { penceToPounds, strictPoundsToPence } from '../utils/currencyConversion';
import { normaliseHwfReference } from '../utils/helpWithFeesFields';

import { offeredProofTypes } from './conditions';
import { FIELD_LIMITS } from './fieldLimits';
import {
  type FormBody,
  UNREADABLE,
  addressFromBody,
  addressToForm,
  checkedValues,
  dateFromBody,
  fromYesNo,
  indexFromQuery,
  isCompleteAddress,
  isReadable,
  oneOf,
  readDate,
  readPence,
  text,
  toDateParts,
  toYesNo,
} from './formValues';
import {
  MAX_RENT_INTERVAL_COUNT,
  type RentPeriodsInput,
  type StatementRange,
  addRentTablePayment,
  changeRentTableDue,
  exceedsRentPeriodLimit,
  mergeRentPeriods,
  paymentWindowOf,
  removeRentTablePayment,
  rentPeriodEnd,
  rentPeriodsWithinLimit,
  rentStatementTotal,
  statementStartOf,
} from './rentHistory';

import type { CcdCaseAddress, CcdCollectionItem } from '@services/ccdCase.interface';
import {
  type AdditionalClaimantDetails,
  type CitizenPossessionClaim,
  DISCRETIONARY_GROUNDS_LISTED,
  type DefendantDetails,
  ESTATE_MANAGEMENT_GROUND,
  EXCLUDED_GROUNDS,
  type ExcludedGround,
  type GroundReason,
  MANDATORY_GROUNDS_LISTED,
  NOTICE_METHODS,
  NOTICE_METHOD_DETAILS,
  NOTICE_SERVED_METHOD_FIELDS,
  type NoticeMethod,
  OTHER_GROUND,
  type OtherGround,
  type ProofType,
  REGULATED_DISCRETIONARY_GROUNDS,
  REGULATED_MANDATORY_GROUNDS,
  REGULATED_RENT_ARREARS_GROUND,
  RENT_ARREARS_GROUNDS,
  RENT_FIELDS,
  RENT_INTERVAL_UNITS,
  RENT_WEEKDAYS,
  type RegulatedGround,
  type RentFrequency,
  type RentPaymentPattern,
  type RentTableRow,
  type RentTerms,
  type RentWeekday,
  type ServiceDetails,
  TENANCY_TYPE_VALUES,
  UPLOADED_DOCUMENT_CHECKLIST,
  WALES_DISCRETIONARY_GROUNDS,
  WALES_ESTATE_MANAGEMENT_GROUNDS,
  WALES_RENT_ARREARS_GROUNDS,
  deleteRentAnswers,
  fromNoticeServiceMethod,
  groundReasonsKeyOf,
  groundReasonsOf,
  groundsNeedingReasons,
  groundsOf,
  isExcludedClaim,
  isOtherTenancyClaim,
  isRegulatedClaim,
  isRentArrearsGround,
  isWalesClaimData,
  noNoticeReasonOf,
  noticeMethodsOf,
  noticeServedOf,
  noticeServiceDetailsOf,
  rentTermsOf,
  tenancyTypeOf,
  toNoticeServiceMethod,
  updateGrounds,
  walesMandatoryGroundsOffered,
  writeGrounds,
} from '@services/citizenPossessionClaim.interface';
import { todayInLondon } from '@utils/formatLocalisedDate';

/** The details of the other grounds under the "Others" ticked in either group, once each, one group's after the other's. */
export function otherGroundsDetailsOf(body: FormBody): string | undefined {
  const inGroup = (group: 'mandatoryGrounds' | 'discretionaryGrounds') =>
    checkedValues(body[group], [OTHER_GROUND] as const).length > 0
      ? text(body[`${group}.otherGroundsDetails`])
      : undefined;
  const details = [inGroup('mandatoryGrounds'), inGroup('discretionaryGrounds')].filter(
    (detail, index, all): detail is string => detail !== undefined && all.indexOf(detail) === index
  );
  return details.length ? details.join('\n') : undefined;
}

const OTHERS_DEFAULT_GROUP = 'mandatoryGrounds';

/**
 * pcs-api keeps "Others" once, whichever group it was ticked in, so the groups it was ticked in are remembered for
 * the session to show it only where the claimant chose it.
 */
function rememberOthersGroups(req: Request, body: FormBody): void {
  const caseReference = req.params?.caseReference as string | undefined;
  if (!caseReference || !req.session) {
    return;
  }
  const groups = (['mandatoryGrounds', 'discretionaryGrounds'] as const).filter(
    group => checkedValues(body[group], [OTHER_GROUND] as const).length > 0
  );
  req.session.otherGroundsGroups = { ...req.session.otherGroundsGroups, [caseReference]: groups };
}

/**
 * A grounds page's two groups as the form shows them, with "Others" in the groups it was ticked in this session, or
 * the mandatory group. The details are shown once, under the first group that has Others.
 */
function groundsPageForm(
  req: Request,
  selected: readonly string[],
  mandatory: readonly string[],
  discretionary: readonly string[],
  details: string | undefined
): FormBody {
  const othersGroups = req.session?.otherGroundsGroups?.[req.params?.caseReference as string] ?? [OTHERS_DEFAULT_GROUP];
  const inGroup = (group: string, grounds: readonly string[]) =>
    selected.filter(ground => (ground === OTHER_GROUND ? othersGroups.includes(group) : grounds.includes(ground)));
  const detailsGroup = (['mandatoryGrounds', 'discretionaryGrounds'] as const).find(group =>
    othersGroups.includes(group)
  );
  return {
    mandatoryGrounds: inGroup('mandatoryGrounds', mandatory),
    'mandatoryGrounds.otherGroundsDetails':
      (detailsGroup ?? OTHERS_DEFAULT_GROUP) === 'mandatoryGrounds' ? details : undefined,
    discretionaryGrounds: inGroup('discretionaryGrounds', discretionary),
    'discretionaryGrounds.otherGroundsDetails': detailsGroup === 'discretionaryGrounds' ? details : undefined,
  };
}

/**
 * Which list of grounds the tenancy or occupation contract is asked: a regulated or excluded tenancy's, the "Other"
 * short list, or the assured tenancy's or Wales occupation contract's.
 */
function groundsListOf(claim: CitizenPossessionClaim): 'regulated' | 'excluded' | 'otherTenancy' | 'standard' {
  if (isRegulatedClaim(claim)) {
    return 'regulated';
  }
  if (isExcludedClaim(claim)) {
    return 'excluded';
  }
  return isOtherTenancyClaim(claim) ? 'otherTenancy' : 'standard';
}

/**
 * A regulated, an excluded and an "Other" tenancy or occupation contract each have their own grounds, so changing to
 * or from one deletes the grounds chosen for the other type, their reasons, whether rent is owed and the rent arrears
 * answers that followed from them.
 */
function forgetGroundsOfOtherTenancyType(claim: CitizenPossessionClaim): void {
  writeGrounds(claim, {});
  deleteRentAnswers(claim);
}

/**
 * Applies a change of tenancy or contract type, deleting the grounds of the old type when the new one asks a
 * different list. A page saved for later without a type changes nothing.
 */
function changeTenancyType(
  claim: CitizenPossessionClaim,
  change: () => void,
  answered: (claim: CitizenPossessionClaim) => boolean
): void {
  const before = groundsListOf(claim);
  const grounds = groundsOf(claim);
  change();
  if (answered(claim) && groundsListOf(claim) !== before) {
    forgetGroundsOfOtherTenancyType(claim);
  } else {
    writeGrounds(claim, grounds);
  }
}

/** The translation key of a ground's name on its reason page and in check your answers. */
export function reasonGroundLabelKey(claim: CitizenPossessionClaim, ground: string): string {
  return isOtherTenancyClaim(claim) || isExcludedClaim(claim)
    ? `makeAClaim:summary.values.otherTenancyReasonGround.${ground}`
    : `makeAClaim:grounds.${ground}`;
}

/**
 * How each make a claim page reads its answers from the saved claim and writes them back. Every translation
 * between the form and pcs-api's `citizenPossessionClaim` happens here.
 */
interface StepMapping {
  toForm?: (claim: CitizenPossessionClaim, req: Request) => FormBody;
  fromForm?: (claim: CitizenPossessionClaim, body: FormBody, req: Request) => void;
  isAnswered?: (claim: CitizenPossessionClaim, req: Request) => boolean;
  /**
   * The page's `fromForm` decides what Save for later keeps of answers the page would refuse, for a page whose
   * answers only make sense together, such as a rent statement row's amount and date. Otherwise the saved answer of
   * each refused field is kept and the page's other answers are saved.
   */
  refusesItself?: boolean;
  /** For a page asked once for each of several items, the query naming the first item not yet answered. */
  unansweredQuery?: (claim: CitizenPossessionClaim) => string | undefined;
}

export const NOTICE_TYPES = ['NOTICE_SEEKING_POSSESSION', 'NOTICE_TO_QUIT', 'OTHER'] as const;
export const TENANCY_TYPES = ['ASSURED', 'EXCLUDED', 'REGULATED', 'OTHER'] as const;
export const OCCUPATION_CONTRACT_TYPES = ['STANDARD_CONTRACT', 'SECURE_CONTRACT', 'OTHER'] as const;
export const RENT_FREQUENCIES: readonly RentFrequency[] = ['WEEKLY', 'MONTHLY', 'OTHER'];
export const RENT_PAYMENT_PATTERNS: readonly RentPaymentPattern[] = ['FIXED_INTERVALS', 'INFORMAL'];
export const RENT_WEEKDAY_VALUES: readonly RentWeekday[] = RENT_WEEKDAYS;
export const PROOF_TYPES: readonly ProofType[] = ['UPLOAD_STATEMENT', 'TABLE'];
export const LANGUAGES = ['ENGLISH', 'WELSH', 'ENGLISH_AND_WELSH'] as const;
export const ORGANISATION_TYPES = ['INDIVIDUAL', 'ORGANISATION'] as const;

/** The prefix of the additional claimant address page's fields. */
export const ADDITIONAL_CLAIMANT_ADDRESS = 'additionalClaimant';

export function propertyAddressOf(req: Request): CcdCaseAddress | undefined {
  const data = req.res?.locals.validatedCase?.data;
  return data?.citizenPossessionClaim?.propertyAddress ?? data?.propertyAddress;
}

export function accountEmailOf(req: Request): string | undefined {
  return text(req.session?.user?.email);
}

/** The account's email when it is short enough for pcs-api to keep. */
export function usableAccountEmailOf(req: Request): string | undefined {
  const email = accountEmailOf(req);
  return email && email.length <= FIELD_LIMITS.emailAddress ? email : undefined;
}

/** The defendant or additional claimant a page is about: ?index=n, or the first. */
export function itemIndexFromQuery(req: Request): number {
  return indexFromQuery(req.query?.index) ?? 0;
}

interface ItemTypes {
  defendants: DefendantDetails;
  additionalClaimants: AdditionalClaimantDetails;
}

function itemAt<K extends keyof ItemTypes>(
  claim: CitizenPossessionClaim,
  key: K,
  index: number
): ItemTypes[K] | undefined {
  return (claim[key] as CcdCollectionItem<ItemTypes[K]>[] | undefined)?.[index]?.value;
}

/**
 * Updates the item at `index`, adding a new one when `index` is past the end and the page gave it an answer.
 * Returns whether an item was added.
 */
function updateItem<K extends keyof ItemTypes>(
  claim: CitizenPossessionClaim,
  key: K,
  index: number,
  update: (item: ItemTypes[K]) => void
): boolean {
  const items = [...((claim[key] ?? []) as CcdCollectionItem<ItemTypes[K]>[])];
  const position = Math.min(index, items.length);
  const adding = position === items.length;
  const existing = items[position] ?? { id: newItemId(), value: {} as ItemTypes[K] };
  const value = { ...existing.value };
  update(value);
  if (adding && Object.values(value).every(answer => answer === undefined)) {
    return false;
  }
  items[position] = { ...existing, value };
  (claim as Record<K, unknown>)[key] = items;
  return adding;
}

/** Updates the additional claimant ?index= names; adding one means the claimant may have more to add. */
function updateAdditionalClaimant(
  claim: CitizenPossessionClaim,
  req: Request,
  update: (claimant: AdditionalClaimantDetails) => void
): void {
  if (updateItem(claim, 'additionalClaimants', itemIndexFromQuery(req), update)) {
    claim.additionalClaimantsConfirmed = 'NO';
  }
}

export const defendantNameAnswered = (defendant: DefendantDetails | undefined): boolean =>
  defendant?.nameKnown === 'NO' ||
  (defendant?.nameKnown === 'YES' && Boolean(defendant.firstName && defendant.lastName));

export const defendantAddressAnswered = (defendant: DefendantDetails | undefined): boolean =>
  defendant?.addressKnown !== undefined &&
  (defendant.addressKnown === 'NO' ||
    defendant.addressSameAsPossession === 'YES' ||
    (defendant.addressSameAsPossession === 'NO' && isCompleteAddress(defendant.correspondenceAddress)));

/** Whether every question has been answered for an additional claimant. */
export function additionalClaimantAnswered(claimant: AdditionalClaimantDetails | undefined): boolean {
  if (!claimant?.claimantType) {
    return false;
  }
  const named =
    claimant.claimantType === 'INDIVIDUAL'
      ? Boolean(claimant.firstName && claimant.lastName)
      : Boolean(claimant.organisationName);
  return (
    named &&
    isCompleteAddress(claimant.address) &&
    claimant.emailAddress !== undefined &&
    (claimant.contactByPhone === 'NO' || (claimant.contactByPhone === 'YES' && Boolean(claimant.phoneNumber))) &&
    (claimant.contactByText === 'NO' || (claimant.contactByText === 'YES' && Boolean(claimant.textMessageNumber)))
  );
}

/** The additional claimant to ask about next: the first not fully answered, else a new one. */
export function nextAdditionalClaimantIndex(claim: CitizenPossessionClaim): number {
  const claimants = claim.additionalClaimants ?? [];
  const unanswered = claimants.findIndex(claimant => !additionalClaimantAnswered(claimant.value));
  return unanswered === -1 ? claimants.length : unanswered;
}

/**
 * The item a remove page is about: by ?id=, so repeating the request once it is gone changes nothing, or by
 * position for an item saved before it had an id.
 */
export function itemIndexOf(req: Request, items: CcdCollectionItem<unknown>[] | undefined): number | undefined {
  const id = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (typeof id === 'string') {
    const index = (items ?? []).findIndex(item => item.id === id);
    return index === -1 ? undefined : index;
  }
  const index = indexFromQuery(req.query?.index);
  return index !== undefined && index < (items ?? []).length && !items?.[index]?.id ? index : undefined;
}

/** Removes a defendant after the first, for the defendants list's remove link. */
export function removeDefendant(claim: CitizenPossessionClaim, index: number): void {
  if (index > 0) {
    claim.defendants = (claim.defendants ?? []).filter((_, i) => i !== index);
  }
}

/** Removes an additional claimant; once none is left the claimant has no other claimants, which they are asked. */
function removeAdditionalClaimant(claim: CitizenPossessionClaim, index: number): void {
  claim.additionalClaimants = (claim.additionalClaimants ?? []).filter((_, i) => i !== index);
  if (!claim.additionalClaimants.length) {
    delete claim.additionalClaimants;
    claim.hasAdditionalClaimants = 'NO';
  }
}

/** A new collection item's id, which pcs-api keeps, so a page can name the item rather than its position. */
function newItemId(): string {
  return randomUUID();
}

function setNested<K extends keyof CitizenPossessionClaim>(
  claim: CitizenPossessionClaim,
  key: K,
  update: (value: NonNullable<CitizenPossessionClaim[K]>) => void
): void {
  const value = { ...((claim[key] ?? {}) as object) } as NonNullable<CitizenPossessionClaim[K]>;
  update(value);
  claim[key] = value;
}

/**
 * An optional answer: Save and continue with it blank answers it with nothing to add (an empty string), while
 * Save for later with it blank leaves it unanswered.
 */
function optionalText(value: unknown, body: FormBody): string | undefined {
  return body.action === 'saveForLater' ? text(value) : (text(value) ?? '');
}

function isSaveForLater(body: FormBody): boolean {
  return body.action === 'saveForLater';
}

/**
 * One of the circumstances pages: an optional answer, answered by Save and continue even when blank. The page carries
 * its own marker for that, so a blank answer is still answered and Save for later neither answers a page nor
 * un-answers one. A cleared answer is kept as an empty string, not dropped, so it replaces the saved one.
 */
function circumstancesStep(
  field: 'defendantCircumstances' | 'claimantCircumstances',
  answeredField: 'defendantCircumstancesAnswered' | 'claimantCircumstancesAnswered'
): StepMapping {
  const read = (claim: CitizenPossessionClaim) =>
    field === 'defendantCircumstances'
      ? claim.defendantCircumstancesInfo
      : claim.claimantCircumstances?.claimantCircumstancesDetails;
  return {
    toForm: claim => ({ [field]: read(claim) }),
    fromForm: (claim, body) => {
      const answer = text(body[field]) ?? '';
      if (field === 'defendantCircumstances') {
        claim.defendantCircumstancesInfo = answer;
      } else {
        claim.claimantCircumstances = { ...claim.claimantCircumstances, claimantCircumstancesDetails: answer };
      }
      if (!isSaveForLater(body)) {
        claim[answeredField] = 'YES';
      }
    },
    isAnswered: claim => claim[answeredField] === 'YES',
  };
}

function yesNoStep<K extends keyof CitizenPossessionClaim>(
  key: K,
  field: string,
  read: (claim: CitizenPossessionClaim) => string | undefined
): StepMapping {
  return {
    toForm: claim => ({ [field]: fromYesNo(read(claim) as 'YES' | 'NO' | undefined) }),
    fromForm: (claim, body) =>
      setNested(claim, key, value => {
        (value as Record<string, unknown>)[field] = toYesNo(body[field]);
      }),
    isAnswered: claim => read(claim) !== undefined,
  };
}

/** A yes or no question about the grounds, kept in the claim's grounds fields. */
function groundsYesNoStep(field: 'hasRentArrearsGrounds' | 'hasOtherGrounds' | 'hasExcludedGrounds'): StepMapping {
  return {
    toForm: claim => ({ [field]: fromYesNo(groundsOf(claim)[field]) }),
    fromForm: (claim, body) =>
      updateGrounds(claim, grounds => {
        grounds[field] = toYesNo(body[field]);
      }),
    isAnswered: claim => groundsOf(claim)[field] !== undefined,
  };
}

/**
 * A yes or no question whose No answer asks why, as for a document the claimant cannot upload or did not serve. The
 * answers are kept under the form's own names unless `stored` names the fields pcs-api keeps them in.
 */
function withReason(
  key: 'welshCompliance' | 'occupationLicenceDetailsWales' | undefined,
  field: string,
  reasonField: string,
  stored: { answer: string; reason: string } = { answer: field, reason: reasonField }
): StepMapping {
  const read = (claim: CitizenPossessionClaim) =>
    (key ? claim[key] : claim) as Record<string, string | undefined> | undefined;
  const write = (claim: CitizenPossessionClaim, update: (writable: Record<string, unknown>) => void) =>
    key
      ? setNested(claim, key, value => update(value as Record<string, unknown>))
      : update(claim as Record<string, unknown>);
  return {
    toForm: claim => ({
      [field]: fromYesNo(read(claim)?.[stored.answer] as 'YES' | 'NO' | undefined),
      [`${field}.${reasonField}`]: read(claim)?.[stored.reason],
    }),
    fromForm: (claim, body) =>
      write(claim, writable => {
        writable[stored.answer] = toYesNo(body[field]);
        writable[stored.reason] = body[field] === 'no' ? text(body[`${field}.${reasonField}`]) : undefined;
      }),
    isAnswered: claim => {
      const answers = read(claim);
      return (
        answers?.[stored.answer] === 'YES' || (answers?.[stored.answer] === 'NO' && Boolean(answers[stored.reason]))
      );
    },
  };
}

type ServiceFields = Record<string, string | NoticeMethod[] | undefined>;

/** The how-served answers, from the stored ways, dates and details, to the page's form under `field`. */
function serviceToForm(field: string, methods: NoticeMethod[] | undefined, details: ServiceFields): FormBody {
  const form: FormBody = { [field]: methods ?? [] };
  for (const { date, details: detail } of Object.values(NOTICE_METHOD_DETAILS)) {
    form[`${field}.${date}`] = toDateParts(details[date] as string | undefined);
    if (detail) {
      form[`${field}.${detail}`] = details[detail];
    }
  }
  return form;
}

/** The ways chosen on a how-served page, with the date and details of each and nothing for the others. */
function serviceFromBody(
  body: FormBody,
  field: string
): { methods: NoticeMethod[]; details: Record<string, string | undefined> } {
  const methods = checkedValues(body[field], NOTICE_METHODS);
  const details: Record<string, string | undefined> = {};
  for (const [method, { date, details: detail }] of Object.entries(NOTICE_METHOD_DETAILS)) {
    const chosen = methods.includes(method as NoticeMethod);
    details[date] = chosen ? readDate(body, `${field}.${date}`) : undefined;
    if (detail) {
      details[detail] = chosen ? text(body[`${field}.${detail}`]) : undefined;
    }
  }
  return { methods, details };
}

/**
 * Each way a notice or document was served has its date, and its details where it asks for them, as the how-served
 * page requires before it can be saved.
 */
function serviceDetailed(methods: NoticeMethod[] | undefined, service: object | undefined): boolean {
  const fields = (service ?? {}) as ServiceFields;
  return (
    (methods ?? []).length > 0 &&
    (methods ?? []).every(method => {
      const { date, details } = NOTICE_METHOD_DETAILS[method];
      return Boolean(fields[date]) && (!details || Boolean(fields[details]));
    })
  );
}

type ServedDocument =
  'writtenTermsService' | 'energyPerformanceService' | 'gasSafetyReportService' | 'electricalInstallationService';

/** "How did you serve …?" for a document served on the contract holder in Wales. */
function howServedStep(key: ServedDocument): StepMapping {
  return {
    toForm: claim => {
      const service = claim.welshCompliance?.[key] ?? {};
      return serviceToForm('methods', service.methods?.map(fromNoticeServiceMethod), service as ServiceFields);
    },
    fromForm: (claim, body) =>
      setNested(claim, 'welshCompliance', compliance => {
        const { methods, details } = serviceFromBody(body, 'methods');
        compliance[key] = { methods: methods.map(toNoticeServiceMethod), ...details } as ServiceDetails;
      }),
    isAnswered: claim =>
      serviceDetailed(
        claim.welshCompliance?.[key]?.methods?.map(fromNoticeServiceMethod),
        claim.welshCompliance?.[key]
      ),
  };
}

/** Whether Others, when chosen on a grounds page, has its details. */
function othersDetailed(claim: CitizenPossessionClaim): boolean {
  return !groundsOf(claim).otherGrounds?.includes(OTHER_GROUND) || Boolean(groundsOf(claim).otherGroundsDetails);
}

/** Whether the grounds page's own answers are given: a ground chosen, and the details when it is Others. */
function otherGroundsAnswered(claim: CitizenPossessionClaim): boolean {
  return Boolean(groundsOf(claim).otherGrounds?.length) && othersDetailed(claim);
}

function moneyStep(
  field: 'rentAmount' | 'arrearsAtNoticeDate' | 'currentArrears',
  stored: 'rentDetails_CurrentRent' | 'rentArrears_ArrearsAtNoticeDate' | 'rentArrears_Total'
): StepMapping {
  return {
    toForm: claim => ({ [field]: penceToPounds(claim[stored]) }),
    fromForm: (claim, body) => {
      claim[stored] = readPence(body[field]);
    },
    isAnswered: claim => claim[stored] !== undefined,
  };
}

/** The period the rent statement covers: from the date the claimant gave, or else as its rows show it, to today. */
export function rentStatementRange(claim: CitizenPossessionClaim, req: Request): StatementRange | undefined {
  const caseId = req.res?.locals.validatedCase?.id;
  const statementStart =
    (caseId ? req.session?.rentStatementPeriods?.[caseId]?.statementStart : undefined) ??
    statementStartOf(claim.rentStatement?.rentHistoryTable);
  return statementStart ? { statementStart, statementEnd: todayInLondon() } : undefined;
}

/** Remembers the date the claimant gave for this claim's rent statement to start, which the claim itself has no field for. */
function rememberStatementStart(req: Request, statementStart: string): void {
  const caseId = req.res?.locals.validatedCase?.id;
  if (caseId && req.session) {
    req.session.rentStatementPeriods = { ...req.session.rentStatementPeriods, [caseId]: { statementStart } };
  }
}

/** What to lay a rent statement out again from, or undefined when there is no statement to lay out again. */
function regenerationInput(terms: RentTerms, range: StatementRange | undefined): RentPeriodsInput | undefined {
  if (
    !range ||
    !isReadable(terms.rentAmount) ||
    !terms.rentFrequency ||
    (terms.rentDueDay as unknown) === UNREADABLE ||
    (terms.rentIntervalCount as unknown) === UNREADABLE ||
    !terms.rentHistoryTable?.length
  ) {
    return undefined;
  }
  return {
    rentAmount: terms.rentAmount,
    rentFrequency: terms.rentFrequency,
    rentDueDay: terms.rentDueDay,
    rentDueWeekday: terms.rentDueWeekday,
    rentIntervalCount: terms.rentIntervalCount,
    rentIntervalUnit: terms.rentIntervalUnit,
    ...range,
  };
}

/**
 * Lays the rent statement out again over the same period after the rent, how often or the due day changed.
 * False, leaving the statement as it was, when the period would then hold more rent periods than it can show.
 */
function regenerateRentTable(
  claim: CitizenPossessionClaim,
  range: StatementRange | undefined,
  previous: RentPeriodsInput | undefined
): boolean {
  const input = regenerationInput(rentTermsOf(claim), range);
  if (!input) {
    return true;
  }
  const generated = rentPeriodsWithinLimit(input);
  if (!generated) {
    return false;
  }
  // Saving the schedule it already has keeps the claimant's changes to a period's amount or date due.
  const unchanged = previous !== undefined && JSON.stringify(previous) === JSON.stringify(input);
  setNested(claim, 'rentStatement', statement => {
    statement.rentHistoryTable = mergeRentPeriods(generated, statement.rentHistoryTable, unchanged);
  });
  return true;
}

/**
 * Applies a change to the rent, then lays out again the statement it was the basis of. A change that would give
 * the statement more rent periods than it can show is not kept, since Save for later skips the page's check.
 */
function changeRent(claim: CitizenPossessionClaim, req: Request, change: () => void): void {
  const range = rentStatementRange(claim, req);
  const before = cloneDeep(pick(claim, [...RENT_FIELDS, 'rentStatement']));
  const previous = regenerationInput(rentTermsOf(claim), range);
  change();
  if (!regenerateRentTable(claim, range, previous)) {
    deleteRentAnswers(claim);
    Object.assign(claim, before);
  }
}

/** Whether changing how often or on which day rent is due would give the rent statement too many periods. */
export function rentChangeExceedsLimit(
  claim: CitizenPossessionClaim,
  req: Request,
  change: Partial<
    Pick<
      RentTerms,
      'rentAmount' | 'rentFrequency' | 'rentDueDay' | 'rentDueWeekday' | 'rentIntervalCount' | 'rentIntervalUnit'
    >
  >
): boolean {
  const input = regenerationInput({ ...rentTermsOf(claim), ...change }, rentStatementRange(claim, req));
  return input !== undefined && exceedsRentPeriodLimit(input);
}

function documentsAnswered(documents: unknown[] | undefined): boolean {
  return Array.isArray(documents) && documents.length > 0;
}

export const claimMappings: Record<string, StepMapping> = {
  'do-you-need-help-paying-the-fee': {
    toForm: claim => ({ helpWithFeesNeeded: fromYesNo(claim.helpWithFees?.needHwf) }),
    fromForm: (claim, body) =>
      setNested(claim, 'helpWithFees', helpWithFees => {
        helpWithFees.needHwf = toYesNo(body.helpWithFeesNeeded);
        // No help needed: whether they applied, and the reference, no longer apply, as the start journey drops them.
        if (helpWithFees.needHwf === 'NO') {
          delete helpWithFees.appliedForHwf;
          delete helpWithFees.hwfReference;
        }
      }),
    isAnswered: claim => claim.helpWithFees?.needHwf !== undefined,
  },

  'have-you-already-applied-for-help-with-fees': {
    toForm: claim => ({
      alreadyAppliedForHwf: fromYesNo(claim.helpWithFees?.appliedForHwf),
      'alreadyAppliedForHwf.hwfReference': claim.helpWithFees?.hwfReference,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'helpWithFees', helpWithFees => {
        helpWithFees.appliedForHwf = toYesNo(body.alreadyAppliedForHwf);
        helpWithFees.hwfReference =
          helpWithFees.appliedForHwf === 'YES'
            ? normaliseHwfReference(text(body['alreadyAppliedForHwf.hwfReference']) ?? '') || undefined
            : undefined;
      }),
    /** Answered only once the claimant has applied and given the reference: having not applied stops the claim. */
    isAnswered: claim => claim.helpWithFees?.appliedForHwf === 'YES' && Boolean(claim.helpWithFees.hwfReference),
  },

  'individual-or-organisation': {
    toForm: claim => ({ individualOrOrganisation: claim.claimant?.clientClaimantType }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.clientClaimantType = oneOf(body.individualOrOrganisation, ORGANISATION_TYPES);
      }),
    isAnswered: claim => claim.claimant?.clientClaimantType !== undefined,
  },

  'claimant-name': {
    toForm: claim => ({ firstName: claim.claimant?.firstName, lastName: claim.claimant?.lastName }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        const firstName = text(body.firstName);
        const lastName = text(body.lastName);
        if (isAcceptedPersonName(firstName, lastName)) {
          claimant.firstName = firstName;
          claimant.lastName = lastName;
        }
      }),
    isAnswered: claim => Boolean(claim.claimant?.firstName && claim.claimant?.lastName),
  },

  'organisation-name': {
    toForm: claim => ({ organisationName: claim.claimant?.organisationName }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        const organisationName = text(body.organisationName);
        if (isAcceptedName(organisationName, FIELD_LIMITS.organisationName)) {
          claimant.organisationName = organisationName;
        }
      }),
    isAnswered: claim => Boolean(claim.claimant?.organisationName),
  },

  'claimant-address': {
    toForm: claim => addressToForm(claim.claimant?.address, 'claimant'),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.address = addressFromBody(body, 'claimant');
      }),
    isAnswered: claim => isCompleteAddress(claim.claimant?.address),
  },

  'claimant-email': {
    toForm: (claim, req) => {
      const { contactByEmail, emailAddress } = claim.claimant ?? {};
      return contactByEmail === 'NO' || !usableAccountEmailOf(req)
        ? { useAccountEmail: 'no', 'useAccountEmail.emailAddress': emailAddress }
        : { useAccountEmail: fromYesNo(contactByEmail) };
    },
    fromForm: (claim, body, req) =>
      setNested(claim, 'claimant', claimant => {
        claimant.contactByEmail = toYesNo(body.useAccountEmail);
        if (claimant.contactByEmail === 'YES' && !usableAccountEmailOf(req)) {
          claimant.contactByEmail = undefined;
        }
        claimant.emailAddress =
          claimant.contactByEmail === 'YES'
            ? usableAccountEmailOf(req)
            : claimant.contactByEmail === 'NO'
              ? text(body['useAccountEmail.emailAddress'])
              : undefined;
      }),
    isAnswered: claim => Boolean(claim.claimant?.emailAddress),
  },

  'claimant-phone': {
    toForm: claim => ({
      contactByPhone: fromYesNo(claim.claimant?.contactByPhone),
      'contactByPhone.phoneNumber': claim.claimant?.phoneNumber,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.contactByPhone = toYesNo(body.contactByPhone);
        claimant.phoneNumber = claimant.contactByPhone === 'YES' ? text(body['contactByPhone.phoneNumber']) : undefined;
      }),
    isAnswered: claim => {
      const { contactByPhone, phoneNumber } = claim.claimant ?? {};
      return contactByPhone === 'NO' || (contactByPhone === 'YES' && Boolean(phoneNumber));
    },
  },

  'claimant-text-message': {
    toForm: claim => ({
      contactByText: fromYesNo(claim.claimant?.contactByText),
      'contactByText.textMessageNumber': claim.claimant?.textMessageNumber,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'claimant', claimant => {
        claimant.contactByText = toYesNo(body.contactByText);
        claimant.textMessageNumber =
          claimant.contactByText === 'YES' ? text(body['contactByText.textMessageNumber']) : undefined;
      }),
    isAnswered: claim => {
      const { contactByText, textMessageNumber } = claim.claimant ?? {};
      return contactByText === 'NO' || (contactByText === 'YES' && Boolean(textMessageNumber));
    },
  },

  'multiple-claimants': {
    // Once another claimant has been added the question is asked again: only a No to that is shown back.
    toForm: claim =>
      claim.additionalClaimants?.some(claimant => additionalClaimantAnswered(claimant.value))
        ? claim.additionalClaimantsConfirmed === 'YES'
          ? { multipleClaimants: 'no' }
          : {}
        : { multipleClaimants: fromYesNo(claim.hasAdditionalClaimants) },
    // Answering No after adding claimants means there are no more to add, so the answered ones stay.
    fromForm: (claim, body) => {
      const answered = toYesNo(body.multipleClaimants);
      if (answered === 'NO') {
        claim.additionalClaimants = (claim.additionalClaimants ?? []).filter(claimant =>
          additionalClaimantAnswered(claimant.value)
        );
      }
      if (answered) {
        claim.additionalClaimantsConfirmed = answered === 'NO' ? 'YES' : 'NO';
      }
      claim.hasAdditionalClaimants = answered === 'NO' && claim.additionalClaimants?.length ? 'YES' : answered;
    },
    isAnswered: claim =>
      claim.hasAdditionalClaimants === 'NO' ||
      (claim.hasAdditionalClaimants === 'YES' &&
        claim.additionalClaimantsConfirmed === 'YES' &&
        Boolean(claim.additionalClaimants?.length) &&
        (claim.additionalClaimants ?? []).every(claimant => additionalClaimantAnswered(claimant.value))),
  },

  'additional-claimant-type': {
    toForm: (claim, req) => ({
      individualOrOrganisation: itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.claimantType,
    }),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.claimantType = oneOf(body.individualOrOrganisation, ORGANISATION_TYPES);
      }),
  },

  'additional-claimant-name': {
    toForm: (claim, req) => {
      const claimant = itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req));
      return { firstName: claimant?.firstName, lastName: claimant?.lastName };
    },
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        const firstName = text(body.firstName);
        const lastName = text(body.lastName);
        if (isAcceptedPersonName(firstName, lastName)) {
          claimant.firstName = firstName;
          claimant.lastName = lastName;
        }
      }),
  },

  'additional-claimant-organisation-name': {
    toForm: (claim, req) => ({
      organisationName: itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.organisationName,
    }),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        const organisationName = text(body.organisationName);
        if (isAcceptedName(organisationName, FIELD_LIMITS.organisationName)) {
          claimant.organisationName = organisationName;
        }
      }),
  },

  'additional-claimant-address': {
    toForm: (claim, req) =>
      addressToForm(
        itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.address,
        ADDITIONAL_CLAIMANT_ADDRESS
      ),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.address = addressFromBody(body, ADDITIONAL_CLAIMANT_ADDRESS);
      }),
  },

  'additional-claimant-email': {
    toForm: (claim, req) => ({
      emailAddress: itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req))?.emailAddress,
    }),
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.emailAddress = optionalText(body.emailAddress, body);
      }),
  },

  'additional-claimant-phone': {
    toForm: (claim, req) => {
      const claimant = itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req));
      return {
        contactByPhone: fromYesNo(claimant?.contactByPhone),
        'contactByPhone.phoneNumber': claimant?.phoneNumber,
      };
    },
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.contactByPhone = toYesNo(body.contactByPhone);
        claimant.phoneNumber = claimant.contactByPhone === 'YES' ? text(body['contactByPhone.phoneNumber']) : undefined;
      }),
  },

  'additional-claimant-text-message': {
    toForm: (claim, req) => {
      const claimant = itemAt(claim, 'additionalClaimants', itemIndexFromQuery(req));
      return {
        contactByText: fromYesNo(claimant?.contactByText),
        'contactByText.textMessageNumber': claimant?.textMessageNumber,
      };
    },
    fromForm: (claim, body, req) =>
      updateAdditionalClaimant(claim, req, claimant => {
        claimant.contactByText = toYesNo(body.contactByText);
        claimant.textMessageNumber =
          claimant.contactByText === 'YES' ? text(body['contactByText.textMessageNumber']) : undefined;
      }),
  },

  'defendant-name': {
    toForm: (claim, req) => {
      const defendant = itemAt(claim, 'defendants', itemIndexFromQuery(req));
      return {
        nameKnown: fromYesNo(defendant?.nameKnown),
        'nameKnown.firstName': defendant?.firstName,
        'nameKnown.lastName': defendant?.lastName,
      };
    },
    fromForm: (claim, body, req) => {
      const added = updateItem(claim, 'defendants', itemIndexFromQuery(req), defendant => {
        defendant.nameKnown = toYesNo(body.nameKnown);
        defendant.firstName = defendant.nameKnown === 'YES' ? text(body['nameKnown.firstName']) : undefined;
        defendant.lastName = defendant.nameKnown === 'YES' ? text(body['nameKnown.lastName']) : undefined;
      });
      if (added) {
        claim.defendantsConfirmed = 'NO';
      }
    },
    isAnswered: claim => defendantNameAnswered(itemAt(claim, 'defendants', 0)),
  },

  'defendant-address': {
    toForm: (claim, req) => {
      const defendant = itemAt(claim, 'defendants', itemIndexFromQuery(req));
      if (defendant?.addressSameAsPossession === 'YES') {
        return { sameAsProperty: 'yes' };
      }
      return defendant?.addressSameAsPossession === 'NO'
        ? { sameAsProperty: 'no', ...addressToForm(defendant.correspondenceAddress, 'defendant') }
        : {};
    },
    fromForm: (claim, body, req) =>
      updateItem(claim, 'defendants', itemIndexFromQuery(req), defendant => {
        defendant.addressSameAsPossession = toYesNo(body.sameAsProperty);
        defendant.correspondenceAddress =
          defendant.addressSameAsPossession === 'NO' ? addressFromBody(body, 'defendant') : undefined;
        defendant.addressKnown =
          defendant.addressSameAsPossession === 'YES' || defendant.correspondenceAddress ? 'YES' : undefined;
      }),
    isAnswered: claim => {
      const defendant = itemAt(claim, 'defendants', 0);
      return defendant?.addressSameAsPossession === 'YES' || isCompleteAddress(defendant?.correspondenceAddress);
    },
  },

  'additional-defendants': {
    toForm: claim => (claim.defendantsConfirmed === 'YES' ? { additionalDefendants: 'no' } : {}),
    fromForm: (claim, body) => {
      const answer = toYesNo(body.additionalDefendants);
      if (answer) {
        claim.defendantsConfirmed = answer === 'NO' ? 'YES' : 'NO';
      }
    },
    isAnswered: claim =>
      claim.defendantsConfirmed === 'YES' &&
      Boolean(claim.defendants?.length) &&
      (claim.defendants ?? []).every(
        defendant => defendantNameAnswered(defendant.value) && defendantAddressAnswered(defendant.value)
      ),
  },

  'tenancy-type': {
    toForm: claim => ({
      tenancyType: tenancyTypeOf(claim),
      'tenancyType.otherTenancyTypeDetails': claim.tenancy_DetailsOfOtherTypeOfTenancyLicence,
    }),
    fromForm: (claim, body) =>
      changeTenancyType(
        claim,
        () => {
          const type = oneOf(body.tenancyType, TENANCY_TYPES);
          claim.tenancy_PrivateLandlordTypeOfTenancyLicence = type && TENANCY_TYPE_VALUES[type];
          claim.tenancy_DetailsOfOtherTypeOfTenancyLicence =
            type === 'OTHER' ? text(body['tenancyType.otherTenancyTypeDetails']) : undefined;
        },
        answered => answered.tenancy_PrivateLandlordTypeOfTenancyLicence !== undefined
      ),
    isAnswered: claim =>
      tenancyTypeOf(claim) !== undefined &&
      (tenancyTypeOf(claim) !== 'OTHER' || Boolean(claim.tenancy_DetailsOfOtherTypeOfTenancyLicence)),
  },

  'tenancy-start-date': {
    toForm: claim => ({ tenancyStartDate: toDateParts(claim.tenancy_TenancyLicenceDate) }),
    fromForm: (claim, body) => {
      claim.tenancy_TenancyLicenceDate = readDate(body, 'tenancyStartDate');
    },
    isAnswered: claim => claim.tenancy_TenancyLicenceDate !== undefined,
  },

  'tenancy-agreement': withReason(undefined, 'tenancyAgreementAvailable', 'noTenancyAgreementReason', {
    answer: 'tenancy_HasCopyOfTenancyLicence',
    reason: 'tenancy_ReasonsForNoTenancyLicenceDocuments',
  }),

  'upload-tenancy-agreement': {
    isAnswered: claim => documentsAnswered(claim.tenancy_TenancyLicenceDocuments),
  },

  'occupation-contract-type': {
    toForm: claim => ({
      occupationContractType: claim.occupationLicenceDetailsWales?.occupationLicenceTypeWales,
      'occupationContractType.otherOccupationContractDetails':
        claim.occupationLicenceDetailsWales?.otherLicenceTypeDetails,
    }),
    fromForm: (claim, body) =>
      changeTenancyType(
        claim,
        () =>
          setNested(claim, 'occupationLicenceDetailsWales', licence => {
            licence.occupationLicenceTypeWales = oneOf(body.occupationContractType, OCCUPATION_CONTRACT_TYPES);
            licence.otherLicenceTypeDetails =
              licence.occupationLicenceTypeWales === 'OTHER'
                ? text(body['occupationContractType.otherOccupationContractDetails'])
                : undefined;
          }),
        answered => answered.occupationLicenceDetailsWales?.occupationLicenceTypeWales !== undefined
      ),
    isAnswered: claim => {
      const licence = claim.occupationLicenceDetailsWales;
      return (
        licence?.occupationLicenceTypeWales !== undefined &&
        (licence.occupationLicenceTypeWales !== 'OTHER' || Boolean(licence.otherLicenceTypeDetails))
      );
    },
  },

  'occupation-contract-start-date': {
    toForm: claim => ({
      occupationContractStartDate: toDateParts(claim.occupationLicenceDetailsWales?.licenceStartDate),
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'occupationLicenceDetailsWales', licence => {
        licence.licenceStartDate = readDate(body, 'occupationContractStartDate');
      }),
    isAnswered: claim => claim.occupationLicenceDetailsWales?.licenceStartDate !== undefined,
  },

  'occupation-contract-agreement': withReason(
    'occupationLicenceDetailsWales',
    'tenancyAgreementAvailable',
    'noTenancyAgreementReason',
    { answer: 'hasCopyOfLicence', reason: 'reasonsForNoLicenceDocuments' }
  ),

  'upload-occupation-contract': {
    isAnswered: claim => documentsAnswered(claim.occupationLicenceDetailsWales?.licenceDocuments),
  },

  'written-terms-served': yesNoStep(
    'welshCompliance',
    'writtenTermsServed',
    claim => claim.welshCompliance?.writtenTermsServed
  ),

  'written-terms-method': howServedStep('writtenTermsService'),

  'written-terms-available': withReason('welshCompliance', 'writtenTermsAvailable', 'noWrittenTermsReason'),

  'upload-written-terms': {
    isAnswered: claim => documentsAnswered(claim.welshCompliance?.writtenTermsDocuments),
  },

  'rent-smart-wales': {
    toForm: claim => ({
      rentSmartWalesLicensed: fromYesNo(claim.welshCompliance?.rentSmartWalesLicensed),
      'rentSmartWalesLicensed.landlordRegistrationNumber': claim.welshCompliance?.landlordRegistrationNumber,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'welshCompliance', compliance => {
        compliance.rentSmartWalesLicensed = toYesNo(body.rentSmartWalesLicensed);
        const licensed = compliance.rentSmartWalesLicensed === 'YES';
        compliance.landlordRegistrationNumber = licensed
          ? text(body['rentSmartWalesLicensed.landlordRegistrationNumber'])
          : undefined;
        if (licensed) {
          compliance.licensedAgentAppointed = undefined;
          compliance.licensedAgentName = undefined;
          compliance.licensedAgentRegistrationNumber = undefined;
        }
      }),
    isAnswered: claim =>
      claim.welshCompliance?.rentSmartWalesLicensed === 'NO' ||
      (claim.welshCompliance?.rentSmartWalesLicensed === 'YES' &&
        Boolean(claim.welshCompliance.landlordRegistrationNumber)),
  },

  'licensed-agent': {
    toForm: claim => ({
      licensedAgentAppointed: fromYesNo(claim.welshCompliance?.licensedAgentAppointed),
      'licensedAgentAppointed.licensedAgentName': claim.welshCompliance?.licensedAgentName,
      'licensedAgentAppointed.licensedAgentRegistrationNumber': claim.welshCompliance?.licensedAgentRegistrationNumber,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'welshCompliance', compliance => {
        compliance.licensedAgentAppointed = toYesNo(body.licensedAgentAppointed);
        const appointed = compliance.licensedAgentAppointed === 'YES';
        compliance.licensedAgentName = appointed ? text(body['licensedAgentAppointed.licensedAgentName']) : undefined;
        compliance.licensedAgentRegistrationNumber = appointed
          ? text(body['licensedAgentAppointed.licensedAgentRegistrationNumber'])
          : undefined;
      }),
    isAnswered: claim =>
      claim.welshCompliance?.licensedAgentAppointed === 'NO' ||
      (claim.welshCompliance?.licensedAgentAppointed === 'YES' &&
        Boolean(claim.welshCompliance.licensedAgentName && claim.welshCompliance.licensedAgentRegistrationNumber)),
  },

  'deposit-received': yesNoStep('welshCompliance', 'depositReceived', claim => claim.welshCompliance?.depositReceived),

  'deposit-protected': {
    toForm: claim => ({
      depositProtected: fromYesNo(claim.welshCompliance?.depositProtected),
      'depositProtected.depositSchemeNumber': claim.welshCompliance?.depositSchemeNumber,
      'depositProtected.depositNotProtectedReason': claim.welshCompliance?.depositNotProtectedReason,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'welshCompliance', compliance => {
        compliance.depositProtected = toYesNo(body.depositProtected);
        compliance.depositSchemeNumber =
          compliance.depositProtected === 'YES' ? text(body['depositProtected.depositSchemeNumber']) : undefined;
        compliance.depositNotProtectedReason =
          compliance.depositProtected === 'NO' ? text(body['depositProtected.depositNotProtectedReason']) : undefined;
      }),
    isAnswered: claim =>
      (claim.welshCompliance?.depositProtected === 'YES' && Boolean(claim.welshCompliance.depositSchemeNumber)) ||
      (claim.welshCompliance?.depositProtected === 'NO' && Boolean(claim.welshCompliance.depositNotProtectedReason)),
  },

  hmo: yesNoStep(
    'welshCompliance',
    'houseInMultipleOccupation',
    claim => claim.welshCompliance?.houseInMultipleOccupation
  ),

  'hmo-licence-available': withReason('welshCompliance', 'hmoLicenceAvailable', 'noHmoLicenceReason'),

  'upload-hmo-licence': {
    isAnswered: claim => documentsAnswered(claim.welshCompliance?.hmoLicenceDocuments),
  },

  'epc-available': withReason(undefined, 'hasEnergyPerformanceCertificate', 'noEnergyPerformanceCertificateReason', {
    answer: 'walesDocs_HasEnergyPerformanceCertificate',
    reason: 'walesDocs_NoEpcReason',
  }),

  'upload-epc': {
    isAnswered: claim => documentsAnswered(claim.walesDocs_EnergyPerformance),
  },

  'epc-served': withReason('welshCompliance', 'energyPerformanceServed', 'noEnergyPerformanceServedReason'),

  'epc-method': howServedStep('energyPerformanceService'),

  'gas-safety-available': withReason(undefined, 'hasGasSafetyReport', 'noGasSafetyReportReason', {
    answer: 'walesDocs_HasGasSafetyReport',
    reason: 'walesDocs_NoGasReportReason',
  }),

  'upload-gas-safety': {
    isAnswered: claim => documentsAnswered(claim.walesDocs_GasSafetyReport),
  },

  'gas-safety-served': withReason('welshCompliance', 'gasSafetyReportServed', 'noGasSafetyReportServedReason'),

  'gas-safety-method': howServedStep('gasSafetyReportService'),

  'eicr-available': withReason(
    undefined,
    'hasElectricalInstallationConditionReport',
    'noElectricalInstallationConditionReason',
    {
      answer: 'walesDocs_HasElectricalInstallationConditionReport',
      reason: 'walesDocs_NoEicrReason',
    }
  ),

  'upload-eicr': {
    isAnswered: claim => documentsAnswered(claim.walesDocs_ElectricalInstallation),
  },

  'eicr-served': withReason('welshCompliance', 'electricalInstallationServed', 'noElectricalInstallationServedReason'),

  'eicr-method': howServedStep('electricalInstallationService'),

  'upload-other-documents': {
    fromForm: (claim, body) => {
      if (body.action !== 'saveForLater') {
        claim.otherDocuments = claim.otherDocuments ?? [];
      }
    },
    isAnswered: claim => Array.isArray(claim.otherDocuments),
  },

  'uploaded-documents': {
    toForm: claim => ({ uploadedDocumentChecklist: claim.documentsYouveUploaded ?? [] }),
    fromForm: (claim, body) => {
      const ticked = checkedValues(body.uploadedDocumentChecklist, UPLOADED_DOCUMENT_CHECKLIST);
      // Nothing ticked is an answer only on Save and continue, so Save for later leaves the task unfinished
      claim.documentsYouveUploaded = body.action === 'saveForLater' && ticked.length === 0 ? undefined : ticked;
    },
    isAnswered: claim => Array.isArray(claim.documentsYouveUploaded),
  },

  'other-reasons': {
    toForm: claim => ({
      hasOtherReasons: fromYesNo(claim.additionalReasonsForPossession?.hasReasons),
      'hasOtherReasons.otherReasonsDetail': claim.additionalReasonsForPossession?.reasons,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'additionalReasonsForPossession', reasons => {
        reasons.hasReasons = toYesNo(body.hasOtherReasons);
        reasons.reasons = reasons.hasReasons === 'YES' ? text(body['hasOtherReasons.otherReasonsDetail']) : undefined;
      }),
    isAnswered: claim =>
      claim.additionalReasonsForPossession?.hasReasons === 'NO' ||
      (claim.additionalReasonsForPossession?.hasReasons === 'YES' &&
        Boolean(claim.additionalReasonsForPossession.reasons)),
  },

  'general-application': {
    toForm: claim => ({ generalApplicationIntent: fromYesNo(claim.applicationWithClaim) }),
    fromForm: (claim, body) => {
      claim.applicationWithClaim = toYesNo(body.generalApplicationIntent);
    },
    isAnswered: claim => claim.applicationWithClaim !== undefined,
  },

  'language-used': {
    toForm: claim => ({ languageUsed: claim.languageUsed }),
    fromForm: (claim, body) => {
      claim.languageUsed = oneOf(body.languageUsed, LANGUAGES);
    },
    isAnswered: claim => claim.languageUsed !== undefined,
  },

  'rent-arrears-claim': groundsYesNoStep('hasRentArrearsGrounds'),

  'rent-arrears-grounds': {
    toForm: claim => ({ rentArrearsGrounds: groundsOf(claim).rentArrearsGrounds ?? [] }),
    fromForm: (claim, body) =>
      updateGrounds(claim, grounds => {
        grounds.rentArrearsGrounds = checkedValues(body.rentArrearsGrounds, RENT_ARREARS_GROUNDS);
      }),
    isAnswered: claim => Boolean(groundsOf(claim).rentArrearsGrounds?.length),
  },

  'other-grounds-claim': groundsYesNoStep('hasOtherGrounds'),

  'other-grounds': {
    toForm: (claim, req) =>
      groundsPageForm(
        req,
        [
          ...(groundsOf(claim).otherGrounds ?? []),
          ...(groundsOf(claim).hasRentArrearsGrounds === 'YES' ? (groundsOf(claim).rentArrearsGrounds ?? []) : []),
        ],
        MANDATORY_GROUNDS_LISTED,
        DISCRETIONARY_GROUNDS_LISTED,
        groundsOf(claim).otherGroundsDetails
      ),
    fromForm: (claim, body, req) => {
      rememberOthersGroups(req, body);
      updateGrounds(claim, grounds => {
        const ticked = [
          ...checkedValues(body.mandatoryGrounds, [...MANDATORY_GROUNDS_LISTED, OTHER_GROUND] as const),
          ...checkedValues(body.discretionaryGrounds, [...DISCRETIONARY_GROUNDS_LISTED, OTHER_GROUND] as const),
        ].filter((ground, index, all) => all.indexOf(ground) === index);
        const rentArrears = ticked.filter(isRentArrearsGround);
        const listed = ticked.filter(ground => !isRentArrearsGround(ground) && ground !== OTHER_GROUND);
        if (rentArrears.length) {
          grounds.hasRentArrearsGrounds = 'YES';
          grounds.rentArrearsGrounds = rentArrears;
        } else if (grounds.hasRentArrearsGrounds === 'YES') {
          grounds.hasRentArrearsGrounds = 'NO';
          delete grounds.rentArrearsGrounds;
        }
        grounds.otherGrounds = [...listed, ...(ticked.includes(OTHER_GROUND) ? [OTHER_GROUND] : [])] as OtherGround[];
        if (rentArrears.length) {
          grounds.hasOtherGrounds = grounds.otherGrounds.length ? 'YES' : 'NO';
        } else {
          delete grounds.hasOtherGrounds;
        }
        grounds.otherGroundsDetails = ticked.includes(OTHER_GROUND) ? otherGroundsDetailsOf(body) : undefined;
        grounds.groundReasons = (grounds.groundReasons ?? []).filter(
          item => item.value.ground && grounds.otherGrounds?.includes(item.value.ground as OtherGround)
        );
        if (grounds.hasOtherGrounds === 'NO') {
          delete grounds.otherGrounds;
          delete grounds.otherGroundsDetails;
          delete grounds.groundReasons;
        }
      });
    },
    isAnswered: claim => otherGroundsAnswered(claim),
  },

  'regulated-grounds': {
    toForm: (claim, req) =>
      groundsPageForm(
        req,
        [
          ...(groundsOf(claim).regulatedGrounds ?? []),
          ...(groundsOf(claim).otherGrounds?.includes(OTHER_GROUND) ? [OTHER_GROUND] : []),
        ],
        REGULATED_MANDATORY_GROUNDS,
        REGULATED_DISCRETIONARY_GROUNDS,
        groundsOf(claim).otherGroundsDetails
      ),
    fromForm: (claim, body, req) => {
      rememberOthersGroups(req, body);
      updateGrounds(claim, grounds => {
        const ticked = [
          ...checkedValues(body.mandatoryGrounds, [...REGULATED_MANDATORY_GROUNDS, OTHER_GROUND] as const),
          ...checkedValues(body.discretionaryGrounds, [...REGULATED_DISCRETIONARY_GROUNDS, OTHER_GROUND] as const),
        ];
        const chosen = ticked.filter((ground): ground is RegulatedGround => ground !== OTHER_GROUND);
        grounds.regulatedGrounds = chosen;
        grounds.otherGrounds = ticked.includes(OTHER_GROUND) ? [OTHER_GROUND] : [];
        grounds.otherGroundsDetails = ticked.includes(OTHER_GROUND) ? otherGroundsDetailsOf(body) : undefined;
        if (!chosen.includes(REGULATED_RENT_ARREARS_GROUND)) {
          delete grounds.hasRentArrearsGrounds;
        }
        grounds.regulatedGroundReasons = (grounds.regulatedGroundReasons ?? []).filter(
          item => item.value.ground && chosen.includes(item.value.ground as RegulatedGround)
        );
      });
    },
    isAnswered: claim =>
      Boolean(groundsOf(claim).regulatedGrounds?.length || groundsOf(claim).otherGrounds?.length) &&
      othersDetailed(claim),
  },

  'wales-grounds': {
    toForm: claim => {
      const grounds = groundsOf(claim);
      return {
        walesDiscretionaryGrounds: [
          ...(grounds?.walesDiscretionaryGrounds ?? []),
          ...(grounds?.otherGrounds?.includes(OTHER_GROUND) ? [OTHER_GROUND] : []),
        ],
        'walesDiscretionaryGrounds.otherGroundsDetails': grounds?.otherGroundsDetails,
        'walesDiscretionaryGrounds.walesEstateManagementGrounds': grounds?.walesEstateManagementGrounds ?? [],
        walesMandatoryGrounds: grounds?.walesMandatoryGrounds ?? [],
      };
    },
    fromForm: (claim, body) =>
      updateGrounds(claim, grounds => {
        const discretionary = checkedValues(body.walesDiscretionaryGrounds, [
          ...WALES_DISCRETIONARY_GROUNDS,
          OTHER_GROUND,
        ] as const);
        grounds.walesDiscretionaryGrounds = discretionary.filter(ground => ground !== OTHER_GROUND);
        grounds.walesMandatoryGrounds = checkedValues(body.walesMandatoryGrounds, walesMandatoryGroundsOffered(claim));
        grounds.walesEstateManagementGrounds = discretionary.includes(ESTATE_MANAGEMENT_GROUND)
          ? checkedValues(
              body['walesDiscretionaryGrounds.walesEstateManagementGrounds'],
              WALES_ESTATE_MANAGEMENT_GROUNDS
            )
          : [];
        grounds.otherGrounds = discretionary.includes(OTHER_GROUND) ? [OTHER_GROUND] : [];
        grounds.otherGroundsDetails = discretionary.includes(OTHER_GROUND)
          ? text(body['walesDiscretionaryGrounds.otherGroundsDetails'])
          : undefined;
        const chosen: string[] = [...grounds.walesDiscretionaryGrounds, ...grounds.walesMandatoryGrounds];
        grounds.hasRentArrearsGrounds = chosen.some(ground => WALES_RENT_ARREARS_GROUNDS.includes(ground))
          ? 'YES'
          : 'NO';
        const asked = groundsNeedingReasons(claim, grounds);
        grounds.walesGroundReasons = (grounds.walesGroundReasons ?? []).filter(
          item => item.value.ground && asked.includes(item.value.ground)
        );
      }),
    // A ground chosen, the details of Others, and an estate management ground under section 160, as the page requires
    isAnswered: claim => {
      const grounds = groundsOf(claim);
      const chosen = Boolean(
        grounds?.walesDiscretionaryGrounds?.length ||
        grounds?.walesMandatoryGrounds?.length ||
        grounds?.otherGrounds?.length
      );
      const estateManagementChosen =
        !grounds?.walesDiscretionaryGrounds?.includes(ESTATE_MANAGEMENT_GROUND) ||
        Boolean(grounds.walesEstateManagementGrounds?.length);
      return chosen && othersDetailed(claim) && estateManagementChosen;
    },
  },

  'ground-reason': {
    toForm: (claim, req) => {
      const ground = groundForReasonOf(req, claim);
      return { groundReason: groundReasonsOf(claim).find(item => item.value.ground === ground)?.value.reason };
    },
    fromForm: (claim, body, req) => {
      const ground = groundForReasonOf(req, claim);
      if (!ground) {
        return;
      }
      updateGrounds(claim, grounds => {
        const existing = groundReasonsOf(claim, grounds).find(item => item.value.ground === ground);
        const reason: CcdCollectionItem<GroundReason> = {
          id: existing?.id ?? newItemId(),
          value: { ground, reason: text(body.groundReason) },
        };
        const order = groundsNeedingReasons(claim, grounds);
        const key = groundReasonsKeyOf(claim);
        grounds[key] = [...(grounds[key] ?? []).filter(item => item.value.ground !== ground), reason].sort(
          (x, y) => order.indexOf(x.value.ground as string) - order.indexOf(y.value.ground as string)
        );
      });
    },
    isAnswered: claim => groundWithoutReasonOf(claim) === undefined,
    unansweredQuery: claim => {
      const ground = groundWithoutReasonOf(claim);
      return ground ? `?ground=${ground}` : undefined;
    },
  },

  'excluded-grounds-claim': groundsYesNoStep('hasExcludedGrounds'),

  'excluded-grounds': {
    toForm: claim => ({
      excludedGrounds: groundsOf(claim).excludedGrounds ?? [],
      'excludedGrounds.excludedOtherGroundDetails': groundsOf(claim).excludedOtherGroundDetails,
    }),
    fromForm: (claim, body) =>
      updateGrounds(claim, grounds => {
        const chosen = checkedValues(body.excludedGrounds, EXCLUDED_GROUNDS);
        grounds.excludedGrounds = chosen;
        grounds.excludedOtherGroundDetails = chosen.includes('OTHER')
          ? text(body['excludedGrounds.excludedOtherGroundDetails'])
          : undefined;
        grounds.excludedGroundReasons = (grounds.excludedGroundReasons ?? []).filter(
          item => item.value.ground !== 'RENT_ARREARS' && chosen.includes(item.value.ground as ExcludedGround)
        );
      }),
    isAnswered: claim =>
      Boolean(groundsOf(claim).excludedGrounds?.length) &&
      (!groundsOf(claim).excludedGrounds?.includes('OTHER') || Boolean(groundsOf(claim).excludedOtherGroundDetails)),
  },

  'excluded-reason': {
    toForm: claim => ({ excludedReason: groundsOf(claim).excludedReason }),
    fromForm: (claim, body) =>
      updateGrounds(claim, grounds => {
        grounds.excludedReason = text(body.excludedReason);
      }),
    isAnswered: claim => Boolean(groundsOf(claim).excludedReason),
  },

  'other-tenancy-grounds': {
    toForm: claim => ({ otherTenancyGrounds: groundsOf(claim).otherTenancyGrounds ?? [] }),
    fromForm: (claim, body) =>
      updateGrounds(claim, grounds => {
        const chosen = checkedValues(body.otherTenancyGrounds, EXCLUDED_GROUNDS);
        grounds.otherTenancyGrounds = chosen;
        grounds.otherTenancyGroundReasons = (grounds.otherTenancyGroundReasons ?? []).filter(
          item => item.value.ground !== 'RENT_ARREARS' && chosen.includes(item.value.ground as ExcludedGround)
        );
      }),
    isAnswered: claim => Boolean(groundsOf(claim).otherTenancyGrounds?.length),
  },

  'notice-served': {
    toForm: claim => ({
      noticeServed: fromYesNo(noticeServedOf(claim)),
      'noticeServed.noNoticeReason': noNoticeReasonOf(claim),
    }),
    fromForm: (claim, body) => {
      const served = toYesNo(body.noticeServed);
      const answer = served && (served === 'YES' ? 'Yes' : 'No');
      const reason = body.noticeServed === 'no' ? text(body['noticeServed.noNoticeReason']) : undefined;
      if (isWalesClaimData(claim)) {
        claim.walesNoticeServed = answer;
        claim.walesNoticeStatement = reason;
      } else {
        claim.noticeServed = answer;
        claim.noticeNotServedReason = reason;
      }
    },
    isAnswered: claim =>
      noticeServedOf(claim) === 'YES' || (noticeServedOf(claim) === 'NO' && Boolean(noNoticeReasonOf(claim))),
  },

  'notice-type': {
    toForm: claim => ({
      noticeType: claim.notice_NoticeType,
      'noticeType.noticeTypeOther': claim.notice_OtherNoticeTypeDetails,
    }),
    fromForm: (claim, body) => {
      claim.notice_NoticeType = oneOf(body.noticeType, NOTICE_TYPES);
      claim.notice_OtherNoticeTypeDetails =
        claim.notice_NoticeType === 'OTHER' ? text(body['noticeType.noticeTypeOther']) : undefined;
    },
    isAnswered: claim =>
      claim.notice_NoticeType !== undefined &&
      (claim.notice_NoticeType !== 'OTHER' || Boolean(claim.notice_OtherNoticeTypeDetails)),
  },

  'notice-method': {
    toForm: claim => serviceToForm('noticeMethods', noticeMethodsOf(claim), noticeServiceDetailsOf(claim)),
    fromForm: (claim, body) => {
      const { methods, details } = serviceFromBody(body, 'noticeMethods');
      for (const method of NOTICE_METHODS) {
        const kept = NOTICE_SERVED_METHOD_FIELDS[method];
        const asked = NOTICE_METHOD_DETAILS[method];
        (claim as Record<string, unknown>)[kept.date] = details[asked.date];
        if (kept.details && asked.details) {
          (claim as Record<string, unknown>)[kept.details] = details[asked.details];
        }
      }
      claim.notice_ServiceMethods = methods.map(toNoticeServiceMethod);
    },
    isAnswered: claim => serviceDetailed(noticeMethodsOf(claim), noticeServiceDetailsOf(claim)),
  },

  'wales-notice-type': {
    toForm: claim => ({ walesNoticeType: claim.walesTypeOfNoticeServed }),
    fromForm: (claim, body) => {
      claim.walesTypeOfNoticeServed = text(body.walesNoticeType);
    },
    isAnswered: claim => claim.walesTypeOfNoticeServed !== undefined,
  },

  'notice-available': withReason(undefined, 'noticeAvailable', 'noticeUnavailableReason', {
    answer: 'notice_PrivateLandlordAbleToUploadDocument',
    reason: 'notice_UnableToUploadReason',
  }),

  'upload-notice': {
    isAnswered: claim => documentsAnswered(claim.notice_Documents),
  },

  'rent-amount': {
    ...moneyStep('rentAmount', 'rentDetails_CurrentRent'),
    fromForm: (claim, body, req) =>
      changeRent(claim, req, () => {
        claim.rentDetails_CurrentRent = readPence(body.rentAmount);
      }),
  },

  'rent-frequency': {
    toForm: claim => ({ rentFrequency: claim.rentDetails_Frequency }),
    fromForm: (claim, body, req) =>
      changeRent(claim, req, () => {
        const before = claim.rentDetails_Frequency;
        claim.rentDetails_Frequency = oneOf(body.rentFrequency, RENT_FREQUENCIES);
        if (before === 'OTHER' && claim.rentDetails_Frequency !== 'OTHER') {
          delete claim.rentArrears_ProofType;
        }
      }),
    isAnswered: claim => claim.rentDetails_Frequency !== undefined,
  },

  'rent-payment-pattern': {
    toForm: claim => ({ rentPaymentPattern: claim.rentStatement?.rentPaymentPattern }),
    fromForm: (claim, body) =>
      setNested(claim, 'rentStatement', statement => {
        const before = statement.rentPaymentPattern;
        statement.rentPaymentPattern = oneOf(body.rentPaymentPattern, RENT_PAYMENT_PATTERNS);
        if (before !== 'FIXED_INTERVALS' && statement.rentPaymentPattern === 'FIXED_INTERVALS') {
          delete claim.rentArrears_ProofType;
        }
      }),
    isAnswered: claim => claim.rentStatement?.rentPaymentPattern !== undefined,
  },

  'rent-due-day': {
    toForm: claim => ({ rentDueDay: claim.rentStatement?.rentDueDay?.toString() }),
    fromForm: (claim, body, req) =>
      changeRent(claim, req, () =>
        setNested(claim, 'rentStatement', statement => {
          const day = text(body.rentDueDay);
          statement.rentDueDay =
            day === undefined ? undefined : isRentDueDay(day) ? Number(day) : (UNREADABLE as unknown as number);
        })
      ),
    isAnswered: claim => claim.rentStatement?.rentDueDay !== undefined,
  },

  'rent-due-weekday': {
    toForm: claim => ({ rentDueWeekday: claim.rentStatement?.rentDueWeekday }),
    fromForm: (claim, body, req) =>
      changeRent(claim, req, () =>
        setNested(claim, 'rentStatement', statement => {
          statement.rentDueWeekday = oneOf(body.rentDueWeekday, RENT_WEEKDAY_VALUES);
        })
      ),
    isAnswered: claim => claim.rentStatement?.rentDueWeekday !== undefined,
  },

  'rent-interval': {
    toForm: claim => ({
      rentIntervalCount: claim.rentStatement?.rentIntervalCount?.toString(),
      rentIntervalUnit: claim.rentStatement?.rentIntervalUnit,
    }),
    fromForm: (claim, body, req) =>
      changeRent(claim, req, () =>
        setNested(claim, 'rentStatement', statement => {
          const count = text(body.rentIntervalCount);
          statement.rentIntervalCount =
            count === undefined
              ? undefined
              : isRentIntervalCount(count)
                ? Number(count)
                : (UNREADABLE as unknown as number);
          statement.rentIntervalUnit = oneOf(body.rentIntervalUnit, RENT_INTERVAL_UNITS);
        })
      ),
    isAnswered: claim =>
      claim.rentStatement?.rentIntervalCount !== undefined && claim.rentStatement.rentIntervalUnit !== undefined,
  },

  'arrears-at-notice': moneyStep('arrearsAtNoticeDate', 'rentArrears_ArrearsAtNoticeDate'),

  'current-arrears': {
    ...moneyStep('currentArrears', 'rentArrears_Total'),
    fromForm: (claim, body) => {
      const amount = readPence(body.currentArrears);
      claim.rentArrears_Total = amount;
      if (isReadable(amount)) {
        claim.rentArrears_TotalDate = todayInLondon();
      }
    },
  },

  'arrears-proof': {
    toForm: claim => ({ proofType: claim.rentArrears_ProofType }),
    fromForm: (claim, body, req) => {
      claim.rentArrears_ProofType = oneOf(body.proofType, offeredProofTypes(req));
    },
    isAnswered: (claim, req) => {
      const proofType = claim.rentArrears_ProofType;
      return proofType !== undefined && offeredProofTypes(req).includes(proofType);
    },
  },

  'upload-rent-statement': {
    isAnswered: claim => documentsAnswered(claim.rentArrears_StatementDocuments),
  },

  'statement-period': {
    refusesItself: true,
    toForm: (claim, req) => ({ statementStart: toDateParts(rentStatementRange(claim, req)?.statementStart) }),
    fromForm: (claim, body, req) => {
      const statementStart = dateFromBody(body, 'statementStart');
      if (!statementStart || !isStatementDate(statementStart)) {
        return;
      }
      const { rentAmount, rentFrequency, rentDueDay, rentDueWeekday, rentIntervalCount, rentIntervalUnit } =
        rentTermsOf(claim);
      const generated =
        rentAmount && rentFrequency
          ? rentPeriodsWithinLimit({
              rentAmount,
              rentFrequency,
              rentDueDay,
              rentDueWeekday,
              rentIntervalCount,
              rentIntervalUnit,
              statementStart,
              statementEnd: todayInLondon(),
            })
          : undefined;
      // A start date with no rent due yet is refused, as Save for later stores nothing the page would refuse.
      if (generated?.length === 0) {
        return;
      }
      // Saving the start date it already has keeps the claimant's changes to a period's amount or date due.
      const unchanged = rentStatementRange(claim, req)?.statementStart === statementStart;
      // Kept even when the statement would be too long to lay out, which only Save for later lets through.
      rememberStatementStart(req, statementStart);
      if (rentAmount && rentFrequency) {
        if (!generated) {
          return;
        }
        setNested(claim, 'rentStatement', statement => {
          statement.rentHistoryTable = mergeRentPeriods(generated, statement.rentHistoryTable, unchanged);
        });
      }
    },
    isAnswered: claim => Boolean(claim.rentStatement?.rentHistoryTable?.length),
  },

  // A statement that shows nothing owed isn't proof of rent arrears, so it doesn't answer the page.
  'rent-statement': {
    isAnswered: claim => rentStatementTotal(claim.rentStatement?.rentHistoryTable) > 0,
  },

  'rent-statement-payment': {
    refusesItself: true,
    toForm: (claim, req) => {
      const row = claim.rentStatement?.rentHistoryTable?.[rentStatementRowOf(req, claim) ?? -1]?.value;
      return row ? { datePaid: toDateParts(row.datePaid), amountPaid: penceToPounds(row.amountPaid) } : {};
    },
    fromForm: (claim, body, req) => {
      const rowIndex = rentStatementRowOf(req, claim);
      const datePaid = dateFromBody(body, 'datePaid');
      const amountPaid = strictPoundsToPence(body.amountPaid);
      const { earliest, latest } = paymentDateLimitsOf(req, claim);
      if (
        !datePaid ||
        !amountPaid ||
        !isStatementDate(datePaid) ||
        (earliest !== undefined && datePaid < earliest) ||
        (latest !== undefined && datePaid > latest)
      ) {
        return;
      }
      setNested(claim, 'rentStatement', statement => {
        const rows = statement.rentHistoryTable ?? [];
        if (rowIndex !== undefined) {
          statement.rentHistoryTable = rows.map((row, i) =>
            i === rowIndex ? { ...row, value: { ...row.value, datePaid, amountPaid } } : row
          );
          return;
        }
        const periodStart = rentStatementPeriodOf(req, claim);
        if (periodStart) {
          statement.rentHistoryTable = addRentTablePayment(rows, periodStart, { datePaid, amountPaid });
        }
      });
    },
  },

  'rent-statement-due': {
    refusesItself: true,
    toForm: (claim, req) => {
      const period = rentPaymentPeriodOf(req, claim);
      return period ? { amountDue: penceToPounds(period.amountDue), dateDue: toDateParts(period.dateDue) } : {};
    },
    fromForm: (claim, body, req) => {
      const periodStart = rentStatementPeriodOf(req, claim);
      const dateDue = dateFromBody(body, 'dateDue');
      const amountDue = strictPoundsToPence(body.amountDue);
      const periodEnd = periodStart ? rentPeriodEnd(periodStart, rentTermsOf(claim)) : undefined;
      if (
        !periodStart ||
        !dateDue ||
        !amountDue ||
        Number(amountDue) <= 0 ||
        !isStatementDate(dateDue) ||
        dateDue < periodStart ||
        (periodEnd !== undefined && dateDue > periodEnd)
      ) {
        return;
      }
      setNested(claim, 'rentStatement', statement => {
        statement.rentHistoryTable = changeRentTableDue(statement.rentHistoryTable ?? [], periodStart, {
          amountDue,
          dateDue,
        });
      });
    },
  },

  'rent-statement-remove-payment': {
    fromForm: (claim, body, req) => {
      const rowIndex = rentStatementRowOf(req, claim);
      const row = rowIndex === undefined ? undefined : claim.rentStatement?.rentHistoryTable?.[rowIndex]?.value;
      if (rowIndex === undefined || !row?.amountPaid || !isShownPayment(row, body)) {
        return;
      }
      setNested(claim, 'rentStatement', statement => {
        statement.rentHistoryTable = removeRentTablePayment(statement.rentHistoryTable ?? [], rowIndex);
      });
    },
  },

  'money-judgment': {
    toForm: claim => ({ moneyJudgmentWanted: fromYesNo(claim.arrearsJudgmentWanted) }),
    fromForm: (claim, body) => {
      claim.arrearsJudgmentWanted = toYesNo(body.moneyJudgmentWanted);
    },
    isAnswered: claim => claim.arrearsJudgmentWanted !== undefined,
  },

  'recovery-steps': {
    toForm: claim => ({ recoverySteps: claim.rentArrears_RecoveryAttemptDetails }),
    fromForm: (claim, body) => {
      claim.rentArrears_RecoveryAttemptDetails = text(body.recoverySteps);
    },
    isAnswered: claim => Boolean(claim.rentArrears_RecoveryAttemptDetails),
  },

  'defendant-circumstances': circumstancesStep('defendantCircumstances', 'defendantCircumstancesAnswered'),

  'claimant-circumstances': circumstancesStep('claimantCircumstances', 'claimantCircumstancesAnswered'),

  'remove-defendant': {
    fromForm: (claim, body, req) => {
      const index = itemIndexOf(req, claim.defendants);
      if (body.confirmRemove === 'yes' && index !== undefined) {
        removeDefendant(claim, index);
      }
    },
  },

  'remove-claimant': {
    fromForm: (claim, body, req) => {
      const index = itemIndexOf(req, claim.additionalClaimants);
      if (body.confirmRemove === 'yes' && index !== undefined) {
        removeAdditionalClaimant(claim, index);
      }
    },
  },

  'check-your-answers': {
    // The page asks two confirmations; pcs-api keeps them as the one BELIEVE_TRUE agreement.
    toForm: claim => ({
      statementOfTruth: claim.statementOfTruth?.agreementClaimant?.includes('BELIEVE_TRUE')
        ? ['contempt', 'belief']
        : [],
      statementOfTruthFullName: claim.statementOfTruth?.fullNameParty,
      statementOfTruthPosition: claim.statementOfTruth?.positionParty,
    }),
    fromForm: (claim, body) =>
      setNested(claim, 'statementOfTruth', statementOfTruth => {
        const agreed = checkedValues(body.statementOfTruth, ['contempt', 'belief'] as const);
        statementOfTruth.agreementClaimant = agreed.length === 2 ? ['BELIEVE_TRUE'] : undefined;
        statementOfTruth.fullNameParty = text(body.statementOfTruthFullName);
        statementOfTruth.positionParty = text(body.statementOfTruthPosition);
      }),
    isAnswered: claim => Boolean(claim.statementOfTruth?.agreementClaimant?.includes('BELIEVE_TRUE')),
  },
};

/** Whether a rent due day is a day of the month, as the rent due day page accepts. */
function isRentDueDay(day: string): boolean {
  return /^\d{1,2}$/.test(day) && Number(day) >= 1 && Number(day) <= 31;
}

/** Whether an interval count is a whole number the rent interval page accepts. */
function isRentIntervalCount(count: string): boolean {
  return /^\d{1,4}$/.test(count) && Number(count) >= 1 && Number(count) <= MAX_RENT_INTERVAL_COUNT;
}

const EMOJI = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u;

/**
 * Whether a name is one its page accepts: no emoji and no longer than its limit. Save for later skips the page's
 * checks, so the name mappings keep the saved name rather than store one Save and continue would refuse, and which
 * the section could then be confirmed with.
 */
function isAcceptedName(name: string | undefined, limit: number): boolean {
  return name === undefined || (name.length <= limit && !EMOJI.test(name));
}

/** Whether a first and last name are ones the name page accepts, each and together. */
function isAcceptedPersonName(firstName: string | undefined, lastName: string | undefined): boolean {
  return (
    isAcceptedName(firstName, FIELD_LIMITS.claimantFirstName) &&
    isAcceptedName(lastName, FIELD_LIMITS.claimantLastName) &&
    [firstName, lastName].filter(Boolean).join(' ').length <= FIELD_LIMITS.claimantName
  );
}

/**
 * Whether a rent statement date is one its pages accept: from 1900 to today. Save for later skips the pages' checks,
 * so the statement's mappings store no date outside this, or outside its period, rather than one counted in the
 * arrears and then refused when the claimant comes to change it.
 */
function isStatementDate(date: string): boolean {
  return date >= '1900-01-01' && date <= todayInLondon();
}

/** Whether a rent statement row still holds the payment the remove page was showing, so a repeated request removes nothing. */
function isShownPayment(row: RentTableRow, body: FormBody): boolean {
  return (
    body.removePeriod === (row.periodStart ?? '') &&
    body.removeDatePaid === (row.datePaid ?? '') &&
    body.removeAmountPaid === (row.amountPaid ?? '')
  );
}

/** The rent period a payment page adds to: ?period=yyyy-MM-dd, when it is one of the statement's periods. */
export function rentStatementPeriodOf(req: Request, claim: CitizenPossessionClaim): string | undefined {
  const period = Array.isArray(req.query?.period) ? req.query.period[0] : req.query?.period;
  const rows = claim.rentStatement?.rentHistoryTable ?? [];
  return typeof period === 'string' && rows.some(row => row.value.periodStart === period) ? period : undefined;
}

/**
 * The rent statement row a payment page changes or removes: ?row=n, when the statement has that row. A link that also
 * names the payment (?paid=yyyy-MM-dd&amount=pence) reaches the row still holding that payment, which moves when
 * another payment is removed or the statement is laid out again, and no row once that payment has gone.
 */
export function rentStatementRowOf(req: Request, claim: CitizenPossessionClaim): number | undefined {
  const rows = claim.rentStatement?.rentHistoryTable ?? [];
  const index = indexFromQuery(req.query?.row);
  const paid = firstQueryValue(req.query?.paid);
  const amount = firstQueryValue(req.query?.amount);
  if (paid === undefined && amount === undefined) {
    return index !== undefined && rows[index] ? index : undefined;
  }
  const holdsPayment = (row: RentTableRow | undefined): boolean =>
    Boolean(row?.amountPaid) && (row?.datePaid ?? '') === (paid ?? '') && row?.amountPaid === amount;
  if (index !== undefined && holdsPayment(rows[index]?.value)) {
    return index;
  }
  const moved = rows.findIndex(row => holdsPayment(row.value));
  return moved === -1 ? undefined : moved;
}

function firstQueryValue(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw : undefined;
}

/** The period a payment page is for, from ?row= or ?period=, or undefined when the statement does not have it. */
export function rentPaymentPeriodOf(req: Request, claim: CitizenPossessionClaim): RentTableRow | undefined {
  const rows = claim.rentStatement?.rentHistoryTable ?? [];
  const rowIndex = rentStatementRowOf(req, claim);
  const periodStart =
    req.query?.row !== undefined
      ? rowIndex !== undefined
        ? rows[rowIndex].value.periodStart
        : undefined
      : rentStatementPeriodOf(req, claim);
  return periodStart
    ? rows.find(row => row.value.periodStart === periodStart && row.value.amountDue)?.value
    : undefined;
}

/** The `?problem=` the rent statement is sent back with when a payment page names a period it does not have. */
export const PERIOD_NOT_FOUND = 'periodNotFound';
export const NOTHING_OWED = 'nothingOwed';

/**
 * The dates a payment in a period must fall between: from when its rent was due to the day before the next period's
 * rent is due, so a rent due date moved later leaves no gap. The first period has no earliest date and the last no
 * latest, since mergeRentPeriods lays out under them the payments made
 * before the statement's rent was first due and after its last rent period.
 */
export function paymentDateLimitsOf(
  req: Request,
  claim: CitizenPossessionClaim
): { earliest?: string; latest?: string } {
  const period = rentPaymentPeriodOf(req, claim);
  return period?.periodStart ? paymentWindowOf(claim.rentStatement?.rentHistoryTable, period.periodStart) : {};
}

/** The ground a reason page is about: ?ground=, or the first that needs a reason. */
export function groundForReasonOf(req: Request, claim: CitizenPossessionClaim): string | undefined {
  const grounds = groundsNeedingReasons(claim);
  const asked = Array.isArray(req.query?.ground) ? req.query.ground[0] : req.query?.ground;
  return grounds.find(ground => ground === asked) ?? (asked === undefined ? grounds[0] : undefined);
}

/** The first chosen ground that needs a reason and has none yet. */
function groundWithoutReasonOf(claim: CitizenPossessionClaim): string | undefined {
  return groundsNeedingReasons(claim).find(
    ground => !groundReasonsOf(claim).some(item => item.value.ground === ground && item.value.reason)
  );
}
