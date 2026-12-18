import type { NextFunction, Request, Response } from 'express';

const mockIsStaffUser = jest.fn();

jest.mock('../../../main/steps/utils', () => ({
  isStaffUser: (...args: unknown[]) => mockIsStaffUser(...args),
}));

const mockLogger = { warn: jest.fn() };

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

import { staffAccessMiddleware } from '../../../main/middleware/staffAccess';

describe('staffAccessMiddleware', () => {
  let res: Partial<Response>;
  let next: NextFunction;
  const invokeMiddleware = (req: Request): void => {
    (staffAccessMiddleware as unknown as (request: Request, response: Response, nextFn: NextFunction) => void)(
      req,
      res as Response,
      next
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    res = {
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    next = jest.fn();
  });

  it('lets staff users through without logging', () => {
    mockIsStaffUser.mockReturnValue(true);
    const req = { path: '/docweave/templates' } as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it('turns other users away with a 404 and logs the path', () => {
    mockIsStaffUser.mockReturnValue(false);
    const req = { path: '/docweave/templates' } as unknown as Request;

    invokeMiddleware(req);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith('Not Found');
    expect(next).not.toHaveBeenCalled();
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.any(String), { path: '/docweave/templates' });
  });
});
