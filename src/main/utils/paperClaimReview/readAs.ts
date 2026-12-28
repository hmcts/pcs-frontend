import { DateTime } from 'luxon';

import { formatPounds } from './money';
import type { ScanField } from './types';

export interface ReadTable {
  /** The text of the details that opens it, as "Show the 19 rows read". */
  summary: string;
  head: string[];
  rows: string[][];
}

export interface ReadView {
  lines: string[];
  table: ReadTable | null;
}

const MONEY_FIELDS = ['TOTAL_AMOUNT', 'LEGAL_COSTS', 'RENT_AMOUNT', 'DAILY_RENT', 'TOTAL_ARREARS'];
const NAME_FIELDS = ['CLAIMANT_NAME', 'DEFENDANT_NAMES'];
const SCHEDULE_HEAD = ['Date', 'Description', 'Due', 'Paid', 'Balance'];

const date = (iso: string): string => {
  const parsed = DateTime.fromISO(iso).setLocale('en-GB');
  return parsed.isValid ? parsed.toFormat('d MMMM yyyy') : iso;
};

const isoDatesAsWritten = (text: string): string => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, date);

const amount = (cell: string): string => (cell ? formatPounds(cell) : '');

/** A line the way the caseworker would write it: dates in words, amounts with commas, the parts of a line joined. */
function formatLine(field: ScanField, line: string): string {
  let text = line;
  if (field.key === 'TENANCY_START_DATE' && /^\d{8}$/.test(text)) {
    text = `${text.slice(4)}-${text.slice(2, 4)}-${text.slice(0, 2)}`;
  }
  text = text.replace(/^(\d+)#/, '$1. ');
  text = text
    .split('\t')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part =>
      MONEY_FIELDS.includes(field.key)
        ? part.replace(/^£?\s*([\d,]+(?:\.\d{1,2})?)$/, (_m, n) => formatPounds(n))
        : part
    )
    .join(', ');
  text = text.replace(/£\s*(\d+\.\d{2})\b/g, (_m, n) => formatPounds(n));
  return isoDatesAsWritten(text);
}

/** The people on a line of names: the parts of a name are tab separated and are joined with a space. */
function personsOf(line: string): string[] {
  const parts = line
    .split('\t')
    .map(part => part.trim())
    .filter(Boolean);
  if (parts.length > 2 && parts.length % 2 === 0) {
    return parts.reduce<string[]>((people, part, index) => {
      if (index % 2 === 0) {
        people.push(part);
      } else {
        people[people.length - 1] += ` ${part}`;
      }
      return people;
    }, []);
  }
  return [parts.join(' ')];
}

/** What was read for a field, as lines of text, or as a table for a field whose text is one. */
export function readView(field: ScanField): ReadView {
  if (!field.text) {
    return { lines: [], table: null };
  }
  const lines = field.text.split(/\r?\n/).filter(line => line.trim());
  if (field.key === 'ARREARS_SCHEDULE') {
    const rows = lines.map(line => {
      const cells = line.split('\t');
      return SCHEDULE_HEAD.map((_head, index) => {
        const cell = (cells[index] ?? '').trim();
        return index === 0 ? isoDatesAsWritten(cell) : index >= 2 ? amount(cell) : cell;
      });
    });
    return {
      lines: [],
      table: { summary: `Show the ${rows.length} row${rows.length === 1 ? '' : 's'} read`, head: SCHEDULE_HEAD, rows },
    };
  }
  if (NAME_FIELDS.includes(field.key)) {
    return { lines: lines.flatMap(personsOf), table: null };
  }
  return { lines: lines.map(line => formatLine(field, line)), table: null };
}
