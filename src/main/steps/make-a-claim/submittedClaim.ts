import { CLAIM_SUBMITTED_ROUTE, PAY_CLAIM_FEE_ROUTE, makeAClaimPath } from '../../constants/makeAClaimRoutes';

import type { CcdCase } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';

/** The state a private landlord claim is in until it is submitted. */
export const AWAITING_SUBMISSION = 'AWAITING_SUBMISSION_TO_HMCTS';

/** The claim's case, or undefined when it cannot be read. */
async function caseOf(accessToken: string, caseReference: string): Promise<CcdCase | undefined> {
  try {
    return await ccdCaseService.getCaseById(accessToken, caseReference);
  } catch {
    return undefined;
  }
}

/**
 * Where to send a claimant whose request failed because the claim was submitted already, for example by a second
 * click on Submit: to its fee, which itself moves on to the confirmation once paid, or straight to the confirmation
 * when Help with Fees covers the fee. Undefined while it is a draft.
 */
export async function submittedClaimRedirect(accessToken: string, caseReference: string): Promise<string | undefined> {
  const submitted = await caseOf(accessToken, caseReference);
  if (!submitted?.state || submitted.state === AWAITING_SUBMISSION) {
    return undefined;
  }
  const coveredByHelpWithFees = Boolean(submitted.data?.citizenPossessionClaim?.submission?.helpWithFeesReference);
  return makeAClaimPath(coveredByHelpWithFees ? CLAIM_SUBMITTED_ROUTE : PAY_CLAIM_FEE_ROUTE, caseReference);
}
