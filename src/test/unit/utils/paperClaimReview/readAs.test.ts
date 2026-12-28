import { readView } from '@utils/paperClaimReview/readAs';
import type { ScanField } from '@utils/paperClaimReview/types';

const field = (key: string, text: string): ScanField =>
  ({ key, label: key, text, confidence: 1, outcome: 'EXTRACTED', regions: [], answers: [] }) as ScanField;

describe('readView', () => {
  it('shows the schedule as a table of its rows, with the empty cells kept', () => {
    const view = readView(
      field('ARREARS_SCHEDULE', '2026-01-01\tRent due\t875.00\t\t875.00\n2026-01-03\tPayment received\t\t875.00\t0.00')
    );

    expect(view.lines).toEqual([]);
    expect(view.table).toEqual({
      summary: 'Show the 2 rows read',
      head: ['Date', 'Description', 'Due', 'Paid', 'Balance'],
      rows: [
        ['1 January 2026', 'Rent due', '£875.00', '', '£875.00'],
        ['3 January 2026', 'Payment received', '', '£875.00', '£0.00'],
      ],
    });
  });

  it('shows dates in words, amounts with commas and a line for each part of the form', () => {
    expect(readView(field('NOTICE', 'Notice: Notice seeking possession\nServed: 2026-09-03')).lines).toEqual([
      'Notice: Notice seeking possession',
      'Served: 3 September 2026',
    ]);
    expect(readView(field('TENANCY_START_DATE', '01042022')).lines).toEqual(['1 April 2022']);
    expect(readView(field('TOTAL_AMOUNT', '10500.00')).lines).toEqual(['£10,500.00']);
    expect(readView(field('DAILY_RENT', '£ 28.77\tper day.')).lines).toEqual(['£28.77, per day.']);
    expect(readView(field('CLAIMANT_ADDRESS', '1#41 Placeholder Gardens\tDidsbury\n2#9 Sample Close')).lines).toEqual([
      '1. 41 Placeholder Gardens, Didsbury',
      '2. 9 Sample Close',
    ]);
  });

  it('joins the parts of a name with a space and puts each person on a line', () => {
    expect(readView(field('CLAIMANT_NAME', 'Harriet\tQuillfeather\nOswin\tQuillfeather')).lines).toEqual([
      'Harriet Quillfeather',
      'Oswin Quillfeather',
    ]);
    expect(readView(field('DEFENDANT_NAMES', 'Jasper\tMockridge\tLena\tTestbury')).lines).toEqual([
      'Jasper Mockridge',
      'Lena Testbury',
    ]);
    expect(readView(field('CLAIMANT_NAME', 'Priya Raman and Dev Raman')).lines).toEqual(['Priya Raman and Dev Raman']);
  });

  it('shows nothing for a field with no text', () => {
    expect(readView(field('NOTICE', ''))).toEqual({ lines: [], table: null });
  });
});
