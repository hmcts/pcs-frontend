import config from 'config';
import { Express, NextFunction, Request, Response } from 'express';
import * as jose from 'jose';
import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  buildEndSessionUrl,
  calculatePKCECodeChallenge,
  customFetch,
  discovery,
  fetchUserInfo,
  randomNonce,
  randomPKCECodeVerifier,
  refreshTokenGrant,
} from 'openid-client';

import { OIDCAuthenticationError, OIDCCallbackError, OIDCModule } from '../../../../main/modules/oidc';
import { describeCause } from '../../../../main/modules/oidc/oidc';

import { Logger } from '@modules/logger';

jest.mock('config');
jest.mock('jose');
const mockGetLaunchDarklyFlag = jest.fn();
jest.mock('../../../../main/utils/getLaunchDarklyFlag', () => ({
  getLaunchDarklyFlag: (...args: unknown[]) => mockGetLaunchDarklyFlag(...args),
}));
jest.mock('openid-client', () => ({
  customFetch: Symbol('customFetch'),
  allowInsecureRequests: jest.fn(),
  discovery: jest.fn(),
  randomPKCECodeVerifier: jest.fn(),
  randomNonce: jest.fn(),
  calculatePKCECodeChallenge: jest.fn(),
  buildAuthorizationUrl: jest.fn(),
  authorizationCodeGrant: jest.fn(),
  fetchUserInfo: jest.fn(),
  buildEndSessionUrl: jest.fn(),
  refreshTokenGrant: jest.fn(),
}));
jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn().mockReturnValue({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }),
  },
}));

describe('OIDCModule', () => {
  let oidcModule: OIDCModule;
  let mockApp: Express;
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let mockNext: NextFunction;

  const createMockSession = (overrides = {}) => ({
    id: 'test-session-id',
    cookie: {
      originalMaxAge: 3600000,
      expires: new Date(),
      secure: false,
      httpOnly: true,
      path: '/',
      sameSite: 'lax' as const,
    },
    regenerate: jest.fn(),
    destroy: jest.fn(),
    reload: jest.fn(),
    save: jest.fn(),
    touch: jest.fn(),
    resetMaxAge: jest.fn(),
    codeVerifier: undefined,
    nonce: undefined,
    user: undefined,
    ...overrides,
  });

  const regeneratingSession = (overrides = {}) =>
    createMockSession({
      regenerate: jest.fn().mockImplementation(function (callback) {
        mockRequest.session = createMockSession({
          id: 'regenerated-session-id',
          save: jest.fn().mockImplementation(function (saved) {
            saved(null);
          }),
        });
        callback(null);
      }),
      ...overrides,
    });

  beforeEach(() => {
    jest.clearAllMocks();

    (config.get as jest.Mock).mockImplementation((key: string) => {
      if (key === 'oidc') {
        return {
          issuer: 'http://test-issuer',
          clientId: 'test-client-id',
          redirectUri: 'http://localhost:3000/oauth2/callback',
          scope: 'openid profile',
        };
      }
      if (key === 'secrets.pcs.pcs-frontend-idam-secret') {
        return 'test-secret';
      }
      if (key === 'xui.uri') {
        return 'https://manage-case.aat.platform.hmcts.net';
      }
      if (key === 'session.cookieName') {
        return 'pcs_session';
      }
      if (key === 'node-env') {
        return 'development';
      }
      return undefined;
    });

    (config.has as jest.Mock).mockImplementation((key: string) => key === 'xui.uri');

    (discovery as jest.Mock).mockResolvedValue({
      serverMetadata: () => ({
        token_endpoint: 'http://test-issuer/token',
        supportsPKCE: () => true,
      }),
    });

    oidcModule = new OIDCModule();
    mockApp = {
      get: jest.fn(),
      set: jest.fn(),
      use: jest.fn(),
      locals: {
        nunjucksEnv: {
          addGlobal: jest.fn(),
        },
      },
    } as unknown as Express;
    mockRequest = {
      session: createMockSession(),
      sessionID: 'test-session-id',
      cookies: { pcs_session: 's:test-session-id.signature' },
      protocol: 'http',
      get: jest.fn().mockReturnValue('localhost:3000'),
      originalUrl: '/oauth2/callback?code=test_code',
    };
    mockResponse = {
      redirect: jest.fn(),
    };
    mockNext = jest.fn();
  });

  describe('constructor', () => {
    it('should create an instance and call setupClient', () => {
      expect(oidcModule).toBeInstanceOf(OIDCModule);
      expect(discovery).toHaveBeenCalled();
    });
  });

  describe('getCurrentUrl', () => {
    it('should return correct URL from request', () => {
      const mockReq = {
        protocol: 'https',
        get: jest.fn().mockReturnValue('example.com'),
        originalUrl: '/test/path?param=value',
      } as unknown as Request;

      const result = OIDCModule.getCurrentUrl(mockReq);

      expect(result.href).toBe('https://example.com/test/path?param=value');
      expect(mockReq.get).toHaveBeenCalledWith('host');
    });

    it('should handle different protocols and hosts', () => {
      const mockReq = {
        protocol: 'http',
        get: jest.fn().mockReturnValue('localhost:3000'),
        originalUrl: '/auth/callback',
      } as unknown as Request;

      const result = OIDCModule.getCurrentUrl(mockReq);

      expect(result.href).toBe('http://localhost:3000/auth/callback');
    });
  });

  describe('setupClient', () => {
    it('should successfully setup the OIDC client', async () => {
      await oidcModule['setupClient']();

      expect(discovery).toHaveBeenCalledWith(
        expect.any(URL),
        'test-client-id',
        'test-secret',
        undefined,
        expect.objectContaining({ [customFetch]: expect.any(Function) })
      );
    });

    describe('reading the discovery document', () => {
      const discoveryFetch = async () => {
        await oidcModule['setupClient']();
        return (discovery as jest.Mock).mock.calls[0][4][customFetch] as (
          url: string,
          options: object
        ) => Promise<globalThis.Response>;
      };

      afterEach(() => jest.restoreAllMocks());

      it('names the configured issuer when IDAM discovery names another', async () => {
        jest.spyOn(global, 'fetch').mockResolvedValue(
          new globalThis.Response(
            JSON.stringify({
              issuer: 'https://hmcts-access.aat.platform.hmcts.net/o',
              token_endpoint: 'http://t/token',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        );

        const response = await (await discoveryFetch())('http://test-issuer/.well-known/openid-configuration', {});

        expect(await response.json()).toEqual({ issuer: 'http://test-issuer/', token_endpoint: 'http://t/token' });
        expect(response.headers.get('content-type')).toBe('application/json');
      });

      it('passes every other response through unchanged', async () => {
        const tokenResponse = new globalThis.Response('{"access_token":"a"}', { status: 200 });
        jest.spyOn(global, 'fetch').mockResolvedValue(tokenResponse);

        expect(await (await discoveryFetch())('http://test-issuer/token', {})).toBe(tokenResponse);
      });
    });

    it('should not allow insecure discovery for non-http issuers', () => {
      expect(oidcModule['shouldAllowInsecureDiscovery'](new URL('https://test-issuer'))).toBe(false);
    });

    it('should throw OIDCAuthenticationError when setup fails', async () => {
      (discovery as jest.Mock).mockRejectedValue(new Error('Discovery failed'));
      oidcModule['clientConfig'] = undefined as unknown as (typeof oidcModule)['clientConfig'];
      oidcModule['clientConfigPromise'] = null;

      await expect(oidcModule['setupClient']()).rejects.toThrow(OIDCAuthenticationError);
    });
  });

  describe('enableFor', () => {
    it('should set trust proxy to true', () => {
      oidcModule.enableFor(mockApp);
      expect(mockApp.set).toHaveBeenCalledWith('trust proxy', true);
    });

    describe('middleware for client config setup', () => {
      it('should call next when client config exists', async () => {
        oidcModule.enableFor(mockApp);
        const middleware = (mockApp.use as jest.Mock).mock.calls[0][0];

        await middleware(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith();
      });

      it('should setup client when config does not exist and call next', async () => {
        oidcModule['clientConfig'] = undefined as unknown as (typeof oidcModule)['clientConfig'];
        oidcModule.enableFor(mockApp);
        const middleware = (mockApp.use as jest.Mock).mock.calls[0][0];

        await middleware(mockRequest, mockResponse, mockNext);

        expect(discovery).toHaveBeenCalled();
        expect(mockNext).toHaveBeenCalledWith();
      });

      it('should call next with error when setup fails', async () => {
        oidcModule['clientConfig'] = undefined as unknown as (typeof oidcModule)['clientConfig'];
        oidcModule['clientConfigPromise'] = null;
        (discovery as jest.Mock).mockRejectedValue(new Error('Setup failed'));

        oidcModule.enableFor(mockApp);
        const middleware = (mockApp.use as jest.Mock).mock.calls[0][0];

        await middleware(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
      });
    });

    describe('login route', () => {
      it('should redirect to authorization URL', async () => {
        const mockAuthUrl = 'http://test-issuer/auth';
        (buildAuthorizationUrl as jest.Mock).mockReturnValue({ href: mockAuthUrl });
        (randomPKCECodeVerifier as jest.Mock).mockReturnValue('test-verifier');
        (randomNonce as jest.Mock).mockReturnValue('test-nonce');
        (calculatePKCECodeChallenge as jest.Mock).mockResolvedValue('test-challenge');
        mockRequest.session = createMockSession({
          save: jest.fn().mockImplementation(callback => callback(null)),
        });

        oidcModule.enableFor(mockApp);
        const loginHandler = (mockApp.get as jest.Mock).mock.calls[0][1];
        await loginHandler(mockRequest, mockResponse, mockNext);

        expect(mockResponse.redirect).toHaveBeenCalledWith(mockAuthUrl);
        expect(mockRequest.session).toHaveProperty('codeVerifier', 'test-verifier');
      });

      it('should handle login errors', async () => {
        (randomPKCECodeVerifier as jest.Mock).mockImplementation(() => {
          throw new Error('Random generation failed');
        });

        oidcModule.enableFor(mockApp);
        const loginHandler = (mockApp.get as jest.Mock).mock.calls[0][1];
        await loginHandler(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(OIDCAuthenticationError));
      });

      it('should handle calculatePKCECodeChallenge errors', async () => {
        (randomPKCECodeVerifier as jest.Mock).mockReturnValue('test-verifier');
        (calculatePKCECodeChallenge as jest.Mock).mockRejectedValue(new Error('Challenge calculation failed'));

        oidcModule.enableFor(mockApp);
        const loginHandler = (mockApp.get as jest.Mock).mock.calls[0][1];
        await loginHandler(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(OIDCAuthenticationError));
      });

      it('should handle buildAuthorizationUrl errors', async () => {
        (randomPKCECodeVerifier as jest.Mock).mockReturnValue('test-verifier');
        (calculatePKCECodeChallenge as jest.Mock).mockResolvedValue('test-challenge');
        (buildAuthorizationUrl as jest.Mock).mockImplementation(() => {
          throw new Error('Authorization URL build failed');
        });

        oidcModule.enableFor(mockApp);
        const loginHandler = (mockApp.get as jest.Mock).mock.calls[0][1];
        await loginHandler(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(OIDCAuthenticationError));
      });

      it('should use nonce when PKCE is not supported', async () => {
        const mockAuthUrl = 'http://test-issuer/auth';
        (buildAuthorizationUrl as jest.Mock).mockReturnValue({ href: mockAuthUrl });
        (randomNonce as jest.Mock).mockReturnValue('test-nonce');
        (randomPKCECodeVerifier as jest.Mock).mockReturnValue('test-verifier');
        (calculatePKCECodeChallenge as jest.Mock).mockResolvedValue('test-challenge');
        mockRequest.session = createMockSession({
          save: jest.fn().mockImplementation(callback => callback(null)),
        });

        (discovery as jest.Mock).mockResolvedValue({
          serverMetadata: () => ({
            token_endpoint: 'http://test-issuer/token',
            supportsPKCE: () => false,
          }),
        });

        oidcModule = new OIDCModule();
        await oidcModule['setupClient']();

        mockApp = {
          get: jest.fn(),
          set: jest.fn(),
          use: jest.fn(),
          locals: {
            nunjucksEnv: {
              addGlobal: jest.fn(),
            },
          },
        } as unknown as Express;

        oidcModule.enableFor(mockApp);
        const loginHandler = (mockApp.get as jest.Mock).mock.calls[0][1];
        await loginHandler(mockRequest, mockResponse, mockNext);

        expect(mockResponse.redirect).toHaveBeenCalledWith(mockAuthUrl);
        expect(mockRequest.session).toHaveProperty('nonce', 'test-nonce');
        expect(buildAuthorizationUrl).toHaveBeenCalledWith(
          expect.any(Object),
          expect.objectContaining({
            nonce: 'test-nonce',
            redirect_uri: 'http://localhost:3000/oauth2/callback',
            scope: 'openid profile',
          })
        );
      });
    });

    describe('callback route', () => {
      it('should handle successful authentication', async () => {
        const mockTokens = {
          access_token: 'test-token',
          id_token: 'test-id-token',
          refresh_token: 'test-refresh-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        };
        const mockUserInfo = {
          email: 'test@example.com',
          given_name: 'Test',
          family_name: 'User',
          roles: ['test-role'],
        };

        (authorizationCodeGrant as jest.Mock).mockResolvedValue(mockTokens);
        (fetchUserInfo as jest.Mock).mockResolvedValue(mockUserInfo);

        mockRequest.session = regeneratingSession({
          codeVerifier: 'test-verifier',
          nonce: 'test-nonce',
          save: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(mockRequest.session).toHaveProperty('user', {
          accessToken: 'test-token',
          idToken: 'test-id-token',
          refreshToken: 'test-refresh-token',
          ...mockUserInfo,
        });
        expect(mockRequest.session.codeVerifier).toBeUndefined();
        expect(mockRequest.session.nonce).toBeUndefined();
        expect(mockResponse.redirect).toHaveBeenCalledWith('/claims');
      });

      it('issues a new session id once signed in, so an id planted before sign-in is worthless', async () => {
        (authorizationCodeGrant as jest.Mock).mockResolvedValue({
          access_token: 'test-token',
          id_token: 'test-id-token',
          refresh_token: 'test-refresh-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        });
        (fetchUserInfo as jest.Mock).mockResolvedValue({ email: 'test@example.com' });
        const signedOutSession = regeneratingSession({ codeVerifier: 'test-verifier' });
        mockRequest.session = signedOutSession;

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(signedOutSession.regenerate).toHaveBeenCalled();
        expect(signedOutSession.user).toBeUndefined();
        expect(mockRequest.session.id).toBe('regenerated-session-id');
        expect(mockRequest.session).toHaveProperty('user.accessToken', 'test-token');
      });

      it('fails the sign-in when the session cannot be regenerated', async () => {
        (authorizationCodeGrant as jest.Mock).mockResolvedValue({
          access_token: 'test-token',
          id_token: 'test-id-token',
          refresh_token: 'test-refresh-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        });
        (fetchUserInfo as jest.Mock).mockResolvedValue({ email: 'test@example.com' });
        mockRequest.session = createMockSession({
          codeVerifier: 'test-verifier',
          regenerate: jest.fn().mockImplementation(function (callback) {
            callback(new Error('store unavailable'));
          }),
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(OIDCCallbackError));
        expect(mockRequest.session.user).toBeUndefined();
        expect(mockResponse.redirect).not.toHaveBeenCalled();
      });

      it('leaves out the unsigned iss parameter IDAM adds to the callback', async () => {
        (authorizationCodeGrant as jest.Mock).mockResolvedValue({
          access_token: 'test-token',
          id_token: 'test-id-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        });
        (fetchUserInfo as jest.Mock).mockResolvedValue({ email: 'test@example.com' });
        mockRequest.originalUrl = '/oauth2/callback?code=test_code&iss=https%3A%2F%2Fhmcts-access.aat&client_id=c';
        mockRequest.session = createMockSession({
          codeVerifier: 'test-verifier',
          save: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        const callbackUrl = (authorizationCodeGrant as jest.Mock).mock.calls[0][1] as URL;
        expect(callbackUrl.searchParams.has('iss')).toBe(false);
        expect(callbackUrl.searchParams.get('code')).toBe('test_code');
      });

      it('should redirect to returnTo URL when present', async () => {
        const mockTokens = {
          access_token: 'test-token',
          id_token: 'test-id-token',
          refresh_token: 'test-refresh-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        };
        const mockUserInfo = {
          email: 'test@example.com',
        };

        (authorizationCodeGrant as jest.Mock).mockResolvedValue(mockTokens);
        (fetchUserInfo as jest.Mock).mockResolvedValue(mockUserInfo);

        mockRequest.session = regeneratingSession({
          codeVerifier: 'test-verifier',
          nonce: 'test-nonce',
          returnTo: '/dashboard',
          save: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(mockResponse.redirect).toHaveBeenCalledWith('/dashboard');
        expect(mockRequest.session).not.toHaveProperty('returnTo');
      });

      it('should handle token exchange errors', async () => {
        (authorizationCodeGrant as jest.Mock).mockRejectedValue(new Error('Token exchange failed'));

        mockRequest.session = createMockSession({
          codeVerifier: 'test-verifier',
          nonce: 'test-nonce',
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(OIDCCallbackError));
      });

      it('should handle fetchUserInfo errors', async () => {
        const mockTokens = {
          access_token: 'test-token',
          id_token: 'test-id-token',
          refresh_token: 'test-refresh-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        };

        (authorizationCodeGrant as jest.Mock).mockResolvedValue(mockTokens);
        (fetchUserInfo as jest.Mock).mockRejectedValue(new Error('User info fetch failed'));

        mockRequest.session = createMockSession({
          codeVerifier: 'test-verifier',
          nonce: 'test-nonce',
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(mockNext).toHaveBeenCalledWith(expect.any(OIDCCallbackError));
      });

      it('should handle session save errors', async () => {
        const mockTokens = {
          access_token: 'test-token',
          id_token: 'test-id-token',
          refresh_token: 'test-refresh-token',
          claims: jest.fn().mockReturnValue({ sub: 'test-sub' }),
        };
        const mockUserInfo = {
          email: 'test@example.com',
        };

        (authorizationCodeGrant as jest.Mock).mockResolvedValue(mockTokens);
        (fetchUserInfo as jest.Mock).mockResolvedValue(mockUserInfo);

        mockRequest.session = regeneratingSession({
          codeVerifier: 'test-verifier',
          nonce: 'test-nonce',
          save: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(mockResponse.redirect).toHaveBeenCalledWith('/claims');
      });

      it('should restart the login instead of exchanging the code without a verifier', async () => {
        mockRequest.session = createMockSession({});

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(authorizationCodeGrant).not.toHaveBeenCalled();
        expect(mockResponse.redirect).toHaveBeenCalledWith('/login');
        expect(mockNext).not.toHaveBeenCalled();
      });

      it('should log the session as intact when only the verifier is missing', async () => {
        const logger = Logger.getLogger('oidc');
        mockRequest.session = createMockSession({ user: { email: 'test@example.com' } });

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(logger.error).toHaveBeenCalledWith(
          'Callback reached with no PKCE code verifier in session',
          expect.objectContaining({
            event: 'pkce_verifier_missing',
            sessionCookiePresented: true,
            sessionMatchesCookie: true,
            hasCodeVerifier: false,
            alreadyAuthenticated: true,
          })
        );
      });

      it('should log the session as lost when the presented cookie does not match', async () => {
        const logger = Logger.getLogger('oidc');
        mockRequest.session = createMockSession({});
        mockRequest.cookies = { pcs_session: 's:an-evicted-session-id.signature' };

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(logger.error).toHaveBeenCalledWith(
          'Callback reached with no PKCE code verifier in session',
          expect.objectContaining({
            event: 'pkce_verifier_missing',
            sessionCookiePresented: true,
            sessionMatchesCookie: false,
            alreadyAuthenticated: false,
          })
        );
      });

      it('should log that no cookie was presented when the browser sent none', async () => {
        const logger = Logger.getLogger('oidc');
        mockRequest.session = createMockSession({});
        mockRequest.cookies = {};

        oidcModule.enableFor(mockApp);
        const callbackHandler = (mockApp.get as jest.Mock).mock.calls[1][1];
        await callbackHandler(mockRequest, mockResponse, mockNext);

        expect(logger.error).toHaveBeenCalledWith(
          'Callback reached with no PKCE code verifier in session',
          expect.objectContaining({
            event: 'pkce_verifier_missing',
            sessionCookiePresented: false,
            sessionMatchesCookie: false,
          })
        );
      });
    });

    describe('logout route', () => {
      it('should destroy session and redirect to logout URL', async () => {
        const mockLogoutUrl = 'http://test-issuer/logout';
        (buildEndSessionUrl as jest.Mock).mockReturnValue({ href: mockLogoutUrl });

        mockRequest.session = createMockSession({
          user: {
            idToken: 'test-id-token',
          },
          destroy: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const logoutHandler = (mockApp.get as jest.Mock).mock.calls[2][1];
        await logoutHandler(mockRequest, mockResponse, mockNext);

        expect(buildEndSessionUrl).toHaveBeenCalledWith(
          expect.any(Object),
          expect.objectContaining({
            post_logout_redirect_uri: 'http://localhost:3000',
            id_token_hint: 'test-id-token',
          })
        );
        expect(mockRequest.session.destroy).toHaveBeenCalled();
        expect(mockResponse.redirect).toHaveBeenCalledWith(mockLogoutUrl);
      });

      it('should handle session destroy errors', async () => {
        const mockLogoutUrl = 'http://test-issuer/logout';
        (buildEndSessionUrl as jest.Mock).mockReturnValue({ href: mockLogoutUrl });

        mockRequest.session = createMockSession({
          user: {
            idToken: 'test-id-token',
          },
          destroy: jest.fn().mockImplementation(function (callback) {
            callback(new Error('Destroy failed'));
          }),
        });

        oidcModule.enableFor(mockApp);
        const logoutHandler = (mockApp.get as jest.Mock).mock.calls[2][1];
        await logoutHandler(mockRequest, mockResponse, mockNext);

        expect(mockResponse.redirect).toHaveBeenCalledWith(mockLogoutUrl);
      });

      it('should handle logout when no user in session', async () => {
        const mockLogoutUrl = 'http://test-issuer/logout';
        (buildEndSessionUrl as jest.Mock).mockReturnValue({ href: mockLogoutUrl });

        mockRequest.session = createMockSession({
          destroy: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const logoutHandler = (mockApp.get as jest.Mock).mock.calls[2][1];
        await logoutHandler(mockRequest, mockResponse, mockNext);

        expect(buildEndSessionUrl).toHaveBeenCalledWith(
          expect.any(Object),
          expect.objectContaining({
            post_logout_redirect_uri: 'http://localhost:3000',
            id_token_hint: undefined,
          })
        );
        expect(mockResponse.redirect).toHaveBeenCalledWith(mockLogoutUrl);
      });

      it('should redirect directly to XUI logout URL for legal representative users', async () => {
        mockRequest.session = createMockSession({
          user: {
            idToken: 'test-id-token',
            roles: ['caseworker-pcs-solicitor'],
          },
          destroy: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const logoutHandler = (mockApp.get as jest.Mock).mock.calls[2][1];
        await logoutHandler(mockRequest, mockResponse, mockNext);

        expect(buildEndSessionUrl).not.toHaveBeenCalled();
        expect(mockRequest.session.destroy).toHaveBeenCalled();
        expect(mockResponse.redirect).toHaveBeenCalledWith('https://manage-case.aat.platform.hmcts.net/auth/logout');
      });

      it('should redirect directly to XUI logout URL for staff users while make order is enabled', async () => {
        mockGetLaunchDarklyFlag.mockResolvedValue(true);
        mockRequest.session = createMockSession({
          user: {
            idToken: 'test-id-token',
            roles: ['caseworker', 'caseworker-pcs'],
          },
          destroy: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const logoutHandler = (mockApp.get as jest.Mock).mock.calls[2][1];
        await logoutHandler(mockRequest, mockResponse, mockNext);

        expect(buildEndSessionUrl).not.toHaveBeenCalled();
        expect(mockResponse.redirect).toHaveBeenCalledWith('https://manage-case.aat.platform.hmcts.net/auth/logout');
      });

      it('should log staff users out through IDAM while make order is disabled', async () => {
        mockGetLaunchDarklyFlag.mockResolvedValue(false);
        (buildEndSessionUrl as jest.Mock).mockReturnValue({ href: 'http://test-issuer/logout' });
        mockRequest.session = createMockSession({
          user: {
            idToken: 'test-id-token',
            roles: ['caseworker', 'caseworker-pcs'],
          },
          destroy: jest.fn().mockImplementation(function (callback) {
            callback(null);
          }),
        });

        oidcModule.enableFor(mockApp);
        const logoutHandler = (mockApp.get as jest.Mock).mock.calls[2][1];
        await logoutHandler(mockRequest, mockResponse, mockNext);

        expect(mockResponse.redirect).toHaveBeenCalledWith('http://test-issuer/logout');
      });
    });

    describe('refreshUserTokens', () => {
      beforeEach(async () => {
        await oidcModule['setupClient']();
      });

      it('should successfully refresh tokens', async () => {
        const mockTokens = {
          access_token: 'new-access-token',
          id_token: 'new-id-token',
          refresh_token: 'new-refresh-token',
        };

        (refreshTokenGrant as jest.Mock).mockResolvedValue(mockTokens);
        (jose.decodeJwt as jest.Mock).mockReturnValue({
          exp: Math.floor(Date.now() / 1000) + 3600,
        });

        const result = await oidcModule.refreshUserTokens('old-refresh-token');

        expect(refreshTokenGrant).toHaveBeenCalledWith(expect.any(Object), 'old-refresh-token');
        expect(result.accessToken).toBe('new-access-token');
        expect(result.refreshToken).toBe('new-refresh-token');
        expect(result.idToken).toBe('new-id-token');
        expect(result.accessTokenExp).toBeDefined();
      });

      it('should handle refresh without new refresh token', async () => {
        const mockTokens = {
          access_token: 'new-access-token',
          id_token: 'new-id-token',
        };

        (refreshTokenGrant as jest.Mock).mockResolvedValue(mockTokens);
        (jose.decodeJwt as jest.Mock).mockReturnValue({
          exp: Math.floor(Date.now() / 1000) + 3600,
        });

        const result = await oidcModule.refreshUserTokens('old-refresh-token');

        expect(result.accessToken).toBe('new-access-token');
        expect(result.refreshToken).toBeUndefined();
        expect(result.idToken).toBe('new-id-token');
      });

      it('should handle token decode failure gracefully', async () => {
        const mockTokens = {
          access_token: 'new-access-token',
        };

        (refreshTokenGrant as jest.Mock).mockResolvedValue(mockTokens);
        (jose.decodeJwt as jest.Mock).mockImplementation(() => {
          throw new Error('Decode failed');
        });

        const result = await oidcModule.refreshUserTokens('old-refresh-token');

        expect(result.accessToken).toBe('new-access-token');
        expect(result.accessTokenExp).toBeUndefined();
      });

      it('should throw OIDCAuthenticationError when refresh fails', async () => {
        (refreshTokenGrant as jest.Mock).mockRejectedValue(new Error('Refresh failed'));

        await expect(oidcModule.refreshUserTokens('invalid-refresh-token')).rejects.toThrow(OIDCAuthenticationError);
      });

      it('should handle token without exp claim', async () => {
        const mockTokens = {
          access_token: 'new-access-token',
        };

        (refreshTokenGrant as jest.Mock).mockResolvedValue(mockTokens);
        (jose.decodeJwt as jest.Mock).mockReturnValue({
          sub: 'test-user',
          // No exp claim
        });

        const result = await oidcModule.refreshUserTokens('old-refresh-token');

        expect(result.accessToken).toBe('new-access-token');
        expect(result.accessTokenExp).toBeUndefined();
      });
    });

    describe('enableFor - app.locals storage', () => {
      it('should store OIDC module instance in app.locals', () => {
        oidcModule.enableFor(mockApp);
        expect(mockApp.locals.oidc).toBe(oidcModule);
      });
    });
  });

  describe('describeCause', () => {
    it('names the error and its code, which is what "fetch failed" hides', () => {
      const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

      expect(describeCause(cause)).toBe('Error: connect ECONNREFUSED (ECONNREFUSED)');
    });

    it('omits the code when the error has none', () => {
      expect(describeCause(new TypeError('bad url'))).toBe('TypeError: bad url');
    });

    it('unwraps the AggregateError undici raises when every address fails', () => {
      // Its own message is empty, so reporting it directly says no more than "fetch failed".
      const cause = Object.assign(new Error(''), {
        name: 'AggregateError',
        errors: [Object.assign(new Error('connect ETIMEDOUT 10.0.0.1:443'), { code: 'ETIMEDOUT' })],
      });

      expect(describeCause(cause)).toBe('Error: connect ETIMEDOUT 10.0.0.1:443 (ETIMEDOUT)');
    });

    it('keeps the outer error when errors is empty or not an Error array', () => {
      const cause = Object.assign(new Error('nothing nested'), { name: 'AggregateError', errors: [] });

      expect(describeCause(cause)).toBe('AggregateError: nothing nested');
    });

    it('stringifies a cause that is not an Error', () => {
      expect(describeCause('socket hang up')).toBe('socket hang up');
    });

    it('returns undefined when there is no cause', () => {
      expect(describeCause(undefined)).toBeUndefined();
    });
  });
});
