import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { normaliseClaim } from '../../../../main/steps/make-a-claim/claimDraft';

describe('normaliseClaim for the rent arrears answers', () => {
  it.each([
    ['UPLOAD_STATEMENT', 'rentStatementDocuments'],
    ['TABLE', 'rentHistoryTable'],
  ] as const)('keeps only the rent history %s proves the arrears with', (proofType, kept) => {
    const rentArrears = normaliseClaim({
      rentArrears: {
        proofType,
        rentFrequency: 'MONTHLY',
        rentStatementDocuments: [],
        rentHistoryTable: [],
      },
    }).rentArrears as Record<string, unknown>;
    expect(Object.keys(rentArrears).filter(key => key.startsWith('rent') && key !== 'rentFrequency')).toEqual([kept]);
  });

  it('keeps a rent statement table for rent paid at another frequency until how they pay is answered', () => {
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', proofType: 'TABLE', rentHistoryTable: [{ value: {} }] } })
        .rentArrears
    ).toEqual({ rentFrequency: 'OTHER', proofType: 'TABLE', rentHistoryTable: [{ value: {} }] });
  });

  it('keeps a rent statement table for rent paid at fixed intervals, but not for an informal arrangement', () => {
    const table = { proofType: 'TABLE' as const, rentHistoryTable: [{ value: {} }] };
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'FIXED_INTERVALS', ...table } })
        .rentArrears
    ).toMatchObject({ proofType: 'TABLE', rentHistoryTable: [{ value: {} }] });
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL', ...table } }).rentArrears
    ).toEqual({ rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL', proofType: 'UPLOAD_STATEMENT' });
  });

  it('keeps the rent interval only for rent paid at fixed intervals that is created', () => {
    const interval = { rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' as const };
    const fixed = { rentFrequency: 'OTHER' as const, rentPaymentPattern: 'FIXED_INTERVALS' as const, ...interval };
    expect(normaliseClaim({ rentArrears: { ...fixed, proofType: 'TABLE' } }).rentArrears).toMatchObject(interval);
    const uploaded = normaliseClaim({ rentArrears: { ...fixed, proofType: 'UPLOAD_STATEMENT' } }).rentArrears;
    expect(uploaded).not.toHaveProperty('rentIntervalCount');
    expect(uploaded).not.toHaveProperty('rentIntervalUnit');
    const monthly = normaliseClaim({
      rentArrears: { ...fixed, rentFrequency: 'MONTHLY', proofType: 'TABLE' },
    }).rentArrears;
    expect(monthly).not.toHaveProperty('rentIntervalCount');
  });

  it('never writes the other frequency details that are no longer asked', () => {
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', otherFrequencyDetails: 'Every 3 weeks' } }).rentArrears
    ).not.toHaveProperty('otherFrequencyDetails');
  });

  it('keeps how they pay rent only for rent paid at another frequency', () => {
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' } }).rentArrears
    ).toHaveProperty('rentPaymentPattern', 'INFORMAL');
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'WEEKLY', rentPaymentPattern: 'INFORMAL' } }).rentArrears
    ).not.toHaveProperty('rentPaymentPattern');
  });

  it('keeps the due day only for monthly rent and the due weekday only for weekly rent that is created', () => {
    const created = { proofType: 'TABLE' as const, rentDueDay: 5, rentDueWeekday: 'FRIDAY' as const };
    expect(normaliseClaim({ rentArrears: { ...created, rentFrequency: 'MONTHLY' } }).rentArrears).toEqual({
      ...created,
      rentFrequency: 'MONTHLY',
      rentDueWeekday: undefined,
    });
    expect(normaliseClaim({ rentArrears: { ...created, rentFrequency: 'WEEKLY' } }).rentArrears).toEqual({
      ...created,
      rentFrequency: 'WEEKLY',
      rentDueDay: undefined,
    });
    const uploaded = normaliseClaim({
      rentArrears: { ...created, proofType: 'UPLOAD_STATEMENT', rentFrequency: 'WEEKLY' },
    }).rentArrears;
    expect(uploaded).not.toHaveProperty('rentDueWeekday');
    expect(uploaded).not.toHaveProperty('rentDueDay');
  });

  it('keeps the rent due day only for monthly rent', () => {
    expect(normaliseClaim({ rentArrears: { rentFrequency: 'WEEKLY', rentDueDay: 1 } }).rentArrears).toEqual({
      rentFrequency: 'WEEKLY',
    });
  });

  it('drops the arrears at the notice date once notice is not served', () => {
    const claim: CitizenPossessionClaim = {
      notice: { noticeServed: 'NO' },
      rentArrears: { rentAmount: '100000', arrearsAtNoticeDate: '50000' },
    };
    expect(normaliseClaim(claim).rentArrears).toEqual({ rentAmount: '100000' });
  });

  it('keeps the arrears at the time notice was served only when notice was served for a rent arrears ground', () => {
    const claim = (noticeServed: 'YES' | 'NO', hasRentArrearsGrounds: 'YES' | 'NO'): CitizenPossessionClaim => ({
      grounds: { hasRentArrearsGrounds, rentArrearsGrounds: ['GROUND_8'] },
      notice: { noticeServed },
      rentArrears: { rentAmount: '1', arrearsAtNoticeDate: '300000' },
    });

    expect(normaliseClaim(claim('YES', 'YES')).rentArrears?.arrearsAtNoticeDate).toBe('300000');
    expect(normaliseClaim(claim('NO', 'YES')).rentArrears?.arrearsAtNoticeDate).toBeUndefined();
    expect(normaliseClaim(claim('YES', 'NO')).rentArrears?.arrearsAtNoticeDate).toBeUndefined();
  });
});
