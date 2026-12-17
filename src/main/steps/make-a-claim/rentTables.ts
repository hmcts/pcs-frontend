import escapeHtml from 'escape-html';
import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { NOTHING_OWED, rentStatementRange } from './claimMapping';
import { formatClaimDate } from './dates';
import { flowConfig } from './flow.config';
import {
  type RentStatementPayment,
  type RentStatementPeriod,
  formatPence,
  rentStatementPeriods,
  rentStatementTotal,
} from './rentHistory';
import type { SummaryRow } from './summary';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';

/**
 * The rent statement page, asking again, when what the statement shows is owed has come to nothing: a payment
 * added or the rent due lowered from a summary page's Change link would otherwise go on to confirm the section.
 */
export function nothingOwedUrl(req: Request): string | undefined {
  const rows = readClaim(req).rentStatement?.rentHistoryTable;
  return rows?.length && rentStatementTotal(rows) <= 0
    ? `${getStepUrl('rent-statement', flowConfig, req.res?.locals.validatedCase?.id)}?problem=${NOTHING_OWED}`
    : undefined;
}

interface ActionItem {
  href: string;
  text: string;
  visuallyHiddenText: string;
}

/** A rent period as a GOV.UK summary card: its rent due, each payment against it and what is still owed. */
export interface RentStatementCard {
  card: { title: { text: string }; actions: { items: ActionItem[] } };
  rows: SummaryRow[];
}

export interface RentStatementView {
  cards: RentStatementCard[];
  calculatedHeading: string;
  calculated: string;
}

const amountAndDate = (amount: number | string | undefined, date: string, req: Request): { html: string } => ({
  html: [formatPence(amount), formatClaimDate(date, req)].map(part => escapeHtml(part)).join('<br>'),
});

function stepUrl(stepName: string, req: Request): string {
  return getStepUrl(stepName, flowConfig, req.res?.locals.validatedCase?.id);
}

/**
 * A payment's link names its row and the payment on it, so a link from a page left open while rows moved (a payment
 * removed or the statement laid out again) still reaches that payment, or none, never the one now in its place.
 */
function paymentQuery(payment: RentStatementPayment): string {
  const query = new URLSearchParams({ row: String(payment.rowIndex) });
  if (payment.datePaid) {
    query.set('paid', payment.datePaid);
  }
  if (payment.amountPaid !== undefined) {
    query.set('amount', String(payment.amountPaid));
  }
  return query.toString();
}

function periodLinks(period: RentStatementPeriod, req: Request, dueHidden: string) {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const periodName = t('makeAClaim:rentTable.period', { number: period.number });
  const link = (stepName: string, query: string, text: string, hidden: string): ActionItem => ({
    href: `${stepUrl(stepName, req)}?${query}`,
    text,
    visuallyHiddenText: hidden,
  });
  return {
    add: link('rent-statement-payment', `period=${period.periodStart}`, t('makeAClaim:rentTable.addPayment'), ''),
    changeDue: link('rent-statement-due', `period=${period.periodStart}`, t('makeAClaim:rentTable.change'), dueHidden),
    paymentLinks: (payment: RentStatementPayment) => {
      const hidden = t('makeAClaim:rentTable.payment', { number: payment.number });
      const query = paymentQuery(payment);
      return {
        remove: link('rent-statement-remove-payment', query, t('makeAClaim:rentTable.remove'), hidden),
        change: link('rent-statement-payment', query, t('makeAClaim:rentTable.change'), hidden),
      };
    },
    periodName,
  };
}

/** The rent statement page's content: a card for each rent period, and the arrears they come to. */
export function rentStatementView(req: Request): RentStatementView {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const rows = readClaim(req).rentStatement?.rentHistoryTable;
  const cards = rentStatementPeriods(rows).map((period): RentStatementCard => {
    const links = periodLinks(period, req, t('makeAClaim:rentTable.dueThisPeriod'));
    return {
      card: { title: { text: links.periodName }, actions: { items: [links.add] } },
      rows: [
        {
          key: { text: t('makeAClaim:rentTable.dueThisPeriod') },
          value: amountAndDate(period.amountDue, period.dateDue ?? period.periodStart, req),
          actions: { items: [links.changeDue] },
        },
        ...period.payments.map(payment => {
          const paymentLinks = links.paymentLinks(payment);
          return {
            key: { text: t('makeAClaim:rentTable.payment', { number: payment.number }) },
            value: amountAndDate(payment.amountPaid, payment.datePaid ?? '', req),
            actions: { items: [paymentLinks.remove, paymentLinks.change] },
          };
        }),
        { key: { text: t('makeAClaim:rentTable.arrearsThisPeriod') }, value: { text: formatPence(period.arrears) } },
      ],
    };
  });
  const range = rentStatementRange(readClaim(req), req);
  return {
    cards,
    calculatedHeading: t('makeAClaim:rentTable.calculatedHeading'),
    calculated: t('makeAClaim:rentTable.calculated', {
      amount: formatPence(rentStatementTotal(rows)),
      start: formatClaimDate(range?.statementStart, req),
      end: formatClaimDate(range?.statementEnd, req),
    }),
  };
}

/** The rent statement as check your answers rows: each period's rent due and payments, then the total arrears. */
export function rentStatementRows(req: Request): SummaryRow[] {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const rows = readClaim(req).rentStatement?.rentHistoryTable;
  const periods = rentStatementPeriods(rows);
  const summaryRows = periods.flatMap((period): SummaryRow[] => {
    const links = periodLinks(period, req, t('makeAClaim:rentTable.dueRow', { number: period.number }));
    return [
      {
        key: { text: t('makeAClaim:rentTable.dueRow', { number: period.number }) },
        value: amountAndDate(period.amountDue, period.dateDue ?? period.periodStart, req),
        actions: { items: [links.changeDue] },
      },
      ...period.payments.map(payment => ({
        key: { text: t('makeAClaim:rentTable.payment', { number: payment.number }) },
        value: amountAndDate(payment.amountPaid, payment.datePaid ?? '', req),
        actions: { items: [links.paymentLinks(payment).change] },
      })),
      { key: { text: t('makeAClaim:rentTable.arrearsThisPeriod') }, value: { text: formatPence(period.arrears) } },
    ];
  });
  return periods.length
    ? [
        ...summaryRows,
        {
          key: { text: t('makeAClaim:rentTable.totalArrears') },
          value: { text: formatPence(rentStatementTotal(rows)) },
        },
      ]
    : [];
}
