import { pipeline } from 'stream';

import { buildFooterModel } from '@hmcts-cft/cft-ui-component-lib';
import { isAxiosError } from 'axios';
import config from 'config';
import { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';

import { CallbackRejectedError, HTTPError } from '../HttpError';
import { PAPER_CLAIM_ROUTE } from '../constants/caseRoutes';
import { oidcMiddleware } from '../middleware';
import { isStaffUser } from '../steps/utils';

import { Logger } from '@modules/logger';
import { ccdCaseService } from '@services/ccdCaseService';
import { uploadDocument } from '@services/cdamService';
import {
  PaperScanRefusedError,
  createPaperScan,
  getPaperScan,
  getPaperScanDocument,
  getPaperScanReview,
  savePaperScanAnswers,
} from '@services/pcsApi';
import { formatCaseReferenceForDisplay } from '@utils/caseReference';
import {
  type FormAnswers,
  applyClaimantAction,
  applyDefendantAction,
  checkedFromBody,
  formFromAnswers,
  formFromBody,
  summaryRows,
  validateForm,
} from '@utils/paperClaimReview/form';
import {
  CANNOT_CREATE_FROM_PAPER,
  type PaperClaimRefusal,
  type PaperClaimReviewStart,
} from '@utils/paperClaimReview/types';
import { reviewViewModel } from '@utils/paperClaimReview/view';
import { sanitiseUUID } from '@utils/uuid';
import {
  type ValidationIssue,
  errorSummary,
  manageCaseDetailsUrl,
  mapXuiValidation,
  xuiHeaderModel,
} from '@utils/xuiUtils';

export const MAX_SCAN_BYTES = 100 * 1024 * 1024;
export const STALE_SCAN_AGE_MS = 4 * 60 * 60 * 1000;
const READING_REFRESH_SECONDS = 5;
const PDF_MAGIC = '%PDF';

const logger = Logger.getLogger('paperClaim');

const SCAN_EXPIRED = 'The scan has expired. Upload it again.';
const GROUNDS_CHANGED =
  'The grounds for possession have changed with your answers. Check the grounds below, then continue.';

const PAGES = {
  upload: '/upload',
  reading: '/:scanId/reading',
  status: '/:scanId/status',
  review: '/:scanId/review',
  scan: '/:scanId/scan.pdf',
  check: '/:scanId/check',
  confirmation: '/:scanId/confirmation',
  cancel: '/:scanId/cancel',
} as const;

type Page = keyof typeof PAGES;

const route = (page: Page): string => `${PAPER_CLAIM_ROUTE}${PAGES[page]}`;
const pageUrl = (page: Page, scanId?: string): string => route(page).replace(':scanId', scanId ?? '');
const scanIdOf = (req: Request): string => sanitiseUUID(req.params.scanId);

const NOT_FOUND = 'Not Found';

const requireStaff: RequestHandler = (req, res, next) =>
  isStaffUser(req) ? next() : void res.status(404).send(NOT_FOUND);

const requireScanId: RequestHandler = (req, res, next) =>
  req.params.scanId === undefined || sanitiseUUID(req.params.scanId) ? next() : void res.status(404).send(NOT_FOUND);

const journey = [oidcMiddleware, requireStaff, requireScanId];

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_SCAN_BYTES, files: 1 } });

const accessToken = (req: Request): string => req.session.user!.accessToken;

function pageModel(req: Request, issues: ValidationIssue[] = []): Record<string, unknown> {
  const scanId = scanIdOf(req);
  return {
    footerModel: buildFooterModel(),
    headerModel: xuiHeaderModel(req),
    formAction: req.originalUrl,
    errorSummary: errorSummary(issues),
    validationErrors: mapXuiValidation(issues),
    cancelUrl: scanId ? pageUrl('cancel', scanId) : config.get<string>('xui.uri'),
  };
}

const sentences = (error: PaperScanRefusedError): ValidationIssue[] =>
  error.errors.map(message => ({ id: 'paper-claim-review-form', message }));

/** Answers a refused or failed request: pcs-api's sentences on the page, a missing scan as a missing page. */
function fail(
  req: Request,
  res: Response,
  next: NextFunction,
  error: unknown,
  template = 'unavailable',
  extra: Record<string, unknown> = {}
): void {
  if (error instanceof HTTPError && error.status === 403) {
    return void res.status(403).render('paper-claim-review/no-access', {
      ...pageModel(req),
      closeUrl: config.get<string>('xui.uri'),
      message: uploadErrors.noAccess,
    });
  }
  if (error instanceof HTTPError && error.status === 404) {
    return void res.status(404).send(NOT_FOUND);
  }
  if (error instanceof PaperScanRefusedError || error instanceof CallbackRejectedError) {
    const issues =
      error instanceof PaperScanRefusedError
        ? sentences(error)
        : error.reasons.map(message => ({ id: 'paper-claim-review-form', message }));
    return void res.status(error.status).render(`paper-claim-review/${template}`, {
      ...pageModel(req, issues),
      closeUrl: config.get<string>('xui.uri'),
      ...extra,
    });
  }
  next(error);
}

/** Drops what the session keeps for scans started long ago, leaving those another tab may still be working on. */
function forgetStaleScans(req: Request): void {
  const oldest = Date.now() - STALE_SCAN_AGE_MS;
  const { paperClaimReview, paperClaimReadingStartedAt } = req.session;
  for (const [scanId, draft] of Object.entries(paperClaimReview ?? {})) {
    if (draft.savedAt < oldest) {
      delete paperClaimReview![scanId];
    }
  }
  for (const [scanId, startedAt] of Object.entries(paperClaimReadingStartedAt ?? {})) {
    if (startedAt < oldest) {
      delete paperClaimReadingStartedAt![scanId];
    }
  }
}

/** Says the scan has expired, with the way to upload it again. */
function showExpired(req: Request, res: Response): void {
  res.status(410).render('paper-claim-review/expired', {
    ...pageModel(req),
    uploadUrl: pageUrl('upload'),
    message: SCAN_EXPIRED,
  });
}

/**
 * After a refusal, sends the caseworker where the scan has moved on to: the confirmation when the case has been
 * created, as another tab may have, or the expired page. Returns false, leaving the original error to report, if not.
 */
async function showWhereScanMovedOn(req: Request, res: Response, scanId: string): Promise<boolean> {
  try {
    const { status } = await getPaperScan(accessToken(req), scanId);
    if (status === 'CASE_CREATED') {
      res.redirect(pageUrl('confirmation', scanId));
      return true;
    }
    if (status === 'EXPIRED') {
      showExpired(req, res);
      return true;
    }
  } catch {
    // The original error is the one to report.
  }
  return false;
}

/** Says the claim cannot be created from paper, and why, with the way back to Manage Case: no review, no form. */
function showRefusal(req: Request, res: Response, refusal: PaperClaimRefusal): void {
  res.render('paper-claim-review/refused', {
    ...pageModel(req),
    message: refusal.message,
    reasons: refusal.reasons,
    closeUrl: config.get<string>('xui.uri'),
  });
}

/** What pcs-api refuses a request with for a claim that cannot be created from paper. */
const refusedAsPaperClaim = (messages: readonly string[]): PaperClaimRefusal | undefined =>
  messages.includes(CANNOT_CREATE_FROM_PAPER)
    ? { code: 'CANNOT_CREATE_FROM_PAPER', message: CANNOT_CREATE_FROM_PAPER, reasons: [] }
    : undefined;

/** The review's data, or undefined after sending the caseworker to the page the scan's progress calls for. */
async function loadReview(req: Request, res: Response, scanId: string): Promise<PaperClaimReviewStart | undefined> {
  try {
    const start = await getPaperScanReview(accessToken(req), scanId);
    if (start.refusal) {
      showRefusal(req, res, start.refusal);
      return undefined;
    }
    return start;
  } catch (error) {
    if (error instanceof HTTPError && error.status === 409) {
      const state = await getPaperScan(accessToken(req), scanId);
      if (state.status === 'EXPIRED') {
        showExpired(req, res);
        return undefined;
      }
      res.redirect(pageUrl(state.status === 'CASE_CREATED' ? 'confirmation' : 'reading', scanId));
      return undefined;
    }
    throw error;
  }
}

function renderReview(
  req: Request,
  res: Response,
  start: PaperClaimReviewStart,
  form: FormAnswers,
  checked: string[],
  issues: ValidationIssue[] = [],
  status = 200,
  groundsNotice?: string
): void {
  res.status(status).render('paper-claim-review/review', {
    ...pageModel(req, issues),
    groundsNotice,
    ...reviewViewModel(
      start,
      form,
      checked,
      issues.map(issue => issue.id)
    ),
  });
}

function answerRows(scanId: string, rows: { key: string; html: string; anchor: string }[]): unknown[] {
  return rows.map(row => ({
    key: { text: row.key },
    value: { html: row.html },
    actions: {
      items: [
        {
          href: `${pageUrl('review', scanId)}#${row.anchor}`,
          text: 'Change',
          visuallyHiddenText: row.key.toLowerCase(),
        },
      ],
    },
  }));
}

function isPdf(file: Express.Multer.File): boolean {
  return (
    /\.pdf$/i.test(file.originalname) && file.buffer.subarray(0, PDF_MAGIC.length).toString('latin1') === PDF_MAGIC
  );
}

const uploadErrors = {
  none: 'Select the scanned paper claim',
  notPdf: 'The scanned paper claim must be a PDF',
  tooBig: `The scanned paper claim must be smaller than ${MAX_SCAN_BYTES / 1024 / 1024}MB`,
  failed: 'The scan could not be uploaded. Try again.',
  noAccess: 'You do not have access to create cases from paper. Ask your team leader for access.',
} as const;

/** A failed upload as the upload script reads it: a 401 sends the caseworker to sign in, a 403 says they lack the role. */
function respondUploadFailure(res: Response, status: number | undefined): void {
  if (status === 401) {
    return void res.status(401).json({ errors: [uploadErrors.failed] });
  }
  const noAccess = status === 403;
  res.status(noAccess ? 403 : 502).json({ errors: [noAccess ? uploadErrors.noAccess : uploadErrors.failed] });
}

export default function paperClaimRoutes(app: Application): void {
  app.get(route('upload'), ...journey, (req: Request, res: Response, next: NextFunction) => {
    forgetStaleScans(req);
    req.session.save(error =>
      error
        ? next(error)
        : res.render('paper-claim-review/upload', { ...pageModel(req), maxMb: MAX_SCAN_BYTES / 1024 / 1024 })
    );
  });

  app.post(
    route('upload'),
    ...journey,
    (req: Request, res: Response, next: NextFunction) =>
      upload.single('scan')(req, res, error => {
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          return void res.status(400).json({ errors: [uploadErrors.tooBig] });
        }
        if (error) {
          return next(error);
        }
        next();
      }),
    async (req: Request, res: Response, next: NextFunction) => {
      const file = req.file;
      if (!file || file.size === 0) {
        return void res.status(400).json({ errors: [uploadErrors.none] });
      }
      if (!isPdf(file)) {
        return void res.status(400).json({ errors: [uploadErrors.notPdf] });
      }

      let document: Awaited<ReturnType<typeof uploadDocument>>;
      try {
        document = await uploadDocument(file, accessToken(req));
      } catch (error) {
        const status = isAxiosError(error)
          ? error.response?.status
          : error instanceof HTTPError
            ? error.status
            : undefined;
        logger.warn('The scan upload to CDAM failed', { status });
        return void respondUploadFailure(res, status);
      }

      try {
        const scanId = await createPaperScan(accessToken(req), {
          url: document.document_url,
          binaryUrl: document.document_binary_url,
          filename: document.document_filename,
          hashToken: document.document_hash,
        });
        res.status(201).json({ scanId, next: pageUrl('reading', scanId) });
      } catch (error) {
        if (error instanceof PaperScanRefusedError) {
          return void res.status(error.status).json({ errors: error.errors });
        }
        if (error instanceof HTTPError && (error.status === 401 || error.status === 403)) {
          return void respondUploadFailure(res, error.status);
        }
        next(error);
      }
    }
  );

  app.get(route('reading'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    const scanId = scanIdOf(req);
    try {
      const state = await getPaperScan(accessToken(req), scanId);
      if (state.status === 'EXPIRED') {
        delete req.session.paperClaimReadingStartedAt?.[scanId];
        return showExpired(req, res);
      }
      if (
        state.status === 'CASE_CREATED' ||
        state.status === 'EXTRACTED' ||
        state.status === 'FAILED' ||
        state.status === 'ANSWERS_SAVED'
      ) {
        delete req.session.paperClaimReadingStartedAt?.[scanId];
        return res.redirect(pageUrl(state.status === 'CASE_CREATED' ? 'confirmation' : 'review', scanId));
      }

      const startedAt = req.session.paperClaimReadingStartedAt?.[scanId] ?? Date.now();
      req.session.paperClaimReadingStartedAt = { ...req.session.paperClaimReadingStartedAt, [scanId]: startedAt };
      const registeredAt = state.createdAt ? Date.parse(state.createdAt) : Number.NaN;
      const elapsedMs = Math.max(0, Date.now() - (Number.isNaN(registeredAt) ? startedAt : registeredAt));
      const expectedReadSeconds = config.get<number>('paperClaim.expectedReadSeconds');
      req.session.save(saveError =>
        saveError
          ? next(saveError)
          : res.render('paper-claim-review/reading', {
              ...pageModel(req),
              statusUrl: pageUrl('status', scanId),
              nextUrl: pageUrl('review', scanId),
              uploadUrl: pageUrl('upload'),
              elapsedMs,
              slow: elapsedMs >= expectedReadSeconds * 1000,
              expectedReadSeconds,
              refreshSeconds: READING_REFRESH_SECONDS,
            })
      );
    } catch (error) {
      fail(req, res, next, error);
    }
  });

  app.get(route('status'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const state = await getPaperScan(accessToken(req), scanIdOf(req));
      res.json({ status: state.status });
    } catch (error) {
      fail(req, res, next, error);
    }
  });

  app.get(route('scan'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const document = await getPaperScanDocument(accessToken(req), scanIdOf(req));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline; filename="scan.pdf"');
      if (document.contentLength) {
        res.setHeader('Content-Length', document.contentLength);
      }
      pipeline(document.stream, res, error => {
        if (!error) {
          return;
        }
        logger.warn('Streaming the scan to the browser failed', { scanId: scanIdOf(req), error: error.message });
        if (!res.headersSent && !res.destroyed) {
          next(new HTTPError('Failed to stream scan', 502));
        }
      });
    } catch (error) {
      fail(req, res, next, error);
    }
  });

  app.get(route('review'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    const scanId = scanIdOf(req);
    try {
      const start = await loadReview(req, res, scanId);
      if (start) {
        const draft = req.session.paperClaimReview?.[scanId];
        renderReview(req, res, start, draft?.form ?? formFromAnswers(start.answers), draft?.checked ?? []);
      }
    } catch (error) {
      fail(req, res, next, error);
    }
  });

  app.post(route('review'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    const scanId = scanIdOf(req);
    const form = formFromBody(req.body);
    const checked = checkedFromBody(req.body);

    try {
      const start = await loadReview(req, res, scanId);
      if (!start) {
        return;
      }
      if (applyDefendantAction(form, req.body?.action) || applyClaimantAction(form, req.body?.action)) {
        return renderReview(req, res, start, form, checked);
      }

      const { issues, request, groundsChanged } = validateForm(form, start.options, start.answers);
      if (groundsChanged) {
        return renderReview(req, res, start, form, checked, issues, issues.length > 0 ? 400 : 200, GROUNDS_CHANGED);
      }
      if (issues.length > 0 || !request) {
        return renderReview(req, res, start, form, checked, issues, 400);
      }

      const saved = await savePaperScanAnswers(accessToken(req), scanId, request);
      if (!saved.valid) {
        const refusal = refusedAsPaperClaim(saved.errors);
        if (refusal) {
          return showRefusal(req, res, refusal);
        }
        const refused = saved.errors.map(message => ({ id: 'paper-claim-review-form', message }));
        return renderReview(req, res, start, form, checked, refused, 400);
      }

      req.session.paperClaimReview = {
        ...req.session.paperClaimReview,
        [scanId]: { form, checked, savedAt: Date.now() },
      };
      req.session.save(error => (error ? next(error) : res.redirect(pageUrl('check', scanId))));
    } catch (error) {
      if (error instanceof HTTPError && error.status === 409 && (await showWhereScanMovedOn(req, res, scanId))) {
        return;
      }
      fail(req, res, next, error);
    }
  });

  app.get(route('check'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    const scanId = scanIdOf(req);
    try {
      const state = await getPaperScan(accessToken(req), scanId);
      if (state.status === 'CASE_CREATED') {
        return res.redirect(pageUrl('confirmation', scanId));
      }
      if (state.status === 'EXPIRED') {
        return showExpired(req, res);
      }
      if (state.status !== 'ANSWERS_SAVED') {
        return res.redirect(pageUrl('review', scanId));
      }
      const start = await getPaperScanReview(accessToken(req), scanId);
      if (start.refusal) {
        return showRefusal(req, res, start.refusal);
      }
      res.render('paper-claim-review/check-your-answers', {
        ...pageModel(req),
        answerRows: answerRows(scanId, summaryRows(start.answers, start.options)),
      });
    } catch (error) {
      fail(req, res, next, error);
    }
  });

  app.post(route('check'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    const scanId = scanIdOf(req);
    if (req.body?.action === 'previous') {
      return res.redirect(pageUrl('review', scanId));
    }

    let answerRowsForPage: unknown[] = [];
    try {
      await ccdCaseService.createCaseFromPaper(accessToken(req), scanId);
    } catch (error) {
      if (await showWhereScanMovedOn(req, res, scanId)) {
        return;
      }
      if (error instanceof CallbackRejectedError) {
        const refusal = refusedAsPaperClaim(error.reasons);
        try {
          const start = await getPaperScanReview(accessToken(req), scanId);
          if (refusal) {
            return showRefusal(req, res, start.refusal ?? refusal);
          }
          answerRowsForPage = answerRows(scanId, summaryRows(start.answers, start.options));
        } catch (reviewError) {
          logger.error('Could not list the answers beside the refusal to create the case', {
            scanId,
            error: reviewError instanceof Error ? reviewError.message : String(reviewError),
          });
        }
        if (refusal) {
          return showRefusal(req, res, refusal);
        }
        return fail(req, res, next, error, 'check-your-answers', { answerRows: answerRowsForPage });
      }
      return fail(req, res, next, error);
    }

    delete req.session.paperClaimReview?.[scanId];
    req.session.save(error => (error ? next(error) : res.redirect(pageUrl('confirmation', scanId))));
  });

  app.get(route('confirmation'), ...journey, async (req: Request, res: Response, next: NextFunction) => {
    const scanId = scanIdOf(req);
    try {
      const state = await getPaperScan(accessToken(req), scanId);
      if (state.status !== 'CASE_CREATED' || !state.caseReference) {
        return res.redirect(pageUrl('review', scanId));
      }
      delete req.session.paperClaimReview?.[scanId];
      delete req.session.paperClaimReadingStartedAt?.[scanId];
      res.render('paper-claim-review/confirmation', {
        ...pageModel(req),
        title: 'Case created',
        bodyLines: [`Case number: ${formatCaseReferenceForDisplay(state.caseReference)}`],
        closeUrl: manageCaseDetailsUrl(state.caseReference),
      });
    } catch (error) {
      fail(req, res, next, error);
    }
  });

  app.get(route('cancel'), ...journey, (req: Request, res: Response, next: NextFunction) => {
    delete req.session.paperClaimReview?.[scanIdOf(req)];
    req.session.save(error => (error ? next(error) : res.redirect(config.get<string>('xui.uri'))));
  });
}
