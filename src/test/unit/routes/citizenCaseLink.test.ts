const mockLogger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
};

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

const mockOidcMiddleware = jest.fn((_req, _res, next) => next());
jest.mock('../../../main/middleware/oidc', () => ({
  oidcMiddleware: mockOidcMiddleware,
}));

const mockAccessCodeRateLimiter = jest.fn((_req, _res, next) => next());
const mockMarkAccessCodeRejected = jest.fn();
jest.mock('../../../main/middleware/accessCodeRateLimit', () => ({
  accessCodeRateLimit: jest.fn(() => mockAccessCodeRateLimiter),
  markAccessCodeRejected: (...args: unknown[]) => mockMarkAccessCodeRejected(...args),
}));

const mockValidateAccessCode = jest.fn();
jest.mock('@services/pcsApi/pcsApiService', () => ({
  validateAccessCode: mockValidateAccessCode,
}));

const mockSafeRedirect303 = jest.fn();
jest.mock('@utils/safeRedirect', () => ({
  safeRedirect303: mockSafeRedirect303,
}));

const mockIsRespondToClaimEnabledForUser = jest.fn().mockResolvedValue(true);
jest.mock('@utils/isRespondToClaimEnabledForUser', () => ({
  isRespondToClaimEnabledForUser: (...args: unknown[]) => mockIsRespondToClaimEnabledForUser(...args),
}));

// Translate from the real accessCode locale files, in the language set by mockLanguage.
let mockLanguage: 'en' | 'cy' = 'en';
jest.mock('@modules/i18n', () => ({
  getTranslationFunction: jest.fn(() => {
    const errors = require(`../../../main/assets/locales/${mockLanguage}/accessCode.json`).errors as Record<
      string,
      string
    >;
    return ((key: string) => errors[key.replace('accessCode:errors.', '')] ?? key) as import('i18next').TFunction;
  }),
}));

import type { Application, Request, Response } from 'express';

import citizenCaseLinkRoutes from '@routes/citizenCaseLink';

describe('citizenCaseLink routes', () => {
  let app: Application;
  let mockGet: jest.Mock;
  let mockPost: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockLanguage = 'en';
    mockIsRespondToClaimEnabledForUser.mockResolvedValue(true);

    mockGet = jest.fn();
    mockPost = jest.fn();

    app = {
      get: mockGet,
      post: mockPost,
    } as unknown as Application;

    citizenCaseLinkRoutes(app);
  });

  describe('GET /access-your-case', () => {
    it('should render the form', async () => {
      const handler = mockGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      const req = { i18n: { loadNamespaces: jest.fn().mockResolvedValue(undefined) } } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith('accessCode', {
        errors: {},
        errorList: [],
        claimNumber: '',
        accessCode: '',
        respondToClaimBlocked: false,
        blockedMessage: undefined,
        showBanner: true,
      });
    });

    it('should render blocked message when respond-to-claim flag is off', async () => {
      mockIsRespondToClaimEnabledForUser.mockResolvedValueOnce(false);

      const handler = mockGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      const req = { i18n: { loadNamespaces: jest.fn().mockResolvedValue(undefined) } } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({
          respondToClaimBlocked: true,
          blockedMessage: 'The option to respond to a claim is not available at the moment.',
          errorList: [
            {
              text: 'The option to respond to a claim is not available at the moment.',
            },
          ],
          showBanner: false,
        })
      );
    });
  });

  describe('POST /access-your-case', () => {
    it('should render blocked message when respond-to-claim flag is off without calling validateAccessCode', async () => {
      mockIsRespondToClaimEnabledForUser.mockResolvedValueOnce(false);

      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: 'ABCD12345678' },
        session: { user: { accessToken: 'mock-token' } },
        i18n: { loadNamespaces: jest.fn().mockResolvedValue(undefined) },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockValidateAccessCode).not.toHaveBeenCalled();
      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({
          respondToClaimBlocked: true,
          claimNumber: '1234567890123456',
          accessCode: 'ABCD12345678',
        })
      );
    });

    it('should return 401 when no access token in session', async () => {
      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: 'ABCD12345678' },
        session: {},
      } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.render).toHaveBeenCalledWith('error', { error: 'Authentication required' });
    });

    it('should show error when claim number is missing', async () => {
      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '', accessCode: 'ABCD12345678' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({
          errors: expect.objectContaining({ claimNumber: expect.any(Object) }),
          showBanner: false,
        })
      );
    });

    it('should show error when access code is missing', async () => {
      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: '' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({ errors: expect.objectContaining({ accessCode: expect.any(Object) }) })
      );
    });

    it('should show error when access code length is wrong', async () => {
      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: 'ABCD' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({
          errors: expect.objectContaining({ accessCode: { text: 'Access code must be 12 characters' } }),
        })
      );
    });

    it('should redirect to dashboard on successful validation', async () => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: true });

      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: 'ABCD12345678' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, '/case/1234567890123456/dashboard', '/', ['/case']);
    });

    it('should strip hyphens from claim number before validating', async () => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: true });

      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234-5678-9012-3456', accessCode: 'ABCD12345678' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockValidateAccessCode).toHaveBeenCalledWith('mock-token', '1234567890123456', 'ABCD12345678');
    });

    it('should show field error on validation failure', async () => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: false, error: 'mismatch' });

      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: 'ABCD12345678' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({
          errors: expect.objectContaining({ accessCode: expect.any(Object) }),
          showBanner: false,
        })
      );
    });

    it('should show error when validation throws', async () => {
      mockValidateAccessCode.mockRejectedValueOnce(new Error('Network error'));

      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;

      const req = {
        body: { claimNumber: '1234567890123456', accessCode: 'ABCD12345678' },
        session: { user: { accessToken: 'mock-token' } },
      } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.render).toHaveBeenCalledWith(
        'accessCode',
        expect.objectContaining({ errors: expect.objectContaining({ claimNumber: expect.any(Object) }) })
      );
    });
  });

  describe('POST /access-your-case attempt limit', () => {
    const post = async (body: Record<string, string>): Promise<Response> => {
      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;
      const req = { body, session: { user: { accessToken: 'mock-token' } } } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;
      await handler(req, res);
      return res;
    };

    it('checks the limit after sign-in and before the claim number and access code are checked', () => {
      const [path, signIn, limiter] = mockPost.mock.calls[0];

      expect(path).toBe('/access-your-case');
      expect(signIn).toBe(mockOidcMiddleware);
      expect(limiter).toBe(mockAccessCodeRateLimiter);
    });

    it.each(['not_found', 'expired', 'already_used', 'mismatch'])(
      'counts an attempt pcs-api turns down as %s',
      async error => {
        mockValidateAccessCode.mockResolvedValueOnce({ valid: false, error });

        const res = await post({ claimNumber: '1234567890123456', accessCode: 'ABCD12345678' });

        expect(mockMarkAccessCodeRejected).toHaveBeenCalledWith(res);
      }
    );

    it('shows the lockout page, without counting the attempt, when pcs-api has reached its own limit', async () => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: false, error: 'too_many_attempts', retryAfter: '600' });

      await expect(post({ claimNumber: '1234567890123456', accessCode: 'ABCD12345678' })).rejects.toMatchObject({
        status: 429,
        retryAfter: '600',
      });
      expect(mockMarkAccessCodeRejected).not.toHaveBeenCalled();
    });

    it('does not count an attempt pcs-api could not check', async () => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: false, error: 'unknown' });

      await post({ claimNumber: '1234567890123456', accessCode: 'ABCD12345678' });

      expect(mockMarkAccessCodeRejected).not.toHaveBeenCalled();
    });

    it('does not count an attempt when the call to pcs-api fails', async () => {
      mockValidateAccessCode.mockRejectedValueOnce(new Error('Network error'));

      await post({ claimNumber: '1234567890123456', accessCode: 'ABCD12345678' });

      expect(mockMarkAccessCodeRejected).not.toHaveBeenCalled();
    });

    it('does not count a successful link', async () => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: true });

      await post({ claimNumber: '1234567890123456', accessCode: 'ABCD12345678' });

      expect(mockMarkAccessCodeRejected).not.toHaveBeenCalled();
    });

    it('does not count a form error, which never reaches pcs-api', async () => {
      await post({ claimNumber: '1234567890123456', accessCode: 'ABCD' });

      expect(mockValidateAccessCode).not.toHaveBeenCalled();
      expect(mockMarkAccessCodeRejected).not.toHaveBeenCalled();
    });
  });

  describe('POST /access-your-case in Welsh', () => {
    const post = async (body: Record<string, string>) => {
      const handler = mockPost.mock.calls[0][3] as (req: Request, res: Response) => Promise<void>;
      const req = { body, session: { user: { accessToken: 'mock-token' } } } as unknown as Request;
      const res = { render: jest.fn() } as unknown as Response;
      await handler(req, res);
      return (res.render as jest.Mock).mock.calls[0][1];
    };

    beforeEach(() => {
      mockLanguage = 'cy';
    });

    const cyErrors = require('../../../main/assets/locales/cy/accessCode.json').errors as Record<string, string>;

    it('shows field validation errors from the Welsh locale file', async () => {
      const view = await post({ claimNumber: '', accessCode: 'ABCD' });

      expect(view.errors).toEqual({
        claimNumber: { text: cyErrors.claimNumberRequired },
        accessCode: { text: cyErrors.accessCodeLength },
      });
      expect(view.errorList.map((e: { text: string }) => e.text)).toEqual([
        cyErrors.claimNumberRequired,
        cyErrors.accessCodeLength,
      ]);
    });

    it.each([
      ['not_found', 'claimNotFound'],
      ['expired', 'accessCodeExpired'],
      ['already_used', 'accessCodeAlreadyUsed'],
      ['mismatch', 'accessCodeMismatch'],
      ['unknown', 'claimNotFound'],
    ])('shows the Welsh locale message for the %s result', async (error, key) => {
      mockValidateAccessCode.mockResolvedValueOnce({ valid: false, error });

      const view = await post({ claimNumber: '1234567890123456', accessCode: 'ABCD12345678' });

      expect((view.errors.claimNumber ?? view.errors.accessCode).text).toBe(cyErrors[key]);
    });
  });
});
