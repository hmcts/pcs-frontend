import { calculateDailyCharge, formatPounds, normaliseMoney } from '@utils/paperClaimReview/money';

const divisors = { WEEKLY: 7, FORTNIGHTLY: 14, MONTHLY: 30.44 };

describe('normaliseMoney', () => {
  it.each([
    ['650', '650.00'],
    ['650.5', '650.50'],
    ['£1,250.99', '1250.99'],
    ['  021.37 ', '21.37'],
  ])('reads %s as %s', (input, expected) => {
    expect(normaliseMoney(input)).toBe(expected);
  });

  it.each(['', 'abc', '12.345', '-5', '1,25', '£'])('rejects %p', input => {
    expect(normaliseMoney(input)).toBeUndefined();
  });
});

describe('calculateDailyCharge', () => {
  it.each([
    ['650.00', 'MONTHLY', '21.35'],
    ['70', 'WEEKLY', '10.00'],
    ['140', 'FORTNIGHTLY', '10.00'],
    ['100', 'WEEKLY', '14.29'],
    ['0.07', 'FORTNIGHTLY', '0.01'],
    ['0.01', 'WEEKLY', '0.00'],
    ['1000.00', 'MONTHLY', '32.85'],
  ])('divides %s paid %s into %s a day', (amount, frequency, expected) => {
    expect(calculateDailyCharge(amount, frequency, divisors)).toBe(expected);
  });

  it('gives nothing for other frequencies, missing amounts or unknown frequencies', () => {
    expect(calculateDailyCharge('650', 'OTHER', divisors)).toBeUndefined();
    expect(calculateDailyCharge('', 'MONTHLY', divisors)).toBeUndefined();
    expect(calculateDailyCharge('650', '', divisors)).toBeUndefined();
  });
});

describe('formatPounds', () => {
  it('formats amounts in pounds and leaves other text alone', () => {
    expect(formatPounds('1250.5')).toBe('£1,250.50');
    expect(formatPounds(null)).toBe('');
    expect(formatPounds('abc')).toBe('abc');
  });
});
