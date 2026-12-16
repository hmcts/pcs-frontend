import { randomUUID } from 'crypto';

import { type AxiosError, isAxiosError } from 'axios';
import { Application, Request, Response } from 'express';
import multer from 'multer';

import { HTTPError } from '../HttpError';
import { oidcMiddleware } from '../middleware';
import { findStep, getUserVariant } from '../steps';
import { getUserToken } from '../steps/utils';

import type { DocumentStorage } from '@modules/documents/storage';
import { Logger } from '@modules/logger';
import { RedisLockTimeoutError, withRedisLock } from '@modules/redisLock';
import type { CcdCollectionItem, CcdUploadedDocument } from '@services/ccdCase.interface';
import { deleteDocument, getDocumentBinary, uploadDocument } from '@services/cdamService';
import type { CdamDocument } from '@services/documentUpload.interface';
import { toCaseReference16 } from '@utils/caseReference';
import {
  UPLOAD_MAX_FILENAME_LENGTH,
  UPLOAD_MAX_FILE_SIZE_BYTES,
  UPLOAD_MAX_FILE_SIZE_MB,
  UPLOAD_MAX_MEDIA_FILE_SIZE_BYTES,
  UPLOAD_MAX_MEDIA_FILE_SIZE_MB,
  UPLOAD_MAX_TOTAL_SIZE_BYTES,
  UPLOAD_MAX_TOTAL_SIZE_MB,
  type UploadRestriction,
  type UploadValidationError,
  type UploadValidationOptions,
  effectivePerFileByteLimit,
  formatSizeForDisplay,
  getUploadErrorKey,
  isMediaExtension,
  validateFileType,
  validateUploadedFile,
} from '@utils/documentUploadValidation';

const logger = Logger.getLogger('document-proxy');

/** Thrown from saveDraftWithNewDocument when total draft size would exceed the cap (CDAM doc is deleted first). */
const DOCUMENT_TOTAL_SIZE_EXCEEDED = 'DOCUMENT_TOTAL_SIZE_EXCEEDED';

/**
 * A storage refuses an upload with 409 when the page no longer applies, such as one open in an older tab after its
 * question was answered No. The file is deleted from CDAM and the claimant told to check their answer.
 */
const UPLOAD_NOT_ASKED = 409;

type RequestWithUploadValidation = Request & { uploadValidation?: UploadValidationOptions };

export class UploadValidationFailure extends Error {
  constructor(public readonly validationError: UploadValidationError) {
    super('UPLOAD_VALIDATION_ERROR');
    this.name = 'UploadValidationFailure';
  }
}

export function fileFilter(req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback): void {
  const opts = (req as RequestWithUploadValidation).uploadValidation ?? {};
  // Size is unknown at fileFilter time; multer.limits.fileSize enforces the per-file byte cap during streaming.
  const error = validateUploadedFile(
    { originalname: file.originalname, mimetype: file.mimetype, size: 0 },
    { maxFilenameLength: opts.maxFilenameLength, restriction: opts.restriction }
  );
  if (error) {
    cb(new UploadValidationFailure(error));
    return;
  }

  const result = validateFileType(file.mimetype, file.originalname, opts.restriction);
  if (result === 'ok') {
    cb(null, true);
    return;
  }
  if (result === 'filename_too_long') {
    cb(new Error('FILENAME_TOO_LONG'));
    return;
  }
  cb(new Error(result === 'blocked_media' ? 'BLOCKED_MEDIA' : 'INVALID_FILE_TYPE'));
}

const upload = multer({
  limits: { fileSize: UPLOAD_MAX_FILE_SIZE_BYTES },
  fileFilter,
});

const multerByLimit = new Map<number, ReturnType<typeof multer>>();
multerByLimit.set(UPLOAD_MAX_FILE_SIZE_BYTES, upload);

function getMulterForLimit(limitBytes: number): ReturnType<typeof multer> {
  let instance = multerByLimit.get(limitBytes);
  if (!instance) {
    instance = multer({ limits: { fileSize: limitBytes }, fileFilter });
    multerByLimit.set(limitBytes, instance);
  }
  return instance;
}

type ErrorTranslations = ReturnType<typeof getErrorTranslations>;

function translateValidationError(req: Request, error: UploadValidationError, restriction?: UploadRestriction): string {
  const { key, params } = getUploadErrorKey(error, restriction);
  return req.t(key, params);
}

function getErrorTranslations(req: Request) {
  const t = req.t;
  return {
    wrongType: t('errors.documentUpload.wrongFileTypeDocStore'),
    tooLarge: t('errors.documentUpload.fileTooLargeDocStore', {
      maxSize: formatSizeForDisplay(UPLOAD_MAX_FILE_SIZE_MB),
    }),
    tooLargeMedia: t('errors.documentUpload.fileTooLargeMedia', {
      maxSize: formatSizeForDisplay(UPLOAD_MAX_MEDIA_FILE_SIZE_MB),
    }),
    filenameTooLong: t('errors.documentUpload.filenameTooLong', { maxLength: String(UPLOAD_MAX_FILENAME_LENGTH) }),
    totalTooLarge: t('errors.documentUpload.fileTotalTooLargeDocStore', {
      maxSize: formatSizeForDisplay(UPLOAD_MAX_TOTAL_SIZE_MB),
    }),
    noFile: t('errors.documentUpload.noFileSelected'),
    uploadFailed: t('errors.documentUpload.uploadFailed'),
    uploadNotAsked: t('errors.documentUpload.uploadNotAsked'),
    fileEmptyOrDamaged: t('errors.documentUpload.fileEmptyOrDamaged'),
    deleteFailed: t('errors.documentUpload.fileDeleteFailed'),
    documentNotFound: t('errors.documentUpload.documentUrlRequired'),
    downloadFailed: t('errors.documentUpload.downloadFailed'),
    uploadSuccess: (filename: string) => t('errors.documentUpload.uploadSuccess', { filename }),
  };
}

function getTotalDocumentSizeBytes(docs: CcdCollectionItem<CcdUploadedDocument>[]): number {
  return docs.reduce((total, doc) => total + (doc.value.sizeInBytes || 0), 0);
}

export function handleMulterError(
  err: Error | null | undefined,
  req: Request,
  res: Response,
  next: (err?: unknown) => void
): void {
  if (!err) {
    next();
    return;
  }
  const errors = getErrorTranslations(req);
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    const opts = (req as RequestWithUploadValidation).uploadValidation;
    const message = translateValidationError(
      req,
      { kind: 'file_too_large', maxBytes: effectivePerFileByteLimit(opts) },
      opts?.restriction
    );
    res.status(400).json({ error: { message } });
    return;
  }
  if (err instanceof UploadValidationFailure) {
    const restriction = (req as RequestWithUploadValidation).uploadValidation?.restriction;
    res.status(400).json({ error: { message: translateValidationError(req, err.validationError, restriction) } });
    return;
  }
  if (err.message === 'FILENAME_TOO_LONG') {
    res.status(400).json({ error: { message: errors.filenameTooLong } });
    return;
  }
  next(err);
}

function uploadCtx(req: Request): { storage: DocumentStorage; uploadValidation?: UploadValidationOptions } {
  const slug = req.params.journey as string | undefined;
  const stepName = req.params.step as string | undefined;
  const variant = getUserVariant(req);
  const step = slug && stepName ? findStep(slug, stepName, variant) : undefined;
  if (!step?.documentStorage) {
    logger.warn('Upload requested without documentStorage', { slug, stepName, variant });
    throw new HTTPError('Not found', 404);
  }
  return { storage: step.documentStorage, uploadValidation: step.uploadValidation };
}

// Per-case cross-pod mutex. Two concurrent uploads/deletes for the same case
// can otherwise race on the read-modify-write of the documents collection and
// silently drop entries. The lock serialises only the cheap append-and-save
// phase; CDAM uploads run in parallel outside the lock.
const CASE_LOCK_TTL_MS = 30_000;
// A multi-file upload sends up to ~10 parallel requests whose locked phases (CCD read + draft
// save, 1-3s each) run back to back, so the last waiter can queue behind the whole batch.
const CASE_LOCK_WAIT_TIMEOUT_MS = 60_000;

function caseLock<T>(req: Request, caseId: string, fn: () => Promise<T>): Promise<T> {
  const redis = req.app.locals.redisClient;
  if (!redis) {
    logger.error('redisClient missing on app.locals; cannot serialise document collection writes');
    throw new HTTPError('Internal server error', 500);
  }
  return withRedisLock(
    redis,
    `pcs:case-documents:${toCaseReference16(caseId) ?? caseId}`,
    { ttlMs: CASE_LOCK_TTL_MS, waitTimeoutMs: CASE_LOCK_WAIT_TIMEOUT_MS },
    fn
  );
}

async function saveDraftWithNewDocument(req: Request, entry: CcdCollectionItem<CcdUploadedDocument>): Promise<number> {
  const caseId = req.params.caseReference as string;
  const { storage } = uploadCtx(req);
  const token = getUserToken(req);

  const deleteOrphanedUpload = async (reason: string): Promise<void> => {
    try {
      await deleteDocument(entry.value.document.document_url, token);
    } catch (deleteErr) {
      logger.error(`Failed to delete CDAM document after ${reason}`, {
        error: deleteErr instanceof Error ? deleteErr.message : String(deleteErr),
      });
    }
  };

  try {
    return await caseLock(req, caseId, async () => {
      const existing = await storage.readFresh(req);
      const newTotalSize = getTotalDocumentSizeBytes(existing) + (entry.value.sizeInBytes ?? 0);
      if (newTotalSize > UPLOAD_MAX_TOTAL_SIZE_BYTES) {
        await deleteOrphanedUpload('total-size cap rejection');
        throw new HTTPError(DOCUMENT_TOTAL_SIZE_EXCEEDED, 400);
      }
      const updated = [...existing, entry];
      await storage.save(req, updated);
      return updated.length - 1;
    });
  } catch (error) {
    if (error instanceof RedisLockTimeoutError) {
      await deleteOrphanedUpload('case lock timeout');
    }
    if (error instanceof HTTPError && error.status === UPLOAD_NOT_ASKED) {
      await deleteOrphanedUpload('the page no longer applying');
    }
    throw error;
  }
}

async function removeDraftDocument(req: Request, docId: string): Promise<'removed' | 'stale'> {
  const caseId = req.params.caseReference as string;
  const { storage } = uploadCtx(req);

  return caseLock(req, caseId, async () => {
    const existing = await storage.readFresh(req);
    const docToDelete = existing.find(d => d.id === docId);
    if (!docToDelete) {
      return 'stale';
    }
    const updated = existing.filter(d => d.id !== docId);
    await storage.save(req, updated);
    await deleteDocument(docToDelete.value.document.document_url, getUserToken(req));
    return 'removed';
  });
}

// Generate the collection-item id on the frontend. CCD treats collection items
// with stable ids as "existing" (preserved across draft round-trips); items
// without ids are treated as new each round-trip and can be lost/duplicated by
// the backend's merge logic. This matches the original fileUpload.ts behaviour
// that was dropped during the BFF proxy refactor.
function cdamToCcdDocument(cdamDoc: CdamDocument): CcdCollectionItem<CcdUploadedDocument> {
  return {
    id: randomUUID(),
    value: {
      document: {
        document_url: cdamDoc.document_url,
        document_binary_url: cdamDoc.document_binary_url,
        document_filename: cdamDoc.document_filename,
        // Sent with the draft so pcs-api can attach the file to the case; unattached, CDAM stops serving it
        // after a day.
        ...(cdamDoc.document_hash ? { document_hash: cdamDoc.document_hash } : {}),
      },
      contentType: cdamDoc.content_type,
      sizeInBytes: cdamDoc.size,
    },
  };
}

function buildUploadResponse(
  errors: ErrorTranslations,
  cdamDoc: CdamDocument,
  docId: string,
  index: number
): Record<string, unknown> {
  const filename = cdamDoc.document_filename;
  const safeFilename = filename
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  return {
    success: {
      messageText: errors.uploadSuccess(filename),
      messageHtml: errors.uploadSuccess(safeFilename),
    },
    file: {
      // MOJ multi-file-upload uses this as the delete button's value attribute.
      // Send the stable CCD collection id so deletes are idempotent and order-independent.
      filename: docId,
      originalname: filename,
    },
    document: {
      index,
      id: docId,
      document_filename: filename,
      sizeInBytes: cdamDoc.size,
      content_type: cdamDoc.content_type,
    },
  };
}

function sanitiseFilename(filename: string): string {
  return filename.replace(/["\\\n\r]/g, '_');
}

function validateDocumentIndex(indexParam: string, docs: CcdCollectionItem<CcdUploadedDocument>[]): number | null {
  const docIndex = Number(indexParam);
  if (Number.isNaN(docIndex) || !Number.isInteger(docIndex) || docIndex < 0 || docIndex >= docs.length) {
    return null;
  }
  return docIndex;
}

/** What dm-store says for a file that is empty or not an allowed type (UploadDocumentsCommand's messages). */
const EMPTY_OR_DAMAGED_REASONS = ['file size is less than allowed limit', 'contains a disallowed file type'];

/**
 * Whether CDAM failed because the document store refused the file as empty or of a disallowed type. dm-store answers
 * 422 for every upload validation failure, including a password protected PDF and a file over the size limit, which
 * need a different message, so the reason is matched. CDAM's controller advice turns the 422 into a 500 whose body
 * `error` names it ("422 UNPROCESSABLE_ENTITY: <reason>"); a plain 422 carries the reason the same way.
 */
type DocumentStoreErrorBody = { error?: unknown; message?: unknown } | string;

/** What CDAM or dm-store said was wrong, from the body's `error` and `message` or a plain text body, cut short for logs. */
function refusalReasonOf(error: AxiosError): string {
  const data = error.response?.data as DocumentStoreErrorBody | undefined;
  const reason = typeof data === 'string' ? data : `${data?.error ?? ''} ${data?.message ?? ''}`;
  return reason.trim().slice(0, 200);
}

function isFileEmptyOrDamaged(error: unknown): error is AxiosError<DocumentStoreErrorBody> {
  if (!isAxiosError(error)) {
    return false;
  }
  const status = error.response?.status;
  const reason = refusalReasonOf(error).toLowerCase();
  const refused = status === 422 || (status === 500 && reason.includes('422 unprocessable_entity'));
  return refused && EMPTY_OR_DAMAGED_REASONS.some(known => reason.includes(known));
}

export default function documentProxyRoutes(app: Application): void {
  // Document download proxy - browser requests by CCD field index, Express streams from CDAM
  app.get(
    '/case/:caseReference/:journey/:step/document/:index',
    oidcMiddleware,
    async (req: Request, res: Response) => {
      const errors = getErrorTranslations(req);
      try {
        const existingDocs = await uploadCtx(req).storage.read(req);
        const docIndex = validateDocumentIndex(req.params.index as string, existingDocs);
        if (docIndex === null) {
          return res.status(404).json({ error: { message: errors.documentNotFound } });
        }

        const doc = existingDocs[docIndex];
        const { stream, contentType } = await getDocumentBinary(
          doc.value.document.document_binary_url,
          getUserToken(req)
        );

        const filename = sanitiseFilename(doc.value.document.document_filename);
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Security-Policy', 'sandbox');
        res.setHeader('X-Content-Type-Options', 'nosniff');

        stream.on('error', (err: Error) => {
          logger.error('Stream error while proxying document', { error: err.message });
          if (!res.headersSent) {
            res.status(502).json({ error: { message: errors.downloadFailed } });
          }
        });

        stream.pipe(res);
      } catch (error) {
        if (error instanceof HTTPError && error.status === 404) {
          return res.status(404).json({ error: { message: errors.documentNotFound } });
        }
        logger.error('Failed to proxy document from CDAM', {
          error: error instanceof Error ? error.message : String(error),
        });
        return res.status(502).json({ error: { message: errors.downloadFailed } });
      }
    }
  );

  app.post(
    '/case/:caseReference/:journey/:step/upload',
    oidcMiddleware,
    (req: Request, res: Response, next) => {
      // Resolve step-level opts early so multer + fileFilter see the right limits.
      // Step resolution errors (missing step / documentStorage) surface in the final handler.
      try {
        const ctx = uploadCtx(req);
        (req as RequestWithUploadValidation).uploadValidation = ctx.uploadValidation;
      } catch {
        // Defer the 404 to the final handler so it can format the locale message.
      }
      const opts = (req as RequestWithUploadValidation).uploadValidation;
      const limit = effectivePerFileByteLimit(opts);
      getMulterForLimit(limit).single('documents')(req, res, async err => {
        handleMulterError(err, req, res, next);
      });
    },
    async (req: Request, res: Response) => {
      const errors = getErrorTranslations(req);
      try {
        if (!req.file) {
          return res.status(400).json({ error: { message: errors.noFile } });
        }

        // Image files have a tighter cap than documents. multer.limits.fileSize enforces the larger
        // (document) cap during streaming; this re-check rejects oversize images before CDAM upload.
        if (isMediaExtension(req.file.originalname) && req.file.size > UPLOAD_MAX_MEDIA_FILE_SIZE_BYTES) {
          return res.status(400).json({ error: { message: errors.tooLargeMedia } });
        }

        uploadCtx(req);

        // Only make a claim (restricted) uploads get the "empty or damaged" message, whose Welsh text is still a
        // placeholder; other journeys keep the translated generic message.
        const emptyOrDamaged = (req as RequestWithUploadValidation).uploadValidation?.restriction
          ? errors.fileEmptyOrDamaged
          : errors.uploadFailed;

        // An empty file can never be stored: say so now rather than let the document store refuse it.
        if (req.file.size === 0) {
          return res.status(400).json({ error: { message: emptyOrDamaged } });
        }

        // Post-upload validation: catches size checks that fileFilter can't do (size unknown there).
        // Filename + type were already caught in fileFilter; this is a defence-in-depth re-check plus
        // the per-bucket size routing.
        const opts = (req as RequestWithUploadValidation).uploadValidation;
        if (opts) {
          const postUploadError = validateUploadedFile(
            { originalname: req.file.originalname, mimetype: req.file.mimetype, size: req.file.size },
            opts
          );
          if (postUploadError) {
            return res
              .status(400)
              .json({ error: { message: translateValidationError(req, postUploadError, opts.restriction) } });
          }
        }

        let cdamDoc: Awaited<ReturnType<typeof uploadDocument>>;
        try {
          cdamDoc = await uploadDocument(req.file, getUserToken(req));
        } catch (error) {
          // Retrying the same file cannot help when the document store found it empty or not an allowed type. Any
          // other failure, including its other 422s (password protected, too large), stays the generic message below.
          if (isFileEmptyOrDamaged(error)) {
            logger.warn('The document store refused the uploaded file as empty or damaged', {
              status: error.response?.status,
              reason: refusalReasonOf(error),
            });
            return res.status(422).json({ error: { message: emptyOrDamaged } });
          }
          throw error;
        }
        const entry = cdamToCcdDocument(cdamDoc);
        const index = await saveDraftWithNewDocument(req, entry);
        return res.json(buildUploadResponse(errors, cdamDoc, entry.id as string, index));
      } catch (error) {
        if (error instanceof HTTPError && error.status === 404) {
          return res.status(404).json({ error: { message: errors.documentNotFound } });
        }
        if (error instanceof HTTPError && error.status === UPLOAD_NOT_ASKED) {
          return res.status(UPLOAD_NOT_ASKED).json({ error: { message: errors.uploadNotAsked } });
        }
        if (error instanceof HTTPError && error.status === 400 && error.message === DOCUMENT_TOTAL_SIZE_EXCEEDED) {
          return res.status(400).json({ error: { message: errors.totalTooLarge } });
        }
        logger.error('Failed to upload document to CDAM', {
          error: error instanceof Error ? error.message : String(error),
        });
        return res.status(502).json({ error: { message: errors.uploadFailed } });
      }
    }
  );

  app.post('/case/:caseReference/:journey/:step/delete', oidcMiddleware, async (req: Request, res: Response) => {
    const errors = getErrorTranslations(req);
    try {
      const docId = (req.body as Record<string, string>).delete;
      if (typeof docId !== 'string' || docId.length === 0) {
        return res.status(404).json({ error: { message: errors.documentNotFound } });
      }

      // Delete is idempotent: a missing doc means it's already gone (concurrent
      // delete from another tab/click). Treat as success so the client converges.
      await removeDraftDocument(req, docId);
      return res.json({ success: true });
    } catch (error) {
      if (error instanceof HTTPError && error.status === 404) {
        return res.status(404).json({ error: { message: errors.documentNotFound } });
      }
      logger.error('Failed to delete document from CDAM', {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(502).json({ error: { message: errors.deleteFailed } });
    }
  });
}
