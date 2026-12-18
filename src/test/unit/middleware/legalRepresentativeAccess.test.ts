import type { NextFunction, Request, Response } from 'express';

const mockIsLegalRepresentativeUser = jest.fn();

jest.mock('../../../main/steps/utils', () => ({
  isLegalRepresentativeUser: (...args: unknown[]) => mockIsLegalRepresentativeUser(...args),
}));

const mockLogger = { warn: jest.fn() };

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

import { legalRepresentativeAccessMiddleware } from '../../../main/middleware/legalRepresentativeAccess';

describe('legalRepresentativeAccessMiddleware', () => {
  let res: Partial<Response>;
  let next: NextFunction;
  const invokeMiddleware = (req: Request): void => {
    (
      legalRepresentativeAccessMiddleware as unknown as (
        request: Request,
        response: Response,
        nextFn: NextFunction
      ) => void
    )(req, res as Response, next);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    res = {
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    next = jest.fn();
  });

  it('allows non-legalrep users through any path', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(false);
    const req = { path: '/dashboard' } as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('allows legalrep users to access respond-to-claim paths', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = { path: '/case/1234567890123456/respond-to-claim/start-now' } as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
  });

  it('allows legalrep users to access view-documents paths', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = {
      path: '/case/1234567890123456/view-documents/c94fb947-7998-4beb-89a4-b3e6f71a3428',
    } as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
  });

  it('allows legalrep users to access case event paths', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = { path: '/cases/1234567890123456/event/123' } as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
  });

  it.each(['/accessibility', '/privacy-policy', '/cookies', '/terms-and-conditions', '/get-help'])(
    'allows legalrep users to access the footer page at %s',
    path => {
      mockIsLegalRepresentativeUser.mockReturnValue(true);
      const req = { path } as unknown as Request;

      invokeMiddleware(req);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    }
  );

  it('allows legalrep users to keep their session alive', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = { path: '/active' } as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it('blocks legalrep users from non-allowed paths', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = { path: '/dashboard' } as unknown as Request;

    invokeMiddleware(req);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith('Not Found');
    expect(next).not.toHaveBeenCalled();
  });

  it('logs the path when it turns a legalrep user away', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = { path: '/dashboard' } as unknown as Request;

    invokeMiddleware(req);

    expect(mockLogger.warn).toHaveBeenCalledWith(expect.any(String), { path: '/dashboard' });
  });

  it('blocks legalrep users from access-code paths', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(true);
    const req = { path: '/case/1234567890123456/access-code' } as unknown as Request;

    invokeMiddleware(req);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith('Not Found');
    expect(next).not.toHaveBeenCalled();
  });
});
