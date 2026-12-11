import type { CcdCollectionItem } from '@services/ccdCase.interface';
import {
  RENT_INTERVAL_UNITS,
  RENT_WEEKDAYS,
  type RentFrequency,
  type RentIntervalUnit,
  type RentTableRow,
  type RentWeekday,
} from '@services/citizenPossessionClaim.interface';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since the epoch for a yyyy-MM-dd date, so date arithmetic never depends on the server's time zone. */
function toDayNumber(isoDate: string): number | undefined {
  const match = ISO_DATE.exec(isoDate);
  if (!match) {
    return undefined;
  }
  const [, year, month, day] = match.map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return time / 86_400_000;
}

function fromDayNumber(dayNumber: number): string {
  return new Date(dayNumber * 86_400_000).toISOString().slice(0, 10);
}

/** 0 for Monday to 6 for Sunday. The epoch, 1 January 1970, was a Thursday. */
function weekdayOf(dayNumber: number): number {
  return (((dayNumber + 3) % 7) + 7) % 7;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function monthlyDueDate(year: number, monthIndex: number, dueDay: number): string {
  const normalisedYear = year + Math.floor(monthIndex / 12);
  const normalisedMonth = ((monthIndex % 12) + 12) % 12;
  const day = Math.min(dueDay, daysInMonth(normalisedYear, normalisedMonth));
  return fromDayNumber(Date.UTC(normalisedYear, normalisedMonth, day) / 86_400_000);
}

function toPence(value: string | undefined): number {
  if (!value) {
    return 0;
  }
  const pence = Number(value);
  return Number.isFinite(pence) ? pence : 0;
}

/** Frequencies a rent statement can be laid out in regular periods for. FORTNIGHTLY is only for drafts that already chose it. */
export const TABLE_FREQUENCIES: readonly RentFrequency[] = ['WEEKLY', 'FORTNIGHTLY', 'MONTHLY'];

export const MAX_RENT_PERIODS = 260;

export const MAX_RENT_INTERVAL_COUNT = 999;

/** How often rent paid at fixed intervals falls due: every `count` `unit`s. */
interface RentInterval {
  count: number;
  unit: RentIntervalUnit;
}

/** The interval, when it is a whole number from 1 to {@link MAX_RENT_INTERVAL_COUNT} of a known unit. */
function validInterval(count: unknown, unit: unknown): RentInterval | undefined {
  return Number.isInteger(count) &&
    (count as number) >= 1 &&
    (count as number) <= MAX_RENT_INTERVAL_COUNT &&
    RENT_INTERVAL_UNITS.includes(unit as RentIntervalUnit)
    ? { count: count as number, unit: unit as RentIntervalUnit }
    : undefined;
}

/**
 * The day rent next falls due after the one due on `dueDay`, in steps of the interval from the statement start.
 * Months and years keep the start's day of the month, or the last day of a shorter month.
 */
function nextIntervalDay(dueDay: number, anchorDay: number, interval: RentInterval): number {
  switch (interval.unit) {
    case 'DAYS':
      return dueDay + interval.count;
    case 'WEEKS':
      return dueDay + 7 * interval.count;
    default: {
      const due = fromDayNumber(dueDay);
      const months = interval.unit === 'YEARS' ? 12 * interval.count : interval.count;
      return toDayNumber(
        monthlyDueDate(Number(due.slice(0, 4)), Number(due.slice(5, 7)) - 1 + months, anchorDay)
      ) as number;
    }
  }
}

export interface RentPeriodsInput {
  rentAmount: string;
  rentFrequency: RentFrequency;
  rentDueDay?: number;
  rentDueWeekday?: RentWeekday;
  rentIntervalCount?: number;
  rentIntervalUnit?: RentIntervalUnit;
  statementStart: string;
  statementEnd: string;
}

/**
 * The rent due in each period between two dates (inclusive), one row per period. Weekly rent is due every 7 days
 * from the first due weekday on or after the start date (from the start date itself until one is given), and
 * fortnightly rent every 14 days from the start date;
 * monthly rent on the due day of each month, or that month's last day when it is shorter. Rent paid at some other
 * frequency is due every interval from the start date, and has no periods without one.
 */
export function generateRentPeriods(input: RentPeriodsInput, limit = MAX_RENT_PERIODS): RentTableRow[] {
  const start = toDayNumber(input.statementStart);
  const end = toDayNumber(input.statementEnd);
  const interval =
    input.rentFrequency === 'OTHER' ? validInterval(input.rentIntervalCount, input.rentIntervalUnit) : undefined;
  if (
    start === undefined ||
    end === undefined ||
    end < start ||
    !(TABLE_FREQUENCIES.includes(input.rentFrequency) || interval)
  ) {
    return [];
  }

  const dueDates: string[] = [];
  if (input.rentFrequency === 'MONTHLY') {
    const dueDay = input.rentDueDay ?? Number(input.statementStart.slice(8, 10));
    const startYear = Number(input.statementStart.slice(0, 4));
    let monthIndex = Number(input.statementStart.slice(5, 7)) - 1;
    let due = monthlyDueDate(startYear, monthIndex, dueDay);
    if ((toDayNumber(due) as number) < start) {
      monthIndex++;
      due = monthlyDueDate(startYear, monthIndex, dueDay);
    }
    while ((toDayNumber(due) as number) <= end && dueDates.length < limit) {
      dueDates.push(due);
      monthIndex++;
      due = monthlyDueDate(startYear, monthIndex, dueDay);
    }
  } else if (interval) {
    const anchorDay = Number(input.statementStart.slice(8, 10));
    for (let day = start; day <= end && dueDates.length < limit; day = nextIntervalDay(day, anchorDay, interval)) {
      dueDates.push(fromDayNumber(day));
    }
  } else {
    const weekly = input.rentFrequency === 'WEEKLY';
    const firstDay =
      weekly && input.rentDueWeekday
        ? start + ((RENT_WEEKDAYS.indexOf(input.rentDueWeekday) - weekdayOf(start) + 7) % 7)
        : start;
    for (let day = firstDay; day <= end && dueDates.length < limit; day += weekly ? 7 : 14) {
      dueDates.push(fromDayNumber(day));
    }
  }

  return dueDates.map(dateDue => ({ periodStart: dateDue, dateDue, amountDue: input.rentAmount }));
}

/** The rent periods between two dates, or undefined when there are more than a statement can lay out. */
export function rentPeriodsWithinLimit(input: RentPeriodsInput): RentTableRow[] | undefined {
  const periods = generateRentPeriods(input, MAX_RENT_PERIODS + 1);
  return periods.length > MAX_RENT_PERIODS ? undefined : periods;
}

/** Whether the statement period holds more rent periods than a statement can lay out. */
export function exceedsRentPeriodLimit(input: RentPeriodsInput): boolean {
  return rentPeriodsWithinLimit(input) === undefined;
}

/**
 * The period a payment belongs to: the latest one whose rent had fallen due by the date paid, or the first period
 * for a payment made before any rent was due.
 */
function periodStartForPayment(periods: RentTableRow[], datePaid: string | undefined): string {
  const ordered = [...periods].sort((a, b) => (a.periodStart ?? '').localeCompare(b.periodStart ?? ''));
  const due = [...ordered]
    .reverse()
    .find(period => datePaid && (period.dateDue ?? period.periodStart ?? '') <= datePaid);
  return (due ?? ordered[0]).periodStart as string;
}

/**
 * The dates a payment in a period must fall between, matching where mergeRentPeriods puts a payment: from when the
 * period's rent was due to the day before the next period's rent is due. The first period has no earliest date
 * and the last no latest.
 */
export function paymentWindowOf(
  rows: CcdCollectionItem<RentTableRow>[] | undefined,
  periodStart: string
): { earliest?: string; latest?: string } {
  const periods = (rows ?? [])
    .filter(row => row.value.amountDue && row.value.periodStart)
    .map(row => row.value)
    .sort((a, b) => (a.periodStart as string).localeCompare(b.periodStart as string));
  const index = periods.findIndex(period => period.periodStart === periodStart);
  if (index === -1) {
    return {};
  }
  const next = periods[index + 1];
  const nextDay = next ? toDayNumber(next.dateDue ?? (next.periodStart as string)) : undefined;
  return {
    ...(index > 0 && periods[index].dateDue ? { earliest: periods[index].dateDue } : {}),
    ...(nextDay !== undefined ? { latest: fromDayNumber(nextDay - 1) } : {}),
  };
}

/**
 * Lays the statement out again for a changed rent or statement period, carrying every payment already entered
 * over by its date: to the latest period due on or before it was paid, or the first period for one paid earlier.
 * No payment is dropped, even one outside the new statement period. With `keepChangedPeriods`, a period that is
 * still in the statement keeps the amount and date due the claimant changed it to.
 */
export function mergeRentPeriods(
  laidOut: RentTableRow[],
  existing: CcdCollectionItem<RentTableRow>[] | undefined,
  keepChangedPeriods = false
): CcdCollectionItem<RentTableRow>[] {
  const existingRows = existing ?? [];
  if (laidOut.length === 0) {
    return existingRows;
  }
  const primaryOf = (periodStart: string | undefined) =>
    existingRows.find(row => row.value.periodStart === periodStart && row.value.amountDue);
  const generated = laidOut.map(period => {
    const kept = keepChangedPeriods ? primaryOf(period.periodStart)?.value : undefined;
    return kept ? { ...period, dateDue: kept.dateDue, amountDue: kept.amountDue } : period;
  });
  const payments = existingRows
    .filter(row => row.value.amountPaid)
    .map(row => ({ datePaid: row.value.datePaid, amountPaid: row.value.amountPaid as string }))
    .sort((a, b) => (a.datePaid ?? '').localeCompare(b.datePaid ?? ''));
  const periodFor = (datePaid: string | undefined): string => periodStartForPayment(generated, datePaid);
  return generated.flatMap(period => {
    const primary = primaryOf(period.periodStart);
    const [first, ...others] = payments.filter(payment => periodFor(payment.datePaid) === period.periodStart);
    const paid = (payment: (typeof payments)[number]) => ({
      ...(payment.datePaid ? { datePaid: payment.datePaid } : {}),
      amountPaid: payment.amountPaid,
    });
    return [
      { ...(primary?.id ? { id: primary.id } : {}), value: { ...period, ...(first ? paid(first) : {}) } },
      ...others.map(payment => ({ value: { periodStart: period.periodStart, ...paid(payment) } })),
    ];
  });
}

/** A rent statement runs from the date the claimant gave to today. */
export interface StatementRange {
  statementStart: string;
  statementEnd: string;
}

export interface RentSchedule {
  rentFrequency?: RentFrequency;
  rentDueDay?: number;
  rentIntervalCount?: number;
  rentIntervalUnit?: RentIntervalUnit;
  /** The statement's rows, whose first period is where rent paid at fixed intervals counts its steps from. */
  rentHistoryTable?: CcdCollectionItem<RentTableRow>[];
}

/** When the rent after the rent due on a date falls due, or undefined for rent paid at some other frequency without an interval. */
function nextDueDayNumber(dateDue: string, schedule: RentSchedule): number | undefined {
  const day = toDayNumber(dateDue);
  if (day === undefined) {
    return undefined;
  }
  switch (schedule.rentFrequency) {
    case 'MONTHLY':
      return toDayNumber(
        monthlyDueDate(
          Number(dateDue.slice(0, 4)),
          Number(dateDue.slice(5, 7)),
          schedule.rentDueDay ?? Number(dateDue.slice(8, 10))
        )
      );
    case 'WEEKLY':
      return day + 7;
    case 'FORTNIGHTLY':
      return day + 14;
    case 'OTHER': {
      const interval = validInterval(schedule.rentIntervalCount, schedule.rentIntervalUnit);
      const anchor = statementStartOf(schedule.rentHistoryTable) ?? dateDue;
      return interval ? nextIntervalDay(day, Number(anchor.slice(8, 10)), interval) : undefined;
    }
    default:
      return undefined;
  }
}

/** The last day of the rent period that starts when rent is due: the day before the next rent is due. */
export function rentPeriodEnd(dateDue: string | undefined, schedule: RentSchedule): string | undefined {
  const next = dateDue ? nextDueDayNumber(dateDue, schedule) : undefined;
  return next === undefined ? undefined : fromDayNumber(next - 1);
}

/** The date a rent statement starts, read back from its rows when the date the claimant gave is not to hand. */
export function statementStartOf(rows: CcdCollectionItem<RentTableRow>[] | undefined): string | undefined {
  return (rows ?? [])
    .map(row => row.value.periodStart ?? '')
    .filter(start => toDayNumber(start) !== undefined)
    .sort()[0];
}

interface RentTableLine {
  rowIndex: number;
  periodStart?: string;
  isAdditionalPayment: boolean;
  dateDue?: string;
  amountDue?: number;
  datePaid?: string;
  amountPaid?: number;
  arrears: number;
}

/** The rent statement in period order, each payment under its period, with the arrears after each line. */
export function rentTableWithArrears(rows: CcdCollectionItem<RentTableRow>[] | undefined): RentTableLine[] {
  const indexed = (rows ?? []).map((row, rowIndex) => ({ row: row.value, rowIndex }));
  const periods = [...new Set(indexed.map(({ row }) => row.periodStart ?? ''))].sort();
  let arrears = 0;
  return periods.flatMap(periodStart => {
    const inPeriod = indexed.filter(({ row }) => (row.periodStart ?? '') === periodStart);
    const primaryIndex = inPeriod.findIndex(({ row }) => row.amountDue !== undefined && row.amountDue !== '');
    const ordered =
      primaryIndex > 0 ? [inPeriod[primaryIndex], ...inPeriod.filter((_, i) => i !== primaryIndex)] : inPeriod;
    return ordered.map(({ row, rowIndex }, position) => {
      const amountDue = row.amountDue ? toPence(row.amountDue) : undefined;
      const amountPaid = row.amountPaid ? toPence(row.amountPaid) : undefined;
      arrears += (amountDue ?? 0) - (amountPaid ?? 0);
      return {
        rowIndex,
        periodStart: row.periodStart,
        isAdditionalPayment: position > 0,
        dateDue: position === 0 ? row.dateDue : undefined,
        amountDue,
        datePaid: row.datePaid,
        amountPaid,
        arrears,
      };
    });
  });
}

/** Records a payment against a period: on the period's own row when it has none yet, otherwise as another row. */
export function addRentTablePayment(
  rows: CcdCollectionItem<RentTableRow>[] | undefined,
  periodStart: string,
  payment: { datePaid: string; amountPaid: string }
): CcdCollectionItem<RentTableRow>[] {
  const updated = [...(rows ?? [])];
  const primaryIndex = updated.findIndex(row => row.value.periodStart === periodStart && !row.value.amountPaid);
  if (primaryIndex !== -1 && updated[primaryIndex].value.amountDue) {
    updated[primaryIndex] = { ...updated[primaryIndex], value: { ...updated[primaryIndex].value, ...payment } };
    return updated;
  }
  return [...updated, { value: { periodStart, ...payment } }];
}

/**
 * Removes the payment on a rent statement row. A period keeps its own row, so its payment is cleared and the
 * period's next payment, if it has another, moves up onto it; an additional payment's row goes.
 */
export function removeRentTablePayment(
  rows: CcdCollectionItem<RentTableRow>[],
  rowIndex: number
): CcdCollectionItem<RentTableRow>[] {
  const target = rows[rowIndex];
  if (!target) {
    return rows;
  }
  if (!target.value.amountDue) {
    return rows.filter((_, i) => i !== rowIndex);
  }
  const { datePaid: _date, amountPaid: _amount, ...period } = target.value;
  const nextIndex = rows.findIndex(
    (row, i) =>
      i !== rowIndex && row.value.periodStart === period.periodStart && !row.value.amountDue && row.value.amountPaid
  );
  const next = nextIndex === -1 ? undefined : rows[nextIndex].value;
  const updated = rows.map((row, i) =>
    i === rowIndex
      ? {
          ...row,
          value: {
            ...period,
            ...(next?.datePaid ? { datePaid: next.datePaid } : {}),
            ...(next?.amountPaid ? { amountPaid: next.amountPaid } : {}),
          },
        }
      : row
  );
  return nextIndex === -1 ? updated : updated.filter((_, i) => i !== nextIndex);
}

/** Formats pence as pounds for display, e.g. 123456 as £1,234.56. */
export function formatPence(pence: number | string | undefined): string {
  if (pence === undefined || pence === '') {
    return '';
  }
  const value = typeof pence === 'string' ? toPence(pence) : pence;
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value / 100);
}

export interface RentStatementPayment {
  number: number;
  rowIndex: number;
  datePaid?: string;
  amountPaid?: number;
}

export interface RentStatementPeriod {
  number: number;
  periodStart: string;
  /** The row that holds the period's rent due. */
  dueRowIndex?: number;
  dateDue?: string;
  amountDue?: number;
  payments: RentStatementPayment[];
  arrears: number;
}

/** The rent statement a period at a time: what was due, each payment against it and what is still owed. */
export function rentStatementPeriods(rows: CcdCollectionItem<RentTableRow>[] | undefined): RentStatementPeriod[] {
  const periods: RentStatementPeriod[] = [];
  let arrearsBefore = 0;
  let runningTotal = 0;
  for (const line of rentTableWithArrears(rows)) {
    const periodStart = line.periodStart ?? '';
    let period = periods[periods.length - 1];
    if (!period || period.periodStart !== periodStart) {
      arrearsBefore = runningTotal;
      period = { number: periods.length + 1, periodStart, payments: [], arrears: 0 };
      periods.push(period);
    }
    if (!line.isAdditionalPayment) {
      period.dueRowIndex = line.rowIndex;
      period.dateDue = line.dateDue ?? line.periodStart;
      period.amountDue = line.amountDue;
    }
    if (line.amountPaid !== undefined) {
      period.payments.push({
        number: period.payments.length + 1,
        rowIndex: line.rowIndex,
        datePaid: line.datePaid,
        amountPaid: line.amountPaid,
      });
    }
    runningTotal = line.arrears;
    period.arrears = runningTotal - arrearsBefore;
  }
  for (const period of periods) {
    period.payments = byDatePaid(period.payments).map((payment, index) => ({ ...payment, number: index + 1 }));
  }
  return periods;
}

/** Payments in the order they were made, whichever was recorded first; one without a date goes last. */
function byDatePaid(payments: RentStatementPayment[]): RentStatementPayment[] {
  return [...payments].sort((a, b) => (a.datePaid ?? '￿').localeCompare(b.datePaid ?? '￿'));
}

/** The arrears the whole rent statement comes to, in pence. */
export function rentStatementTotal(rows: CcdCollectionItem<RentTableRow>[] | undefined): number {
  return rentStatementPeriods(rows).reduce((total, period) => total + period.arrears, 0);
}

/** Changes the rent due in a period, on the row that holds it. */
export function changeRentTableDue(
  rows: CcdCollectionItem<RentTableRow>[],
  periodStart: string,
  due: { amountDue: string; dateDue: string }
): CcdCollectionItem<RentTableRow>[] {
  return rows.map(row =>
    row.value.periodStart === periodStart && row.value.amountDue ? { ...row, value: { ...row.value, ...due } } : row
  );
}
