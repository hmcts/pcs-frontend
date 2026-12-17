import config from 'config';
import { csrfSync } from 'csrf-sync';
import { Express, NextFunction, Request, RequestHandler, Response } from 'express';

import { Logger } from '@modules/logger';
import { safeRedirect303 } from '@utils/safeRedirect';

export class Csrf {
  logger = Logger.getLogger('csrf');
  enableFor(app: Express): void {
    this.logger.info('Enabling CSRF protection');
    const {
      csrfSynchronisedProtection,
      invalidCsrfTokenError,
    }: { csrfSynchronisedProtection: RequestHandler; invalidCsrfTokenError: Error } = csrfSync({
      /**
       * Extracts the CSRF token from the request body.
       *
       * @param {Request} req - The incoming request object.
       * @returns {string|undefined} The CSRF token if present, otherwise undefined.
       */
      getTokenFromRequest: (req: Request) => {
        const tokenFromBody =
          req.body && typeof req.body === 'object' && '_csrf' in req.body
            ? (req.body._csrf as string | undefined)
            : undefined;
        return tokenFromBody || req.get('x-csrf-token');
      },
    });

    /**
     * Middleware to enforce CSRF protection on incoming requests.
     * This applies the `csrfSynchronisedProtection` middleware globally.
     *
     * The token is kept in the session, so a form posted after the session ended (signed out in another tab, timed
     * out) always fails the check. With no signed-in user that is a lost session, not a forged request: the page is
     * opened again instead of showing "You do not have access to this page", so the sign-in check sends the user to
     * sign in and back to it, and a page open to everyone is shown again with a new token.
     */
    app.use((req: Request, res: Response, next: NextFunction) => {
      csrfSynchronisedProtection(req, res, (error?: unknown) => {
        if (error === invalidCsrfTokenError && !req.session?.user && isPagePost(req) && carriedSessionCookie(req)) {
          this.logger.info('Form posted after the session ended; opening the page again', { path: req.path });
          // Only ever back to a page on this site: a crafted URL such as //evil.example goes to the home page.
          return safeRedirect303(res, req.originalUrl);
        }
        next(error);
      });
    });

    /**
     * Middleware to expose the CSRF token to views.
     * Adds `res.locals.csrfToken`, making it accessible in templates.
     *
     * @param {Request} req - The incoming request object.
     * @param {Response} res - The response object.
     * @param {NextFunction} next - Callback to pass control to the next middleware.
     */
    app.use((req: Request, res: Response, next: NextFunction) => {
      try {
        if (typeof req.csrfToken === 'function') {
          res.locals.csrfToken = req.csrfToken(); // Makes CSRF token available in views
        }
        next();
      } catch (error) {
        this.logger.error('Error getting CSRF token', {
          error: error instanceof Error ? error.message : String(error),
        });
        next(error);
      }
    });
  }
}

/**
 * A form the browser posted from a page, which can be sent back to that page, rather than a script's request such as
 * a file upload. Browsers mark a page's own form posts as navigations; without that header, only a request asking for
 * HTML counts.
 */
function isPagePost(req: Request): boolean {
  if (req.method !== 'POST') {
    return false;
  }
  const mode = req.get('sec-fetch-mode');
  return mode ? mode === 'navigate' : /text\/html/.test(req.get('accept') ?? '');
}

/**
 * Whether the request carried the session cookie, so the session it belonged to has ended. Without one (cookies
 * blocked) opening the page again would only fail the same way and loop.
 */
function carriedSessionCookie(req: Request): boolean {
  const name = config.get<string>('session.cookieName');
  return (req.get('cookie') ?? '').split(';').some(part => part.trim().startsWith(`${name}=`));
}
