import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import { normaliseClaim } from '../../../../main/steps/make-a-claim/claimDraft';

describe('normaliseClaim for the rent arrears answers', () => {
  it.each([
    ['UPLOAD_STATEMENT', 'rentArrears_StatementDocuments'],
    ['TABLE', 'rentHistoryTable'],
  ] as const)('keeps only the rent history %s proves the arrears with', (proofType, kept) => {
    const claim = normaliseClaim({
      rentArrears_ProofType: proofType,
      rentDetails_Frequency: 'MONTHLY',
      rentArrears_StatementDocuments: [],
      rentStatement: { rentHistoryTable: [] },
    });
    const history = [
      ...('rentArrears_StatementDocuments' in claim ? ['rentArrears_StatementDocuments'] : []),
      ...Object.keys(claim.rentStatement ?? {}),
    ];
    expect(history).toEqual([kept]);
  });

  it('keeps a rent statement table for rent paid at another frequency until how they pay is answered', () => {
    expect(
      normaliseClaim({
        rentDetails_Frequency: 'OTHER',
        rentArrears_ProofType: 'TABLE',
        rentStatement: { rentHistoryTable: [{ value: {} }] },
      })
    ).toEqual({
      rentDetails_Frequency: 'OTHER',
      rentArrears_ProofType: 'TABLE',
      rentStatement: { rentHistoryTable: [{ value: {} }] },
    });
  });

  it('keeps a rent statement table for rent paid at fixed intervals, but not for an informal arrangement', () => {
    const table = { rentHistoryTable: [{ value: {} }] };
    expect(
      normaliseClaim({
        rentDetails_Frequency: 'OTHER',
        rentArrears_ProofType: 'TABLE',
        rentStatement: { rentPaymentPattern: 'FIXED_INTERVALS', ...table },
      })
    ).toMatchObject({ rentArrears_ProofType: 'TABLE', rentStatement: table });
    expect(
      normaliseClaim({
        rentDetails_Frequency: 'OTHER',
        rentArrears_ProofType: 'TABLE',
        rentStatement: { rentPaymentPattern: 'INFORMAL', ...table },
      })
    ).toEqual({
      rentDetails_Frequency: 'OTHER',
      rentArrears_ProofType: 'UPLOAD_STATEMENT',
      rentStatement: { rentPaymentPattern: 'INFORMAL' },
    });
  });

  it('keeps the rent interval only for rent paid at fixed intervals that is created', () => {
    const interval = { rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' as const };
    const fixed: CitizenPossessionClaim = {
      rentDetails_Frequency: 'OTHER',
      rentStatement: { rentPaymentPattern: 'FIXED_INTERVALS', ...interval },
    };
    expect(normaliseClaim({ ...fixed, rentArrears_ProofType: 'TABLE' }).rentStatement).toMatchObject(interval);
    const uploaded = normaliseClaim({ ...fixed, rentArrears_ProofType: 'UPLOAD_STATEMENT' }).rentStatement;
    expect(uploaded).not.toHaveProperty('rentIntervalCount');
    expect(uploaded).not.toHaveProperty('rentIntervalUnit');
    const monthly = normaliseClaim({
      ...fixed,
      rentDetails_Frequency: 'MONTHLY',
      rentArrears_ProofType: 'TABLE',
    }).rentStatement;
    expect(monthly).not.toHaveProperty('rentIntervalCount');
  });

  it('keeps how they pay rent only for rent paid at another frequency', () => {
    expect(
      normaliseClaim({ rentDetails_Frequency: 'OTHER', rentStatement: { rentPaymentPattern: 'INFORMAL' } })
        .rentStatement
    ).toHaveProperty('rentPaymentPattern', 'INFORMAL');
    expect(
      normaliseClaim({ rentDetails_Frequency: 'WEEKLY', rentStatement: { rentPaymentPattern: 'INFORMAL' } })
        .rentStatement
    ).not.toHaveProperty('rentPaymentPattern');
  });

  it('keeps the due day only for monthly rent and the due weekday only for weekly rent that is created', () => {
    const created: CitizenPossessionClaim = {
      rentArrears_ProofType: 'TABLE',
      rentStatement: { rentDueDay: 5, rentDueWeekday: 'FRIDAY' },
    };
    expect(normaliseClaim({ ...created, rentDetails_Frequency: 'MONTHLY' }).rentStatement).toEqual({ rentDueDay: 5 });
    expect(normaliseClaim({ ...created, rentDetails_Frequency: 'WEEKLY' }).rentStatement).toEqual({
      rentDueWeekday: 'FRIDAY',
    });
    const uploaded = normaliseClaim({
      ...created,
      rentArrears_ProofType: 'UPLOAD_STATEMENT',
      rentDetails_Frequency: 'WEEKLY',
    }).rentStatement;
    expect(uploaded).not.toHaveProperty('rentDueWeekday');
    expect(uploaded).not.toHaveProperty('rentDueDay');
  });

  it('keeps the rent due day only for monthly rent', () => {
    expect(normaliseClaim({ rentDetails_Frequency: 'WEEKLY', rentStatement: { rentDueDay: 1 } }).rentStatement).toEqual(
      {}
    );
  });

  it('drops the arrears at the notice date once notice is not served', () => {
    const claim: CitizenPossessionClaim = {
      noticeServed: 'No',
      rentDetails_CurrentRent: '100000',
      rentArrears_ArrearsAtNoticeDate: '50000',
    };
    expect(normaliseClaim(claim)).toEqual({ noticeServed: 'No', rentDetails_CurrentRent: '100000' });
  });

  it('keeps the arrears at the time notice was served only when notice was served for a rent arrears ground', () => {
    const claim = (noticeServed: 'Yes' | 'No', hasRentArrearsGrounds: 'YES' | 'NO'): CitizenPossessionClaim =>
      withGrounds(
        { noticeServed, rentDetails_CurrentRent: '1', rentArrears_ArrearsAtNoticeDate: '300000' },
        { hasRentArrearsGrounds, rentArrearsGrounds: ['GROUND_8'] }
      );

    expect(normaliseClaim(claim('Yes', 'YES')).rentArrears_ArrearsAtNoticeDate).toBe('300000');
    expect(normaliseClaim(claim('No', 'YES')).rentArrears_ArrearsAtNoticeDate).toBeUndefined();
    expect(normaliseClaim(claim('Yes', 'NO')).rentArrears_ArrearsAtNoticeDate).toBeUndefined();
  });
});
