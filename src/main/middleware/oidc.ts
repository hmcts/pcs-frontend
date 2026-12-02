import config from 'config';
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import * as jose from 'jose';

import { Logger } from '@modules/logger';
import { RedisLockTimeoutError, withRedisLock } from '@modules/redisLock';

const logger = Logger.getLogger('oidcMiddleware');

// Must outlive the worst-case IDAM call: openid-client defaults to a 30s timeout for each of
// discovery and the refresh grant, and a lock that expires mid-refresh lets a second pod
// refresh with a token that is already in flight.
const REFRESH_LOCK_TTL_MS = 90_000;
const REFRESH_LOCK_WAIT_TIMEOUT_MS = 10_000;

interface RefreshLogContext {
  userId: unknown;
  path: string;
}

function shouldRefreshAccessToken(accessToken: string | undefined, context: RefreshLogContext): boolean {
  if (!accessToken) {
    return true;
  }
  try {
    const decoded = jose.decodeJwt(accessToken);
    if (!decoded.exp) {
      return true;
    }
    const earlyRefreshSeconds = config.get<number>('oidc.accessTokenEarlyRefreshSeconds');
    const nowSeconds = Math.floor(Date.now() / 1000);
    return nowSeconds >= decoded.exp - earlyRefreshSeconds;
  } catch (error) {
    logger.warn('Failed to decode access token, treating as expired', {
      event: 'token_refresh_attempt',
      ...context,
      reason: 'decode_failed',
      error: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save(err => (err ? reject(err) : resolve()));
  });
}

function reloadSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.reload(err => (err ? reject(err) : resolve()));
  });
}

function isAccessTokenUnexpired(accessToken: string | undefined): boolean {
  if (!accessToken) {
    return false;
  }
  try {
    const { exp } = jose.decodeJwt(accessToken);
    return exp !== undefined && Math.floor(Date.now() / 1000) < exp;
  } catch {
    return false;
  }
}

/**
 * Authentication middleware that checks token expiry and refreshes if needed.
 * Refresh is serialised per session via a Redis-backed lock so concurrent
 * requests on multiple pods don't each fire a refresh against IDAM with the
 * same refresh token.
 */
export const oidcMiddleware: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const setReturnToAndRedirectToLogin = (): void => {
      if (req.session && !req.session.returnTo) {
        req.session.returnTo = req.originalUrl;
        req.session.save(() => res.redirect('/login'));
        return;
      }
      res.redirect('/login');
    };

    if (!req.session?.user) {
      return setReturnToAndRedirectToLogin();
    }

    const user = req.session.user;
    const { accessToken, refreshToken } = user;
    const logContext: RefreshLogContext = { userId: user.uid, path: req.originalUrl };

    if (!accessToken) {
      delete req.session.user;
      return setReturnToAndRedirectToLogin();
    }

    if (!shouldRefreshAccessToken(accessToken, logContext)) {
      res.locals.user = req.session.user;
      return next();
    }

    if (!refreshToken) {
      delete req.session.user;
      return setReturnToAndRedirectToLogin();
    }

    const redis = req.app.locals.redisClient;
    if (!redis) {
      logger.error('redisClient missing on app.locals; cannot coordinate token refresh');
      return next(new Error('redisClient not configured'));
    }

    try {
      const outcome = await withRedisLock(
        redis,
        `pcs:oidc-refresh:${req.sessionID}`,
        { ttlMs: REFRESH_LOCK_TTL_MS, waitTimeoutMs: REFRESH_LOCK_WAIT_TIMEOUT_MS },
        async (): Promise<'ready' | 'signed_out'> => {
          // Reload the whole session so a refresh by another pod is adopted, a sign-out in
          // another tab is honoured, and this request doesn't later save a stale copy of
          // fields written concurrently.
          try {
            await reloadSession(req);
          } catch (err) {
            logger.warn('Session no longer available after acquiring refresh lock', {
              ...logContext,
              error: err instanceof Error ? err.message : String(err),
            });
            return 'signed_out';
          }

          const current = req.session.user;
          if (!current?.accessToken) {
            return 'signed_out';
          }
          if (!shouldRefreshAccessToken(current.accessToken, logContext)) {
            return 'ready';
          }
          if (!current.refreshToken) {
            return 'signed_out';
          }

          const oidcModule = req.app.locals.oidc;
          if (!oidcModule) {
            throw new Error('OIDC module not available in app.locals');
          }

          logger.info('Attempting token refresh', {
            event: 'token_refresh_attempt',
            ...logContext,
          });

          const refreshResult = await oidcModule.refreshUserTokens(current.refreshToken);

          logger.info('Token refresh successful', {
            event: 'token_refresh_success',
            ...logContext,
          });

          req.session.user = {
            ...current,
            accessToken: refreshResult.accessToken,
            refreshToken: refreshResult.refreshToken || current.refreshToken,
            idToken: refreshResult.idToken || current.idToken,
          };

          // Persist before releasing the lock. express-session would otherwise
          // only write at the end of the response, so the next holder of the
          // lock would re-read the stale token from the store and refresh again
          // with a refresh token IDAM has already rotated away.
          await saveSession(req);
          return 'ready';
        }
      );

      if (outcome === 'signed_out') {
        delete req.session.user;
        return setReturnToAndRedirectToLogin();
      }
    } catch (error) {
      if (error instanceof RedisLockTimeoutError) {
        logger.warn('Timed out waiting for the refresh lock', {
          event: 'token_refresh_failure',
          ...logContext,
          reason: 'lock_timeout',
        });

        // Whoever holds the lock is refreshing. Pick up whatever they saved so this
        // request never writes back a token that has since been rotated away.
        try {
          await reloadSession(req);
        } catch {
          delete req.session.user;
          return setReturnToAndRedirectToLogin();
        }
        if (!req.session.user) {
          return setReturnToAndRedirectToLogin();
        }
        if (isAccessTokenUnexpired(req.session.user.accessToken)) {
          res.locals.user = req.session.user;
          return next();
        }
        // Expired and not refreshed: send the user to log in, leaving the session's tokens
        // alone in case the lock holder is about to save new ones.
        return setReturnToAndRedirectToLogin();
      }

      logger.error('Token refresh failed', {
        event: 'token_refresh_failure',
        ...logContext,
        reason: 'refresh_failed',
        error: error instanceof Error ? error.message : String(error),
      });

      if (req.session) {
        delete req.session.user;
      }
      logger.info('Redirecting to login due to refresh failure', {
        event: 'redirect_to_login',
        ...logContext,
        reason: 'refresh_failed',
      });
      return setReturnToAndRedirectToLogin();
    }

    if (!req.session?.user) {
      return setReturnToAndRedirectToLogin();
    }

    // Token is valid; expose user to templates via per-request res.locals
    res.locals.user = req.session.user;
    next();
  } catch (error) {
    logger.error('Unexpected error in oidcMiddleware', {
      error: error instanceof Error ? error.message : String(error),
      path: req.originalUrl,
    });
    next(error);
  }
};
