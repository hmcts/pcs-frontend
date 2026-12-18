import { groundsFor, groundsToTick, groupGrounds } from '@utils/paperClaimReview/grounds';
import type { GroundOption } from '@utils/paperClaimReview/types';

const set: GroundOption[] = [
  { value: 'A', label: 'A', group: 'Mandatory grounds' },
  { value: 'B', label: 'B', group: 'Discretionary grounds', preselected: true },
  { value: 'C', label: 'C', group: 'Mandatory grounds', preselected: true },
];
const options = {
  groundSets: { ASSURED: set, WALES: [set[0]] },
  groundSetFor: {
    'ENGLAND.ASSURED_TENANCY.PRIVATE_LANDLORD': 'ASSURED',
    'ENGLAND.ASSURED_TENANCY.OTHER': 'ASSURED',
    'WALES.STANDARD_CONTRACT.OTHER': 'WALES',
  },
};
const question = {
  country: 'ENGLAND',
  tenancyType: 'ASSURED_TENANCY',
  tenancyWalesType: '',
  claimantType: 'PRIVATE_LANDLORD',
};

describe('groundsFor', () => {
  it('finds the set for the country, tenancy type and claimant', () => {
    expect(groundsFor(options, question)).toBe(set);
  });

  it('treats every claimant type but a private landlord as other, and uses the Welsh contract type in Wales', () => {
    expect(groundsFor(options, { ...question, claimantType: 'MORTGAGE_LENDER' })).toBe(set);
    expect(
      groundsFor(options, {
        country: 'WALES',
        tenancyType: 'ASSURED_TENANCY',
        tenancyWalesType: 'STANDARD_CONTRACT',
        claimantType: 'OTHER',
      })
    ).toEqual([set[0]]);
  });

  it.each([
    ['no country', { country: '' }],
    ['no tenancy type', { tenancyType: '' }],
    ['no claimant type', { claimantType: '' }],
    ['no set for them', { tenancyType: 'SECURE_TENANCY' }],
  ])('gives nothing for %s', (_name, change) => {
    expect(groundsFor(options, { ...question, ...change })).toBeUndefined();
  });
});

describe('groundsToTick', () => {
  it('ticks what the scan ticked until the caseworker has chosen', () => {
    expect(groundsToTick(set, [], false)).toEqual(['B', 'C']);
  });

  it('then keeps their choices that are in the set', () => {
    expect(groundsToTick(set, ['A', 'Z'], true)).toEqual(['A']);
    expect(groundsToTick(set, [], true)).toEqual([]);
  });
});

describe('groupGrounds', () => {
  it('groups the grounds under their headings in order of first appearance', () => {
    expect(groupGrounds(set).map(group => [group.heading, group.grounds.map(g => g.value)])).toEqual([
      ['Mandatory grounds', ['A', 'C']],
      ['Discretionary grounds', ['B']],
    ]);
  });
});
