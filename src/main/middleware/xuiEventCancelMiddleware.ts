import { NextFunction, Request, RequestHandler, Response } from 'express';

import { isStaffUser } from '../steps/utils';

import { getStaffRedirectUrl } from './staffXuiRedirect';

import { clearFormData } from '@modules/steps';

export const XUI_EVENT_PATH = /^\/case\/\d+\/.+/;

/**
 * A middleware to handle a user clicking on cancel on a step based decentralised event page
 * @param req - Express request object
 * @param res - Express response object
 * @param next - Next Express middleware function
 */
export const xuiEventCancelMiddleware: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (!isStaffUser(req) || !XUI_EVENT_PATH.test(req.path)) {
    return next();
  }

  if (req.query.cancel === 'true') {
    clearFormData(req);
    return res.redirect(303, getStaffRedirectUrl(req.path));
  }

  next();
};
