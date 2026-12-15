import config from 'config';
import { Express, NextFunction, Request, Response } from 'express';
import * as jose from 'jose';
import type { Configuration, TokenEndpointResponse, UserInfoResponse } from 'openid-client';
import * as client from 'openid-client';

import { isLegalRepresentativeUser, isStaffUser } from '../../steps/utils/userRole';
import { getLaunchDarklyFlag } from '../../utils/getLaunchDarklyFlag';

import type { OIDCConfig } from './config.interface';
import { OIDCAuthenticationError, OIDCCallbackError } from './errors';

export interface RefreshTokenResult {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  accessTokenExp?: number;
}

import { Logger } from '@modules/logger';
import { sessionCookieName } from '@modules/session';

// Node's fetch reports every network failure as "fetch failed" and puts the real reason on `cause`.
export function describeCause(cause: unknown): string | undefined {
  if (!(cause instanceof Error)) {
    return cause ? String(cause) : undefined;
  }
  // undici reports a multi-address connect failure as an AggregateError whose own message is
  // empty and whose detail sits in `errors`. Checked structurally: AggregateError is ES2021.
  const { errors } = cause as { errors?: unknown[] };
  const root = Array.isArray(errors) && errors[0] instanceof Error ? errors[0] : cause;
  const { code } = root as NodeJS.ErrnoException;
  return `${root.name}: ${root.message}${code ? ` (${code})` : ''}`;
}

export class OIDCModule {
  private clientConfig!: Configuration;
  private clientConfigPromise: Promise<Configuration> | null = null;
  private oidcConfig: OIDCConfig = config.get<OIDCConfig>('oidc');
  private readonly logger = Logger.getLogger('oidc');

  constructor() {
    this.setupClient();
  }

  private async setupClient(): Promise<Configuration> {
    if (this.clientConfigPromise) {
      return this.clientConfigPromise;
    }

    this.clientConfigPromise = (async () => {
      this.logger.info('setting up client');

      try {
        const issuer = new URL(this.oidcConfig.issuer);
        const discoveryOptions: client.DiscoveryRequestOptions = {
          [client.customFetch]: this.expectingSignedIssuer(issuer),
          ...(this.shouldAllowInsecureDiscovery(issuer) ? { execute: [client.allowInsecureRequests] } : {}),
        };

        this.logger.info('Fetching OIDC configuration from:', { issuer: this.oidcConfig.issuer });

        // Create client with the actual issuer
        const clientId = this.oidcConfig.clientId;
        const clientSecret = config.get<string>('secrets.pcs.pcs-frontend-idam-secret');

        // Create the client configuration with the server discovery
        this.clientConfig = await client.discovery(issuer, clientId, clientSecret, undefined, discoveryOptions);
        return this.clientConfig;
      } catch (error) {
        this.logger.error('Failed to setup OIDC client:', error);
        this.clientConfigPromise = null;
        throw new OIDCAuthenticationError('Failed to initialize OIDC client');
      }
    })();

    return this.clientConfigPromise;
  }

  /**
   * IDAM's discovery document can name a different issuer from the one its tokens are signed with (outside prod it
   * names hmcts-access while tokens carry idam-web-public), and openid-client rejects either mismatch. The configured
   * issuer is the one tokens are signed with, so the discovery document is read as naming it.
   */
  private expectingSignedIssuer(issuer: URL): client.CustomFetch {
    return async (url, options) => {
      const response = await fetch(url, options as RequestInit);
      if (!url.endsWith('/.well-known/openid-configuration') || !response.ok) {
        return response;
      }
      const metadata = (await response.json()) as { issuer?: string };
      if (metadata.issuer !== issuer.href) {
        this.logger.warn('IDAM discovery names a different issuer from the configured one', {
          discovered: metadata.issuer,
          configured: issuer.href,
        });
      }
      return new globalThis.Response(JSON.stringify({ ...metadata, issuer: issuer.href }), {
        status: response.status,
        headers: response.headers,
      });
    };
  }

  private shouldAllowInsecureDiscovery(issuer: URL): boolean {
    if (issuer.protocol !== 'http:') {
      return false;
    }

    // Allow local development; tolerate non https for localhost only.
    return ['localhost'].includes(issuer.hostname);
  }

  private async ensureClientConfig(): Promise<Configuration> {
    if (this.clientConfig) {
      return this.clientConfig;
    }
    return this.setupClient();
  }

  private describeAuthSession(req: Request): Record<string, unknown> {
    const cookie = req.cookies?.[sessionCookieName()];
    const presentedSessionId = typeof cookie === 'string' ? cookie.replace(/^s:/, '').split('.')[0] : undefined;

    return {
      sessionCookiePresented: presentedSessionId !== undefined,
      sessionMatchesCookie: presentedSessionId === req.sessionID,
      hasCodeVerifier: Boolean(req.session?.codeVerifier),
      hasNonce: Boolean(req.session?.nonce),
      alreadyAuthenticated: Boolean(req.session?.user),
      sessionKeys: req.session ? Object.keys(req.session) : [],
    };
  }

  public static getCurrentUrl(req: Request): URL {
    const protocol = req.protocol;
    const host = req.get('host');
    // Get the original URL from the request and preserve the query parameters
    const originalUrl = req.originalUrl;
    return new URL(originalUrl, `${protocol}://${host}`);
  }

  public async refreshUserTokens(refreshToken: string): Promise<RefreshTokenResult> {
    try {
      const clientConfig = await this.ensureClientConfig();
      const tokens: TokenEndpointResponse = await client.refreshTokenGrant(clientConfig, refreshToken);

      const { access_token, id_token, refresh_token } = tokens;

      // Decode access token to get expiry
      let accessTokenExp: number | undefined;
      try {
        const decoded = jose.decodeJwt(access_token);
        if (decoded.exp) {
          accessTokenExp = decoded.exp;
        }
      } catch (error) {
        this.logger.warn('Failed to decode access token for expiry:', error);
      }

      const result: RefreshTokenResult = {
        accessToken: access_token,
        accessTokenExp,
      };

      if (refresh_token) {
        result.refreshToken = refresh_token as string;
      }

      if (id_token) {
        result.idToken = id_token as string;
      }

      return result;
    } catch (error) {
      this.logger.error('Token refresh failed:', {
        error: error instanceof Error ? error.message : String(error),
        code: (error as { code?: string }).code,
        name: (error as { name?: string }).name,
      });
      throw new OIDCAuthenticationError('Failed to refresh access token');
    }
  }

  public enableFor(app: Express): void {
    // Store OIDC module instance in app.locals for middleware access
    app.locals.oidc = this;

    app.set('trust proxy', true);

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        await this.ensureClientConfig();
      } catch (error) {
        return next(error);
      }
      next();
    });

    // Login route
    app.get('/login', async (req: Request, res: Response, next: NextFunction) => {
      try {
        // Generate a new code verifier and store it in the session
        req.session.codeVerifier = client.randomPKCECodeVerifier();
        const codeChallenge = await client.calculatePKCECodeChallenge(req.session.codeVerifier);

        const parameters: Record<string, string> = {
          redirect_uri: this.oidcConfig.redirectUri,
          scope: this.oidcConfig.scope,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
        };

        if (!this.clientConfig.serverMetadata().supportsPKCE()) {
          req.session.nonce = client.randomNonce();
          parameters.nonce = req.session.nonce;
        }

        const redirectTo = client.buildAuthorizationUrl(this.clientConfig, parameters);
        // Persist OIDC session values before redirecting to avoid a race in which the
        // callback returns before our session save.
        req.session.save(saveError => {
          if (saveError) {
            this.logger.error('Failed to persist OIDC session state before redirect:', saveError);
            return next(new OIDCAuthenticationError('Failed to initiate authentication'));
          }

          this.logger.info('Stored PKCE code verifier and redirecting to IDAM', {
            event: 'authorization_request',
            ...this.describeAuthSession(req),
          });

          res.redirect(redirectTo.href);
        });
      } catch (error) {
        this.logger.error('Login error:', error);
        next(new OIDCAuthenticationError('Failed to initiate authentication'));
      }
    });

    // Callback route
    app.get('/oauth2/callback', async (req: Request, res: Response, next: NextFunction) => {
      const { codeVerifier, nonce } = req.session;

      if (!codeVerifier) {
        this.logger.error('Callback reached with no PKCE code verifier in session', {
          event: 'pkce_verifier_missing',
          ...this.describeAuthSession(req),
        });
        return res.redirect('/login');
      }

      try {
        const callbackUrl = OIDCModule.getCurrentUrl(req);
        // IDAM's unsigned iss parameter names its public host, which differs from the signed issuer outside prod.
        // IDAM does not advertise authorization_response_iss_parameter_supported; the id token's iss is still checked.
        callbackUrl.searchParams.delete('iss');

        const authorizationChecks: Parameters<typeof client.authorizationCodeGrant>[2] = {
          pkceCodeVerifier: codeVerifier,
          idTokenExpected: true,
        };

        if (nonce) {
          authorizationChecks.expectedNonce = nonce;
        }

        const tokens: TokenEndpointResponse = await client.authorizationCodeGrant(
          this.clientConfig,
          callbackUrl,
          authorizationChecks
        );

        const { access_token, id_token, refresh_token } = tokens;

        // @ts-expect-error - claims is not typed
        const claims = tokens.claims();

        const { sub } = claims;
        const user: UserInfoResponse = await client.fetchUserInfo(this.clientConfig, access_token, sub);

        const returnTo = req.session.returnTo || '/claims';

        req.session.regenerate(regenerateError => {
          if (regenerateError) {
            this.logger.error('Failed to regenerate the session after authentication:', regenerateError);
            return next(new OIDCCallbackError('Failed to complete authentication'));
          }

          req.session.user = {
            accessToken: access_token,
            idToken: id_token as string,
            refreshToken: refresh_token as string,
            ...user,
          };

          req.session.save(() => res.redirect(returnTo));
        });
      } catch (error) {
        if (error.error_description) {
          this.logger.error(`Authentication failed: ${error.error_description}`);
        }

        this.logger.error('Authentication error details:', {
          description: error.error_description || 'Authentication error details',
          error: error.message,
          cause: describeCause(error.cause),
          code: error.code,
          status: error.status,
          name: error.name,
          stack: error.stack,
          url: req.url,
          redirectUri: this.oidcConfig.redirectUri,
          issuer: this.oidcConfig.issuer,
          clientId: this.oidcConfig.clientId,
          ...this.describeAuthSession(req),
        });
        next(new OIDCCallbackError('Failed to complete authentication'));
      }
    });

    // Logout route
    app.get('/logout', async (req: Request, res: Response) => {
      // build the logout url
      const callbackUrl = OIDCModule.getCurrentUrl(req);

      // For Legal Representative and staff users, redirect directly to XUI /auth/logout.
      // This clears the XUI session and XUI handles the IDAM end session itself.
      // PCS session is destroyed below, so the user is fully logged out of both.
      // Staff only come from XUI once make order is enabled.
      const usesXui =
        isLegalRepresentativeUser(req) ||
        (isStaffUser(req) && (await getLaunchDarklyFlag(req, 'make-order-enabled', false)));
      if (usesXui && config.has('xui.uri')) {
        const xuiUri: string = config.get('xui.uri');
        if (xuiUri) {
          const xuiLogoutUrl = `${xuiUri.replace(/\/+$/, '')}/auth/logout`;
          req.session.destroy((err: unknown) => {
            if (err) {
              this.logger.error('Session destroyed error:', err);
            }
            res.redirect(xuiLogoutUrl);
          });
          return;
        }
      }

      const logoutUrl = client.buildEndSessionUrl(this.clientConfig, {
        post_logout_redirect_uri: callbackUrl.origin,
        id_token_hint: req.session.user?.idToken as string,
      });

      req.session.destroy((err: unknown) => {
        if (err) {
          this.logger.error('Session destroyed error:', err);
        }
        res.redirect(logoutUrl.href);
      });
    });
  }
}
