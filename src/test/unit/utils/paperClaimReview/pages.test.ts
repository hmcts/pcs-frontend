import { pageLabels, planPages, rowOfField, startPage, toCheckByPage } from '@utils/paperClaimReview/pages';
import { rowForControlId } from '@utils/paperClaimReview/rows';
import type { ScanField, ScanPage } from '@utils/paperClaimReview/types';

const page = (number: number, form: string | null): ScanPage => ({ number, form, width: 1, height: 1, unit: 'inch' });

const field = (
  key: string,
  answers: string[],
  regionPage?: number,
  outcome: ScanField['outcome'] = 'EXTRACTED'
): ScanField => ({
  key,
  label: key,
  outcome,
  answers,
  regions: regionPage === undefined ? [] : [{ page: regionPage, polygon: [0, 0, 1, 0, 1, 1, 0, 1] }],
});

describe('pageLabels', () => {
  it('labels each page with its form and its place in that form', () => {
    const labels = pageLabels([
      page(1, 'N5'),
      page(2, 'N5'),
      page(3, 'N119'),
      page(4, 'N119'),
      page(5, null),
      page(6, 'OTHER'),
    ]);

    expect(labels.map(l => l.label)).toEqual([
      'N5 page 1',
      'N5 page 2',
      'N119 page 1',
      'N119 page 2',
      'Page 5',
      'Page 6',
    ]);
    expect(labels[2].number).toBe(3);
  });
});

describe('rowOfField', () => {
  it('puts a field in the row taking most of its answers, and the daily rate with the daily charge for other frequencies', () => {
    const dailyRent = field('DAILY_RENT', ['rent.dailyCharge', 'dailyRate.onForm', 'dailyRate.amended'], 10);

    expect(rowOfField(dailyRent, 'MONTHLY')).toBe('dailyRate');
    expect(rowOfField(dailyRent, 'OTHER')).toBe('rentAmount');
    expect(rowOfField(field('X', ['somethingElse']), 'MONTHLY')).toBe('other');
  });
});

describe('planPages', () => {
  const pages = [page(1, 'N5'), page(2, 'N5'), page(3, 'N5'), page(4, 'N119')];

  it("puts a row on the page of its first field with a region, at that field's first region", () => {
    const spanning = field('NAMES', ['claimant']);
    spanning.regions = [
      { page: 3, polygon: [] },
      { page: 2, polygon: [] },
    ];

    const plan = planPages([spanning, field('ADDRESS', ['propertyAddress'], 4)], pages, 'MONTHLY');

    expect(plan.rowPages.claimant).toBe(3);
    expect(plan.rowPages.propertyAddress).toBe(4);
    expect(plan.paged).toBe(true);
    expect(plan.firstPage).toBe(3);
  });

  it('puts an answer with no region with the nearest related answer that has one', () => {
    const plan = planPages(
      [
        field('ADDRESS', ['propertyAddress'], 1),
        field('COUNTRY', ['legislativeCountry'], undefined, 'MISSING'),
        field('NAMES', ['claimant'], 2),
        field('CLAIMANT_TYPE', ['claimantType'], undefined, 'MISSING'),
        field('START', ['tenancy.startDate'], 3),
        field('TENANCY_TYPE', ['tenancy.type'], undefined, 'MISSING'),
        field('RENT', ['rent.amount'], 4),
        field('ARREARS', ['arrearsTotal'], undefined, 'MISSING'),
        field('GROUNDS', ['grounds'], undefined, 'MISSING'),
      ],
      pages,
      'MONTHLY'
    );

    expect(plan.rowPages).toMatchObject({
      legislativeCountry: 1,
      claimantType: 2,
      tenancyType: 3,
      arrearsTotal: 4,
      grounds: 3,
    });
  });

  it('puts an answer with no field at all with the nearest row that has something', () => {
    const plan = planPages([field('START', ['tenancy.startDate'], 3)], pages, 'MONTHLY');

    expect(plan.rowPages.tenancyType).toBe(3);
    expect(plan.rowPages.defendants).toBe(3);
  });

  it('is not paged when nothing was located, and starts on the first page', () => {
    const plan = planPages([field('ARREARS', ['arrearsTotal'], undefined, 'MISSING')], pages, 'MONTHLY');

    expect(plan.paged).toBe(false);
    expect(plan.firstPage).toBe(1);
    expect(new Set(Object.values(plan.rowPages))).toEqual(new Set([1]));
  });
});

describe('toCheckByPage', () => {
  it('counts the answers that are low confidence, unreadable or missing and not yet confirmed, by page', () => {
    const fields = [
      field('A', ['propertyAddress'], 1, 'LOW_CONFIDENCE'),
      field('B', ['claimant'], 1, 'UNREADABLE'),
      field('C', ['claimantType'], undefined, 'MISSING'),
      field('D', ['tenancy.startDate'], 2, 'EXTRACTED'),
      field('E', ['rent.amount'], 2, 'LOW_CONFIDENCE'),
    ];
    const plan = planPages(fields, [page(1, 'N5'), page(2, 'N5')], 'MONTHLY');

    expect(toCheckByPage(fields, plan.rowPages, [], 'MONTHLY')).toEqual({ 1: 3, 2: 1 });
    expect(toCheckByPage(fields, plan.rowPages, ['A', 'E'], 'MONTHLY')).toEqual({ 1: 2 });
  });
});

describe('startPage', () => {
  it('opens on the page of the first error, else the first page with an answer', () => {
    const plan = planPages(
      [field('RENT', ['rent.amount'], 4), field('ADDRESS', ['propertyAddress'], 2)],
      [],
      'MONTHLY'
    );

    expect(startPage(plan, [])).toBe(2);
    expect(startPage(plan, ['rent-amount', 'propertyAddress-postCode'])).toBe(4);
    expect(startPage(plan, ['unknown-control'])).toBe(2);
  });
});

describe('rowForControlId', () => {
  it.each([
    ['propertyAddress-postCode', 'propertyAddress'],
    ['claimant-firstName', 'claimant'],
    ['additionalClaimants-0-type', 'claimant'],
    ['claimantType', 'claimantType'],
    ['defendants-1-firstName', 'defendants'],
    ['add-defendant', 'defendants'],
    ['tenancy-startDate-day', 'tenancyStartDate'],
    ['tenancy-walesType', 'tenancyType'],
    ['grounds', 'grounds'],
    ['grounds-otherDescription', 'grounds'],
    ['rent-dailyCharge', 'rentAmount'],
    ['dailyRate-perDayCorrect', 'dailyRate'],
    ['arrearsTotal', 'arrearsTotal'],
  ])('puts %s with the %s answers', (id, row) => {
    expect(rowForControlId(id)).toBe(row);
  });
});
