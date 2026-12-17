import { csrfSync } from 'csrf-sync';
import { Express, NextFunction, Request, Response } from 'express';

import { Csrf } from '@modules/csrf';

jest.mock('csrf-sync', () => {
  const csrfSynchronisedProtection = jest.fn();
  const invalidCsrfTokenError = Object.assign(new Error('invalid csrf token'), { status: 403 });
  return {
    csrfSync: jest.fn((options: { getTokenFromRequest: (req: Request) => string | undefined }) => ({
      csrfSynchronisedProtection,
      invalidCsrfTokenError,
      getTokenFromRequest: options?.getTokenFromRequest,
    })),
  };
});

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn().mockReturnValue({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }),
  },
}));

describe('Csrf', () => {
  let csrf: Csrf;
  let mockApp: Express;
  let mockUse: jest.Mock;
  let loggerInfo: jest.Mock;

  beforeEach(() => {
    mockUse = jest.fn();
    mockApp = {
      use: mockUse,
    } as unknown as Express;

    csrf = new Csrf();
    loggerInfo = csrf.logger.info as jest.Mock;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('enableFor', () => {
    it('should log that CSRF protection is being enabled', () => {
      csrf.enableFor(mockApp);

      expect(loggerInfo).toHaveBeenCalledWith('Enabling CSRF protection');
    });

    it('should call csrfSync with getTokenFromRequest that reads _csrf from req.body or x-csrf-token header', () => {
      csrf.enableFor(mockApp);

      expect(csrfSync).toHaveBeenCalledTimes(1);
      const options = (csrfSync as jest.Mock).mock.calls[0][0];
      expect(options).toHaveProperty('getTokenFromRequest');
      expect(typeof options.getTokenFromRequest).toBe('function');

      const mockReq = { body: { _csrf: 'token-from-body' } } as Request;
      expect(options.getTokenFromRequest(mockReq)).toBe('token-from-body');

      const headerTokenReq = {
        body: {},
        get: jest.fn((headerName: string) => (headerName === 'x-csrf-token' ? 'token-from-header' : undefined)),
      } as unknown as Request;
      expect(options.getTokenFromRequest(headerTokenReq)).toBe('token-from-header');

      const reqNoToken = {
        body: {},
        get: jest.fn().mockReturnValue(undefined),
      } as unknown as Request;
      expect(options.getTokenFromRequest(reqNoToken)).toBeUndefined();
    });

    it('should register middleware via app.use that runs csrfSynchronisedProtection', () => {
      csrf.enableFor(mockApp);

      const protectionMiddleware = (csrfSync as jest.Mock).mock.results[0].value.csrfSynchronisedProtection;
      protectionMiddleware.mockImplementation((_req: Request, _res: Response, next: NextFunction) => next());
      const next = jest.fn();
      mockUse.mock.calls[0][0]({}, {}, next);

      expect(protectionMiddleware).toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(undefined);
    });

    it('should register a second middleware that exposes csrfToken to res.locals', () => {
      csrf.enableFor(mockApp);

      expect(mockUse).toHaveBeenCalledTimes(2);
      const localsMiddleware = mockUse.mock.calls[1][0];
      expect(localsMiddleware).toEqual(expect.any(Function));
    });
  });

  describe('a form posted after the session ended (HDPI-10427)', () => {
    const run = (
      req: Partial<Request>,
      failWith?: 'invalid' | Error,
      headers: Record<string, string> = { 'sec-fetch-mode': 'navigate', cookie: 'a=b; pcs_session=s%3Aabc' }
    ) => {
      csrf.enableFor(mockApp);
      const sync = (csrfSync as jest.Mock).mock.results[0].value;
      const error = failWith === 'invalid' ? sync.invalidCsrfTokenError : failWith;
      sync.csrfSynchronisedProtection.mockImplementation((_req: Request, _res: Response, next: NextFunction) =>
        next(error)
      );
      const res = { redirect: jest.fn() } as unknown as Response;
      const next = jest.fn();
      mockUse.mock.calls[0][0](
        { method: 'POST', get: (name: string) => headers[name], path: '/p', originalUrl: '/p?index=1', ...req },
        res,
        next
      );
      return { res, next, error };
    };

    it('opens the page again when there is no signed-in user, so they are asked to sign in', () => {
      const { res, next } = run({ session: {} as Request['session'] }, 'invalid');

      expect(res.redirect).toHaveBeenCalledWith(303, '/p?index=1');
      expect(next).not.toHaveBeenCalled();
    });

    it('refuses a request that carried no session cookie, which sending it back to sign in could loop on', () => {
      const { res, next, error } = run({ session: {} as Request['session'] }, 'invalid', {
        'sec-fetch-mode': 'navigate',
        cookie: 'other=1',
      });

      expect(res.redirect).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(error);
    });

    it('only sends the user back to a page on this site', () => {
      const { res } = run({ session: {} as Request['session'], originalUrl: '//evil.example/x' }, 'invalid');

      expect(res.redirect).toHaveBeenCalledWith(303, '/');
    });

    it('still refuses a signed-in user whose token does not match', () => {
      const { res, next, error } = run({ session: { user: {} } as unknown as Request['session'] }, 'invalid');

      expect(res.redirect).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(error);
    });

    it("still refuses a script's request, such as a file upload", () => {
      const { res, next, error } = run({ session: {} as Request['session'] }, 'invalid', { 'sec-fetch-mode': 'cors' });

      expect(res.redirect).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(error);
    });

    it('refuses a request without fetch metadata unless it asks for HTML', () => {
      const session = {} as Request['session'];
      expect(
        run({ session }, 'invalid', { accept: '*/*', cookie: 'pcs_session=x' }).res.redirect
      ).not.toHaveBeenCalled();
      jest.clearAllMocks();
      mockUse.mockClear();
      expect(
        run({ session }, 'invalid', { accept: 'text/html,*/*', cookie: 'pcs_session=x' }).res.redirect
      ).toHaveBeenCalledWith(303, '/p?index=1');
    });

    it('passes on any other error', () => {
      const other = new Error('other');
      const { res, next } = run({ session: {} as Request['session'] }, other);

      expect(res.redirect).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(other);
    });
  });

  describe('locals middleware (csrf token in views)', () => {
    it('should set res.locals.csrfToken when req.csrfToken is a function', () => {
      csrf.enableFor(mockApp);
      const localsMiddleware = mockUse.mock.calls[1][0] as (req: Request, res: Response, next: NextFunction) => void;

      const mockCsrfToken = jest.fn().mockReturnValue('generated-token');
      const req = { csrfToken: mockCsrfToken } as unknown as Request;
      const res = { locals: {} } as unknown as Response;
      const next = jest.fn();

      localsMiddleware(req, res, next);

      expect(mockCsrfToken).toHaveBeenCalled();
      expect(res.locals.csrfToken).toBe('generated-token');
      expect(next).toHaveBeenCalled();
    });

    it('should call next without setting csrfToken when req.csrfToken is not a function', () => {
      csrf.enableFor(mockApp);
      const localsMiddleware = mockUse.mock.calls[1][0] as (req: Request, res: Response, next: NextFunction) => void;

      const req = { csrfToken: undefined } as unknown as Request;
      const res = { locals: {} } as unknown as Response;
      const next = jest.fn();

      localsMiddleware(req, res, next);

      expect(res.locals).not.toHaveProperty('csrfToken');
      expect(next).toHaveBeenCalled();
    });

    it('should log and call next with the error when req.csrfToken throws', () => {
      csrf.enableFor(mockApp);
      const localsMiddleware = mockUse.mock.calls[1][0] as (req: Request, res: Response, next: NextFunction) => void;

      const error = new Error('csrf token failure');
      const req = {
        csrfToken: jest.fn(() => {
          throw error;
        }),
      } as unknown as Request;
      const res = { locals: {} } as unknown as Response;
      const next = jest.fn();

      localsMiddleware(req, res, next);

      expect(csrf.logger.error).toHaveBeenCalledWith('Error getting CSRF token', {
        error: 'csrf token failure',
      });
      expect(next).toHaveBeenCalledWith(error);
    });

    it('should call next when req has no csrfToken property', () => {
      csrf.enableFor(mockApp);
      const localsMiddleware = mockUse.mock.calls[1][0] as (req: Request, res: Response, next: NextFunction) => void;

      const req = {} as Request;
      const res = { locals: {} } as unknown as Response;
      const next = jest.fn();

      localsMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });
});
