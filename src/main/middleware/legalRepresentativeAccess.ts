import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { isLegalRepresentativeUser } from '../steps/utils';

import { Logger } from '@modules/logger';

const logger = Logger.getLogger('legalRepresentativeAccessMiddleware');

const LEGAL_REPRESENTATIVE_ALLOWED_PATHS = [
  /^\/active$/,
  /^\/case\/[^/]+\/respond-to-claim(?:\/.*)?$/,
  /^\/case\/[^/]+\/view-documents(?:\/.*)?$/,
  /^\/cases\/[^/]+\/event\/[^/]+(?:\/.*)?$/,
  /^\/payment\/return\/[^/]+(?:\/.*)?$/,
  /^\/api\/postcode-lookup(?:\/.*)?$/,
  /^\/accessibility$/,
  /^\/privacy-policy$/,
  /^\/cookies$/,
  /^\/terms-and-conditions$/,
  /^\/get-help$/,
];

export const legalRepresentativeAccessMiddleware: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (!isLegalRepresentativeUser(req)) {
    return next();
  }

  const isAllowed = LEGAL_REPRESENTATIVE_ALLOWED_PATHS.some(pattern => pattern.test(req.path));

  if (isAllowed) {
    return next();
  }

  logger.warn('Legal representative turned away from a path they cannot use', { path: req.path });
  res.status(404).send('Not Found');
};
