import type { Express, NextFunction, Request, Response } from 'express';
import i18next, { type TFunction } from 'i18next';

import { ApplicationError } from '../../ApplicationError';
import { HTTPError } from '../../HttpError';
import {
  type AllowedLang,
  createFallbackTFunction,
  getRequestLanguage,
  getTranslationFunction,
  populateCommonTranslations,
} from '../i18n';

import { authFailure } from './authFailure';
import { getErrorPageKey } from './errorPageKeys';

import { Logger } from '@modules/logger';

const logger = Logger.getLogger('error-handler');

/** Requests that failed before the i18n middleware have no `req.i18n`, so the global i18next instance is used. */
function getErrorTranslationFunction(req: Request, lang: AllowedLang): TFunction {
  if (req.i18n) {
    return getTranslationFunction(req, ['common']);
  }
  return i18next.isInitialized ? i18next.getFixedT(lang, ['common']) : createFallbackTFunction();
}

export function createNotFoundHandler(): (req: Request, res: Response, next: NextFunction) => void {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!res.headersSent && !(res as { writableEnded?: boolean }).writableEnded) {
      const url = req.originalUrl || 'Unknown URL';
      // Skip logging for common browser/dev tools requests that generate harmless 404s
      const shouldSkipLogging = url.startsWith('/.well-known/') || url.startsWith('/favicon.ico');

      if (!shouldSkipLogging) {
        logger.error('Page not found', url);
      }
      next(new HTTPError('Page not found', 404));
    } else {
      next();
    }
  };
}

export function createErrorHandler(env: string): (err: Error, req: Request, res: Response, next: NextFunction) => void {
  return (err: Error, req: Request, res: Response, next: NextFunction) => {
    // If response already sent, don't try to handle the error
    if (res.headersSent || (res as { writableEnded?: boolean }).writableEnded || res.finished) {
      return next(err);
    }

    const httpError =
      err instanceof HTTPError
        ? err
        : new HTTPError(err.message || 'Internal server error', (err as HTTPError).status || 500);
    const status = httpError.status || 500;

    // Skip logging for common browser/dev tools requests that generate harmless 404s
    const url = req.originalUrl || 'Unknown URL';
    const shouldSkipLogging = status === 404 && (url.startsWith('/.well-known/') || url.startsWith('/favicon.ico'));

    if (!shouldSkipLogging) {
      logger.error('Request failed', {
        errorMessage: err.message,
        stack: err.stack,
        method: req.method,
        status,
        url,
      });
    }

    const lang = getRequestLanguage(req);
    const t = getErrorTranslationFunction(req, lang);

    // error.njk calls t() throughout, and errors raised before the i18n middleware arrive without these.
    res.locals.t ??= t;
    res.locals.lang ??= lang;
    res.locals.htmlLang ??= res.locals.lang;

    res.locals.message = httpError.message;
    res.locals.error = env === 'development' ? httpError : {};

    if (err instanceof ApplicationError) {
      res.locals.errorTitle = t(`applicationErrors.${err.errorCode}.title`);
      res.locals.errorParagraph = t(`applicationErrors.${err.errorCode}.paragraph`);
    } else {
      const errorPageKey = getErrorPageKey(status);
      res.locals.errorPageKey = errorPageKey;

      if (errorPageKey === 'serviceUnavailable' && httpError.retryAfter) {
        // Retry-After can be seconds or an HTTP date string.
        const retryAfter = httpError.retryAfter;
        const seconds = Number(retryAfter);

        if (!Number.isNaN(seconds)) {
          res.locals.serviceUnavailableParagraph = t('errorPages.serviceUnavailable.paragraphMinutes', {
            minutes: Math.ceil(seconds / 60),
          });
        } else {
          const retryAfterDate = new Date(retryAfter);
          const locale = lang === 'cy' ? 'cy-GB' : 'en-GB';
          const time = retryAfterDate.toLocaleTimeString(locale, {
            hour12: true,
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/London',
          });
          const date = retryAfterDate.toLocaleDateString(locale, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: 'Europe/London',
          });
          res.locals.serviceUnavailableParagraph = t('errorPages.serviceUnavailable.paragraphDateAndTime', {
            date,
            time,
          });
        }
      }
    }

    populateCommonTranslations(req, res, t);
    res.status(status);
    res.render('error');
  };
}

export function setupErrorHandlers(app: Express, env: string): void {
  // Auth failure handler - catches 401 errors and redirects to login
  // This must be before other error handlers to catch 401s before they're rendered as error pages
  app.use(authFailure);
  app.use(createNotFoundHandler());
  app.use(createErrorHandler(env));
}
