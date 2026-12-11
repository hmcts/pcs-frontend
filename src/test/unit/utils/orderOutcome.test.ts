import { applicationDecisions, claimOutcome, disposes, transfersEnforcement } from '@utils/orderOutcome';

describe('orderOutcome', () => {
  it('says what the order decides about each application it deals with, leaving out those it does not', () => {
    expect(
      applicationDecisions({
        'app-a-decision': 'adjourn',
        'app-b-decision': 'none',
        'app-c-decision': 'strike-out',
        'app-d-decision': 'list',
        'app-e-decision': 'freeform',
        'app-f-decision': 'dismiss',
        'app-g-decision': 'suspend',
        'outright-possession': 'forthwith',
      })
    ).toEqual([
      { genAppId: 'a', decision: 'HEARING_ADJOURNED' },
      { genAppId: 'c', decision: 'STRUCK_OUT' },
      { genAppId: 'd', decision: 'LISTED' },
      // A freeform decision is in the order's wording, which alone says how the application is dealt with.
      { genAppId: 'e', decision: 'DISPOSED' },
      { genAppId: 'f', decision: 'DISMISSED' },
      { genAppId: 'g', decision: 'ENFORCEMENT_SUSPENDED' },
    ]);
    expect(applicationDecisions({ 'app-h-decision': 'applicant-wording' })).toEqual([
      { genAppId: 'h', decision: 'DISPOSED' },
    ]);
  });

  it('disposes of an application on any decision but listing it for a hearing', () => {
    expect(disposes('LISTED')).toBe(false);
    expect(
      (['DISPOSED', 'DISMISSED', 'STRUCK_OUT', 'HEARING_ADJOURNED', 'ENFORCEMENT_SUSPENDED'] as const).map(disposes)
    ).toEqual([true, true, true, true, true]);
  });

  it('says whether the judge transfers enforcement to the High Court', () => {
    expect(transfersEnforcement({ 'transfer-enforcement': 'yes' })).toBe(true);
    expect(transfersEnforcement({ 'outright-possession': 'forthwith' })).toBe(false);
  });

  it('says what an outright possession order decides, from the judge answers', () => {
    expect(
      claimOutcome('OUTRIGHT_POSSESSION', {
        'outright-possession': 'by',
        'outright-by-date-day': '9',
        'outright-by-date-month': '12',
        'outright-by-date-year': '2026',
        'outright-by-time': '4pm',
        'outright-grounds-type': 'discretionary',
        'outright-grounds-details': 'Ground 10',
        'outright-options': ['money-judgment', 'transfer-high-court'],
      })
    ).toEqual({
      kind: 'OUTRIGHT_POSSESSION',
      possessionForthwith: false,
      possessionDate: '2026-12-09',
      possessionTime: '16:00',
      grounds: 'DISCRETIONARY',
      groundsDetails: 'Ground 10',
    });
    // Forthwith has no day, so no time, whatever the hidden time field still holds.
    expect(
      claimOutcome('OUTRIGHT_POSSESSION', { 'outright-possession': 'forthwith', 'outright-by-time': '16:00' })
    ).toEqual(
      expect.objectContaining({ possessionForthwith: true, possessionDate: undefined, possessionTime: undefined })
    );
  });

  it('says what a suspended possession order decides', () => {
    expect(
      claimOutcome('SUSPENDED_POSSESSION', {
        'suspended-by-date-day': '1',
        'suspended-by-date-month': '2',
        'suspended-by-date-year': '2027',
        'suspended-by-time': '',
        'suspended-options': 'warrant-on-notice',
      })
    ).toEqual({
      kind: 'SUSPENDED_POSSESSION',
      possessionDate: '2027-02-01',
      possessionTime: undefined,
      warrantOnNotice: true,
    });
  });

  it.each([
    // An adjournment manages the case without deciding the claim, and says how it is adjourned.
    ['ADJOURNMENT', { 'adj-type': 'generally' }, { kind: 'ADJOURNED_GENERALLY' }],
    [
      'ADJOURNMENT',
      { 'adj-type': 'further-hearing', 'adj-subjects': ['claim', 'counterclaim'] },
      { kind: 'ADJOURNED_TO_HEARING' },
    ],
    // Adjourning only the counterclaim makes no order on the claim.
    ['ADJOURNMENT', { 'adj-type': 'generally', 'adj-subjects': 'counterclaim' }, { kind: 'NO_ORDER' }],
    [
      'STRIKE_OUT_DISMISSAL',
      { 'strike-subjects': 'claim', 'strike-claim-outcome': 'struck-out' },
      { kind: 'STRUCK_OUT' },
    ],
    [
      'STRIKE_OUT_DISMISSAL',
      { 'strike-subjects': ['claim', 'counterclaim'], 'strike-claim-outcome': 'dismissed' },
      { kind: 'DISMISSED' },
    ],
    // Striking out only the counterclaim makes no order on the claim.
    [
      'STRIKE_OUT_DISMISSAL',
      { 'strike-subjects': 'counterclaim', 'strike-counterclaim-outcome': 'dismissed' },
      { kind: 'NO_ORDER' },
    ],
    ['NO_ORDER_ON_CLAIM', {}, { kind: 'NO_ORDER' }],
  ])('says what a %s order decides about the claim', (orderType, formData, expected) => {
    expect(claimOutcome(orderType, formData)).toEqual(expected);
  });
});
