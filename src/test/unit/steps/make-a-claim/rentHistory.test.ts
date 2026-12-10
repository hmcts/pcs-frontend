import {
  addRentTablePayment,
  changeRentTableDue,
  exceedsRentPeriodLimit,
  formatPence,
  generateRentPeriods,
  mergeRentPeriods,
  removeRentTablePayment,
  rentPeriodEnd,
  rentPeriodsWithinLimit,
  rentStatementPeriods,
  rentStatementTotal,
  rentTableWithArrears,
  statementStartOf,
} from '../../../../main/steps/make-a-claim/rentHistory';

describe('generateRentPeriods', () => {
  const dueDates = (input: Parameters<typeof generateRentPeriods>[0]) =>
    generateRentPeriods(input).map(period => period.dateDue);

  it('lays out monthly rent on the due day of each month', () => {
    expect(
      dueDates({
        rentAmount: '100000',
        rentFrequency: 'MONTHLY',
        rentDueDay: 1,
        statementStart: '2026-06-01',
        statementEnd: '2026-08-31',
      })
    ).toEqual(['2026-06-01', '2026-07-01', '2026-08-01']);
  });

  it('starts monthly rent in the next month when the due day is before the start date', () => {
    expect(
      dueDates({
        rentAmount: '100000',
        rentFrequency: 'MONTHLY',
        rentDueDay: 5,
        statementStart: '2026-06-10',
        statementEnd: '2026-08-10',
      })
    ).toEqual(['2026-07-05', '2026-08-05']);
  });

  it('moves a due day a short month does not have to its last day', () => {
    expect(
      dueDates({
        rentAmount: '100000',
        rentFrequency: 'MONTHLY',
        rentDueDay: 31,
        statementStart: '2026-01-31',
        statementEnd: '2026-04-30',
      })
    ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('crosses into the next year', () => {
    expect(
      dueDates({
        rentAmount: '1',
        rentFrequency: 'MONTHLY',
        rentDueDay: 15,
        statementStart: '2025-11-15',
        statementEnd: '2026-01-15',
      })
    ).toEqual(['2025-11-15', '2025-12-15', '2026-01-15']);
  });

  it('uses the start day for monthly rent without a due day', () => {
    expect(
      dueDates({ rentAmount: '1', rentFrequency: 'MONTHLY', statementStart: '2026-03-20', statementEnd: '2026-04-30' })
    ).toEqual(['2026-03-20', '2026-04-20']);
  });

  it('lays out weekly and fortnightly rent from the start date', () => {
    const range = { rentAmount: '25000', statementStart: '2026-06-01', statementEnd: '2026-06-29' };
    expect(dueDates({ ...range, rentFrequency: 'WEEKLY' })).toEqual([
      '2026-06-01',
      '2026-06-08',
      '2026-06-15',
      '2026-06-22',
      '2026-06-29',
    ]);
    expect(dueDates({ ...range, rentFrequency: 'FORTNIGHTLY' })).toEqual(['2026-06-01', '2026-06-15', '2026-06-29']);
  });

  describe('rent paid at fixed intervals', () => {
    const fixed = { rentAmount: '300000', rentFrequency: 'OTHER' as const, statementStart: '2026-03-01' };

    it.each([
      ['every 10 days', 10, 'DAYS', '2026-03-31', ['2026-03-01', '2026-03-11', '2026-03-21', '2026-03-31']],
      ['every 2 weeks', 2, 'WEEKS', '2026-03-29', ['2026-03-01', '2026-03-15', '2026-03-29']],
      ['every 3 months', 3, 'MONTHS', '2026-08-31', ['2026-03-01', '2026-06-01']],
      ['every year', 1, 'YEARS', '2028-03-01', ['2026-03-01', '2027-03-01', '2028-03-01']],
    ] as const)('lays out rent due %s from the start date', (_case, rentIntervalCount, rentIntervalUnit, end, due) => {
      expect(dueDates({ ...fixed, rentIntervalCount, rentIntervalUnit, statementEnd: end })).toEqual(due);
    });

    it('keeps the start date’s day of the month, or the last day of a shorter month', () => {
      expect(
        dueDates({
          ...fixed,
          statementStart: '2026-01-31',
          rentIntervalCount: 1,
          rentIntervalUnit: 'MONTHS',
          statementEnd: '2026-04-30',
        })
      ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
      expect(
        dueDates({
          ...fixed,
          statementStart: '2024-02-29',
          rentIntervalCount: 1,
          rentIntervalUnit: 'YEARS',
          statementEnd: '2026-03-01',
        })
      ).toEqual(['2024-02-29', '2025-02-28', '2026-02-28']);
    });

    it('lays out nothing without a whole number of at least 1 and a known unit', () => {
      const end = { statementEnd: '2026-08-31' };
      expect(dueDates({ ...fixed, ...end })).toEqual([]);
      expect(dueDates({ ...fixed, ...end, rentIntervalCount: 0, rentIntervalUnit: 'DAYS' })).toEqual([]);
      expect(dueDates({ ...fixed, ...end, rentIntervalCount: 1.5, rentIntervalUnit: 'DAYS' })).toEqual([]);
      expect(dueDates({ ...fixed, ...end, rentIntervalCount: 1000, rentIntervalUnit: 'DAYS' })).toEqual([]);
      expect(dueDates({ ...fixed, ...end, rentIntervalCount: 1 })).toEqual([]);
    });

    it('stops at the limit of periods', () => {
      expect(
        generateRentPeriods({
          ...fixed,
          rentIntervalCount: 1,
          rentIntervalUnit: 'DAYS',
          statementStart: '2020-01-01',
          statementEnd: '2026-01-01',
        })
      ).toHaveLength(260);
    });
  });

  describe('weekly rent with a due weekday', () => {
    const weekly = { rentAmount: '15000', rentFrequency: 'WEEKLY' as const, statementEnd: '2026-06-30' };

    it('starts on the first due weekday on or after the start date', () => {
      expect(dueDates({ ...weekly, rentDueWeekday: 'MONDAY', statementStart: '2026-06-03' })).toEqual([
        '2026-06-08',
        '2026-06-15',
        '2026-06-22',
        '2026-06-29',
      ]);
    });

    it('starts on the start date when it falls on the due weekday', () => {
      expect(dueDates({ ...weekly, rentDueWeekday: 'MONDAY', statementStart: '2026-06-01' })[0]).toBe('2026-06-01');
    });

    it.each([
      ['TUESDAY', '2026-06-02'],
      ['SUNDAY', '2026-06-07'],
      ['SATURDAY', '2026-06-06'],
    ] as const)('finds the first %s', (rentDueWeekday, first) => {
      expect(dueDates({ ...weekly, rentDueWeekday, statementStart: '2026-06-01' })[0]).toBe(first);
    });

    it('gives no period when the first due weekday is after the end', () => {
      expect(
        dueDates({ ...weekly, rentDueWeekday: 'SUNDAY', statementStart: '2026-06-01', statementEnd: '2026-06-05' })
      ).toEqual([]);
    });
  });

  it('gives each period the rent due', () => {
    expect(
      generateRentPeriods({
        rentAmount: '25000',
        rentFrequency: 'WEEKLY',
        statementStart: '2026-06-01',
        statementEnd: '2026-06-01',
      })
    ).toEqual([{ periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '25000' }]);
  });

  it.each([
    [
      'another frequency',
      { rentFrequency: 'OTHER' as const, statementStart: '2026-06-01', statementEnd: '2026-07-01' },
    ],
    [
      'an end before the start',
      { rentFrequency: 'WEEKLY' as const, statementStart: '2026-07-01', statementEnd: '2026-06-01' },
    ],
    [
      'a date that does not exist',
      { rentFrequency: 'WEEKLY' as const, statementStart: '2026-02-30', statementEnd: '2026-06-01' },
    ],
  ])('lays out nothing for %s', (_case, input) => {
    expect(generateRentPeriods({ rentAmount: '100', ...input })).toEqual([]);
  });

  it('stops at a limit of periods', () => {
    expect(
      generateRentPeriods({
        rentAmount: '1',
        rentFrequency: 'WEEKLY',
        statementStart: '2000-01-01',
        statementEnd: '2026-01-01',
      })
    ).toHaveLength(260);
  });
});

describe('mergeRentPeriods', () => {
  const july = { periodStart: '2026-07-15', dateDue: '2026-07-15', amountDue: '120000' };
  const august = { periodStart: '2026-08-15', dateDue: '2026-08-15', amountDue: '120000' };
  const row = (periodStart: string, datePaid: string, amountPaid: string, amountDue?: string) => ({
    value: { periodStart, ...(amountDue ? { dateDue: periodStart, amountDue } : {}), datePaid, amountPaid },
  });

  it('carries each payment to the latest period due on or before it was paid', () => {
    const merged = mergeRentPeriods(
      [july, august],
      [row('2026-07-01', '2026-07-20', '200', '100000'), row('2026-08-01', '2026-08-20', '300', '100000')]
    );
    expect(merged).toEqual([
      { value: { ...july, datePaid: '2026-07-20', amountPaid: '200' } },
      { value: { ...august, datePaid: '2026-08-20', amountPaid: '300' } },
    ]);
  });

  it('keeps payments made before or after the statement, and several in one period', () => {
    const merged = mergeRentPeriods(
      [july, august],
      [
        row('2026-06-01', '2026-06-02', '100', '100000'),
        row('2026-07-01', '2026-07-16', '200', '100000'),
        row('2026-07-01', '2026-07-30', '250'),
        row('2026-09-01', '2026-09-05', '400', '100000'),
      ]
    );
    expect(merged.map(item => [item.value.periodStart, item.value.amountPaid])).toEqual([
      ['2026-07-15', '100'],
      ['2026-07-15', '200'],
      ['2026-07-15', '250'],
      ['2026-08-15', '400'],
    ]);
    expect(merged.reduce((total, item) => total + Number(item.value.amountPaid ?? 0), 0)).toBe(950);
  });

  it('puts a payment in the period before the next rent, however late that was moved', () => {
    const january = { periodStart: '2026-01-01', dateDue: '2026-01-01', amountDue: '100000' };
    const february = { periodStart: '2026-02-01', dateDue: '2026-02-10', amountDue: '100000' };
    const merged = mergeRentPeriods(
      [january, february],
      [row('2026-01-01', '2026-02-05', '200', '100000'), row('2026-02-01', '2026-02-10', '300', '100000')]
    );
    expect(merged.map(item => [item.value.periodStart, item.value.datePaid])).toEqual([
      ['2026-01-01', '2026-02-05'],
      ['2026-02-01', '2026-02-10'],
    ]);
  });

  it('keeps the rows of the period that keeps its due date', () => {
    const merged = mergeRentPeriods([july], [{ id: 'keep', value: { ...july, amountDue: '100000' } }]);
    expect(merged).toEqual([{ id: 'keep', value: july }]);
  });

  it('leaves the statement alone when there are no periods to lay it out in', () => {
    const existing = [row('2026-07-01', '2026-07-02', '1', '1')];
    expect(mergeRentPeriods([], existing)).toBe(existing);
  });
});

describe('statementStartOf', () => {
  it('is the first period', () => {
    const rows = ['2026-07-01', '2026-06-01'].map(periodStart => ({ value: { periodStart } }));
    expect(statementStartOf(rows)).toBe('2026-06-01');
  });

  it('has no start without periods', () => {
    expect(statementStartOf([])).toBeUndefined();
    expect(statementStartOf(undefined)).toBeUndefined();
  });
});

describe('rentStatementPeriods', () => {
  const rows = [
    { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
    {
      value: {
        periodStart: '2026-07-01',
        dateDue: '2026-07-01',
        amountDue: '100000',
        datePaid: '2026-07-06',
        amountPaid: '5000',
      },
    },
    { value: { periodStart: '2026-07-01', datePaid: '2026-07-15', amountPaid: '5000' } },
  ];

  it('numbers each period and its payments, with the arrears of that period alone', () => {
    const periods = rentStatementPeriods(rows);
    expect(periods.map(period => [period.number, period.periodStart, period.arrears])).toEqual([
      [1, '2026-06-01', 100000],
      [2, '2026-07-01', 90000],
    ]);
    expect(periods[1].dueRowIndex).toBe(1);
    expect(periods[1].payments).toEqual([
      { number: 1, rowIndex: 1, datePaid: '2026-07-06', amountPaid: 5000 },
      { number: 2, rowIndex: 2, datePaid: '2026-07-15', amountPaid: 5000 },
    ]);
  });

  it('numbers the payments in a period in the order of their dates, whichever was added first', () => {
    const added = addRentTablePayment(
      addRentTablePayment(
        addRentTablePayment(
          [{ value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } }],
          '2026-07-01',
          {
            datePaid: '2026-07-21',
            amountPaid: '5000',
          }
        ),
        '2026-07-01',
        { datePaid: '2026-07-06', amountPaid: '6000' }
      ),
      '2026-07-01',
      { datePaid: '2026-07-15', amountPaid: '7000' }
    );
    const [period] = rentStatementPeriods(added);
    expect(period.payments).toEqual([
      { number: 1, rowIndex: 1, datePaid: '2026-07-06', amountPaid: 6000 },
      { number: 2, rowIndex: 2, datePaid: '2026-07-15', amountPaid: 7000 },
      { number: 3, rowIndex: 0, datePaid: '2026-07-21', amountPaid: 5000 },
    ]);
    expect(period.arrears).toBe(82000);
  });

  it('totals the arrears over every period', () => {
    expect(rentStatementTotal(rows)).toBe(190000);
    expect(rentStatementTotal([])).toBe(0);
  });
});

describe('changeRentTableDue', () => {
  it('changes the rent due on the period’s own row only', () => {
    const rows = [
      {
        value: {
          periodStart: '2026-07-01',
          dateDue: '2026-07-01',
          amountDue: '100000',
          datePaid: '2026-07-06',
          amountPaid: '500',
        },
      },
      { value: { periodStart: '2026-07-01', datePaid: '2026-07-15', amountPaid: '500' } },
      { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
    ];
    expect(changeRentTableDue(rows, '2026-07-01', { amountDue: '150000', dateDue: '2026-07-03' })).toEqual([
      { value: { ...rows[0].value, amountDue: '150000', dateDue: '2026-07-03' } },
      rows[1],
      rows[2],
    ]);
  });
});

describe('rentTableWithArrears', () => {
  it('keeps a running total, listing extra payments under their period', () => {
    const lines = rentTableWithArrears([
      { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
      { value: { periodStart: '2026-06-01', datePaid: '2026-06-15', amountPaid: '20000' } },
      {
        value: {
          periodStart: '2026-06-01',
          dateDue: '2026-06-01',
          amountDue: '100000',
          datePaid: '2026-06-05',
          amountPaid: '5000',
        },
      },
    ]);
    expect(lines.map(line => [line.rowIndex, line.isAdditionalPayment, line.arrears])).toEqual([
      [2, false, 95000],
      [1, true, 75000],
      [0, false, 175000],
    ]);
  });

  it('is empty without rows', () => {
    expect(rentTableWithArrears(undefined)).toEqual([]);
  });
});

describe('addRentTablePayment', () => {
  const rows = [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } }];

  it('records the first payment on the period itself', () => {
    expect(addRentTablePayment(rows, '2026-06-01', { datePaid: '2026-06-05', amountPaid: '5000' })).toEqual([
      {
        value: {
          periodStart: '2026-06-01',
          dateDue: '2026-06-01',
          amountDue: '100000',
          datePaid: '2026-06-05',
          amountPaid: '5000',
        },
      },
    ]);
  });

  it('adds later payments as extra rows', () => {
    const once = addRentTablePayment(rows, '2026-06-01', { datePaid: '2026-06-05', amountPaid: '5000' });
    expect(addRentTablePayment(once, '2026-06-01', { datePaid: '2026-06-15', amountPaid: '20000' })[1]).toEqual({
      value: { periodStart: '2026-06-01', datePaid: '2026-06-15', amountPaid: '20000' },
    });
  });
});

describe('rentPeriodEnd', () => {
  it.each([
    ['2026-06-01', { rentFrequency: 'MONTHLY', rentDueDay: 1 }, '2026-06-30'],
    ['2026-01-31', { rentFrequency: 'MONTHLY', rentDueDay: 31 }, '2026-02-27'],
    ['2026-02-28', { rentFrequency: 'MONTHLY', rentDueDay: 31 }, '2026-03-30'],
    ['2026-12-15', { rentFrequency: 'MONTHLY', rentDueDay: 15 }, '2027-01-14'],
    ['2026-06-01', { rentFrequency: 'WEEKLY' }, '2026-06-07'],
    ['2026-06-01', { rentFrequency: 'FORTNIGHTLY' }, '2026-06-14'],
  ] as const)('ends the period from %s (%j) on %s', (dateDue, schedule, end) => {
    expect(rentPeriodEnd(dateDue, schedule)).toBe(end);
  });

  describe('for rent paid at fixed intervals', () => {
    const rows = (periodStart: string) => [{ value: { periodStart, amountDue: '1' } }];

    it.each([
      ['2026-03-01', 10, 'DAYS', '2026-03-10'],
      ['2026-03-01', 2, 'WEEKS', '2026-03-14'],
      ['2026-03-01', 3, 'MONTHS', '2026-05-31'],
      ['2026-12-01', 1, 'YEARS', '2027-11-30'],
    ] as const)('ends the period from %s every %s %s on %s', (dateDue, rentIntervalCount, rentIntervalUnit, end) => {
      expect(
        rentPeriodEnd(dateDue, {
          rentFrequency: 'OTHER',
          rentIntervalCount,
          rentIntervalUnit,
          rentHistoryTable: rows(dateDue),
        })
      ).toBe(end);
    });

    it('counts months from the statement start’s day of the month', () => {
      const schedule = {
        rentFrequency: 'OTHER' as const,
        rentIntervalCount: 1,
        rentIntervalUnit: 'MONTHS' as const,
        rentHistoryTable: [{ value: { periodStart: '2026-01-31' } }, { value: { periodStart: '2026-02-28' } }],
      };
      expect(rentPeriodEnd('2026-02-28', schedule)).toBe('2026-03-30');
    });
  });

  it('has no end for rent paid at some other frequency or a date it cannot read', () => {
    expect(rentPeriodEnd('2026-06-01', { rentFrequency: 'OTHER' })).toBeUndefined();
    expect(rentPeriodEnd(undefined, { rentFrequency: 'MONTHLY' })).toBeUndefined();
  });
});

describe('formatPence', () => {
  it('shows pence as pounds', () => {
    expect(formatPence(123456)).toBe('£1,234.56');
    expect(formatPence('5')).toBe('£0.05');
    expect(formatPence(undefined)).toBe('');
  });
});

describe('exceedsRentPeriodLimit', () => {
  const weekly = (statementEnd: string) =>
    exceedsRentPeriodLimit({
      rentAmount: '10000',
      rentFrequency: 'WEEKLY',
      statementStart: '2020-01-01',
      statementEnd,
    });

  it('allows 260 periods and refuses a 261st', () => {
    expect(weekly('2024-12-24')).toBe(false);
    expect(weekly('2024-12-25')).toBe(true);
  });

  it('gives the periods laid out once they are within the limit', () => {
    const input = { rentAmount: '10000', rentFrequency: 'WEEKLY' as const, statementStart: '2020-01-01' };
    expect(rentPeriodsWithinLimit({ ...input, statementEnd: '2024-12-24' })).toHaveLength(260);
    expect(rentPeriodsWithinLimit({ ...input, statementEnd: '2024-12-25' })).toBeUndefined();
  });
});

describe('removeRentTablePayment', () => {
  const rows = [
    {
      id: 'p',
      value: {
        periodStart: '2026-06-01',
        dateDue: '2026-06-01',
        amountDue: '100',
        datePaid: '2026-06-02',
        amountPaid: '10',
      },
    },
    { value: { periodStart: '2026-06-01', datePaid: '2026-06-09', amountPaid: '20' } },
    { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100' } },
  ];

  it('moves the period’s next payment up onto its own row', () => {
    expect(removeRentTablePayment(rows, 0)).toEqual([
      {
        id: 'p',
        value: {
          periodStart: '2026-06-01',
          dateDue: '2026-06-01',
          amountDue: '100',
          datePaid: '2026-06-09',
          amountPaid: '20',
        },
      },
      rows[2],
    ]);
  });

  it('drops an additional payment’s row', () => {
    expect(removeRentTablePayment(rows, 1)).toEqual([rows[0], rows[2]]);
  });

  it('clears a period’s only payment and keeps the period', () => {
    const [period] = removeRentTablePayment([rows[0]], 0);
    expect(period.value).toEqual({ periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100' });
  });
});
