import escapeHtml from 'escape-html';
import { DateTime } from 'luxon';

import type {
  PaperClaimFees,
  PaperClaimReviewOptions,
  PaperClaimReviewRequest,
  PaperClaimStatementOfTruth,
} from './types';

export type FeesBranch = '' | 'NOT_INCLUDED' | 'PAID';

/** What is in the controls for how the court fee is paid and for the statement of truth. */
export interface FeesAndTruthForm {
  feesBranch: FeesBranch;
  feesNotIncludedReason: string;
  feesHelpWithFeesReference: string;
  feesOtherReason: string;
  feesPaymentMethod: string;
  feesAccountNumber: string;
  feesReference: string;
  signedBy: string;
  /** Every agreement ticked: one only, unless the signer was changed and a box left ticked. */
  agreementsTicked: string[];
  signerFullName: string;
  signerPosition: string;
  signerFirmName: string;
  dateSigned: { day: string; month: string; year: string };
}

const PBA = 'PBA';
const LEGAL_REPRESENTATIVE = 'LEGAL_REPRESENTATIVE';

type Body = Record<string, unknown> | undefined;

const text = (body: Body, name: string): string => {
  const value = body?.[name];
  return typeof value === 'string' ? value.trim() : '';
};

/** Every value posted under a name, as a name used by several checkboxes comes as a list. */
const texts = (body: Body, name: string): string[] => {
  const value = body?.[name];
  return (Array.isArray(value) ? value : [value]).filter((entry): entry is string => typeof entry === 'string');
};

export function feesAndTruthFromAnswers(read: Partial<PaperClaimReviewRequest>): FeesAndTruthForm {
  const fees = read.fees ?? {};
  const truth = read.statementOfTruth ?? {};
  const [year = '', month = '', day = ''] = truth.dateSigned
    ? truth.dateSigned.split('-').map(part => String(Number(part)))
    : [];
  return {
    feesBranch: fees.notIncludedReason ? 'NOT_INCLUDED' : fees.paymentMethod ? 'PAID' : '',
    feesNotIncludedReason: fees.notIncludedReason ?? '',
    feesHelpWithFeesReference: fees.helpWithFeesReference ?? '',
    feesOtherReason: fees.otherReason ?? '',
    feesPaymentMethod: fees.paymentMethod ?? '',
    feesAccountNumber: (fees.accountNumber ?? '').replace(/^PBA/i, ''),
    feesReference: fees.reference ?? '',
    signedBy: truth.completedBy ?? '',
    agreementsTicked: truth.agreement ? [truth.agreement] : [],
    signerFullName: truth.fullName ?? '',
    signerPosition: truth.position ?? '',
    signerFirmName: truth.firmName ?? '',
    dateSigned: { day, month, year },
  };
}

export function feesAndTruthFromBody(body: Body): FeesAndTruthForm {
  const branch = text(body, 'fees');
  return {
    feesBranch: branch === 'NOT_INCLUDED' || branch === 'PAID' ? branch : '',
    feesNotIncludedReason: text(body, 'fees-notIncludedReason'),
    feesHelpWithFeesReference: text(body, 'fees-helpWithFeesReference'),
    feesOtherReason: text(body, 'fees-otherReason'),
    feesPaymentMethod: text(body, 'fees-paymentMethod'),
    feesAccountNumber: text(body, 'fees-accountNumber'),
    feesReference: text(body, 'fees-reference'),
    signedBy: text(body, 'statementOfTruth-completedBy'),
    agreementsTicked: texts(body, 'statementOfTruth-agreement'),
    signerFullName: text(body, 'statementOfTruth-fullName'),
    signerPosition: text(body, 'statementOfTruth-position'),
    signerFirmName: text(body, 'statementOfTruth-firmName'),
    dateSigned: {
      day: text(body, 'statementOfTruth-dateSigned-day'),
      month: text(body, 'statementOfTruth-dateSigned-month'),
      year: text(body, 'statementOfTruth-dateSigned-year'),
    },
  };
}

/** Only what is given: a property of the answer is left out, not sent empty. */
function given<T extends object>(entries: Record<string, string | undefined>): T {
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value)) as T;
}

/** The fee answer of the branch chosen, with the other branch's answers cleared. */
export function feesAnswers(form: FeesAndTruthForm): PaperClaimFees {
  if (form.feesBranch === 'NOT_INCLUDED') {
    return given({
      notIncludedReason: form.feesNotIncludedReason,
      helpWithFeesReference: form.feesNotIncludedReason === 'HWF_ONLINE' ? form.feesHelpWithFeesReference : undefined,
      otherReason: form.feesNotIncludedReason === 'OTHER' ? form.feesOtherReason : undefined,
    });
  }
  if (form.feesBranch === 'PAID') {
    return given({
      paymentMethod: form.feesPaymentMethod,
      accountNumber: form.feesPaymentMethod === PBA ? form.feesAccountNumber : undefined,
      reference: form.feesPaymentMethod === PBA ? form.feesReference : undefined,
    });
  }
  return {};
}

/** The date typed as an ISO date; one that is not a real date is sent as typed, for pcs-api to refuse. */
function dateSigned({ day, month, year }: FeesAndTruthForm['dateSigned']): string | undefined {
  if (!day && !month && !year) {
    return undefined;
  }
  const date = DateTime.fromObject({ day: Number(day), month: Number(month), year: Number(year) });
  return /^\d{1,2}$/.test(day) && /^\d{1,2}$/.test(month) && /^\d{4}$/.test(year) && date.isValid
    ? (date.toISODate() ?? undefined)
    : `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/** The statement of truth, with only the agreement that goes with the signer and the firm for a legal representative. */
export function statementOfTruthAnswers(
  form: FeesAndTruthForm,
  options: Pick<PaperClaimReviewOptions, 'statementOfTruthAgreements'>
): PaperClaimStatementOfTruth {
  const agreementFor = options.statementOfTruthAgreements?.[form.signedBy]?.[0]?.value;
  return given({
    completedBy: form.signedBy,
    agreement: agreementFor && form.agreementsTicked.includes(agreementFor) ? agreementFor : undefined,
    fullName: form.signerFullName,
    position: form.signerPosition,
    firmName: form.signedBy === LEGAL_REPRESENTATIVE ? form.signerFirmName : undefined,
    dateSigned: dateSigned(form.dateSigned),
  });
}

const label = (options: readonly { value: string; label: string }[] | undefined, value: string | undefined): string =>
  options?.find(option => option.value === value)?.label ?? value ?? '';

const lines = (values: (string | false | undefined)[]): string =>
  values
    .filter((value): value is string => Boolean(value))
    .map(value => escapeHtml(value))
    .join('<br>');

export function feesSummary(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): string {
  const fees = request.fees ?? {};
  if (fees.notIncludedReason) {
    return lines([
      'Payment is not included with the claim form',
      label(options.feeNotIncludedReasons, fees.notIncludedReason),
      fees.helpWithFeesReference && `Help with Fees reference number: ${fees.helpWithFeesReference}`,
      fees.otherReason && `Explanation: ${fees.otherReason}`,
    ]);
  }
  return lines([
    'Payment is made',
    label(options.paymentMethods, fees.paymentMethod),
    fees.accountNumber && `Fee account number: ${PBA}${fees.accountNumber.replace(/^PBA/i, '')}`,
    fees.reference && `Reference: ${fees.reference}`,
  ]);
}

export function statementOfTruthSummary(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): string {
  const truth = request.statementOfTruth ?? {};
  const agreement = options.statementOfTruthAgreements?.[truth.completedBy ?? '']?.find(
    option => option.value === truth.agreement
  );
  return lines([
    label(options.statementOfTruthSigners, truth.completedBy),
    agreement?.label,
    truth.fullName && `Full name: ${truth.fullName}`,
    truth.position && `Position or office held: ${truth.position}`,
    truth.firmName && `Firm: ${truth.firmName}`,
    truth.dateSigned && `Date signed: ${DateTime.fromISO(truth.dateSigned).setLocale('en-GB').toFormat('d MMMM yyyy')}`,
  ]);
}
