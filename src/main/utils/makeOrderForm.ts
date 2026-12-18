import escapeHtml from 'escape-html';
import { DateTime } from 'luxon';
import { FilterXSS } from 'xss';

import { stripHtmlTags } from '../steps/utils/fieldValidators';

import {
  NOTICE_DATE_PREFIXES,
  WITHOUT_HEARING,
  formatAddress,
  parseDate,
  parseMoney,
  workingDayOnOrAfter,
} from '@utils/makeOrderFormat';
import {
  type ApplicationToDecide,
  type AttendanceParty,
  type MakeOrderType,
  UNREPRESENTED_ATTENDANCE,
  applicationPrefix,
} from '@utils/makeOrderValidation';
import type {
  FormData,
  MadeOrder,
  OrderApplication,
  OrderCaseBundle,
  OrderCaseContext,
  OrderHearing,
  OrderParty,
  OrderStart,
} from '@utils/orderCase';

const DEFAULT_ORDER_TYPE: MakeOrderType = 'OUTRIGHT_POSSESSION';
const WITHOUT_HEARING_ORDER_TYPE: MakeOrderType = 'FREE_FORM';
/** An order on the applications alone, which with one open is where the screen starts. */
const NO_CLAIM_ORDER_TYPE: MakeOrderType = 'NO_ORDER_ON_CLAIM';

const YES_NO: Record<string, string> = { YES: 'Yes', NO: 'No' };

const DRAFT_FORMATTING_TAGS = 'b blockquote br em h1 h2 h3 h4 h5 h6 hr i li ol p s strike strong u ul'.split(' ');
const DRAFT_FORMATTING_ATTRIBUTES = ['align', 'data-indent'];
const draftWordingFilter = new FilterXSS({
  whiteList: {
    ...Object.fromEntries(DRAFT_FORMATTING_TAGS.map(tag => [tag, DRAFT_FORMATTING_ATTRIBUTES])),
    ol: [...DRAFT_FORMATTING_ATTRIBUTES, 'start', 'type'],
    li: [...DRAFT_FORMATTING_ATTRIBUTES, 'value'],
  },
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script', 'style'],
});

/**
 * Whether the applicant asked for the application to be made without notice, as they recorded it when making it. It
 * says nothing of who was in fact told of the application before the order.
 */
export function noticeRequestLabel(withoutNotice?: string | null): string {
  return withoutNotice === 'YES'
    ? 'Without notice requested'
    : withoutNotice === 'NO'
      ? 'Without notice not requested'
      : 'Notice request not recorded';
}

/**
 * Before whom, where and when the order says it was made, as its first sentence gives them: the judge and the court
 * managing the case, as pcs-api names them, on the hearing's date, or today for an order made without one.
 */
export interface OrderBefore {
  judge: string;
  court: string;
  date: string;
}

/** A hearing's date and time as the order pages give it. */
export function hearingTime(iso: string): string {
  return DateTime.fromISO(iso, { zone: 'Europe/London' })
    .setLocale('en-GB')
    .toFormat("d MMMM yyyy 'at' h:mma")
    .replace(/AM|PM/, m => m.toLowerCase());
}

function displayDate(iso: string): string {
  return DateTime.fromISO(iso, { zone: 'Europe/London' }).setLocale('en-GB').toFormat('d MMMM yyyy');
}

/** The case bundle as the order pages link it, with when it was last brought up to date. */
export function caseBundleModel(
  bundle: OrderCaseBundle,
  caseReference: number
): { href: string; updatedDisplay?: string } {
  const updated = DateTime.fromISO(String(bundle.updatedAt ?? ''));
  return {
    href: `/case/${caseReference}/view-documents/${encodeURIComponent(bundle.id)}`,
    updatedDisplay: updated.isValid
      ? updated
          .setZone('Europe/London')
          .setLocale('en-GB')
          .toFormat("d MMMM yyyy 'at' h:mma")
          .replace(/AM|PM/, m => m.toLowerCase())
      : undefined,
  };
}

const lines = (text: string): string => `<p>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`;

/** What the applicant asked the court for and why, as its lines. A paper application has none. */
function requestedWording({ whatOrderWanted }: OrderApplication) {
  return { explanationHtml: whatOrderWanted ? lines(whatOrderWanted) : '' };
}

/** A party as the order pages show who made an application or filed a draft: "Jane Doe (Defendant 1)". */
function partyLabel({ claimants, defendants }: OrderCaseContext, partyId: string, name: string): string {
  for (const [role, parties] of [
    ['Claimant', claimants],
    ['Defendant', defendants],
  ] as const) {
    const rank = parties.findIndex(party => party.id === partyId);
    if (rank >= 0) {
      return `${name} (${role} ${rank + 1})`;
    }
  }
  return name;
}

/**
 * The application as its row shows it: its answers in words, and its dates as the court writes them. Its answers on
 * the form start with its prefix, so each application the order can decide keeps its own.
 */
function applicationModel(application: OrderApplication & ApplicationToDecide, caseContext: OrderCaseContext) {
  const { caseReference } = caseContext;
  const href = (id: string): string => `/case/${caseReference}/view-documents/${encodeURIComponent(id)}`;
  return {
    ...application,
    applicantLabel: partyLabel(caseContext, application.applicantPartyId, application.applicant),
    prefix: applicationPrefix(application),
    ...requestedWording(application),
    documents: application.documents.map(document => ({ ...document, href: href(document.id) })),
    submittedOnDisplay: displayDate(application.submittedOn),
    within14DaysDisplay: YES_NO[application.within14Days ?? ''],
    otherPartiesAgreedDisplay: YES_NO[application.otherPartiesAgreed ?? ''],
    withoutNoticeDisplay: YES_NO[application.withoutNotice ?? ''],
  };
}

// The case facts as pcs-api names them, against the form's fields.
const FACT_FIELDS: Record<string, string> = {
  tenancyType: 'tenancy-type',
  currentRent: 'current-rent',
  rentFrequency: 'rent-frequency',
  groundsPleaded: 'grounds-pleaded',
  arrearsAtNotice: 'arrears-notice',
  arrearsAtIssue: 'arrears-issue',
  lastPayment: 'last-payment',
  arrearsToday: 'arrears-today',
};
const MONEY_FACTS = new Set(['currentRent', 'arrearsAtNotice', 'arrearsAtIssue', 'lastPayment', 'arrearsToday']);
const DATE_FACTS: Record<string, string> = {
  tenancyStartDate: 'date-tenancy',
  noticeDate: 'date-notice',
  lastPaymentDate: 'date-last-payment',
};

/**
 * What starts the names of a hearing's fields on the form: its facts, note and the version of them the page started
 * from. The page has every hearing the order can be made at, so each field says whose it is.
 */
export function recordPrefix(hearing: Pick<OrderHearing, 'id'>): string {
  return `hearing-${hearing.id}-`;
}

const RECORD_FIELD = /^hearing-\d+-/;

/** The order's answers, without any hearing's facts and note, which are never part of the order. */
export function withoutHearingRecords(formData: FormData): FormData {
  return Object.fromEntries(Object.entries(formData).filter(([field]) => !RECORD_FIELD.test(field)));
}

/** The hearing's facts, note and version as the page posted them, by their own names. */
export function hearingRecord(formData: FormData, hearing: OrderHearing): FormData {
  const prefix = recordPrefix(hearing);
  return Object.fromEntries(
    Object.entries(formData)
      .filter(([field]) => field.startsWith(prefix))
      .map(([field, answer]) => [field.slice(prefix.length), answer])
  );
}

/** Pre-fills the case facts fields, in the form's field names. */
function caseFactsFormData(caseFacts: Record<string, unknown> = {}): FormData {
  const formData: FormData = {};
  for (const [fact, field] of Object.entries(FACT_FIELDS)) {
    if (caseFacts[fact] !== undefined && caseFacts[fact] !== null) {
      formData[field] = String(caseFacts[fact]);
    }
  }
  for (const [fact, field] of Object.entries(DATE_FACTS)) {
    const date = DateTime.fromISO(String(caseFacts[fact] ?? ''));
    if (date.isValid) {
      Object.assign(formData, {
        [`${field}-day`]: String(date.day),
        [`${field}-month`]: String(date.month),
        [`${field}-year`]: String(date.year),
      });
    }
  }
  return formData;
}

/** The hearing's record as pcs-api sent it, under that hearing's names, as the page starts with it. */
function startedRecord(hearing: OrderHearing): FormData {
  const prefix = recordPrefix(hearing);
  const record = {
    ...caseFactsFormData(hearing.caseFacts),
    notes: hearing.note ?? '',
    version: String(hearing.version ?? ''),
  };
  return Object.fromEntries(Object.entries(record).map(([field, answer]) => [`${prefix}${field}`, answer]));
}

/** The case facts as the judge left them in the hearing's record, as pcs-api records them for the hearing. */
export function caseFactsFromForm(formData: FormData): Record<string, unknown> {
  const text = (field: string): string => String(formData[field] ?? '').trim();
  const facts: Record<string, unknown> = {};
  for (const [fact, field] of Object.entries(FACT_FIELDS)) {
    facts[fact] = MONEY_FACTS.has(fact) ? (parseMoney(text(field)) ?? null) : text(field) || null;
  }
  for (const [fact, field] of Object.entries(DATE_FACTS)) {
    const date = parseDate(text(`${field}-day`), text(`${field}-month`), text(`${field}-year`));
    facts[fact] = date ? date.toISOString().slice(0, 10) : null;
  }
  return facts;
}

const noteText = (note: unknown): string =>
  String(note ?? '')
    .replace(/\r\n/g, '\n')
    .trim();

/** Whether the judge changed the hearing's facts or note, in its record, from those the page started with. */
export function hearingRecordChanged(started: OrderHearing, record: FormData): boolean {
  const startedFacts = caseFactsFromForm(caseFactsFormData(started.caseFacts));
  return (
    JSON.stringify(caseFactsFromForm(record)) !== JSON.stringify(startedFacts) ||
    noteText(record.notes) !== noteText(started.note)
  );
}

/**
 * A hearing as its case facts panel shows it: its date, whose facts the judge starts from, and the case's
 * earlier judicial notes, newest first. The page has one for each hearing the order can be made at, and shows that of
 * the hearing chosen.
 */
function hearingModel(hearing: OrderHearing, chosen: boolean): Record<string, unknown> {
  const recorded = hearing.recorded;
  return {
    id: hearing.id,
    prefix: recordPrefix(hearing),
    chosen,
    inWales: hearing.inWales,
    hearingDateDisplay: displayDate(hearing.date),
    factsRecordedDisplay: recorded ? `Last updated by ${recorded.by} on ${displayDate(recorded.on)}` : 'From the claim',
    earlierNotes: hearing.earlierNotes.map(note => ({
      by: note.by,
      dateMade: displayDate(note.createdOn),
      note: note.note,
    })),
  };
}

/**
 * The order's answers without the apply-by dates of the choices not made, so neither an order made with notice nor
 * one made on the other basis keeps a date it does not give, to come back as a stale default.
 */
export function withoutUnchosenNoticeDates(formData: FormData): FormData {
  const chosen = NOTICE_DATE_PREFIXES[String(formData['order-notice'] ?? '')];
  const unchosen = Object.values(NOTICE_DATE_PREFIXES).filter(prefix => prefix !== chosen);
  return Object.fromEntries(
    Object.entries(formData).filter(([field]) => !unchosen.some(prefix => field.startsWith(`${prefix}-`)))
  );
}

/**
 * The days an order on the court's own initiative or without notice gives to apply to set it aside, vary or stay it,
 * unless changed.
 */
export const APPLY_BY_DAYS = 10;

/** A date some days from today in London, moved to the next working day, as the parts of a date input. */
export function daysFromToday(
  days: number,
  now: DateTime,
  bankHolidays: readonly string[]
): { day: string; month: string; year: string } {
  const later = now.setZone('Europe/London').plus({ days });
  const date = DateTime.fromJSDate(workingDayOnOrAfter(new Date(later.year, later.month - 1, later.day), bankHolidays));
  // Padded as the page's quick dates fill them.
  return { day: date.toFormat('dd'), month: date.toFormat('MM'), year: date.toFormat('yyyy') };
}

/** The page's choice of when the order is made, for the hearing it is made at, or none. */
function madeAtValue(hearing: OrderHearing | null | undefined): string {
  return hearing ? String(hearing.id) : WITHOUT_HEARING;
}

/**
 * The hearings the order can be made at, earliest first: the one it is made at, even if cancelled since, and the
 * case's others.
 */
function hearingChoices({ hearing, otherHearings }: Pick<OrderStart, 'hearing' | 'otherHearings'>): OrderHearing[] {
  return [...(hearing ? [hearing] : []), ...otherHearings].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The hearing the judge's choice on the page names: one the order can be made at, null for none, or undefined for a
 * choice that is not one of them, such as a hearing cancelled since the page opened.
 */
export function chosenHearing(start: OrderStart, posted: unknown): OrderHearing | null | undefined {
  return posted === WITHOUT_HEARING ? null : hearingChoices(start).find(hearing => String(hearing.id) === posted);
}

/** The order's start as the judge has it on the page: made at the hearing they chose, or none, not where it was saved. */
export function madeAt(start: OrderStart, hearing: OrderHearing | null): OrderStart {
  return { ...start, hearing, otherHearings: hearingChoices(start).filter(choice => choice !== hearing) };
}

/** What each kind of order is called where the page lists the orders already made at a hearing. */
const MADE_ORDER_NAMES: Record<string, string> = {
  OUTRIGHT_POSSESSION: 'Outright possession order',
  SUSPENDED_POSSESSION: 'Suspended possession order',
  ADJOURNMENT: 'Adjournment order',
  STRIKE_OUT_DISMISSAL: 'Strike out or dismissal order',
  FREE_FORM: 'Free form order',
  NO_ORDER_ON_CLAIM: 'Order on applications',
};

/** Where a made order is, as the page says it. */
const MADE_ORDER_STATES: Record<MadeOrder['state'], string> = {
  SUBMITTED_FOR_REVIEW: 'sent for review',
  RETURNED_TO_JUDGE: 'returned to its judge',
  ISSUED: 'issued',
};

/** A made order as the page names it, such as "Outright possession order issued on 3 December 2026". */
function madeOrderText(order: MadeOrder): string {
  const name = MADE_ORDER_NAMES[order.orderType ?? ''] ?? 'Order';
  return `${name} ${MADE_ORDER_STATES[order.state]} on ${displayDate(order.on)}`;
}

/** The case's last issued order as the order pages link it: "Adjournment order issued on 17 November 2026". */
export function lastOrderModel(
  order: MadeOrder | null | undefined,
  caseReference: number
): { href: string; text: string } | undefined {
  return order?.documentId
    ? {
        href: `/case/${caseReference}/view-documents/${encodeURIComponent(order.documentId)}`,
        text: madeOrderText(order),
      }
    : undefined;
}

/** The orders already made at the hearing, other than the one the judge is changing, earliest first. */
function ordersMadeAt(start: OrderStart, hearingId: number): MadeOrder[] {
  return (start.caseContext.hearings.find(hearing => hearing.id === hearingId)?.orders ?? []).filter(
    order => order.id !== start.order.id
  );
}

/**
 * Under a hearing that already has orders: a warning, shown when the judge chooses it, that this one is a further
 * order there, with a link to each issued order's document.
 */
function furtherOrderHtml(orders: MadeOrder[], caseReference: number): string {
  const warning =
    orders.length === 1
      ? 'An order has already been made at this hearing.'
      : `${orders.length} orders have already been made at this hearing.`;
  const links = orders
    .filter(order => order.documentId)
    .map(
      order =>
        `<li><a class="govuk-link" href="/case/${caseReference}/view-documents/${encodeURIComponent(
          order.documentId!
        )}" target="_blank" rel="noopener noreferrer">View the ${escapeHtml(
          madeOrderText(order).replace(/^\w/, first => first.toLowerCase())
        )} (opens in new tab)</a></li>`
    )
    .join('');
  return (
    '<div class="govuk-warning-text govuk-!-margin-bottom-2"><span class="govuk-warning-text__icon" aria-hidden="true">!</span>' +
    '<strong class="govuk-warning-text__text"><span class="govuk-visually-hidden">Warning</span>' +
    `${warning} If you carry on, this will be a further order made at the same hearing.</strong></div>` +
    (links ? `<ul class="govuk-list">${links}</ul>` : '')
  );
}

/**
 * The judge's choice of when the order is made: without a hearing, or at one of the case's hearings, whatever task or
 * link brought them to it, with the one the order is now made at chosen. A hearing that already has orders lists
 * them, and warns when chosen that this one is a further order there.
 */
export function madeAtModel(start: OrderStart): Record<string, unknown> {
  const current = madeAtValue(start.hearing);
  return {
    madeAtItems: [
      { value: WITHOUT_HEARING, text: 'Without a hearing (box work)' },
      ...hearingChoices(start).map(option => {
        const made = ordersMadeAt(start, option.id);
        return {
          value: String(option.id),
          text: `At the hearing on ${hearingTime(option.date)}`,
          ...(made.length && {
            hint: { html: made.map(order => escapeHtml(madeOrderText(order))).join('<br>') },
            conditional: { html: furtherOrderHtml(made, start.caseContext.caseReference) },
          }),
        };
      }),
    ].map(item => ({ ...item, checked: item.value === current })),
  };
}

/** A row of the attendance register. */
interface AttendanceRow extends AttendanceParty {
  partyId: string;
  name: string;
}

/**
 * The case's hearings still to come, at any of which the order can list an application to be heard, by id with when
 * each is, and any the order already lists one at, which stay for its wording to name even once they have passed. The
 * page leaves out the one the order is made at.
 */
export function upcomingHearings(
  { caseContext }: Pick<OrderStart, 'caseContext'>,
  listedAt: readonly unknown[] = [],
  now: DateTime = DateTime.now()
): { id: string; text: string }[] {
  const today = now.setZone('Europe/London').startOf('day');
  return caseContext.hearings
    .filter(
      option =>
        DateTime.fromISO(option.date, { zone: 'Europe/London' }) >= today || listedAt.includes(String(option.id))
    )
    .map(option => ({ id: String(option.id), text: hearingTime(option.date) }));
}

/** The hearings the order's answers list applications at, by id. */
function listedAtHearings(formData: FormData): unknown[] {
  return Object.entries(formData)
    .filter(([field]) => field.endsWith('-list-at'))
    .map(([, value]) => value);
}

/**
 * The case's open applications the order can decide: the one the judge's task asked them to decide they must decide,
 * and the others they may leave as they are.
 */
export function applicationsToDecide({
  caseContext,
  taskGenAppId,
}: Pick<OrderStart, 'caseContext' | 'taskGenAppId'>): (OrderApplication & ApplicationToDecide)[] {
  // In the order they were made, as the order words them, wherever the page was opened from.
  return caseContext.applications.map(application => ({
    ...application,
    required: application.id === taskGenAppId,
    applicantWording: Boolean(application.draftOrderWording?.trim()),
  }));
}

export function attendanceParties({ caseContext }: OrderStart): AttendanceRow[] {
  const parties = (type: AttendanceParty['type'], list: OrderParty[]): AttendanceRow[] =>
    list.map((party, index) => ({
      id: `${type}-${party.id}`,
      partyId: party.id,
      name: party.name,
      label: `${type[0].toUpperCase()}${type.slice(1)} ${index + 1}: ${party.name}`,
      type,
    }));
  return [...parties('claimant', caseContext.claimants), ...parties('defendant', caseContext.defendants)];
}

/**
 * The case's facts the page's script words the order from, sent once in the page as JSON. The judge's answers are the
 * form's own.
 */
export interface OrderContext {
  propertyAddress: string;
  before: Omit<OrderBefore, 'date'>;
  /** Where the order is made as the page opens: a hearing's id, or without one. The judge's choice on the page wins. */
  madeAt: string;
  /** The hearings the order can be made at, each with the date an order made at it names and that day as an ISO date. */
  hearings: { id: string; date: string; day: string }[];
  /** The date an order made without a hearing names: the day it was sent for review, or else today. */
  today: string;
  /** Every party, for the wording of an order made without anyone's attendance to name them. */
  parties: { id: string; name: string; kind: AttendanceParty['type'] }[];
  /** The applications the order can decide, in the order the page shows them. */
  applications: {
    prefix: string;
    applicantPartyId: string;
    applicant: string;
    submittedOn: string;
    enforcementSuspension: boolean;
    adjournment: boolean;
  }[];
  /** The case's hearings still to come that an application can be listed at, but for the one the order is made at. */
  upcomingHearings: { id: string; text: string }[];
  /** The coming year's bank holidays, as ISO days, which a quick date that must be a working day moves off. */
  bankHolidays: string[];
}

export function orderContext(start: OrderStart, formData: FormData = {}, now = DateTime.now()): OrderContext {
  return {
    propertyAddress: formatAddress(start.caseContext.propertyAddress),
    before: { judge: start.judge, court: start.caseContext.court },
    madeAt: madeAtValue(start.hearing),
    hearings: hearingChoices(start).map(hearing => ({
      id: String(hearing.id),
      date: displayDate(hearing.date),
      day: DateTime.fromISO(hearing.date, { zone: 'Europe/London' }).toISODate()!,
    })),
    // TODO: what date and court an order made without a hearing names, once the Service team have said.
    today: displayDate(start.order.madeOn ?? now.setZone('Europe/London').toISO()!),
    parties: attendanceParties(start).map(({ partyId, name, type }) => ({ id: partyId, name, kind: type })),
    applications: applicationsToDecide(start).map(application => ({
      prefix: applicationPrefix(application),
      applicantPartyId: application.applicantPartyId,
      applicant: application.applicant,
      submittedOn: displayDate(application.submittedOn),
      enforcementSuspension: application.enforcementSuspension,
      adjournment: application.adjournment,
    })),
    upcomingHearings: upcomingHearings(start, listedAtHearings(formData), now),
    bankHolidays: start.bankHolidays,
  };
}

/** The make order form as it was last sent, which the page shows in place of the saved order. */
export interface OrderFormSubmission {
  orderType?: MakeOrderType;
  formData?: FormData;
  orderDocumentJson?: string;
}

/**
 * What the make order form shows: the order's answers and document, or those last sent, over the facts of the case.
 */
export function orderFormModel(start: OrderStart, submission?: OrderFormSubmission): Record<string, unknown> {
  const { caseContext, order, hearing } = start;
  const applications = applicationsToDecide(start);
  // The hearing facts and note are kept apart from the order: the page has those of every hearing the judge can choose.
  const recording = hearingChoices(start).filter(choice => choice.caseFacts);
  const recorded: FormData = Object.assign({}, ...recording.map(startedRecord));
  // A date the order does not give is left blank, for the page to start afresh if the judge chooses it.
  const draft: FormData = withoutUnchosenNoticeDates({ ...recorded, ...(submission?.formData ?? order.formData) });
  // With an application open the order starts as one on the applications alone, the claim's order types waiting
  // behind a tick box.
  const defaultOrderType = applications.length
    ? NO_CLAIM_ORDER_TYPE
    : hearing
      ? DEFAULT_ORDER_TYPE
      : WITHOUT_HEARING_ORDER_TYPE;
  const withoutHearingNotice = !applications.length
    ? 'own-initiative'
    : applications.every(({ enforcementSuspension }) => enforcementSuspension)
      ? 'none'
      : 'without-notice';
  return {
    draft,
    draftOrderType: submission?.orderType ?? order.orderType ?? defaultOrderType,
    // Made at a hearing, the order records its facts and who attended, and may order possession.
    withoutHearing: !hearing,
    orderDocumentJson:
      submission?.orderDocumentJson ?? (order.docweaveSnapshot ? JSON.stringify(order.docweaveSnapshot) : ''),
    draftValue: (name: string): unknown => draft[name],
    draftChecked: (name: string, value: string): boolean => {
      const saved = draft[name];
      return Array.isArray(saved) ? saved.includes(value) : saved === value;
    },
    draftDate: (prefix: string) => ['day', 'month', 'year'].map(name => ({ name, value: draft[`${prefix}-${name}`] })),
    draftSelect: (items: Record<string, unknown>[], name: string, defaultValue?: string) =>
      items.map(item => ({ ...item, selected: item.value === (draft[name] ?? defaultValue) })),
    attendanceParties: attendanceParties(start),
    unrepresentedAttendance: UNREPRESENTED_ATTENDANCE,
    openCounterclaim: caseContext.counterclaimants.length > 0,
    // The form puts the one the judge's task asks them to decide first.
    applications: [...applications.filter(a => a.required), ...applications.filter(a => !a.required)].map(application =>
      applicationModel(application, caseContext)
    ),
    upcomingHearings: upcomingHearings(start, listedAtHearings(draft)),
    orderContext: orderContext(start, draft),
    // As the judges agreed: neither at a hearing or on applications to suspend enforcement, which are ordinarily on
    // notice; without notice on other applications; otherwise the court's own initiative. The page moves an answer
    // the judge hasn't given themselves to the one for when they say the order is made (see make-order.ts).
    orderNoticeDefault: hearing ? 'none' : withoutHearingNotice,
    orderNoticeDefaultWithoutHearing: withoutHearingNotice,
    // A date to apply by is a working day, as are the page's quick dates for it.
    applyByDefault: daysFromToday(APPLY_BY_DAYS, DateTime.now(), start.bankHolidays),
    // A draft with no wording has nothing to add to the order.
    drafts: (caseContext.drafts ?? [])
      .map(filed => ({ ...filed, wording: draftWordingFilter.process(filed.wording) }))
      .filter(filed => stripHtmlTags(filed.wording).trim())
      .map(filed => ({
        ...filed,
        party: partyLabel(caseContext, filed.partyId, filed.party),
        submittedAtDisplay: displayDate(filed.submittedAt),
      })),
    hearingRecords: recording.map(choice => hearingModel(choice, choice === hearing)),
    caseBundle: caseContext.caseBundle ? caseBundleModel(caseContext.caseBundle, caseContext.caseReference) : undefined,
    lastOrder: lastOrderModel(caseContext.lastOrder, caseContext.caseReference),
  };
}

/**
 * How the judge answers the query a caseworker returned their order with, and how court staff read that answer.
 * The judge picks one whenever they send a returned order back for review.
 */
export const QUERY_ANSWERS = [
  { value: 'amended', text: "I've amended the order", forStaff: "Answer to your query: I've amended the order." },
  { value: 'no-change', text: 'No change needed', forStaff: 'Answer to your query: no change needed.' },
] as const;

export const QUERY_ANSWER_ISSUE = {
  id: 'query-answer',
  message: "Select whether you've amended the order or no change is needed",
} as const;
