import {
  type FeesChoice,
  isOtherFeeBranch,
  pageLabels,
  planPages,
  rowOfField,
  startPage,
  toCheckByPage,
} from '@utils/paperClaimReview/pages';
import { ROWS, rowForControlId } from '@utils/paperClaimReview/rows';
import type { ScanField, ScanPage } from '@utils/paperClaimReview/types';

const page = (number: number, form: string | null): ScanPage => ({ number, form, width: 1, height: 1, unit: 'inch' });

const field = (
  key: string,
  answers: string[],
  regionPages?: number | number[],
  outcome: ScanField['outcome'] = 'EXTRACTED'
): ScanField => ({
  key,
  label: key,
  outcome,
  answers,
  regions: [regionPages ?? []].flat().map(regionPage => ({ page: regionPage, polygon: [0, 0, 1, 0, 1, 1, 0, 1] })),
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

  it('puts a row on every page its answers were read from, in order', () => {
    const plan = planPages(
      [
        field('DEFENDANT_A', ['defendants'], [4, 1]),
        field('DEFENDANT_B', ['defendants'], 3),
        field('ADDRESS', ['propertyAddress'], [1, 4]),
        field('NAMES', ['claimant'], [2, 4]),
      ],
      pages,
      'MONTHLY'
    );

    expect(plan.rowPages.defendants).toEqual([1, 3, 4]);
    expect(plan.rowPages.propertyAddress).toEqual([1, 4]);
    expect(plan.rowPages.claimant).toEqual([2, 4]);
    expect(plan.paged).toBe(true);
    expect(plan.firstPage).toBe(1);
  });

  it('puts an answer with no region on all the pages of the nearest related answer that has one', () => {
    const plan = planPages(
      [
        field('ADDRESS', ['propertyAddress'], [1, 4]),
        field('COUNTRY', ['legislativeCountry'], undefined, 'MISSING'),
        field('NAMES', ['claimant'], [2, 4]),
        field('CLAIMANT_TYPE', ['claimantType'], undefined, 'MISSING'),
        field('START', ['tenancy.startDate'], 3),
        field('TENANCY_TYPE', ['tenancy.type'], undefined, 'MISSING'),
        field('RENT', ['rent.amount'], [3, 4]),
        field('ARREARS', ['arrearsTotal'], undefined, 'MISSING'),
        field('GROUNDS', ['grounds'], undefined, 'MISSING'),
      ],
      pages,
      'MONTHLY'
    );

    expect(plan.rowPages).toMatchObject({
      legislativeCountry: [1, 4],
      claimantType: [2, 4],
      tenancyType: [3],
      arrearsTotal: [3, 4],
      grounds: [3],
    });
  });

  it('puts an answer with no field at all with the nearest row that has something', () => {
    const plan = planPages([field('START', ['tenancy.startDate'], 3)], pages, 'MONTHLY');

    expect(plan.rowPages.tenancyType).toEqual([3]);
    expect(plan.rowPages.defendants).toEqual([3]);
  });

  it('is not paged when nothing was located, and starts on the first page', () => {
    const plan = planPages([field('ARREARS', ['arrearsTotal'], undefined, 'MISSING')], pages, 'MONTHLY');

    expect(plan.paged).toBe(false);
    expect(plan.firstPage).toBe(1);
    expect(Object.values(plan.rowPages).every(rowPages => rowPages.join() === '1')).toBe(true);
  });

  it('puts the court fee and statement of truth on the pages they are printed on, even when nothing was ticked', () => {
    const plan = planPages(
      [
        field('GROUNDS', ['grounds'], [5, 5], 'MISSING'),
        field(
          'FEE_NOT_INCLUDED',
          ['fees.notIncludedReason', 'fees.helpWithFeesReference', 'fees.otherReason'],
          6,
          'MISSING'
        ),
        field('FEE_PAYMENT_METHOD', ['fees.paymentMethod'], 6, 'MISSING'),
        field('FEE_ACCOUNT', ['fees.accountNumber', 'fees.reference'], 6, 'MISSING'),
        field('STATEMENT_OF_TRUTH', ['statementOfTruth'], [7, 7, 7], 'MISSING'),
      ],
      [page(5, 'N5'), page(6, 'N5'), page(7, 'N5')],
      'MONTHLY'
    );

    expect(plan.rowPages).toMatchObject({ grounds: [5], fees: [6], statementOfTruth: [7] });
    expect(plan.paged).toBe(true);
  });

  it('puts the court fee and statement of truth with their neighbours when they have no regions', () => {
    const plan = planPages(
      [field('GROUNDS', ['grounds'], 5), field('FEE', ['fees.paymentMethod'], undefined, 'MISSING')],
      [page(5, 'N5')],
      'MONTHLY'
    );

    expect(plan.rowPages.fees).toEqual([5]);
    expect(plan.rowPages.statementOfTruth).toEqual([5]);
  });

  it('puts the details for documents and the answers only the paper forms ask on the pages they are printed on', () => {
    const plan = planPages(
      [
        field('CLAIMANT_ADDRESS', ['claimant.address', 'additionalClaimants'], [2, 3]),
        field('CLAIMANT_NAME', ['claimant', 'additionalClaimants'], 2),
        field('DEFENDANT_ADDRESS', ['defendants'], 3),
        field('DOCUMENTS_CONTACT', ['contact', 'paperOnly.reference', 'paperOnly.dxNumber'], 8),
        field('RESIDENTIAL_PROPERTY', ['paperOnly.includesResidentialProperty'], 1),
        field('LEGAL_COSTS', ['paperOnly.legalRepresentativeCosts'], 1),
        field('TOTAL_AMOUNT', ['paperOnly.totalAmount'], 1),
        field('HUMAN_RIGHTS_ACT', ['paperOnly.humanRightsAct'], 5),
        field('PERSONS_IN_POSSESSION', ['paperOnly.personsInPossession'], 10, 'MISSING'),
      ],
      [page(1, 'N5')],
      'MONTHLY'
    );

    expect(plan.rowPages).toMatchObject({
      claimant: [2, 3],
      defendants: [3],
      contact: [8],
      residentialProperty: [1],
      legalCosts: [1],
      totalAmount: [1],
      humanRightsAct: [5],
      personsInPossession: [10],
    });
  });

  it('plans any row it is given, so a new part of the form slots in with the pages its answers were read from', () => {
    const rows = [
      ...ROWS,
      { id: 'fees', paths: ['fees'], nearest: ['rentAmount'] },
      { id: 'statementOfTruth', paths: ['statementOfTruth'], nearest: ['fees'] },
    ];

    const plan = planPages(
      [
        field('RENT', ['rent.amount'], 3),
        field('FEES', ['fees'], 6),
        field('TRUTH', ['statementOfTruth'], undefined, 'MISSING'),
        field('UNKNOWN', ['somethingNew'], 7),
      ],
      pages,
      'MONTHLY',
      rows
    );

    expect(plan.rowPages.fees).toEqual([6]);
    expect(plan.rowPages.statementOfTruth).toEqual([6]);
    expect(plan.rowPages.other).toEqual([7]);
    expect(plan.rowPages.rentAmount).toEqual([3]);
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

    expect(toCheckByPage(fields, plan, [], 'MONTHLY')).toEqual({ 1: 3, 2: 1 });
    expect(toCheckByPage(fields, plan, ['A', 'E'], 'MONTHLY')).toEqual({ 1: 2 });
  });

  it('counts an answer on each page it was read from, and one not read on the first page of its row', () => {
    const fields = [
      field('DEFENDANTS', ['defendants'], [1, 3], 'LOW_CONFIDENCE'),
      field('NAMES', ['claimant'], 3, 'LOW_CONFIDENCE'),
      field('TYPE', ['claimantType'], undefined, 'MISSING'),
    ];
    const plan = planPages(fields, [page(1, 'N5'), page(3, 'N5')], 'MONTHLY');

    expect(toCheckByPage(fields, plan, [], 'MONTHLY')).toEqual({ 1: 1, 3: 3 });
  });
});

describe('the court fee fields that need checking', () => {
  const fees = [
    field('FEE_NOT_INCLUDED', ['fees.notIncludedReason'], 6, 'MISSING'),
    field('FEE_PAYMENT_METHOD', ['fees.paymentMethod'], 6, 'EXTRACTED'),
    field('FEE_ACCOUNT', ['fees.accountNumber', 'fees.reference'], 6, 'MISSING'),
  ];
  const plan = planPages(fees, [page(6, 'N5')], 'MONTHLY');
  const counts = (choice: FeesChoice, checked: string[] = []): Record<number, number> =>
    toCheckByPage(fees, plan, checked, 'MONTHLY', choice);

  it('counts every missing field while the question has no answer', () => {
    expect(counts({})).toEqual({ 6: 2 });
  });

  it('counts none of the other branch, or the fee account when it is not paid by PBA, once paid another way', () => {
    expect(counts({ branch: 'PAID', paymentMethod: 'CARD' })).toEqual({});
  });

  it('counts the fee account, which is missing, when paying by PBA', () => {
    expect(counts({ branch: 'PAID', paymentMethod: 'PBA' })).toEqual({ 6: 1 });
  });

  it('counts none of the payment fields once a reason payment is not included has been given', () => {
    expect(counts({ branch: 'NOT_INCLUDED' })).toEqual({ 6: 1 });
    expect(
      toCheckByPage(
        [field('FEE_NOT_INCLUDED', ['fees.notIncludedReason'], 6, 'LOW_CONFIDENCE'), ...fees.slice(1)],
        plan,
        [],
        'MONTHLY',
        { branch: 'NOT_INCLUDED' }
      )
    ).toEqual({ 6: 1 });
  });

  it('still counts a field that was read with low confidence, in either branch', () => {
    const unsure = [field('FEE_PAYMENT_METHOD', ['fees.paymentMethod'], 6, 'LOW_CONFIDENCE'), fees[0], fees[2]];
    expect(toCheckByPage(unsure, plan, [], 'MONTHLY', { branch: 'PAID', paymentMethod: 'CARD' })).toEqual({ 6: 1 });
    expect(
      toCheckByPage(unsure, plan, ['FEE_PAYMENT_METHOD'], 'MONTHLY', { branch: 'PAID', paymentMethod: 'CARD' })
    ).toEqual({});
  });
});

describe('isOtherFeeBranch', () => {
  it('only applies to missing fields', () => {
    expect(isOtherFeeBranch({ key: 'FEE_NOT_INCLUDED', outcome: 'LOW_CONFIDENCE' }, { branch: 'PAID' })).toBe(false);
    expect(isOtherFeeBranch({ key: 'GROUNDS', outcome: 'MISSING' }, { branch: 'PAID' })).toBe(false);
  });
});

describe('startPage', () => {
  it('opens on the first page of the row of the first error, else the first page with an answer', () => {
    const plan = planPages(
      [field('RENT', ['rent.amount'], [4, 5]), field('ADDRESS', ['propertyAddress'], 2)],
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
