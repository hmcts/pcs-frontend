import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import {
  claimMappings,
  paymentDateLimitsOf,
  rentChangeExceedsLimit,
  rentStatementRange,
} from '../../../../main/steps/make-a-claim/claimMapping';
import { UNREADABLE } from '../../../../main/steps/make-a-claim/formValues';

const CASE = '1777027600017761';

/** The rent statement runs to today, so its tests need a fixed one. */
beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-08-31T12:00:00Z'),
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'queueMicrotask',
      'performance',
      'hrtime',
    ],
  });
});

afterEach(() => {
  jest.useRealTimers();
});
const PROPERTY = { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' };

function request(
  query: Record<string, string> = {},
  citizenPossessionClaim: CitizenPossessionClaim = {},
  caseId = CASE
): Request {
  return {
    query,
    params: { caseReference: caseId },
    session: { user: { email: 'landlord@example.test' } },
    res: {
      locals: {
        validatedCase: { id: caseId, data: { propertyAddress: PROPERTY, citizenPossessionClaim } },
      },
    },
  } as unknown as Request;
}

/** Saves a page's answers onto a claim, then reads them back for the page, as a returning claimant would see them. */
function roundTrip(step: string, body: Record<string, unknown>, claim: CitizenPossessionClaim = {}, req = request()) {
  const mapping = claimMappings[step];
  const saved = structuredClone(claim);
  mapping.fromForm!(saved, body, req);
  return {
    saved,
    form: mapping.toForm ? mapping.toForm(saved, req) : undefined,
    answered: mapping.isAnswered?.(saved, req),
  };
}

describe('the rent arrears mappings', () => {
  it('saves money as pence and reads it back as pounds', () => {
    const { saved, form } = roundTrip('rent-amount', { rentAmount: '1,250.5' });
    expect(saved.rentDetails_CurrentRent).toBe('125050');
    expect(form).toEqual({ rentAmount: '1250.50' });
  });

  it('dates the current arrears today', () => {
    const { saved } = roundTrip('current-arrears', { currentArrears: '3000' });
    expect(saved).toEqual({
      rentArrears_Total: '300000',
      rentArrears_TotalDate: new Date().toISOString().slice(0, 10),
    });
  });

  it('dates the current arrears only when a new amount is stored', () => {
    const saved: CitizenPossessionClaim = {
      rentArrears_Total: '100000',
      rentArrears_TotalDate: '2026-08-01',
    };
    expect(roundTrip('current-arrears', { currentArrears: 'abc' }, saved).saved.rentArrears_TotalDate).toBe(
      '2026-08-01'
    );
    expect(roundTrip('current-arrears', { currentArrears: '' }, saved).saved.rentArrears_TotalDate).toBe('2026-08-01');
  });

  it('takes upload, or create for rent paid weekly, fortnightly or monthly', () => {
    expect(roundTrip('arrears-proof', { proofType: 'UPLOAD_STATEMENT' }).saved.rentArrears_ProofType).toBe(
      'UPLOAD_STATEMENT'
    );
    expect(roundTrip('arrears-proof', { proofType: 'LEDGER' }).saved.rentArrears_ProofType).toBeUndefined();
    const monthly: CitizenPossessionClaim = { rentDetails_Frequency: 'MONTHLY' };
    const table = request({}, monthly);
    expect(roundTrip('arrears-proof', { proofType: 'TABLE' }, monthly, table).saved.rentArrears_ProofType).toBe(
      'TABLE'
    );
    const other = request({}, { rentDetails_Frequency: 'OTHER' });
    expect(roundTrip('arrears-proof', { proofType: 'TABLE' }, {}, other).saved.rentArrears_ProofType).toBeUndefined();
  });

  it('counts creating a rent statement as not answered once the rent is paid at some other frequency', () => {
    const other: CitizenPossessionClaim = { rentDetails_Frequency: 'OTHER', rentArrears_ProofType: 'TABLE' };
    expect(claimMappings['arrears-proof'].isAnswered!(other, request({}, other))).toBe(false);
  });

  it('generates the rent statement from the start date to today, then regenerates it when the rent changes', () => {
    const claim: CitizenPossessionClaim = {
      rentDetails_CurrentRent: '100000',
      rentDetails_Frequency: 'MONTHLY',
      rentStatement: { rentDueDay: 1 },
    };
    const { saved, form } = roundTrip(
      'statement-period',
      { statementStart: { day: '1', month: '6', year: '2026' } },
      claim
    );
    expect(saved.rentStatement?.rentHistoryTable).toEqual([
      { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
      { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
      { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
    ]);
    expect(form).toEqual({ statementStart: { day: '1', month: '6', year: '2026' } });
    const { saved: rentRise } = roundTrip('rent-amount', { rentAmount: '1100' }, saved);
    expect(rentRise.rentStatement?.rentHistoryTable?.map(row => row.value.amountDue)).toEqual([
      '110000',
      '110000',
      '110000',
    ]);
  });

  it('lays weekly rent out from the first due weekday on or after the start date', () => {
    const claim: CitizenPossessionClaim = { rentDetails_CurrentRent: '15000', rentDetails_Frequency: 'WEEKLY' };
    const req = request();
    const { saved: withWeekday } = roundTrip('rent-due-weekday', { rentDueWeekday: 'MONDAY' }, claim, req);
    expect(withWeekday.rentStatement?.rentDueWeekday).toBe('MONDAY');
    const { saved } = roundTrip(
      'statement-period',
      { statementStart: { day: '3', month: '6', year: '2026' } },
      withWeekday,
      req
    );
    expect(saved.rentStatement?.rentHistoryTable?.map(row => row.value.dateDue)).toEqual([
      '2026-06-08',
      '2026-06-15',
      '2026-06-22',
      '2026-06-29',
      '2026-07-06',
      '2026-07-13',
      '2026-07-20',
      '2026-07-27',
      '2026-08-03',
      '2026-08-10',
      '2026-08-17',
      '2026-08-24',
      '2026-08-31',
    ]);
    const { saved: tuesdays } = roundTrip('rent-due-weekday', { rentDueWeekday: 'TUESDAY' }, saved, req);
    expect(tuesdays.rentStatement?.rentHistoryTable?.[0].value.dateDue).toBe('2026-06-09');
    expect(
      roundTrip('rent-due-weekday', { rentDueWeekday: 'FUNDAY' }, claim).saved.rentStatement?.rentDueWeekday
    ).toBeUndefined();
  });

  it('asks how rent is paid only as one of the two patterns', () => {
    expect(
      roundTrip('rent-payment-pattern', { rentPaymentPattern: 'INFORMAL' }).saved.rentStatement?.rentPaymentPattern
    ).toBe('INFORMAL');
    expect(
      roundTrip('rent-payment-pattern', { rentPaymentPattern: 'DAILY' }).saved.rentStatement?.rentPaymentPattern
    ).toBeUndefined();
    expect(roundTrip('rent-payment-pattern', {}).answered).toBe(false);
  });

  it('asks the proof type again when rent paid at fixed intervals replaces an informal arrangement', () => {
    const informal: CitizenPossessionClaim = {
      rentDetails_Frequency: 'OTHER',
      rentArrears_ProofType: 'UPLOAD_STATEMENT',
      rentStatement: { rentPaymentPattern: 'INFORMAL' },
    };
    expect(
      roundTrip('rent-payment-pattern', { rentPaymentPattern: 'FIXED_INTERVALS' }, informal).saved.rentArrears_ProofType
    ).toBeUndefined();
  });

  describe('the rent interval', () => {
    const fixed: CitizenPossessionClaim = {
      rentDetails_CurrentRent: '300000',
      rentDetails_Frequency: 'OTHER',
      rentArrears_ProofType: 'TABLE',
      rentStatement: { rentPaymentPattern: 'FIXED_INTERVALS' },
    };

    it('saves a whole number and a unit, and shows them again', () => {
      const { saved, form, answered } = roundTrip(
        'rent-interval',
        { rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' },
        fixed
      );
      expect(saved.rentStatement).toMatchObject({ rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' });
      expect(form).toEqual({ rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' });
      expect(answered).toBe(true);
    });

    it('is unanswered without both, and drops a unit that is not one of the four', () => {
      expect(roundTrip('rent-interval', { rentIntervalCount: '3' }, fixed).answered).toBe(false);
      expect(
        roundTrip('rent-interval', { rentIntervalCount: '3', rentIntervalUnit: 'DECADES' }, fixed).saved.rentStatement
          ?.rentIntervalUnit
      ).toBeUndefined();
    });

    it.each(['0', '1000', '9999'])(
      'marks the count %s, outside 1 to 999, so a save for later keeps the saved one',
      count => {
        expect(
          roundTrip('rent-interval', { rentIntervalCount: count, rentIntervalUnit: 'DAYS' }, fixed).saved.rentStatement
            ?.rentIntervalCount
        ).toBe(UNREADABLE);
      }
    );

    it('marks a count that cannot be read, so a save for later keeps the saved one', () => {
      expect(
        roundTrip('rent-interval', { rentIntervalCount: 'abc', rentIntervalUnit: 'DAYS' }, fixed).saved.rentStatement
          ?.rentIntervalCount
      ).toBe(UNREADABLE);
    });

    it('lays the statement out again, keeping payments, when the interval changes', () => {
      const req = request();
      const { saved: every3Months } = roundTrip(
        'rent-interval',
        { rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' },
        fixed,
        req
      );
      const { saved: started } = roundTrip(
        'statement-period',
        { statementStart: { day: '1', month: '3', year: '2026' } },
        every3Months,
        req
      );
      const dueDates = (claim: CitizenPossessionClaim) =>
        claim.rentStatement?.rentHistoryTable?.filter(row => row.value.amountDue).map(row => row.value.dateDue);
      expect(dueDates(started)).toEqual(['2026-03-01', '2026-06-01']);
      const { saved: monthly } = roundTrip(
        'rent-interval',
        { rentIntervalCount: '1', rentIntervalUnit: 'MONTHS' },
        started,
        req
      );
      expect(dueDates(monthly)).toEqual([
        '2026-03-01',
        '2026-04-01',
        '2026-05-01',
        '2026-06-01',
        '2026-07-01',
        '2026-08-01',
      ]);
    });
  });

  it('no longer offers fortnightly rent, and no longer writes the other frequency details', () => {
    expect(roundTrip('rent-frequency', { rentFrequency: 'FORTNIGHTLY' }).saved.rentDetails_Frequency).toBeUndefined();
    const { saved, form } = roundTrip('rent-frequency', {
      rentFrequency: 'OTHER',
      'rentFrequency.otherFrequencyDetails': 'Every 3 weeks',
    });
    expect(saved).toEqual({ rentDetails_Frequency: 'OTHER' });
    expect(form).toEqual({ rentFrequency: 'OTHER' });
  });

  it('forgets the way of proving the arrears chosen for another frequency when it changes back', () => {
    const other: CitizenPossessionClaim = { rentDetails_Frequency: 'OTHER', rentArrears_ProofType: 'UPLOAD_STATEMENT' };
    expect(roundTrip('rent-frequency', { rentFrequency: 'WEEKLY' }, other).saved.rentArrears_ProofType).toBeUndefined();
    const weekly: CitizenPossessionClaim = {
      rentDetails_Frequency: 'WEEKLY',
      rentArrears_ProofType: 'UPLOAD_STATEMENT',
    };
    expect(roundTrip('rent-frequency', { rentFrequency: 'MONTHLY' }, weekly).saved.rentArrears_ProofType).toBe(
      'UPLOAD_STATEMENT'
    );
  });

  describe('changing the due day of a rent statement', () => {
    const monthly: CitizenPossessionClaim = {
      rentDetails_CurrentRent: '100000',
      rentDetails_Frequency: 'MONTHLY',
      rentStatement: { rentDueDay: 1 },
    };
    const period = { statementStart: { day: '1', month: '6', year: '2026' } };
    const dueDates = (claim: CitizenPossessionClaim) =>
      claim.rentStatement?.rentHistoryTable?.filter(row => row.value.amountDue).map(row => row.value.dateDue);

    it.each(['0', '32', '99'])(
      'marks the day %s, which is not a day of the month, so a save for later keeps the saved one',
      day => {
        expect(roundTrip('rent-due-day', { rentDueDay: day }, monthly).saved.rentStatement?.rentDueDay).toBe(
          UNREADABLE
        );
        expect(roundTrip('rent-due-day', { rentDueDay: '31' }, monthly).saved.rentStatement?.rentDueDay).toBe(31);
      }
    );

    it('keeps a period’s changed amount and date due when the schedule is saved again unchanged', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const changed = roundTrip(
        'rent-statement-due',
        { dateDue: { day: '3', month: '7', year: '2026' }, amountDue: '1500' },
        saved,
        request({ period: '2026-07-01' })
      ).saved;
      const rows = (claim: CitizenPossessionClaim) => claim.rentStatement?.rentHistoryTable?.map(row => row.value);
      expect(rows(roundTrip('rent-due-day', { rentDueDay: '1' }, changed, req).saved)).toEqual(rows(changed));
      expect(rows(roundTrip('rent-amount', { rentAmount: '1000' }, changed, req).saved)).toEqual(rows(changed));
      expect(rows(roundTrip('rent-frequency', { rentFrequency: 'MONTHLY' }, changed, req).saved)).toEqual(
        rows(changed)
      );
      const moved = roundTrip('rent-due-day', { rentDueDay: '15' }, changed, req).saved;
      expect(dueDates(moved)).toEqual(['2026-06-15', '2026-07-15', '2026-08-15']);
    });

    it('lays the periods out again from the same start date to today', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      expect(dueDates(saved)).toEqual(['2026-06-01', '2026-07-01', '2026-08-01']);
      const { saved: moved } = roundTrip('rent-due-day', { rentDueDay: '15' }, saved, req);
      expect(dueDates(moved)).toEqual(['2026-06-15', '2026-07-15', '2026-08-15']);
    });

    it('keeps a period’s changed amount and date due when the same start date is saved again', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const changed = roundTrip(
        'rent-statement-due',
        { dateDue: { day: '3', month: '7', year: '2026' }, amountDue: '1500' },
        saved,
        request({ period: '2026-07-01' })
      ).saved;
      const { saved: again } = roundTrip('statement-period', period, changed, req);
      expect(again.rentStatement?.rentHistoryTable?.map(row => row.value)).toEqual(
        changed.rentStatement?.rentHistoryTable?.map(row => row.value)
      );
      const { saved: earlier } = roundTrip(
        'statement-period',
        { statementStart: { day: '1', month: '5', year: '2026' } },
        changed,
        req
      );
      expect(dueDates(earlier)).toEqual(['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01']);
    });

    it('uses the dates given only for the claim they were given for', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const otherClaim = request({}, {}, '1777027600019999');
      otherClaim.session = req.session;
      expect(rentStatementRange({ rentDetails_Frequency: 'WEEKLY' }, otherClaim)).toBeUndefined();
      expect(rentStatementRange(saved, req)).toEqual({ statementStart: '2026-06-01', statementEnd: '2026-08-31' });
      expect(req.session.rentStatementPeriods).toEqual({ [CASE]: { statementStart: '2026-06-01' } });
    });

    it('starts from the first period its rows hold when the date given is no longer in the session', () => {
      const { saved } = roundTrip('statement-period', period, monthly);
      const { saved: moved } = roundTrip('rent-due-day', { rentDueDay: '15' }, saved, request());
      expect(dueDates(moved)).toEqual(['2026-06-15', '2026-07-15', '2026-08-15']);
    });

    it('carries the payments entered over to the new periods by date', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const paid = roundTrip(
        'rent-statement-payment',
        { datePaid: { day: '20', month: '8', year: '2026' }, amountPaid: '500' },
        saved,
        request({ period: '2026-08-01' })
      ).saved;
      const { saved: moved } = roundTrip('rent-due-day', { rentDueDay: '15' }, paid, req);
      expect(moved.rentStatement?.rentHistoryTable?.find(row => row.value.amountPaid)?.value).toMatchObject({
        periodStart: '2026-08-15',
        datePaid: '2026-08-20',
        amountPaid: '50000',
      });
    });

    it('lays weekly rent out again over the same period when the frequency changes', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', period, monthly, req);
      const { saved: weekly } = roundTrip('rent-frequency', { rentFrequency: 'WEEKLY' }, saved, req);
      expect(dueDates(weekly)?.slice(-1)).toEqual(['2026-08-31']);
    });
  });

  describe('a statement period with as many rent periods as a statement can show', () => {
    const monthly: CitizenPossessionClaim = {
      rentDetails_CurrentRent: '100000',
      rentDetails_Frequency: 'MONTHLY',
      rentStatement: { rentDueDay: 15 },
    };
    const fullPeriod = { statementStart: { day: '20', month: '12', year: '2004' } };

    it('refuses a change of frequency or due day that would add more, rather than dropping the later ones', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', fullPeriod, monthly, req);
      expect(saved.rentStatement?.rentHistoryTable).toHaveLength(260);
      expect(rentChangeExceedsLimit(saved, req, { rentFrequency: 'WEEKLY' })).toBe(true);
      expect(rentChangeExceedsLimit(saved, req, { rentDueDay: 25 })).toBe(true);
      expect(rentChangeExceedsLimit(saved, req, { rentDueDay: 5 })).toBe(false);
      expect(rentChangeExceedsLimit(saved, req, { rentFrequency: 'OTHER' })).toBe(false);
    });

    it('keeps the rent as it was when such a change is saved for later', () => {
      const req = request();
      const { saved } = roundTrip('statement-period', fullPeriod, monthly, req);
      expect(roundTrip('rent-frequency', { rentFrequency: 'WEEKLY' }, saved, req).saved).toEqual(saved);
      expect(roundTrip('rent-due-day', { rentDueDay: '25' }, saved, req).saved).toEqual(saved);
    });

    it('does not lay out a period with more, but remembers its start date, as Save for later keeps the answer', () => {
      const req = request();
      const { saved } = roundTrip(
        'statement-period',
        { statementStart: { day: '10', month: '12', year: '2004' } },
        monthly,
        req
      );
      expect(saved).toEqual(monthly);
      expect(Object.values(req.session.rentStatementPeriods ?? {})).toEqual([{ statementStart: '2004-12-10' }]);
    });
  });

  describe('payments on a rent statement', () => {
    const claim: CitizenPossessionClaim = {
      rentDetails_Frequency: 'MONTHLY',
      rentStatement: {
        rentDueDay: 1,
        rentHistoryTable: [
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000', amountPaid: '5000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    };

    it('ends a period the day before the next rent is due, wherever that was moved to', () => {
      const moved: CitizenPossessionClaim = {
        ...claim,
        rentStatement: {
          ...claim.rentStatement,
          rentHistoryTable: [
            { value: { periodStart: '2026-01-01', dateDue: '2026-01-01', amountDue: '100000' } },
            { value: { periodStart: '2026-02-01', dateDue: '2026-02-10', amountDue: '100000' } },
            { value: { periodStart: '2026-03-01', dateDue: '2026-03-01', amountDue: '100000' } },
          ],
        },
      };
      expect(paymentDateLimitsOf(request({ period: '2026-01-01' }), moved)).toEqual({ latest: '2026-02-09' });
      expect(paymentDateLimitsOf(request({ period: '2026-02-01' }), moved)).toEqual({
        earliest: '2026-02-10',
        latest: '2026-02-28',
      });
    });

    it('takes a payment made in the period, or before the first or after the last', () => {
      expect(paymentDateLimitsOf(request({ period: '2026-06-01' }), claim)).toEqual({ latest: '2026-06-30' });
      expect(paymentDateLimitsOf(request({ period: '2026-07-01' }), claim)).toEqual({
        earliest: '2026-07-01',
        latest: '2026-07-31',
      });
      expect(paymentDateLimitsOf(request({ period: '2026-08-01' }), claim)).toEqual({ earliest: '2026-08-01' });
      expect(paymentDateLimitsOf(request({ period: '2026-09-01' }), claim)).toEqual({});
    });
  });

  it('records a payment against a rent period and edits it by row', () => {
    const claim: CitizenPossessionClaim = {
      rentStatement: {
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } }],
      },
    };
    const body = { datePaid: { day: '5', month: '6', year: '2026' }, amountPaid: '50' };
    const { saved } = roundTrip('rent-statement-payment', body, claim, request({ period: '2026-06-01' }));
    expect(saved.rentStatement?.rentHistoryTable?.[0].value).toMatchObject({
      datePaid: '2026-06-05',
      amountPaid: '5000',
    });
    const { saved: edited, form } = roundTrip(
      'rent-statement-payment',
      { ...body, amountPaid: '75' },
      saved,
      request({ row: '0' })
    );
    expect(edited.rentStatement?.rentHistoryTable?.[0].value.amountPaid).toBe('7500');
    expect(form).toEqual({ datePaid: { day: '5', month: '6', year: '2026' }, amountPaid: '75.00' });
    expect(roundTrip('rent-statement-payment', body, claim, request({ period: '1999-01-01' })).saved).toEqual(claim);
  });

  const shown = (periodStart: string, datePaid: string, amountPaid: string) => ({
    removePeriod: periodStart,
    removeDatePaid: datePaid,
    removeAmountPaid: amountPaid,
  });

  it('removes a payment by its row, moving the period’s next payment up onto its own row', () => {
    const claim: CitizenPossessionClaim = {
      rentStatement: {
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-06-01', datePaid: '2026-06-20', amountPaid: '2500' } },
        ],
      },
    };
    expect(
      roundTrip(
        'rent-statement-remove-payment',
        shown('2026-06-01', '2026-06-05', '5000'),
        claim,
        request({ row: '0' })
      ).saved.rentStatement?.rentHistoryTable
    ).toEqual([
      {
        value: {
          periodStart: '2026-06-01',
          dateDue: '2026-06-01',
          amountDue: '100000',
          datePaid: '2026-06-20',
          amountPaid: '2500',
        },
      },
    ]);
    expect(
      roundTrip(
        'rent-statement-remove-payment',
        shown('2026-06-01', '2026-06-20', '2500'),
        claim,
        request({ row: '1' })
      ).saved.rentStatement?.rentHistoryTable
    ).toEqual([claim.rentStatement!.rentHistoryTable![0]]);
  });

  it('removes a payment once: a repeat, or a different payment shown, removes nothing', () => {
    const claim: CitizenPossessionClaim = {
      rentStatement: {
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-06-01', datePaid: '2026-06-20', amountPaid: '2500' } },
        ],
      },
    };
    const body = shown('2026-06-01', '2026-06-05', '5000');
    const once = roundTrip('rent-statement-remove-payment', body, claim, request({ row: '0' })).saved;
    expect(once.rentStatement?.rentHistoryTable).toHaveLength(1);
    expect(roundTrip('rent-statement-remove-payment', body, once, request({ row: '0' })).saved).toEqual(once);
    for (const mismatch of [
      shown('2026-06-01', '2026-06-05', '4000'),
      shown('2026-06-01', '2026-06-06', '5000'),
      shown('2026-07-01', '2026-06-05', '5000'),
      {},
    ]) {
      expect(roundTrip('rent-statement-remove-payment', mismatch, claim, request({ row: '0' })).saved).toEqual(claim);
    }
  });

  it('removes nothing for a row the statement does not have or that holds no payment', () => {
    const claim: CitizenPossessionClaim = {
      rentStatement: {
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } }],
      },
    };
    expect(roundTrip('rent-statement-remove-payment', {}, claim, request({ row: '0' })).saved).toEqual(claim);
    expect(roundTrip('rent-statement-remove-payment', {}, claim, request({ row: '7' })).saved).toEqual(claim);
    expect(roundTrip('rent-statement-remove-payment', {}, claim, request()).saved).toEqual(claim);
  });

  describe('changing the rent due in a period', () => {
    const claim: CitizenPossessionClaim = {
      rentStatement: {
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-06',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    };
    const body = { amountDue: '1,500', dateDue: { day: '3', month: '7', year: '2026' } };

    it('saves the amount and date into the period’s own row and reads them back', () => {
      const { saved, form } = roundTrip('rent-statement-due', body, claim, request({ period: '2026-07-01' }));
      expect(saved.rentStatement?.rentHistoryTable).toEqual([
        {
          value: {
            periodStart: '2026-07-01',
            dateDue: '2026-07-03',
            amountDue: '150000',
            datePaid: '2026-07-06',
            amountPaid: '5000',
          },
        },
        claim.rentStatement!.rentHistoryTable![1],
      ]);
      expect(form).toEqual({ amountDue: '1500.00', dateDue: { day: '3', month: '7', year: '2026' } });
    });

    it('changes nothing for a period the statement does not have, or an amount or date it cannot read', () => {
      expect(roundTrip('rent-statement-due', body, claim, request({ period: '1999-01-01' })).saved).toEqual(claim);
      expect(
        roundTrip('rent-statement-due', { ...body, amountDue: 'lots' }, claim, request({ period: '2026-07-01' })).saved
      ).toEqual(claim);
      expect(
        roundTrip(
          'rent-statement-due',
          { ...body, dateDue: { day: '31', month: '2', year: '2026' } },
          claim,
          request({ period: '2026-07-01' })
        ).saved
      ).toEqual(claim);
    });
  });

  it('leaves the steps taken to recover the arrears unanswered when blank', () => {
    const { saved, answered } = roundTrip('recovery-steps', { recoverySteps: '   ' });
    expect(saved.rentArrears_RecoveryAttemptDetails).toBeUndefined();
    expect(answered).toBe(false);
  });
});
