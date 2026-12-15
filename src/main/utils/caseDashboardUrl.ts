import type { Request } from 'express';

import { CLAIMANT_DASHBOARD_ROUTE, makeAClaimPath } from '../constants/makeAClaimRoutes';

import { getDashboardUrl } from '@routes/dashboard';
import { sanitiseCaseReference } from '@utils/caseReference';

/**
 * The dashboard a case task journey leaves for: the claimant dashboard when claimantOfCaseMiddleware found the user
 * to be the claimant of the case, otherwise the case dashboard defendants use.
 */
export function caseDashboardUrl(req: Request, caseReference?: string | number): string | null {
  if (req.res?.locals.claimantOfCase !== true) {
    return getDashboardUrl(caseReference);
  }
  const sanitised = caseReference ? sanitiseCaseReference(caseReference) : null;
  return sanitised ? makeAClaimPath(CLAIMANT_DASHBOARD_ROUTE, sanitised) : null;
}
