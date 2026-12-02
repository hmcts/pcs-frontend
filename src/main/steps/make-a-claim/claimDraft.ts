import type { Request } from 'express';

import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

export const MAKE_A_CLAIM_EVENT_ID = 'citizenMakePossessionClaim';

/** The claim as last saved, from the case the request's event start loaded. */
export function readClaim(req: Request): CitizenPossessionClaim {
  return req.res?.locals.validatedCase?.data?.citizenPossessionClaim ?? {};
}
