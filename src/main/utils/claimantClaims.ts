import type { Request } from 'express';

import type { CcdCase } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import { sanitiseCaseReference } from '@utils/caseReference';

/** The signed-in user's IDAM id, which the case roles CCD holds for them are keyed by. */
export function sessionUserId(req: Request): string {
  const uid = req.session?.user?.uid;
  return typeof uid === 'string' ? uid : '';
}

/**
 * The case of the claim the citizen created as claimant, or undefined when the case is not one of theirs. This is
 * the claimant gate: it asks CCD for the citizen's role on this one case rather than going through the search, whose
 * index can lag a newly created case.
 */
export async function findClaimantCase(
  accessToken: string,
  userId: string,
  caseReference: string
): Promise<CcdCase | undefined> {
  const safeCaseReference = sanitiseCaseReference(caseReference);
  if (!safeCaseReference) {
    return undefined;
  }
  const [created] = await ccdCaseService.filterCasesCreatedBy(accessToken, userId, [safeCaseReference]);
  if (created !== safeCaseReference) {
    return undefined;
  }
  return ccdCaseService.getCaseById(accessToken, safeCaseReference);
}
