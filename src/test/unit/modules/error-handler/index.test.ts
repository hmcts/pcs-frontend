/* eslint-disable import/order */
/* eslint-disable @typescript-eslint/no-explicit-any */
import express from 'express';
import i18next from 'i18next';
import type { Express, NextFunction, Request, Response } from 'express';
import { ApplicationError, ApplicationErrorCode } from '../../../../main/ApplicationError';
import { HTTPError } from '../../../../main/HttpError';

const mockLogger = {
  error: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
};

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

import { createErrorHandler, createNotFoundHandler, setupErrorHandlers } from '@modules/error-handler';
import { authFailure } from '@modules/error-handler/authFailure';

describe('error-handler', () => {
  let app: Express;

  const createMockTranslation = () => {
    const translations: Record<string, string> = {
      'errorPages.pageNotFound.title': 'Page not found',
      'errorPages.pageNotFound.paragraph': 'If you typed the web address, check it is correct.',
      'errorPages.serviceUnavailable.title': 'Sorry, the service is unavailable',
      'errorPages.serviceUnavailable.paragraphMinutes': 'You will be able to use the service in [minutes] minutes.',
      'errorPages.serviceUnavailable.paragraphDateAndTime': 'You will be able to use the service from [dateAndTime].',
      'errorPages.technicalError.title': 'Sorry, there is a problem with the service',
      'errorPages.technicalError.paragraph': 'Try again later.',
      'errorPages.accessDenied.title': 'You do not have access to this page',
      'errorPages.accessDenied.paragraph':
        'Contact us if you think you should have access, or if you need help with your case.',
      'applicationErrors.noApplicationIdInSession.title': 'translated noApplicationIdInSession title',
      'applicationErrors.noApplicationIdInSession.paragraph': 'translated noApplicationIdInSession paragraph',
      serviceName: 'Possession claims',
      phase: 'ALPHA',
      languageToggle: 'Language toggle',
      back: 'Back',
    };
    return (key: string) => translations[key] || key;
  };

  beforeEach(() => {
    app = express();
    app.set('view engine', 'njk');
    app.set('views', 'src/main/views');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('authFailure', () => {
    it('should redirect to login and clear session when 401 HTTPError', () => {
      const err = new HTTPError('Unauthorised', 401);
      const req = {
        originalUrl: '/dashboard',
        session: {
          returnTo: undefined as string | undefined,
          user: { uid: 'user-123' },
          ccdCase: { id: 'case-1' },
          codeVerifier: 'verifier',
          nonce: 'nonce',
        },
      } as any;
      const res = {
        headersSent: false,
        writableEnded: false,
        redirect: jest.fn(),
      } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(mockLogger.info).toHaveBeenCalledWith('Redirecting to login due to invalid session', {
        event: 'redirect_to_login',
        reason: 'invalid_session',
        path: '/dashboard',
        userId: 'user-123',
      });
      expect(req.session.returnTo).toBe('/dashboard');
      expect(req.session.user).toBeUndefined();
      expect(req.session.ccdCase).toBeUndefined();
      expect(req.session.codeVerifier).toBeUndefined();
      expect(req.session.nonce).toBeUndefined();
      expect(res.redirect).toHaveBeenCalledWith('/login');
      expect(next).not.toHaveBeenCalled();
    });

    it('should pass non-401 HTTPError to next', () => {
      const err = new HTTPError('Forbidden', 403);
      const req = {} as any;
      const res = { headersSent: false, writableEnded: false } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
      expect(mockLogger.info).not.toHaveBeenCalled();
    });

    it('should pass non-HTTPError to next', () => {
      const err = new Error('Generic error');
      const req = {} as any;
      const res = { headersSent: false, writableEnded: false } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
      expect(mockLogger.info).not.toHaveBeenCalled();
    });

    it('should pass to next when headers already sent', () => {
      const err = new HTTPError('Unauthorised', 401);
      const req = {} as any;
      const res = { headersSent: true, writableEnded: false, redirect: jest.fn() } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('should pass to next when response writableEnded', () => {
      const err = new HTTPError('Unauthorised', 401);
      const req = {} as any;
      const res = { headersSent: false, writableEnded: true, redirect: jest.fn() } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('should redirect when no session exists', () => {
      const err = new HTTPError('Unauthorised', 401);
      const req = { originalUrl: '/some-path', session: undefined } as any;
      const res = {
        headersSent: false,
        writableEnded: false,
        redirect: jest.fn(),
      } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(mockLogger.info).toHaveBeenCalledWith('Redirecting to login due to invalid session', {
        event: 'redirect_to_login',
        reason: 'invalid_session',
        path: '/some-path',
        userId: undefined,
      });
      expect(res.redirect).toHaveBeenCalledWith('/login');
      expect(next).not.toHaveBeenCalled();
    });

    it('should redirect when session has no user', () => {
      const err = new HTTPError('Unauthorised', 401);
      const req = {
        originalUrl: '/dashboard',
        session: { returnTo: undefined as string | undefined },
      } as any;
      const res = {
        headersSent: false,
        writableEnded: false,
        redirect: jest.fn(),
      } as any;
      const next = jest.fn() as NextFunction;

      authFailure(err, req, res, next);

      expect(mockLogger.info).toHaveBeenCalledWith(
        'Redirecting to login due to invalid session',
        expect.objectContaining({ userId: undefined })
      );
      expect(req.session.returnTo).toBe('/dashboard');
      expect(res.redirect).toHaveBeenCalledWith('/login');
    });
  });

  describe('setupErrorHandlers', () => {
    it('should register error handlers without throwing', () => {
      expect(() => setupErrorHandlers(app, 'test')).not.toThrow();
    });

    it('should handle HTTPError with status 403', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Not authorised', 403);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.render).toHaveBeenCalledWith('error');
      expect(res.locals.errorPageKey).toBe('accessDenied');
      expect(res.locals.t('errorPages.accessDenied.title')).toBe('You do not have access to this page');
      expect(res.locals.t('errorPages.accessDenied.paragraph')).toBe(
        'Contact us if you think you should have access, or if you need help with your case.'
      );
    });

    it('should handle HTTPError with status 404', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Page not found', 404);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.render).toHaveBeenCalledWith('error');
      expect(res.locals.errorPageKey).toBe('pageNotFound');
      expect(res.locals.t('errorPages.pageNotFound.title')).toBe('Page not found');
      expect(res.locals.t('errorPages.pageNotFound.paragraph')).toBe(
        'If you typed the web address, check it is correct.'
      );
    });

    it('should handle HTTPError with status 500', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Internal server error', 500);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.render).toHaveBeenCalledWith('error');
      expect(res.locals.errorPageKey).toBe('technicalError');
      expect(res.locals.t('errorPages.technicalError.title')).toBe('Sorry, there is a problem with the service');
      expect(res.locals.t('errorPages.technicalError.paragraph')).toBe('Try again later.');
    });

    it('should handle service unavailable with retry after seconds', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Service unavailable', 503, '120');
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.locals.errorPageKey).toBe('serviceUnavailable');
      expect(res.locals.serviceUnavailableParagraph).toBe('You will be able to use the service in [minutes] minutes.');
    });

    it('should handle service unavailable with retry after date and time', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Service unavailable', 503, 'Wed, 21 Apr 2026 07:28:00 GMT');
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.locals.errorPageKey).toBe('serviceUnavailable');
      expect(res.locals.serviceUnavailableParagraph).toBe('You will be able to use the service from [dateAndTime].');
    });

    it.each([
      ['en', '21 Apr 2026'],
      ['cy', '21 Ebr 2026'],
    ])('should show the retry-after date and UK time in the request language (%s)', (language, date) => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Service unavailable', 503, 'Tue, 21 Apr 2026 07:28:00 GMT');
      const t = jest.fn((key: string, options?: Record<string, unknown>) =>
        options && 'date' in options ? `${options.time}|${options.date}` : key
      );
      const req = { i18n: { getFixedT: () => t }, language } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t },
        headersSent: false,
      } as any;

      errorHandler(err, req, res, jest.fn() as NextFunction);

      // 07:28 GMT is 08:28 in UK summer time. The am/pm marker and the space before it vary with the
      // ICU data Node is built with (e.g. "yb" or "AM" for Welsh), so only the time digits are pinned.
      const [time, shownDate] = res.locals.serviceUnavailableParagraph.split('|');
      expect(time).toMatch(/^08:28\s/);
      expect(shownDate).toBe(date);
    });

    it('should convert non-HTTPError to HTTPError with status 500', () => {
      const errorHandler = createErrorHandler('test');
      const err = new Error('Generic error');
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.render).toHaveBeenCalledWith('error');
      expect(res.locals.errorPageKey).toBe('technicalError');
      expect(res.locals.t('errorPages.technicalError.title')).toBe('Sorry, there is a problem with the service');
      expect(res.locals.t('errorPages.technicalError.paragraph')).toBe('Try again later.');
    });

    it('should use fallback message when error has no message', () => {
      const errorHandler = createErrorHandler('test');
      const err = new Error();
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.locals.message).toBe('Internal server error');
      expect(res.status).toHaveBeenCalledWith(500);
    });

    it('should expose error details when env is development', () => {
      const errorHandler = createErrorHandler('development');
      const err = new HTTPError('Test error', 500);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.locals.error).toEqual(err);
      expect(res.status).toHaveBeenCalledWith(500);
    });

    it('should set template variables for stepsTemplate', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Test error', 500);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.locals.serviceName).toBe('Possession claims');
      expect(res.locals.phase).toBe('ALPHA');
      expect(res.locals.languageToggle).toBe('Language toggle');
      expect(res.locals.back).toBe('Back');
    });

    it('should not render if headers are already sent', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Test error', 500);
      const req = {} as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: {},
        headersSent: true,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.render).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(err);
    });

    it('should pass to next when response writableEnded', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Test error', 500);
      const req = {} as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: {},
        headersSent: false,
        writableEnded: true,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.render).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(err);
    });

    it('should pass to next when response is finished', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Test error', 500);
      const req = {} as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: {},
        headersSent: false,
        writableEnded: false,
        finished: true,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.render).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(err);
    });

    it('should skip logging for 404 on /.well-known/ URLs', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Page not found', 404);
      const req = {
        originalUrl: '/.well-known/openid-configuration',
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.render).toHaveBeenCalledWith('error');
    });

    it('should skip logging for 404 on favicon.ico requests', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Page not found', 404);
      const req = {
        originalUrl: '/favicon.ico',
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.render).toHaveBeenCalledWith('error');
    });

    it('should handle 400 status with access denied error message', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Bad request', 400);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.locals.errorPageKey).toBe('accessDenied');
      expect(res.locals.t('errorPages.accessDenied.title')).toBe('You do not have access to this page');
    });

    describe('when the i18n middleware has not run', () => {
      const getFixedT = jest.fn();

      beforeEach(() => {
        getFixedT.mockReset().mockImplementation((lang: string) => (key: string) => `${lang}:${key}`);
        (i18next as any).isInitialized = true;
        jest.spyOn(i18next, 'getFixedT').mockImplementation(getFixedT);
      });

      afterEach(() => {
        (i18next as any).isInitialized = false;
        jest.restoreAllMocks();
      });

      const handle = (req: any) => {
        const res = {
          status: jest.fn().mockReturnThis(),
          render: jest.fn().mockReturnThis(),
          locals: {},
          headersSent: false,
        } as any;
        createErrorHandler('test')(new HTTPError('Test error', 500), req, res, jest.fn() as NextFunction);
        return res;
      };

      it('sets t from the global i18next instance, with lang and htmlLang defaulting to en', () => {
        const res = handle({});

        expect(getFixedT).toHaveBeenCalledWith('en', ['common']);
        expect(res.locals.t('errorPages.technicalError.title')).toBe('en:errorPages.technicalError.title');
        expect(res.locals.lang).toBe('en');
        expect(res.locals.htmlLang).toBe('en');
      });

      it('uses the lang cookie when there is no query or body language', () => {
        const res = handle({ cookies: { lang: 'cy' } });

        expect(getFixedT).toHaveBeenCalledWith('cy', ['common']);
        expect(res.locals.lang).toBe('cy');
        expect(res.locals.htmlLang).toBe('cy');
      });

      it('ignores an unsupported lang cookie', () => {
        const res = handle({ cookies: { lang: 'fr' } });

        expect(res.locals.lang).toBe('en');
      });
    });

    it('should use fallback translation function if i18next is not initialised', () => {
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: {},
        headersSent: false,
      } as any;

      createErrorHandler('test')(new HTTPError('Test error', 500), {} as any, res, jest.fn() as NextFunction);

      expect(res.render).toHaveBeenCalledWith('error');
      expect(res.locals.errorPageKey).toBe('technicalError');
      expect(res.locals.t('some.key')).toBe('some.key');
    });

    it('should not overwrite a res.locals.t already set by the i18n middleware', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Test error', 500);
      const existingT = createMockTranslation();
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'cy',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: existingT, lang: 'cy' },
        headersSent: false,
      } as any;

      errorHandler(err, req, res, jest.fn() as NextFunction);

      expect(res.locals.t).toBe(existingT);
      expect(res.locals.lang).toBe('cy');
    });

    it('should handle application error with custom error codes', () => {
      const errorHandler = createErrorHandler('test');
      const err = new ApplicationError('Bad request', ApplicationErrorCode.noApplicationIdInSession);
      const req = {
        i18n: { getFixedT: () => createMockTranslation() },
        language: 'en',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: { t: createMockTranslation() },
        // headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.locals.errorTitle).toBe('translated noApplicationIdInSession title');
      expect(res.locals.errorParagraph).toBe('translated noApplicationIdInSession paragraph');
    });

    it('should log error', () => {
      const errorHandler = createErrorHandler('test');
      const err = new HTTPError('Test error', 500);
      err.stack = 'Error stack trace';
      const req = {
        method: 'GET',
        originalUrl: '/test-url',
      } as any;
      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        locals: {},
        headersSent: false,
      } as any;
      const next = jest.fn() as NextFunction;

      errorHandler(err, req, res, next);

      expect(mockLogger.error).toHaveBeenCalledWith('Request failed', {
        errorMessage: 'Test error',
        stack: 'Error stack trace',
        method: 'GET',
        status: 500,
        url: '/test-url',
      });
    });

    it('should create 404 error for unmatched routes', () => {
      const notFoundHandler = createNotFoundHandler();
      const req = {} as Request;
      const res = {} as Response;
      const next = jest.fn();

      notFoundHandler(req, res, next as NextFunction);

      expect(next).toHaveBeenCalledWith(expect.any(HTTPError));
      expect((next.mock.calls[0][0] as HTTPError).status).toBe(404);
      expect((next.mock.calls[0][0] as HTTPError).message).toBe('Page not found');
    });

    it('should not create 404 error if headers are already sent', () => {
      const notFoundHandler = createNotFoundHandler();
      const req = {} as Request;
      const res = { headersSent: true } as Response;
      const next = jest.fn();

      notFoundHandler(req, res, next as NextFunction);

      expect(next).toHaveBeenCalledWith();
      expect(next).not.toHaveBeenCalledWith(expect.any(HTTPError));
    });

    it('should not create 404 error if response is writableEnded', () => {
      const notFoundHandler = createNotFoundHandler();
      const req = {} as Request;
      const res = { writableEnded: true } as Response & { writableEnded?: boolean };
      const next = jest.fn();

      notFoundHandler(req, res, next as NextFunction);

      expect(next).toHaveBeenCalledWith();
      expect(next).not.toHaveBeenCalledWith(expect.any(HTTPError));
    });
  });
});
