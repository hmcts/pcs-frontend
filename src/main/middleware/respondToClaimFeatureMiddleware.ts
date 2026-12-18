import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { handleRespondToClaimDisabled } from './handleRespondToClaimDisabled';

import { RELEASE_1_4_ENABLED } from '@utils/featureFlags';
import { getLaunchDarklyFlag } from '@utils/getLaunchDarklyFlag';
import { isRespondToClaimEnabledForUser } from '@utils/isRespondToClaimEnabledForUser';

export const respondToClaimFeatureMiddleware: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  res.locals.release14Enabled = await getLaunchDarklyFlag(req, RELEASE_1_4_ENABLED, false);

  const isUserEnabled = await isRespondToClaimEnabledForUser(req);
  if (!isUserEnabled) {
    return handleRespondToClaimDisabled(req, res);
  }

  next();
};
