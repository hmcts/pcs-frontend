import escapeHtml from 'escape-html';
import { DateTime } from 'luxon';

import { blankAddress, checkedAddress, isBlankAddress } from './addresses';
import { bodyText } from './bodyText';
import {
  type ChosenGround,
  GROUND_REASON_MAX_LENGTH,
  type LeftoverReason,
  groundsSharingANumber,
  reasonState,
} from './groundReasons';
import { formatPounds, normaliseMoney } from './money';
import type {
  Choice,
  Option,
  PaperClaimAddress,
  PaperClaimAlternatives,
  PaperClaimArrears,
  PaperClaimInformation,
  PaperClaimNotice,
  PaperClaimParticulars,
  PaperClaimReviewOptions,
  PaperClaimReviewRequest,
  PaperClaimUnderlessee,
} from './types';

import type { ValidationIssue } from '@utils/xuiUtils';

export const ARREARS_RECOVERY_MAX_LENGTH = 500;
export const CIRCUMSTANCES_MAX_LENGTH = 950;
export const NOTICE_OTHER_TYPE_MAX_LENGTH = 60;
export const UNDERLESSEE_NAME_MAX_LENGTH = 60;
export const ALTERNATIVE_REASON_MAX_LENGTH = 250;
export const EXPRESS_TERMS_MAX_LENGTH = 950;

export interface DateParts {
  day: string;
  month: string;
  year: string;
}

/** What is in the controls for the N119's particulars of claim. */
export interface ParticularsForm {
  /** The reason in the box of each ground, by the ground's value. */
  groundReasons: Record<string, string>;
  /** Whether the reasons were keyed to the grounds on the page already, so that the boxes are what counts. */
  reasonsKeyed: boolean;
  /** The reasons listed as not for a chosen ground, each with the ground the caseworker chose to move it to. */
  unassignedReasons: LeftoverReason[];
  arrearsRecoveryProvided: Choice;
  arrearsRecoveryDetails: string;
  defendantCircumstancesProvided: Choice;
  defendantCircumstancesDetails: string;
  claimantCircumstancesProvided: Choice;
  claimantCircumstancesDetails: string;
  noticeServed: Choice;
  noticeType: string;
  noticeOtherType: string;
  noticeServiceMethod: string;
  noticeDate: DateParts;
  underlesseePresent: Choice;
  underlesseeNameKnown: Choice;
  underlesseeName: string;
  underlesseeAddressKnown: Choice;
  underlesseeAddress: PaperClaimAddress;
  demotion: Choice;
  demotionHousingAct: string;
  demotionReason: string;
  expressTermsServed: Choice;
  expressTermsDetails: string;
  suspension: Choice;
  suspensionHousingAct: string;
  suspensionReason: string;
  arrearsTotalDate: DateParts;
  arrearsAtNotice: string;
}

type Body = Record<string, unknown> | undefined;

const text = bodyText;

const choiceOf = (body: Body, name: string): Choice => {
  const value = text(body, name);
  return value === 'YES' || value === 'NO' ? value : '';
};

const choiceFrom = (value: boolean | null | undefined): Choice =>
  value === true ? 'YES' : value === false ? 'NO' : '';

const noParts = (): DateParts => ({ day: '', month: '', year: '' });

function partsFrom(iso: string | null | undefined): DateParts {
  if (!iso) {
    return noParts();
  }
  const [year = '', month = '', day = ''] = iso.split('-').map(part => String(Number(part)));
  return { day, month, year };
}

const partsFromBody = (body: Body, prefix: string): DateParts => ({
  day: text(body, `${prefix}-day`),
  month: text(body, `${prefix}-month`),
  year: text(body, `${prefix}-year`),
});

export function particularsFromAnswers(read: Partial<PaperClaimReviewRequest>): ParticularsForm {
  const p = read.particulars ?? {};
  const notice = p.notice;
  const underlessee = p.underlesseeOrMortgagee;
  const alternatives = p.alternatives;
  return {
    groundReasons: {},
    reasonsKeyed: false,
    unassignedReasons: [],
    arrearsRecoveryProvided: choiceFrom(p.arrearsRecovery?.provided),
    arrearsRecoveryDetails: p.arrearsRecovery?.details ?? '',
    defendantCircumstancesProvided: choiceFrom(p.defendantCircumstances?.provided),
    defendantCircumstancesDetails: p.defendantCircumstances?.details ?? '',
    claimantCircumstancesProvided: choiceFrom(p.claimantCircumstances?.provided),
    claimantCircumstancesDetails: p.claimantCircumstances?.details ?? '',
    noticeServed: choiceFrom(notice?.served),
    noticeType: notice?.type ?? '',
    noticeOtherType: notice?.otherTypeDetails ?? '',
    noticeServiceMethod: notice?.serviceMethod ?? '',
    noticeDate: partsFrom(notice?.dateServed),
    underlesseePresent: choiceFrom(underlessee?.present),
    underlesseeNameKnown: choiceFrom(underlessee?.nameKnown),
    underlesseeName: underlessee?.name ?? '',
    underlesseeAddressKnown: choiceFrom(underlessee?.addressKnown),
    underlesseeAddress: { ...blankAddress(), ...underlessee?.address },
    demotion: choiceFrom(alternatives?.demotion),
    demotionHousingAct: alternatives?.demotionHousingAct ?? '',
    demotionReason: alternatives?.demotionReason ?? '',
    expressTermsServed: choiceFrom(alternatives?.expressTermsServed),
    expressTermsDetails: alternatives?.expressTermsDetails ?? '',
    suspension: choiceFrom(alternatives?.suspension),
    suspensionHousingAct: alternatives?.suspensionHousingAct ?? '',
    suspensionReason: alternatives?.suspensionReason ?? '',
    arrearsTotalDate: partsFrom(p.arrears?.totalDate),
    arrearsAtNotice: p.arrears?.atNotice ?? '',
  };
}

export function particularsFromBody(body: Body): ParticularsForm {
  const reasons: Record<string, string> = {};
  const unassigned: { index: number; reason: LeftoverReason }[] = [];
  for (const name of Object.keys(body ?? {})) {
    const reason = /^particulars-groundReasons-(.+)$/.exec(name);
    if (reason) {
      reasons[reason[1]] = text(body, name);
    }
    const leftover = /^particulars-unassigned-(\d+)$/.exec(name);
    if (leftover) {
      unassigned.push({
        index: Number(leftover[1]),
        reason: { text: text(body, name), for: text(body, `${name}-for`) },
      });
    }
  }
  return {
    groundReasons: reasons,
    reasonsKeyed: text(body, 'particulars-reasonsKeyed') === 'YES',
    unassignedReasons: unassigned.sort((a, b) => a.index - b.index).map(entry => entry.reason),
    arrearsRecoveryProvided: choiceOf(body, 'particulars-arrearsRecovery-provided'),
    arrearsRecoveryDetails: text(body, 'particulars-arrearsRecovery-details'),
    defendantCircumstancesProvided: choiceOf(body, 'particulars-defendantCircumstances-provided'),
    defendantCircumstancesDetails: text(body, 'particulars-defendantCircumstances-details'),
    claimantCircumstancesProvided: choiceOf(body, 'particulars-claimantCircumstances-provided'),
    claimantCircumstancesDetails: text(body, 'particulars-claimantCircumstances-details'),
    noticeServed: choiceOf(body, 'particulars-notice-served'),
    noticeType: text(body, 'particulars-notice-type'),
    noticeOtherType: text(body, 'particulars-notice-otherTypeDetails'),
    noticeServiceMethod: text(body, 'particulars-notice-serviceMethod'),
    noticeDate: partsFromBody(body, 'particulars-notice-dateServed'),
    underlesseePresent: choiceOf(body, 'particulars-underlesseeOrMortgagee-present'),
    underlesseeNameKnown: choiceOf(body, 'particulars-underlesseeOrMortgagee-nameKnown'),
    underlesseeName: text(body, 'particulars-underlesseeOrMortgagee-name'),
    underlesseeAddressKnown: choiceOf(body, 'particulars-underlesseeOrMortgagee-addressKnown'),
    underlesseeAddress: Object.fromEntries(
      Object.keys(blankAddress()).map(line => [line, text(body, `particulars-underlesseeOrMortgagee-address-${line}`)])
    ) as unknown as PaperClaimAddress,
    demotion: choiceOf(body, 'particulars-alternatives-demotion'),
    demotionHousingAct: text(body, 'particulars-alternatives-demotionHousingAct'),
    demotionReason: text(body, 'particulars-alternatives-demotionReason'),
    expressTermsServed: choiceOf(body, 'particulars-alternatives-expressTermsServed'),
    expressTermsDetails: text(body, 'particulars-alternatives-expressTermsDetails'),
    suspension: choiceOf(body, 'particulars-alternatives-suspension'),
    suspensionHousingAct: text(body, 'particulars-alternatives-suspensionHousingAct'),
    suspensionReason: text(body, 'particulars-alternatives-suspensionReason'),
    arrearsTotalDate: partsFromBody(body, 'particulars-arrears-totalDate'),
    arrearsAtNotice: text(body, 'particulars-arrears-atNotice'),
  };
}

type DateRead = { state: 'empty' } | { state: 'ok'; iso: string; date: DateTime } | { state: 'bad'; raw: string };

function readDate({ day, month, year }: DateParts): DateRead {
  if (!day && !month && !year) {
    return { state: 'empty' };
  }
  const date = DateTime.fromObject({ day: Number(day), month: Number(month), year: Number(year) });
  return /^\d{1,2}$/.test(day) && /^\d{1,2}$/.test(month) && /^\d{4}$/.test(year) && date.isValid
    ? { state: 'ok', iso: date.toISODate()!, date }
    : { state: 'bad', raw: `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` };
}

/** An information answer: nothing when unanswered and empty, else yes with its details or no. */
function informationAnswer(
  provided: Choice,
  details: string,
  id: string,
  subject: string,
  max: number,
  issues: ValidationIssue[]
): PaperClaimInformation | undefined {
  if (!provided) {
    if (details) {
      issues.push({ id: `${id}-provided`, message: `Say whether there is any information about ${subject}.` });
    }
    return undefined;
  }
  if (provided === 'NO') {
    return { provided: false };
  }
  if (!details) {
    issues.push({ id: `${id}-details`, message: `Give details of ${subject}.` });
  } else if (details.length > max) {
    issues.push({ id: `${id}-details`, message: `The details of ${subject} must be ${max} characters or fewer.` });
  }
  return { provided: true, ...(details && { details }) };
}

function recovery(form: ParticularsForm, issues: ValidationIssue[]): PaperClaimInformation | undefined {
  const id = 'particulars-arrearsRecovery';
  if (!form.arrearsRecoveryProvided) {
    if (form.arrearsRecoveryDetails) {
      issues.push({
        id: `${id}-provided`,
        message: 'Say whether previous steps have been taken to recover the rent arrears.',
      });
    }
    return undefined;
  }
  if (form.arrearsRecoveryProvided === 'NO') {
    return { provided: false };
  }
  const details = form.arrearsRecoveryDetails;
  if (!details) {
    issues.push({
      id: `${id}-details`,
      message: 'Give details of the previous steps taken to recover the rent arrears.',
    });
  } else if (details.length > ARREARS_RECOVERY_MAX_LENGTH) {
    issues.push({
      id: `${id}-details`,
      message: `The details of the previous steps taken to recover the rent arrears must be ${ARREARS_RECOVERY_MAX_LENGTH} characters or fewer.`,
    });
  }
  return { provided: true, ...(details && { details }) };
}

function noticeAnswer(
  form: ParticularsForm,
  options: PaperClaimReviewOptions,
  issues: ValidationIssue[]
): PaperClaimNotice | undefined {
  const id = 'particulars-notice';
  const typed =
    form.noticeType || form.noticeOtherType || form.noticeServiceMethod || readDate(form.noticeDate).state !== 'empty';
  if (!form.noticeServed) {
    if (typed) {
      issues.push({ id: `${id}-served`, message: 'Say whether a notice was served.' });
    }
    return undefined;
  }
  if (form.noticeServed === 'NO') {
    return { served: false };
  }

  if (!form.noticeType) {
    issues.push({ id: `${id}-type`, message: 'Select the type of notice that was served.' });
  } else if (form.noticeType === 'OTHER') {
    if (!form.noticeOtherType) {
      issues.push({ id: `${id}-otherTypeDetails`, message: 'Give details of the type of notice that was served.' });
    } else if (form.noticeOtherType.length > NOTICE_OTHER_TYPE_MAX_LENGTH) {
      issues.push({
        id: `${id}-otherTypeDetails`,
        message: `The details of the type of notice that was served must be ${NOTICE_OTHER_TYPE_MAX_LENGTH} characters or fewer.`,
      });
    }
  }
  if (
    form.noticeServiceMethod &&
    !options.noticeServiceMethods?.some(method => method.value === form.noticeServiceMethod)
  ) {
    issues.push({ id: `${id}-serviceMethod`, message: 'Select how the notice was served from the list.' });
  }

  const date = readDate(form.noticeDate);
  if (date.state === 'empty') {
    issues.push({ id: `${id}-dateServed-day`, message: 'Enter the date the notice was served.' });
  } else if (date.state === 'bad') {
    issues.push({ id: `${id}-dateServed-day`, message: 'Enter the date the notice was served as a real date.' });
  } else if (date.date >= DateTime.now().startOf('day')) {
    issues.push({
      id: `${id}-dateServed-day`,
      message: 'The date the notice was served cannot be today or in the future.',
    });
  }

  return {
    served: true,
    ...(form.noticeType && { type: form.noticeType }),
    ...(form.noticeType === 'OTHER' && form.noticeOtherType && { otherTypeDetails: form.noticeOtherType }),
    ...(form.noticeServiceMethod && { serviceMethod: form.noticeServiceMethod }),
    ...(date.state === 'ok' && { dateServed: date.iso }),
    ...(date.state === 'bad' && { dateServed: date.raw }),
  };
}

function underlesseeAnswer(form: ParticularsForm, issues: ValidationIssue[]): PaperClaimUnderlessee | undefined {
  const id = 'particulars-underlesseeOrMortgagee';
  const typed =
    form.underlesseeNameKnown ||
    form.underlesseeName ||
    form.underlesseeAddressKnown ||
    !isBlankAddress(form.underlesseeAddress);
  if (!form.underlesseePresent) {
    if (typed) {
      issues.push({
        id: `${id}-present`,
        message: 'Say whether there is an underlessee or mortgagee entitled to claim relief against forfeiture.',
      });
    }
    return undefined;
  }
  if (form.underlesseePresent === 'NO') {
    return { present: false };
  }

  const result: PaperClaimUnderlessee = { present: true };
  if (!form.underlesseeNameKnown) {
    issues.push({ id: `${id}-nameKnown`, message: 'Say whether you know the name of the underlessee or mortgagee.' });
  } else {
    result.nameKnown = form.underlesseeNameKnown === 'YES';
    if (result.nameKnown) {
      if (!form.underlesseeName) {
        issues.push({ id: `${id}-name`, message: 'Enter the name of the underlessee or mortgagee.' });
      } else if (form.underlesseeName.length > UNDERLESSEE_NAME_MAX_LENGTH) {
        issues.push({
          id: `${id}-name`,
          message: `The name of the underlessee or mortgagee must be ${UNDERLESSEE_NAME_MAX_LENGTH} characters or fewer.`,
        });
      } else {
        result.name = form.underlesseeName;
      }
    }
  }
  if (!form.underlesseeAddressKnown) {
    issues.push({
      id: `${id}-addressKnown`,
      message: 'Say whether you know the address for service of the underlessee or mortgagee.',
    });
  } else {
    result.addressKnown = form.underlesseeAddressKnown === 'YES';
    if (result.addressKnown) {
      result.address = checkedAddress(
        form.underlesseeAddress,
        `${id}-address`,
        'the address for service of the underlessee or mortgagee',
        true,
        issues
      );
    }
  }
  return result;
}

function alternativesAnswer(form: ParticularsForm, issues: ValidationIssue[]): PaperClaimAlternatives | undefined {
  const id = 'particulars-alternatives';
  if (!form.demotion && !form.suspension) {
    return undefined;
  }
  const result: PaperClaimAlternatives = { demotion: form.demotion === 'YES', suspension: form.suspension === 'YES' };

  if (result.demotion) {
    if (!form.demotionHousingAct) {
      issues.push({
        id: `${id}-demotionHousingAct`,
        message: 'Select the section of the Housing Act the claim for demotion of tenancy is made under.',
      });
    } else {
      result.demotionHousingAct = form.demotionHousingAct;
    }
    const reason = form.demotionReason;
    if (!reason) {
      issues.push({ id: `${id}-demotionReason`, message: 'Give the reason for requesting a demotion of tenancy.' });
    } else if (reason.length > ALTERNATIVE_REASON_MAX_LENGTH) {
      issues.push({
        id: `${id}-demotionReason`,
        message: `The reason for requesting a demotion of tenancy must be ${ALTERNATIVE_REASON_MAX_LENGTH} characters or fewer.`,
      });
    } else {
      result.demotionReason = reason;
    }
    if (!form.expressTermsServed) {
      issues.push({
        id: `${id}-expressTermsServed`,
        message:
          'Say whether the defendants were served with a statement of the express terms which will apply to the demoted tenancy.',
      });
    } else {
      result.expressTermsServed = form.expressTermsServed === 'YES';
      if (result.expressTermsServed) {
        const details = form.expressTermsDetails;
        if (!details) {
          issues.push({
            id: `${id}-expressTermsDetails`,
            message: 'Give details of the terms of the demoted tenancy.',
          });
        } else if (details.length > EXPRESS_TERMS_MAX_LENGTH) {
          issues.push({
            id: `${id}-expressTermsDetails`,
            message: `The details of the terms of the demoted tenancy must be ${EXPRESS_TERMS_MAX_LENGTH} characters or fewer.`,
          });
        } else {
          result.expressTermsDetails = details;
        }
      }
    }
  }

  if (result.suspension) {
    if (!form.suspensionHousingAct) {
      issues.push({
        id: `${id}-suspensionHousingAct`,
        message: 'Select the section of the Housing Act the suspension of right to buy claim is made under.',
      });
    } else {
      result.suspensionHousingAct = form.suspensionHousingAct;
    }
    const reason = form.suspensionReason;
    if (!reason) {
      issues.push({
        id: `${id}-suspensionReason`,
        message: 'Give the reason for requesting a suspension of right to buy.',
      });
    } else if (reason.length > ALTERNATIVE_REASON_MAX_LENGTH) {
      issues.push({
        id: `${id}-suspensionReason`,
        message: `The reason for requesting a suspension of right to buy must be ${ALTERNATIVE_REASON_MAX_LENGTH} characters or fewer.`,
      });
    } else {
      result.suspensionReason = reason;
    }
  }
  return result;
}

function arrears(
  form: ParticularsForm,
  read: PaperClaimReviewRequest | undefined,
  issues: ValidationIssue[]
): PaperClaimArrears | undefined {
  const id = 'particulars-arrears';
  const result: PaperClaimArrears = {};
  const date = readDate(form.arrearsTotalDate);
  if (date.state === 'ok') {
    result.totalDate = date.iso;
  } else if (date.state === 'bad') {
    issues.push({
      id: `${id}-totalDate-day`,
      message: 'Enter the date the rent arrears total was worked out as a real date.',
    });
  }
  if (form.arrearsAtNotice) {
    const amount = normaliseMoney(form.arrearsAtNotice);
    if (amount) {
      result.atNotice = amount;
    } else {
      issues.push({
        id: `${id}-atNotice`,
        message:
          'Enter the rent arrears on the date the notice was served as an amount in pounds, for example 1250.50.',
      });
    }
  }
  const schedule = read?.particulars?.arrears?.schedule;
  if (schedule) {
    result.schedule = schedule;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export interface ParticularsContext {
  options: PaperClaimReviewOptions;
  country: string | null;
  /** The grounds chosen, in the order of the set, with their labels. */
  chosen: ChosenGround[];
  /** Every ground of the set the claim chooses from, with its label; empty while the set is not known. */
  set: ChosenGround[];
  /** The answers as pcs-api gave them, for what the form does not show: the reasons not for a chosen ground, the schedule. */
  read?: PaperClaimReviewRequest;
}

/** The particulars to send, from the controls; every part is sent only when given, and checked then. */
export function particularsAnswers(
  form: ParticularsForm,
  context: ParticularsContext,
  issues: ValidationIssue[]
): PaperClaimParticulars | undefined {
  const { options, country, chosen, set, read } = context;
  const wales = country === 'WALES';
  const result: PaperClaimParticulars = {};

  const state = reasonState(form, read?.particulars ?? {}, chosen, set);
  for (const ground of chosen) {
    if ((state.byGround[ground.value] ?? '').length > GROUND_REASON_MAX_LENGTH) {
      issues.push({
        id: `particulars-groundReasons-${ground.value}`,
        message: `The reason for the ground ${ground.label} must be ${GROUND_REASON_MAX_LENGTH} characters or fewer.`,
      });
    }
  }
  for (const grounds of groundsSharingANumber(chosen)) {
    const texts = grounds.map(ground => state.byGround[ground.value] ?? '').filter(Boolean);
    const withinLimit = texts.every(reason => reason.length <= GROUND_REASON_MAX_LENGTH);
    if (texts.length > 1 && withinLimit && texts.join('\n\n').length > GROUND_REASON_MAX_LENGTH) {
      const labels = grounds.map(ground => ground.label);
      issues.push({
        id: `particulars-groundReasons-${grounds[0].value}`,
        message: `The reasons for the grounds ${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]} together must be ${GROUND_REASON_MAX_LENGTH} characters or fewer.`,
      });
    }
  }
  const reasons = chosen
    .filter(ground => (state.byGround[ground.value] ?? '').trim())
    .map(ground => ({ ground: ground.value, reason: state.byGround[ground.value].trim() }));
  if (reasons.length > 0 || read?.particulars?.groundReasons !== undefined) {
    result.groundReasons = reasons;
  }
  if (state.leftover.length > 0 || read?.particulars?.unassignedReasons !== undefined) {
    result.unassignedReasons = state.leftover;
  }

  const recoveryAnswer = recovery(form, issues);
  if (recoveryAnswer) {
    result.arrearsRecovery = recoveryAnswer;
  }
  const noticeRead = noticeAnswer(form, options, issues);
  if (noticeRead) {
    result.notice = noticeRead;
  }
  const defendants = informationAnswer(
    form.defendantCircumstancesProvided,
    form.defendantCircumstancesDetails,
    'particulars-defendantCircumstances',
    'the defendants’ circumstances',
    CIRCUMSTANCES_MAX_LENGTH,
    issues
  );
  if (defendants) {
    result.defendantCircumstances = defendants;
  }
  const claimant = informationAnswer(
    form.claimantCircumstancesProvided,
    form.claimantCircumstancesDetails,
    'particulars-claimantCircumstances',
    'the claimant’s circumstances',
    CIRCUMSTANCES_MAX_LENGTH,
    issues
  );
  if (claimant) {
    result.claimantCircumstances = claimant;
  }
  if (!wales) {
    const underlesseeRead = underlesseeAnswer(form, issues);
    if (underlesseeRead) {
      result.underlesseeOrMortgagee = underlesseeRead;
    }
    const alternativesRead = alternativesAnswer(form, issues);
    if (alternativesRead) {
      result.alternatives = alternativesRead;
    }
  }
  const arrearsAnswer = arrears(form, read, issues);
  if (arrearsAnswer) {
    result.arrears = arrearsAnswer;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

const label = (options: readonly Option[] | undefined, value: string | undefined): string =>
  options?.find(option => option.value === value)?.label ?? value ?? '';

const yesNo = (value: boolean | undefined): string => (value ? 'Yes' : 'No');

const formatDate = (iso: string | undefined): string =>
  iso ? DateTime.fromISO(iso).setLocale('en-GB').toFormat('d MMMM yyyy') : '';

const pounds = (value: string | undefined): string => formatPounds(value);

export interface SummaryLine {
  key: string;
  html: string;
  anchor: string;
}

const paragraphs = (value: string): string =>
  value
    .split(/\n+/)
    .map(part => escapeHtml(part))
    .join('<br>');

/** The rows check your answers shows for the particulars, each linking to its first control. */
export function particularsSummary(
  request: PaperClaimReviewRequest,
  options: PaperClaimReviewOptions,
  chosen: ChosenGround[]
): SummaryLine[] {
  const p = request.particulars;
  if (!p) {
    return [];
  }
  const rows: SummaryLine[] = [];
  const row = (key: string, html: string, anchor: string): void => {
    rows.push({ key, html, anchor });
  };
  const information = (key: string, part: PaperClaimInformation | undefined, id: string): void => {
    if (part) {
      row(key, part.provided ? paragraphs(part.details ?? 'Yes') : 'No', `${id}-provided`);
    }
  };

  for (const entry of p.groundReasons ?? []) {
    const ground = chosen.find(candidate => candidate.value === entry.ground);
    if (ground && entry.reason) {
      row(`Reason for ${ground.label}`, paragraphs(entry.reason), `particulars-groundReasons-${ground.value}`);
    }
  }
  information('Steps taken to recover the arrears', p.arrearsRecovery, 'particulars-arrearsRecovery');

  if (p.notice) {
    const n = p.notice;
    row(
      'Notice served',
      n.served
        ? [
            label(options.noticeTypes, n.type) +
              (n.type === 'OTHER' && n.otherTypeDetails ? `: ${n.otherTypeDetails}` : ''),
            n.dateServed && `Served on ${formatDate(n.dateServed)}`,
            n.serviceMethod && label(options.noticeServiceMethods, n.serviceMethod),
          ]
            .filter(Boolean)
            .map(line => escapeHtml(line as string))
            .join('<br>')
        : 'No',
      'particulars-notice-served'
    );
  }

  information('The defendants’ circumstances', p.defendantCircumstances, 'particulars-defendantCircumstances');
  information('The claimant’s circumstances', p.claimantCircumstances, 'particulars-claimantCircumstances');

  if (p.underlesseeOrMortgagee) {
    const u = p.underlesseeOrMortgagee;
    row(
      'Underlessee or mortgagee',
      u.present
        ? [
            'Yes',
            u.nameKnown === false ? 'Name not known' : u.name,
            u.addressKnown === false
              ? 'Address not known'
              : u.address && Object.values(u.address).filter(Boolean).join(', '),
          ]
            .filter(Boolean)
            .map(line => escapeHtml(line as string))
            .join('<br>')
        : 'No',
      'particulars-underlesseeOrMortgagee-present'
    );
  }

  if (p.alternatives) {
    const a = p.alternatives;
    row(
      'Demotion of tenancy',
      a.demotion
        ? [label(options.housingActs?.demotion, a.demotionHousingAct), a.demotionReason]
            .filter(Boolean)
            .map(line => escapeHtml(line as string))
            .join('<br>')
        : 'No',
      'particulars-alternatives-demotion'
    );
    if (a.demotion && a.expressTermsServed !== undefined) {
      row(
        'Statement of express terms served',
        a.expressTermsServed ? paragraphs(`Yes\n${a.expressTermsDetails ?? ''}`.trim()) : 'No',
        'particulars-alternatives-expressTermsServed'
      );
    }
    row(
      'Suspension of right to buy',
      a.suspension
        ? [label(options.housingActs?.suspension, a.suspensionHousingAct), a.suspensionReason]
            .filter(Boolean)
            .map(line => escapeHtml(line as string))
            .join('<br>')
        : 'No',
      'particulars-alternatives-suspension'
    );
  }

  if (p.arrears?.totalDate) {
    row(
      'Date the rent arrears total was worked out',
      escapeHtml(formatDate(p.arrears.totalDate)),
      'particulars-arrears-totalDate-day'
    );
  }
  if (p.arrears?.atNotice) {
    row(
      'Rent arrears when the notice was served',
      escapeHtml(pounds(p.arrears.atNotice)),
      'particulars-arrears-atNotice'
    );
  }
  return rows;
}

/** A read-only summary of the schedule of arrears, for the page and the case note. */
export function scheduleSummary(schedule: PaperClaimArrears['schedule']): { label: string; value: string }[] {
  if (!schedule) {
    return [];
  }
  const range = [schedule.firstDate, schedule.lastDate].filter(Boolean).map(date => formatDate(date));
  return [
    { label: 'Entries', value: String(schedule.entries) },
    ...(range.length > 0 ? [{ label: 'Dates', value: range.join(' to ') }] : []),
    { label: 'Total due', value: pounds(schedule.totalDue) },
    { label: 'Total paid', value: pounds(schedule.totalPaid) },
    ...(schedule.closingBalance ? [{ label: 'Balance', value: pounds(schedule.closingBalance) }] : []),
  ];
}

const HOUSING_ACT_IN_THE_NOTE: Record<string, string> = {
  SECTION_82A_2: 'Section 82A(2) of the Housing Act 1985',
  SECTION_6A_2: 'Section 6A(2) of the Housing Act 1988',
  SECTION_121A: 'Section 121A of the Housing Act 1985',
};

/**
 * The case note lines for the particulars, as pcs-api writes them: the reasons that have no chosen ground, the steps to
 * recover the arrears when there is no total to keep them with, the demotion and suspension for a claim the online
 * claim does not ask them for, and the schedule of arrears.
 */
export function particularsNoteLines(
  request: PaperClaimReviewRequest,
  chosen: ChosenGround[]
): { line: string; anchor: string }[] {
  const p = request.particulars;
  const lines: { line: string; anchor: string }[] = [];
  if (!p) {
    return lines;
  }
  const add = (anchor: string, line: string): void => {
    lines.push({ line, anchor });
  };

  const reasonsAnchor = 'particulars-groundReasons';
  for (const entry of p.groundReasons ?? []) {
    if (entry.ground && !chosen.some(ground => ground.value === entry.ground)) {
      add(reasonsAnchor, `N119 4.1, reason for ground ${entry.ground}, which was not chosen: ${entry.reason}`);
    }
  }
  for (const reason of p.unassignedReasons ?? []) {
    add(reasonsAnchor, `N119 4.1, reason not for a ground: ${reason}`);
  }

  if (p.arrearsRecovery?.provided && p.arrearsRecovery.details && !request.arrearsTotal) {
    add(
      'particulars-arrearsRecovery-provided',
      `N119 5, Steps already taken to recover any arrears: ${p.arrearsRecovery.details}`
    );
  }

  const a = p.alternatives;
  const notAskedOnline = request.legislativeCountry === 'WALES' || request.claimantType === 'PRIVATE_LANDLORD';
  if (a && notAskedOnline) {
    if (a.demotion) {
      add(
        'particulars-alternatives-demotion',
        `N119 11 and 14, Claim for demotion of tenancy, made under ${HOUSING_ACT_IN_THE_NOTE[a.demotionHousingAct ?? ''] ?? a.demotionHousingAct ?? ''}`
      );
      if (a.expressTermsServed !== undefined) {
        add(
          'particulars-alternatives-expressTermsServed',
          `N119 13, Statement of express terms served: ${yesNo(a.expressTermsServed)}.${a.expressTermsDetails ? ` ${a.expressTermsDetails}` : ''}`
        );
      }
      if (a.demotionReason) {
        add(
          'particulars-alternatives-demotionReason',
          `N119 14, Demotion of tenancy, details of the conduct alleged: ${a.demotionReason}`
        );
      }
    }
    if (a.suspension) {
      add(
        'particulars-alternatives-suspension',
        `N119 11 and 14, Claim for an order suspending the right to buy, made under ${HOUSING_ACT_IN_THE_NOTE[a.suspensionHousingAct ?? ''] ?? a.suspensionHousingAct ?? ''}`
      );
      if (a.suspensionReason) {
        add(
          'particulars-alternatives-suspensionReason',
          `N119 14, Suspension of the right to buy, details of the conduct alleged: ${a.suspensionReason}`
        );
      }
    }
  }

  const schedule = p.arrears?.schedule;
  if (schedule) {
    const dates =
      schedule.firstDate && schedule.lastDate
        ? ` from ${formatDate(schedule.firstDate)} to ${formatDate(schedule.lastDate)}`
        : '';
    const atNotice = p.arrears?.atNotice ? ` Arrears when the notice was served: ${pounds(p.arrears.atNotice)}` : '';
    add(
      'particulars-arrears-totalDate-day',
      `Schedule of rent arrears attached to the claim${schedule.scanPage ? ` (scan page ${schedule.scanPage})` : ''}: ${schedule.entries} entries${dates}, ${pounds(schedule.totalDue)} due, ${pounds(schedule.totalPaid)} paid${schedule.closingBalance ? `, balance ${pounds(schedule.closingBalance)}` : ''}.${atNotice}`
    );
  }
  return lines;
}
