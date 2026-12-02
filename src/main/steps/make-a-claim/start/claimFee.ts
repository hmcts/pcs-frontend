import { Logger } from '@modules/logger';
import { getClaimIssueFee } from '@services/pcsApi/pcsApiService';

const logger = Logger.getLogger('makeAClaimFee');

/** Formats pounds as the pay page does, without the pence when the amount is a whole number of pounds. */
export function formatFee(amount: string): string {
  const pounds = Number(amount);
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: Number.isInteger(pounds) ? 0 : 2,
  }).format(pounds);
}

/** The formatted claim issue fee as the fees register holds it now, or undefined when it cannot be reached. */
export async function claimIssueFee(): Promise<string | undefined> {
  try {
    return formatFee((await getClaimIssueFee()).amount);
  } catch (error) {
    logger.error('Could not look up the claim issue fee', error);
    return undefined;
  }
}
