import config from 'config';
import { Application, NextFunction, Request, Response } from 'express';
import { Session } from 'express-session';
import * as jose from 'jose';
import { UserInfoResponse } from 'openid-client';

import { oidcMiddleware } from '../../../main/middleware/oidc';
import type { OIDCModule } from '../../../main/modules/oidc';

interface CustomSession extends Session {
  user?: UserInfoResponse & {
    accessToken: string;
    idToken: string;
    refreshToken: string;
    uid?: string;
  };
  ccdCase?: unknown;
  returnTo?: string;
}

jest.mock('config');
jest.mock('jose');
jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn().mockReturnValue({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }),
  },
}));
jest.mock('@modules/redisLock', () => ({
  withRedisLock: jest.fn(async (_redis: unknown, _key: string, _options: unknown, fn: () => Promise<unknown>) => fn()),
  RedisLockTimeoutError: class extends Error {},
}));

// Create a minimal mock i18n object to satisfy type requirements
const createMockI18n = () => {
  return {
    language: 'en',
    languages: ['en'],
    changeLanguage: jest.fn(),
    getFixedT: jest.fn(),
    t: jest.fn(),
  } as unknown as import('i18next').i18n;
};

describe('oidcMiddleware', () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let nextFunction: NextFunction;
  let mockOidcModule: Partial<OIDCModule>;

  const createValidToken = (expirySeconds: number): string => {
    const exp = Math.floor(Date.now() / 1000) + expirySeconds;
    // Create a minimal JWT-like structure (header.payload.signature)
    const payload = Buffer.from(JSON.stringify({ exp, sub: 'test-user' })).toString('base64url');
    return `header.${payload}.signature`;
  };

  beforeEach(() => {
    jest.clearAllMocks();

    (config.get as jest.Mock).mockImplementation((key: string, defaultValue?: unknown) => {
      if (key === 'oidc.accessTokenEarlyRefreshSeconds') {
        return 30;
      }
      return defaultValue;
    });

    mockOidcModule = {
      refreshUserTokens: jest.fn(),
    };

    const mockSession: Partial<Session> & { save: Session['save'] } = {
      id: 'test-session',
      cookie: {
        secure: false,
        originalMaxAge: 3600000,
        maxAge: 3600000,
        httpOnly: true,
        path: '/',
      },
      regenerate: jest.fn(),
      destroy: jest.fn(),
      reload: jest.fn(function (cb: (err?: unknown) => void) {
        cb();
        return mockSession as Session;
      }) as Session['reload'],
      save: jest.fn(function (callback?: (err: unknown) => void) {
        if (callback) {
          callback(undefined);
        }
        return mockSession as Session;
      }) as Session['save'],
      touch: jest.fn(),
      resetMaxAge: jest.fn(),
    };

    mockRequest = {
      sessionID: 'test-session-id',
      session: mockSession as Request['session'],
      app: {
        locals: {
          nunjucksEnv: {
            addGlobal: jest.fn(),
          },
          oidc: mockOidcModule as OIDCModule,
          redisClient: {} as never,
        },
      } as unknown as Application,
      i18n: createMockI18n(),
      t: jest.fn((key: string) => key) as unknown as import('i18next').TFunction,
      language: 'en',
      originalUrl: '/test-path',
    };
    mockResponse = {
      redirect: jest.fn(),
      locals: {},
    };
    nextFunction = jest.fn();
  });

  it('should call next() when user is present in session with valid token (AC05)', async () => {
    const validToken = createValidToken(3600); // Valid for 1 hour
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: validToken,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: 'test-user',
    });

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(nextFunction).toHaveBeenCalled();
    expect(mockResponse.redirect).not.toHaveBeenCalled();
    expect(mockOidcModule.refreshUserTokens).not.toHaveBeenCalled();
    expect(mockResponse.locals?.user).toBe((mockRequest.session as CustomSession).user);
  });

  it('should redirect to /login when user is not present in session', async () => {
    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
    expect(nextFunction).not.toHaveBeenCalled();
    expect((mockRequest.session as CustomSession).returnTo).toBe('/test-path');
  });

  it('should redirect to /login when session is undefined', async () => {
    mockRequest.session = undefined;
    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('should detect expired token and refresh successfully (AC01, AC02)', async () => {
    const expiredToken = createValidToken(-60); // Expired 60 seconds ago
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: expiredToken,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({
      exp: Math.floor(Date.now() / 1000) - 60,
      sub: 'test-user',
    });

    const newToken = createValidToken(3600);
    (mockOidcModule.refreshUserTokens as jest.Mock).mockResolvedValue({
      accessToken: newToken,
      refreshToken: 'new-refresh-token',
      idToken: 'new-id-token',
      accessTokenExp: Math.floor(Date.now() / 1000) + 3600,
    });

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockOidcModule.refreshUserTokens).toHaveBeenCalledWith('refresh-token');
    expect((mockRequest.session as CustomSession).user?.accessToken).toBe(newToken);
    expect((mockRequest.session as CustomSession).user?.refreshToken).toBe('new-refresh-token');
    expect(nextFunction).toHaveBeenCalled();
    expect(mockResponse.redirect).not.toHaveBeenCalled();
  });

  it('should redirect to login when refresh fails (AC03)', async () => {
    const expiredToken = createValidToken(-60);
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: expiredToken,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({
      exp: Math.floor(Date.now() / 1000) - 60,
      sub: 'test-user',
    });

    (mockOidcModule.refreshUserTokens as jest.Mock).mockRejectedValue(new Error('Refresh token invalid'));

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockOidcModule.refreshUserTokens).toHaveBeenCalled();
    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
    expect((mockRequest.session as CustomSession).user).toBeUndefined();
    expect((mockRequest.session as CustomSession).ccdCase).toBeUndefined();
    expect((mockRequest.session as CustomSession).returnTo).toBe('/test-path');
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('should redirect to login when refresh token is missing', async () => {
    const expiredToken = createValidToken(-60);
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: expiredToken,
      idToken: 'id-token',
      refreshToken: undefined as unknown as string,
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({
      exp: Math.floor(Date.now() / 1000) - 60,
      sub: 'test-user',
    });

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockOidcModule.refreshUserTokens).not.toHaveBeenCalled();
    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
    expect((mockRequest.session as CustomSession).user).toBeUndefined();
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('should handle token near expiry (within buffer)', async () => {
    const nearExpiryToken = createValidToken(20); // Expires in 20 seconds (within 30s buffer)
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: nearExpiryToken,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({
      exp: Math.floor(Date.now() / 1000) + 20,
      sub: 'test-user',
    });

    const newToken = createValidToken(3600);
    (mockOidcModule.refreshUserTokens as jest.Mock).mockResolvedValue({
      accessToken: newToken,
      refreshToken: 'new-refresh-token',
      accessTokenExp: Math.floor(Date.now() / 1000) + 3600,
    });

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockOidcModule.refreshUserTokens).toHaveBeenCalled();
    expect(nextFunction).toHaveBeenCalled();
  });

  it('should handle token decode failure gracefully', async () => {
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: 'invalid-token',
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockImplementation(() => {
      throw new Error('Invalid token');
    });

    const newToken = createValidToken(3600);
    (mockOidcModule.refreshUserTokens as jest.Mock).mockResolvedValue({
      accessToken: newToken,
      refreshToken: 'new-refresh-token',
      accessTokenExp: Math.floor(Date.now() / 1000) + 3600,
    });

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(mockOidcModule.refreshUserTokens).toHaveBeenCalled();
    expect(nextFunction).toHaveBeenCalled();
  });

  it('coordinates refresh via the Redis lock keyed by session id', async () => {
    const { withRedisLock } = jest.requireMock('@modules/redisLock');
    const expiredToken = createValidToken(-60);
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: expiredToken,
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({
      exp: Math.floor(Date.now() / 1000) - 60,
      sub: 'test-user',
    });

    (mockOidcModule.refreshUserTokens as jest.Mock).mockResolvedValue({
      accessToken: createValidToken(3600),
      refreshToken: 'new-refresh-token',
      accessTokenExp: Math.floor(Date.now() / 1000) + 3600,
    });

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(withRedisLock).toHaveBeenCalledWith(
      expect.anything(),
      'pcs:oidc-refresh:test-session-id',
      expect.objectContaining({ ttlMs: expect.any(Number), waitTimeoutMs: expect.any(Number) }),
      expect.any(Function)
    );
  });

  const callMiddleware = () =>
    oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

  const stubReloadReplacesSession = (reloadedUser: CustomSession['user'] | undefined) => {
    const staleSession = mockRequest.session as CustomSession;
    const reloaded = { ...staleSession, user: reloadedUser, save: jest.fn((cb?: (err?: unknown) => void) => cb?.()) };
    (staleSession.reload as jest.Mock).mockImplementation((cb: (err?: unknown) => void) => {
      mockRequest.session = reloaded as unknown as Request['session'];
      cb();
    });
    return { staleSession, reloaded };
  };

  it('adopts the freshly-refreshed session via reload and does not write the stale snapshot', async () => {
    const freshToken = createValidToken(3600);
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-60),
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };
    (jose.decodeJwt as jest.Mock).mockImplementation((token: string) =>
      token === freshToken
        ? { exp: Math.floor(Date.now() / 1000) + 3600, sub: 'test-user' }
        : { exp: Math.floor(Date.now() / 1000) - 60, sub: 'test-user' }
    );
    const freshUser = { sub: '123', uid: 'test-uid', accessToken: freshToken, idToken: 'id', refreshToken: 'r2' };
    const { staleSession, reloaded } = stubReloadReplacesSession(freshUser);
    const staleUser = staleSession.user;

    await callMiddleware();

    expect(mockOidcModule.refreshUserTokens).not.toHaveBeenCalled();
    expect(staleSession.user).toBe(staleUser);
    expect(staleSession.save).not.toHaveBeenCalled();
    expect(reloaded.save).not.toHaveBeenCalled();
    expect(mockResponse.locals?.user).toBe(freshUser);
    expect(nextFunction).toHaveBeenCalled();
  });

  it('refreshes with the refresh token from the reloaded session, not the stale snapshot', async () => {
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-60),
      idToken: 'id-token',
      refreshToken: 'stale-refresh-token',
    };
    (jose.decodeJwt as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) - 60, sub: 'test-user' });
    const rotatedUser = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-30),
      idToken: 'id-token',
      refreshToken: 'rotated-refresh-token',
    };
    const { reloaded } = stubReloadReplacesSession(rotatedUser);
    const newToken = createValidToken(3600);
    (mockOidcModule.refreshUserTokens as jest.Mock).mockResolvedValue({
      accessToken: newToken,
      refreshToken: 'newest-refresh-token',
    });

    await callMiddleware();

    expect(mockOidcModule.refreshUserTokens).toHaveBeenCalledWith('rotated-refresh-token');
    expect(reloaded.save).toHaveBeenCalled();
    expect((mockRequest.session as CustomSession).user?.accessToken).toBe(newToken);
    expect(mockResponse.locals?.user).toBe((mockRequest.session as CustomSession).user);
    expect(nextFunction).toHaveBeenCalled();
  });

  it('redirects to login without refreshing or saving the user when the session was destroyed', async () => {
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-60),
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };
    (jose.decodeJwt as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) - 60, sub: 'test-user' });
    const session = mockRequest.session as CustomSession;
    (session.reload as jest.Mock).mockImplementation((cb: (err?: unknown) => void) =>
      cb(new Error('failed to load session'))
    );
    (session.save as jest.Mock).mockImplementation((cb?: (err?: unknown) => void) => {
      expect(session.user).toBeUndefined();
      cb?.();
    });

    await callMiddleware();

    expect(mockOidcModule.refreshUserTokens).not.toHaveBeenCalled();
    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('redirects to login when the reloaded session has no user', async () => {
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-60),
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };
    (jose.decodeJwt as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) - 60, sub: 'test-user' });
    stubReloadReplacesSession(undefined);

    await callMiddleware();

    expect(mockOidcModule.refreshUserTokens).not.toHaveBeenCalled();
    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('persists the refreshed tokens before releasing the lock', async () => {
    const { withRedisLock } = jest.requireMock('@modules/redisLock');
    const newAccessToken = createValidToken(3600);
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-60),
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) - 60, sub: 'test-user' });
    (mockOidcModule.refreshUserTokens as jest.Mock).mockResolvedValue({
      accessToken: newAccessToken,
      refreshToken: 'new-refresh-token',
    });

    // Record whether the session had been written to the store by the time the
    // lock body returned — releasing first would let the next holder read stale
    // tokens and refresh again with an already-rotated refresh token.
    let savedBeforeRelease = false;
    (withRedisLock as jest.Mock).mockImplementationOnce(
      async (_redis: unknown, _key: string, _options: unknown, fn: () => Promise<unknown>) => {
        await fn();
        savedBeforeRelease = ((mockRequest.session as CustomSession).save as jest.Mock).mock.calls.length > 0;
      }
    );

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect(savedBeforeRelease).toBe(true);
    expect((mockRequest.session as CustomSession).user?.accessToken).toBe(newAccessToken);
  });

  describe('when the lock wait times out', () => {
    const arrangeTimeout = () => {
      const { withRedisLock, RedisLockTimeoutError } = jest.requireMock('@modules/redisLock');
      (mockRequest.session as CustomSession).user = {
        sub: '123',
        uid: 'test-uid',
        accessToken: createValidToken(-60),
        idToken: 'id-token',
        refreshToken: 'refresh-token',
      };
      (jose.decodeJwt as jest.Mock).mockImplementation((token: string) => ({
        exp: Math.floor(Date.now() / 1000) + (token.includes('valid') ? 3600 : -60),
      }));
      (withRedisLock as jest.Mock).mockRejectedValueOnce(new RedisLockTimeoutError('lock timed out'));
    };

    it('reloads the session and continues when the token is still valid', async () => {
      arrangeTimeout();
      const reloadedUser = {
        sub: '123',
        uid: 'test-uid',
        accessToken: 'valid.token',
        idToken: 'id',
        refreshToken: 'r2',
      };
      const { staleSession } = stubReloadReplacesSession(reloadedUser);

      await callMiddleware();

      expect(staleSession.reload).toHaveBeenCalled();
      expect(nextFunction).toHaveBeenCalled();
      expect(mockResponse.redirect).not.toHaveBeenCalled();
      expect(mockResponse.locals?.user).toBe(reloadedUser);
    });

    it('redirects to login without deleting tokens when the token has expired', async () => {
      arrangeTimeout();
      const { reloaded } = stubReloadReplacesSession({
        sub: '123',
        uid: 'test-uid',
        accessToken: 'expired.token',
        idToken: 'id',
        refreshToken: 'r2',
      });

      await callMiddleware();

      expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
      expect(nextFunction).not.toHaveBeenCalled();
      expect(reloaded.user).toBeDefined();
    });

    it('redirects to login when the reload fails', async () => {
      arrangeTimeout();
      ((mockRequest.session as CustomSession).reload as jest.Mock).mockImplementation((cb: (err?: unknown) => void) =>
        cb(new Error('failed to load session'))
      );

      await callMiddleware();

      expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
      expect(nextFunction).not.toHaveBeenCalled();
    });
  });

  it('signs the user out when the refresh itself fails', async () => {
    const { withRedisLock } = jest.requireMock('@modules/redisLock');
    (mockRequest.session as CustomSession).user = {
      sub: '123',
      uid: 'test-uid',
      accessToken: createValidToken(-60),
      idToken: 'id-token',
      refreshToken: 'refresh-token',
    };

    (jose.decodeJwt as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) - 60, sub: 'test-user' });
    (withRedisLock as jest.Mock).mockRejectedValueOnce(new Error('IDAM rejected the refresh token'));

    await oidcMiddleware(
      mockRequest as Request & { i18n: import('i18next').i18n; t: import('i18next').TFunction },
      mockResponse as Response,
      nextFunction
    );

    expect((mockRequest.session as CustomSession).user).toBeUndefined();
    expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
  });
});
