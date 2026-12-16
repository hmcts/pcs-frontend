import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { respondToClaimFeatureMiddleware } from './respondToClaimFeatureMiddleware';

import { isClaimantOfCase } from '@utils/claimantClaims';
import { RELEASE_1_4_ENABLED } from '@utils/featureFlags';
import { getLaunchDarklyFlag } from '@utils/getLaunchDarklyFlag';
import { isRespondToClaimEnabledForRelease } from '@utils/isRespondToClaimEnabledForUser';

/**
 * Records in `res.locals.claimantOfCase` whether the user is the claimant of the case, for the case task journeys a
 * claimant shares with defendants. Mounted after requireEventAccess, so the case is loaded and the user may use the
 * journey's event.
 */
export const claimantOfCaseMiddleware: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const caseReference = res.locals.validatedCase?.id;
  res.locals.claimantOfCase = Boolean(caseReference) && (await isClaimantOfCase(req, String(caseReference)));
  next();
};

/**
 * The feature gate of a case task journey a claimant shares with defendants. A defendant passes the respond to a
 * claim gate as before. The claimant needs only the private landlord journey to be on, which isClaimantOfCase has
 * already checked.
 */
export const caseTaskFeatureMiddleware: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (res.locals.claimantOfCase !== true) {
    await respondToClaimFeatureMiddleware(req, res, next);
    return;
  }
  res.locals.release12Enabled = await isRespondToClaimEnabledForRelease(req);
  res.locals.release14Enabled = await getLaunchDarklyFlag(req, RELEASE_1_4_ENABLED, false);
  next();
};
