import escapeHtml from 'escape-html';

import { chosenGroundsOf } from './grounds';
import { normaliseMoney } from './money';
import { particularsNoteLines } from './particulars';
import type {
  Choice,
  PaperClaimAddress,
  PaperClaimContact,
  PaperClaimPaperOnly,
  PaperClaimReviewOptions,
  PaperClaimReviewRequest,
} from './types';

export type { Choice };

/** What is in the controls for where documents are sent, and for the answers only the paper forms ask. */
export interface ContactAndPaperOnlyForm {
  contactAddress: PaperClaimAddress;
  contactEmail: string;
  contactPhone: string;
  includesResidentialProperty: Choice;
  humanRightsAct: Choice;
  personsInPossession: string;
  legalRepresentativeCosts: string;
  totalAmount: string;
  reference: string;
  dxNumber: string;
}

export const ADDRESS_LINES = [
  'addressLine1',
  'addressLine2',
  'addressLine3',
  'postTown',
  'county',
  'postCode',
] as const;

type Body = Record<string, unknown> | undefined;

const text = (body: Body, name: string): string => {
  const value = body?.[name];
  return typeof value === 'string' ? value.trim() : '';
};

const choiceFrom = (value: boolean | null | undefined): Choice =>
  value === true ? 'YES' : value === false ? 'NO' : '';

const choiceOf = (body: Body, name: string): Choice => {
  const value = text(body, name);
  return value === 'YES' || value === 'NO' ? value : '';
};

const blank = (): PaperClaimAddress => ({
  addressLine1: '',
  addressLine2: '',
  addressLine3: '',
  postTown: '',
  county: '',
  postCode: '',
});

export function contactAndPaperOnlyFromAnswers(read: Partial<PaperClaimReviewRequest>): ContactAndPaperOnlyForm {
  const contact = read.contact ?? {};
  const paperOnly = read.paperOnly ?? {};
  return {
    contactAddress: { ...blank(), ...contact.address },
    contactEmail: contact.email ?? '',
    contactPhone: contact.phoneNumber ?? '',
    includesResidentialProperty: choiceFrom(paperOnly.includesResidentialProperty),
    humanRightsAct: choiceFrom(paperOnly.humanRightsAct),
    personsInPossession: paperOnly.personsInPossession ?? '',
    legalRepresentativeCosts: paperOnly.legalRepresentativeCosts ?? '',
    totalAmount: paperOnly.totalAmount ?? '',
    reference: paperOnly.reference ?? '',
    dxNumber: paperOnly.dxNumber ?? '',
  };
}

export function contactAndPaperOnlyFromBody(body: Body): ContactAndPaperOnlyForm {
  return {
    contactAddress: Object.fromEntries(
      ADDRESS_LINES.map(line => [line, text(body, `contact-address-${line}`)])
    ) as unknown as PaperClaimAddress,
    contactEmail: text(body, 'contact-email'),
    contactPhone: text(body, 'contact-phoneNumber'),
    includesResidentialProperty: choiceOf(body, 'paperOnly-includesResidentialProperty'),
    humanRightsAct: choiceOf(body, 'paperOnly-humanRightsAct'),
    personsInPossession: text(body, 'paperOnly-personsInPossession'),
    legalRepresentativeCosts: text(body, 'paperOnly-legalRepresentativeCosts'),
    totalAmount: text(body, 'paperOnly-totalAmount'),
    reference: text(body, 'paperOnly-reference'),
    dxNumber: text(body, 'paperOnly-dxNumber'),
  };
}

/** Only what is given: a property of the answer is left out, not sent empty. */
function given<T extends object>(entries: Record<string, string | boolean | undefined>): T | undefined {
  const present = Object.entries(entries).filter(([, value]) => value !== undefined && value !== '');
  return present.length > 0 ? (Object.fromEntries(present) as T) : undefined;
}

/** Where documents are sent and how to reach the claimant, or nothing when none of it is given. */
export function contactAnswers(form: ContactAndPaperOnlyForm): PaperClaimContact | undefined {
  const addressGiven = ADDRESS_LINES.some(line => form.contactAddress[line]);
  const contact = given<PaperClaimContact>({ email: form.contactEmail, phoneNumber: form.contactPhone });
  return addressGiven || contact ? { ...(addressGiven && { address: form.contactAddress }), ...contact } : undefined;
}

/** An amount as 2 decimal places when it is one, else as typed, for pcs-api to refuse. */
const amount = (value: string): string | undefined => (value ? (normaliseMoney(value) ?? value) : undefined);

/** The answers only the paper forms ask, or nothing when none is given. */
export function paperOnlyAnswers(form: ContactAndPaperOnlyForm): PaperClaimPaperOnly | undefined {
  return given<PaperClaimPaperOnly>({
    includesResidentialProperty: form.includesResidentialProperty
      ? form.includesResidentialProperty === 'YES'
      : undefined,
    humanRightsAct: form.humanRightsAct ? form.humanRightsAct === 'YES' : undefined,
    personsInPossession: form.personsInPossession,
    legalRepresentativeCosts: amount(form.legalRepresentativeCosts),
    totalAmount: amount(form.totalAmount),
    reference: form.reference,
    dxNumber: form.dxNumber,
  });
}

const PAYMENT_METHODS_IN_THE_NOTE: Record<string, string> = {
  CARD: 'Debit or credit card',
  PHONE: 'Phone',
  EMAIL: 'Email',
  CHEQUE: 'Cheque or postal order',
  IN_PERSON: 'In person at the court or office counter',
  PBA: 'Fee account (PBA)',
};

const pounds = (value: string | undefined): string => {
  const normalised = value ? normaliseMoney(value) : undefined;
  return normalised ? `£${normalised}` : (value ?? '');
};

/**
 * The lines the case note will have, as pcs-api writes them: the answers only the paper forms ask and the court fee
 * answers the online claim cannot store, each labelled as the form labels it.
 */
export function caseNoteLines(
  request: PaperClaimReviewRequest,
  options?: PaperClaimReviewOptions
): { line: string; anchor: string }[] {
  const paper = request.paperOnly ?? {};
  const fees = request.fees ?? {};
  const humanRights = request.legislativeCountry === 'WALES' ? 'N5 3.4' : 'N5 3.5';
  const lines: { line: string; anchor: string }[] = [];
  const add = (anchor: string, label: string, value: string | undefined): void => {
    if (value) {
      lines.push({ line: `${label}: ${value}`, anchor });
    }
  };

  if (paper.includesResidentialProperty !== undefined && paper.includesResidentialProperty !== null) {
    add(
      'paperOnly-includesResidentialProperty',
      'N5 page 1, which includes / does not include residential property',
      paper.includesResidentialProperty ? 'Includes residential property' : 'Does not include residential property'
    );
  }
  add(
    'paperOnly-legalRepresentativeCosts',
    "N5 page 1, Legal representative's costs",
    paper.legalRepresentativeCosts && pounds(paper.legalRepresentativeCosts)
  );
  add('paperOnly-totalAmount', 'N5 page 1, Total amount', paper.totalAmount && pounds(paper.totalAmount));
  if (paper.humanRightsAct !== undefined && paper.humanRightsAct !== null) {
    add(
      'paperOnly-humanRightsAct',
      `${humanRights}, Does, or will, the claim include any issues under the Human Rights Act 1998?`,
      paper.humanRightsAct ? 'Yes' : 'No'
    );
  }
  add('paperOnly-reference', 'N5 page 8, Reference number', paper.reference);
  add('paperOnly-dxNumber', 'N5 page 8, DX number', paper.dxNumber);
  add(
    'paperOnly-personsInPossession',
    'N119 question 2, Persons in possession of the property',
    paper.personsInPossession
  );

  if (fees.notIncludedReason === 'HWF_EX160') {
    add(
      'fees',
      'N5 page 6, How to pay the court fee',
      'I have not included payment because I am applying for Help with Fees, see attached form EX160'
    );
  } else if (fees.notIncludedReason === 'OTHER') {
    add(
      'fees',
      'N5 page 6, How to pay the court fee',
      'I have not included payment because (other): ' + (fees.otherReason ?? '')
    );
  } else if (fees.paymentMethod) {
    add(
      'fees',
      'N5 page 6, How to pay the court fee',
      PAYMENT_METHODS_IN_THE_NOTE[fees.paymentMethod] ?? fees.paymentMethod
    );
    add(
      'fees',
      'N5 page 6, Fee account details, Your account number',
      fees.accountNumber && `PBA${fees.accountNumber.replace(/^PBA/i, '')}`
    );
    add('fees', 'N5 page 6, Fee account details, Your reference', fees.reference);
  }
  if (options) {
    lines.push(...particularsNoteLines(request, chosenGroundsOf(request, options)));
  }
  return lines;
}

export const caseNoteHtml = (lines: { line: string }[]): string =>
  lines.map(({ line }) => escapeHtml(line)).join('<br>');
