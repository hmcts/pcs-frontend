import type { RentFrequency } from './types';

const MONEY = /^£?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/** An amount typed in pounds as the 2 decimal place string pcs-api takes, or undefined when it is not an amount. */
export function normaliseMoney(input: string): string | undefined {
  const match = MONEY.exec(input.trim());
  if (!match) {
    return undefined;
  }
  const pounds = match[1].replace(/,/g, '').replace(/^0+(?=\d)/, '');
  return `${pounds}.${(match[2] ?? '').padEnd(2, '0')}`;
}

/** The daily charge for a rent, in pounds to the penny, or undefined when it cannot be worked out from the answers. */
export function calculateDailyCharge(
  amount: string,
  frequency: string,
  divisors: Partial<Record<RentFrequency, number>>
): string | undefined {
  const normalised = normaliseMoney(amount);
  const divisor = divisors[frequency as RentFrequency];
  if (!normalised || !divisor || frequency === 'OTHER') {
    return undefined;
  }
  const decimals = (String(divisor).split('.')[1] ?? '').length;
  const scale = 10n ** BigInt(decimals);
  const scaledDivisor = BigInt(Math.round(divisor * 10 ** decimals));
  const numerator = BigInt(normalised.replace('.', '')) * scale;
  const pence = (2n * numerator + scaledDivisor) / (2n * scaledDivisor);
  return `${pence / 100n}.${String(pence % 100n).padStart(2, '0')}`;
}

export function formatPounds(amount: string | null | undefined): string {
  const normalised = amount ? normaliseMoney(amount) : undefined;
  if (!normalised) {
    return amount ?? '';
  }
  const [pounds, pence] = normalised.split('.');
  return `£${Number(pounds).toLocaleString('en-GB')}.${pence}`;
}
