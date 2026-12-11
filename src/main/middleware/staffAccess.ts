import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { isStaffUser } from '../steps/utils';

import { Logger } from '@modules/logger';

const logger = Logger.getLogger('staffAccessMiddleware');

/** Keeps pages meant for HMCTS staff and judges away from citizens and legal representatives. */
export const staffAccessMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction): void => {
  if (isStaffUser(req)) {
    return next();
  }

  logger.warn('Non-staff user turned away from a staff-only path', { path: req.path });
  res.status(404).send('Not Found');
};
