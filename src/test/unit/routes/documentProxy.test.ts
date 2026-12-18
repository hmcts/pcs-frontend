jest.mock('multer', () => {
  class MockMulterError extends Error {
    code: string;
    field?: string;
    constructor(code: string, field?: string) {
      super(code);
      this.code = code;
      this.field = field;
      this.name = 'MulterError';
    }
  }

  const mockSingle = jest.fn((_field: string) => (req: unknown, _res: unknown, cb: (err: unknown) => void) => {
    cb((req as { __mockMulterErr?: unknown }).__mockMulterErr);
  });

  const multerFactory = jest.fn(() => ({ single: mockSingle })) as unknown as {
    (opts?: unknown): { single: jest.Mock };
    MulterError: typeof MockMulterError;
    default: unknown;
  };
  multerFactory.MulterError = MockMulterError;
  multerFactory.default = multerFactory;

  return multerFactory;
});

jest.mock('../../../main/modules/logger', () => {
  const loggerInstance = { error: jest.fn(), info: jest.fn(), warn: jest.fn() };
  return { Logger: { getLogger: jest.fn(() => loggerInstance) } };
});

jest.mock('../../../main/services/cdamService', () => ({
  uploadDocument: jest.fn(),
  deleteDocument: jest.fn(),
  getDocumentBinary: jest.fn(),
}));

jest.mock('../../../main/steps/index', () => ({
  findStep: jest.fn(),
  journeyForSlug: jest.fn(),
  getUserVariant: jest.fn().mockReturnValue('default'),
}));

jest.mock('../../../main/middleware', () => ({
  oidcMiddleware: jest.fn((_req: unknown, _res: unknown, next: () => void) => next()),
}));

// Replace the production Redis-backed lock with an in-process per-key serialiser.
// The concurrency-safety tests below run several uploads/deletes in parallel
// against `Promise.all`; we need real serialisation in tests for those assertions
// to mean anything, but we can't (and shouldn't) stand up a real Redis here.
jest.mock('../../../main/modules/redisLock', () => {
  const tails = new Map<string, Promise<unknown>>();
  return {
    withRedisLock: jest.fn(async (_redis: unknown, key: string, _opts: unknown, fn: () => Promise<unknown>) => {
      const previous = tails.get(key) ?? Promise.resolve();
      const settled = previous.then(() => fn());
      // Chain the next caller on us; swallow errors so one failing holder
      // doesn't poison the queue.
      tails.set(
        key,
        settled.catch(() => undefined)
      );
      return settled;
    }),
    RedisLockTimeoutError: class extends Error {},
  };
});

import { AxiosError } from 'axios';
import type { Application, Request, Response } from 'express';
import multer from 'multer';

import { HTTPError, UploadNotAskedError } from '../../../main/HttpError';
import documentProxyRoutes, {
  UploadValidationFailure,
  fileFilter,
  handleMulterError,
} from '../../../main/routes/documentProxy';

import { deleteDocument, uploadDocument } from '@services/cdamService';
import { UPLOAD_MAX_TOTAL_SIZE_BYTES } from '@utils/documentUploadValidation';

const mockUploadDocument = uploadDocument as jest.Mock;
const mockDeleteDocument = deleteDocument as jest.Mock;

const mockT = (key: string, opts?: Record<string, unknown>) =>
  opts?.filename !== undefined ? `${key}:${opts.filename as string}` : key;

// Build a DocumentStorage adapter mock and wire the findStep mock to return it.
// Tests that want to simulate specific state drive it via mockReadFresh.mockResolvedValueOnce.
function makeStorageMock(initialDocs: unknown[] = []) {
  const mockRead = jest.fn().mockResolvedValue(initialDocs);
  const mockReadFresh = jest.fn().mockResolvedValue(initialDocs);
  const mockSave = jest.fn().mockResolvedValue(undefined);

  const { findStep } = require('../../../main/steps/index');
  (findStep as jest.Mock).mockReturnValue({
    documentStorage: { read: mockRead, readFresh: mockReadFresh, save: mockSave },
  });

  return { mockRead, mockReadFresh, mockSave };
}

function makeReqWithDocs(overrides: Record<string, unknown>, docs: unknown[] = []) {
  makeStorageMock(docs);
  return {
    session: { user: { accessToken: 'token' } },
    params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document' },
    app: { locals: { redisClient: {} } },
    t: mockT,
    res: {
      locals: {
        validatedCase: {
          possessionClaimResponse: {
            defendantResponses: { defendantDocuments: docs },
          },
        },
      },
    },
    ...overrides,
  } as unknown as Request;
}

const existingDoc = {
  id: 'existing-doc-id',
  value: {
    document: {
      document_url: 'http://dm/doc/existing-uuid',
      document_binary_url: 'http://dm/doc/existing-uuid/binary',
      document_filename: 'existing.pdf',
    },
    contentType: 'application/pdf',
    sizeInBytes: 500,
  },
};

describe('documentProxyRoutes', () => {
  let mockApp: Application;

  beforeEach(() => {
    jest.clearAllMocks();
    makeStorageMock([]);
    mockApp = {
      get: jest.fn(),
      post: jest.fn(),
    } as unknown as Application;

    documentProxyRoutes(mockApp);
  });

  it('registers journey-agnostic upload, delete and document download routes', () => {
    expect(mockApp.get).toHaveBeenCalledWith(
      '/case/:caseReference/:journey/:step/document/:index',
      expect.anything(),
      expect.anything()
    );
    expect(mockApp.post).toHaveBeenCalledWith(
      '/case/:caseReference/:journey/:step/upload',
      expect.anything(),
      expect.anything(),
      expect.anything()
    );
    expect(mockApp.post).toHaveBeenCalledWith(
      '/case/:caseReference/:journey/:step/delete',
      expect.anything(),
      expect.anything()
    );
  });

  describe('document download handler', () => {
    let handler: (req: Request, res: Response) => Promise<void>;

    beforeEach(() => {
      const getCalls = (mockApp.get as jest.Mock).mock.calls;
      const downloadCall = getCalls.find((c: unknown[]) => (c[0] as string).includes('/document/:index'));
      handler = downloadCall[downloadCall.length - 1];
    });

    it('returns 404 for invalid index', async () => {
      const req = makeReqWithDocs({
        params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document', index: 'abc' },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it('returns 404 when index out of range', async () => {
      const req = makeReqWithDocs(
        { params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document', index: '5' } },
        [existingDoc]
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it('streams document with security headers using server-side CDAM URL', async () => {
      const { getDocumentBinary } = require('@services/cdamService');
      const mockStream = { pipe: jest.fn(), on: jest.fn() };
      (getDocumentBinary as jest.Mock).mockResolvedValue({ stream: mockStream, contentType: 'application/pdf' });

      const req = makeReqWithDocs(
        { params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document', index: '0' } },
        [existingDoc]
      );
      const res = {
        setHeader: jest.fn(),
        headersSent: false,
      } as unknown as Response;

      await handler(req, res);

      expect(getDocumentBinary).toHaveBeenCalledWith('http://dm/doc/existing-uuid/binary', 'token');
      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
      expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="existing.pdf"');
      expect(res.setHeader).toHaveBeenCalledWith('Content-Security-Policy', 'sandbox');
      expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
      expect(mockStream.on).toHaveBeenCalledWith('error', expect.any(Function));
      expect(mockStream.pipe).toHaveBeenCalledWith(res);
    });

    it('returns 502 when CDAM fails', async () => {
      const { getDocumentBinary } = require('@services/cdamService');
      (getDocumentBinary as jest.Mock).mockRejectedValue(new Error('CDAM down'));

      const req = makeReqWithDocs(
        { params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document', index: '0' } },
        [existingDoc]
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
    });
  });

  describe('fileFilter', () => {
    it('accepts valid file types', () => {
      const cb = jest.fn();
      const file = { mimetype: 'application/pdf', originalname: 'test.pdf' } as Express.Multer.File;
      fileFilter({} as Request, file, cb);
      expect(cb).toHaveBeenCalledWith(null, true);
    });

    it('accepts a .doc for a step with no restriction, as respond to claim does', () => {
      const cb = jest.fn();
      const file = { mimetype: 'application/msword', originalname: 'letter.doc' } as Express.Multer.File;
      fileFilter({ uploadValidation: { maxFilenameLength: 255 } } as unknown as Request, file, cb);
      expect(cb).toHaveBeenCalledWith(null, true);
    });

    it('rejects a .doc for a step with a restriction, and accepts a PDF', () => {
      const restriction = {
        types: [{ extension: '.pdf', mimeType: 'application/pdf' }],
        maxBytes: 20 * 1024 * 1024,
        wrongTypeKey: 'testRestriction.wrongType',
        tooLargeKey: 'testRestriction.tooLarge',
      };
      const req = { uploadValidation: { restriction } } as unknown as Request;
      const refused = jest.fn();
      fileFilter(req, { mimetype: 'application/msword', originalname: 'letter.doc' } as Express.Multer.File, refused);
      expect(refused.mock.calls[0][0]).toBeInstanceOf(UploadValidationFailure);
      expect(refused.mock.calls[0][0].validationError).toEqual({ kind: 'invalid_type' });
      const accepted = jest.fn();
      fileFilter(req, { mimetype: 'application/pdf', originalname: 'letter.pdf' } as Express.Multer.File, accepted);
      expect(accepted).toHaveBeenCalledWith(null, true);
    });

    it('rejects blocked media with UploadValidationFailure(blocked_media)', () => {
      const cb = jest.fn();
      const file = { mimetype: 'video/mp4', originalname: 'video.mp4' } as Express.Multer.File;
      fileFilter({} as Request, file, cb);
      const arg = (cb as jest.Mock).mock.calls[0][0];
      expect(arg).toBeInstanceOf(UploadValidationFailure);
      expect(arg.validationError).toEqual({ kind: 'blocked_media' });
    });

    it('rejects invalid file types with UploadValidationFailure(invalid_type)', () => {
      const cb = jest.fn();
      const file = { mimetype: 'application/x-executable', originalname: 'malware.exe' } as Express.Multer.File;
      fileFilter({} as Request, file, cb);
      const arg = (cb as jest.Mock).mock.calls[0][0];
      expect(arg).toBeInstanceOf(UploadValidationFailure);
      expect(arg.validationError).toEqual({ kind: 'invalid_type' });
    });

    it('rejects long filenames when req.uploadValidation.maxFilenameLength is set', () => {
      const cb = jest.fn();
      const file = {
        mimetype: 'application/pdf',
        originalname: 'a'.repeat(260) + '.pdf',
      } as Express.Multer.File;
      const req = { uploadValidation: { maxFilenameLength: 255 } } as unknown as Request;
      fileFilter(req, file, cb);
      const arg = (cb as jest.Mock).mock.calls[0][0];
      expect(arg).toBeInstanceOf(UploadValidationFailure);
      expect(arg.validationError).toEqual({ kind: 'filename_too_long', maxLength: 255 });
    });

    it('rejects overlong filenames with FILENAME_TOO_LONG error', () => {
      const cb = jest.fn();
      const file = {
        mimetype: 'application/pdf',
        originalname: 'a'.repeat(256) + '.pdf',
      } as Express.Multer.File;
      fileFilter({} as Request, file, cb);
      expect(cb).toHaveBeenCalledWith(expect.objectContaining({ message: 'FILENAME_TOO_LONG' }));
    });
  });

  describe('handleMulterError', () => {
    it('calls next when no error', () => {
      const next = jest.fn();
      handleMulterError(null, {} as Request, {} as Response, next);
      expect(next).toHaveBeenCalledWith();
    });

    it('returns 400 with fileTooLargeDocStore translation for LIMIT_FILE_SIZE', () => {
      const err = new multer.MulterError('LIMIT_FILE_SIZE');
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: 'errors.documentUpload.fileTooLargeDocStore' },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('returns 400 with wrongFileTypeDocStore translation for invalid_type', () => {
      const err = new UploadValidationFailure({ kind: 'invalid_type' });
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: 'errors.documentUpload.wrongFileTypeDocStore' },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('returns 400 with wrongFileTypeDocStore translation for blocked_media', () => {
      const err = new UploadValidationFailure({ kind: 'blocked_media' });
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: 'errors.documentUpload.wrongFileTypeDocStore' },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('returns 400 with filenameTooLong translation for filename_too_long', () => {
      const err = new UploadValidationFailure({ kind: 'filename_too_long', maxLength: 255 });
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: 'errors.documentUpload.filenameTooLong' },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('returns 400 with filenameTooLong for FILENAME_TOO_LONG', () => {
      const err = new Error('FILENAME_TOO_LONG');
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: 'errors.documentUpload.filenameTooLong' },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('passes unknown errors to next', () => {
      const err = new Error('SOMETHING_ELSE');
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('passes non-LIMIT_FILE_SIZE MulterError to next', () => {
      const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE');
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      handleMulterError(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('upload multer wrapper middleware', () => {
    let middleware: (req: Request, res: Response, next: (err?: unknown) => void) => void;

    beforeEach(() => {
      const postCalls = (mockApp.post as jest.Mock).mock.calls;
      const uploadCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/upload'));
      // [0]=path, [1]=oidcMiddleware, [2]=multer wrapper, [3]=final handler
      middleware = uploadCall[2];
    });

    it('calls next() when multer completes without error', () => {
      const req = { t: mockT } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });

    it('forwards LIMIT_FILE_SIZE via handleMulterError (400)', () => {
      const err = new multer.MulterError('LIMIT_FILE_SIZE');
      const req = { t: mockT, __mockMulterErr: err } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("sets req.uploadValidation from the step's uploadValidation", () => {
      const stepOpts = {
        maxFilenameLength: 255,
        maxDocumentBytes: 1024 * 1024 * 1024,
        maxMediaBytes: 500 * 1024 * 1024,
      };
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn(), readFresh: jest.fn(), save: jest.fn() },
        uploadValidation: stepOpts,
      });
      const req = {
        t: mockT,
        params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document' },
      } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const next = jest.fn();

      middleware(req, res, next);

      expect((req as unknown as { uploadValidation: unknown }).uploadValidation).toEqual(stepOpts);
    });
  });

  describe('upload handler', () => {
    let handler: (req: Request, res: Response) => Promise<void>;

    beforeEach(() => {
      const postCalls = (mockApp.post as jest.Mock).mock.calls;
      const uploadCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/upload'));
      handler = uploadCall[uploadCall.length - 1];
    });

    it('returns 400 when no file uploaded', async () => {
      const req = makeReqWithDocs({ file: undefined });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('rejects an oversize image before CDAM upload (500MB media cap)', async () => {
      const fiveHundredMbPlusOneByte = 500 * 1024 * 1024 + 1;
      const req = makeReqWithDocs({
        file: {
          originalname: 'big-photo.jpg',
          mimetype: 'image/jpeg',
          buffer: Buffer.from(''),
          size: fiveHundredMbPlusOneByte,
        },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockUploadDocument).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: 'errors.documentUpload.fileTooLargeMedia' },
      });
    });

    it('allows a non-media file at the same size (only images are capped at 500MB)', async () => {
      const fiveHundredMbPlusOneByte = 500 * 1024 * 1024 + 1;
      mockUploadDocument.mockResolvedValue({
        document_url: 'http://dm/doc/new',
        document_binary_url: 'http://dm/doc/new/binary',
        document_filename: 'big.pdf',
        content_type: 'application/pdf',
        size: fiveHundredMbPlusOneByte,
      });

      const req = makeReqWithDocs({
        file: {
          originalname: 'big.pdf',
          mimetype: 'application/pdf',
          buffer: Buffer.from(''),
          size: fiveHundredMbPlusOneByte,
        },
      });
      const res = { json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockUploadDocument).toHaveBeenCalled();
    });

    it('returns index and filename on successful upload, no CDAM URLs', async () => {
      const mockDoc = {
        document_url: 'http://dm/doc/new-uuid',
        document_binary_url: 'http://dm/doc/new-uuid/binary',
        document_filename: 'test.pdf',
        content_type: 'application/pdf',
        size: 1024,
      };
      mockUploadDocument.mockResolvedValue(mockDoc);

      const req = makeReqWithDocs({
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 1024 },
      });
      const res = { json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockUploadDocument).toHaveBeenCalled();
      const response = res.json as jest.Mock;
      const body = response.mock.calls[0][0];

      expect(body.document.index).toBe(0);
      expect(body.document.document_filename).toBe('test.pdf');
      expect(body.document.document_url).toBeUndefined();
      expect(body.document.document_binary_url).toBeUndefined();
    });

    it('appends to existing documents via adapter save', async () => {
      const mockDoc = {
        document_url: 'http://dm/doc/new-uuid',
        document_binary_url: 'http://dm/doc/new-uuid/binary',
        document_filename: 'new.pdf',
        content_type: 'application/pdf',
        size: 2048,
      };
      mockUploadDocument.mockResolvedValue(mockDoc);

      const { mockReadFresh, mockSave } = makeStorageMock([existingDoc]);
      mockReadFresh.mockResolvedValue([existingDoc]);

      const req = makeReqWithDocs(
        { file: { originalname: 'new.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 2048 } },
        [existingDoc]
      );
      // Rewire so the dynamic mock is in effect
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn().mockResolvedValue([existingDoc]), readFresh: mockReadFresh, save: mockSave },
      });

      const res = { json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockSave).toHaveBeenCalledWith(
        req,
        expect.arrayContaining([existingDoc, expect.objectContaining({ value: expect.any(Object) })])
      );

      const body = (res.json as jest.Mock).mock.calls[0][0];
      expect(body.document.index).toBe(1);
    });

    it('saves the CDAM hash token with the new document, and leaves it out when CDAM sent none', async () => {
      const res = { json: jest.fn() } as unknown as Response;
      const upload = {
        file: { originalname: 'new.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 1 },
      };
      const cdamDoc = {
        document_url: 'http://dm/doc/new-uuid',
        document_binary_url: 'http://dm/doc/new-uuid/binary',
        document_filename: 'new.pdf',
      };

      // makeReqWithDocs wires its own storage mock, so the one asserted on is made after it.
      const reqWithHash = makeReqWithDocs(upload, []);
      const withHash = makeStorageMock([]);
      mockUploadDocument.mockResolvedValue({ ...cdamDoc, document_hash: 'hash-123' });
      await handler(reqWithHash, res);

      expect(withHash.mockSave.mock.calls[0][1][0].value.document.document_hash).toBe('hash-123');

      const reqWithoutHash = makeReqWithDocs(upload, []);
      const withoutHash = makeStorageMock([]);
      mockUploadDocument.mockResolvedValue(cdamDoc);
      await handler(reqWithoutHash, res);

      expect(withoutHash.mockSave.mock.calls[0][1][0].value.document).not.toHaveProperty('document_hash');
    });

    it('assigns a generated UUID id to the new collection item', async () => {
      mockUploadDocument.mockResolvedValue({
        document_url: 'http://dm/doc/new-uuid',
        document_binary_url: 'http://dm/doc/new-uuid/binary',
        document_filename: 'new.pdf',
        content_type: 'application/pdf',
        size: 2048,
      });

      const req = makeReqWithDocs({
        file: { originalname: 'new.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 2048 },
      });

      // Override AFTER makeReqWithDocs so this mock wins
      const mockSave = jest.fn().mockResolvedValue(undefined);
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: {
          read: jest.fn().mockResolvedValue([]),
          readFresh: jest.fn().mockResolvedValue([]),
          save: mockSave,
        },
      });

      const res = { json: jest.fn() } as unknown as Response;

      await handler(req, res);

      const savedDocs = (mockSave as jest.Mock).mock.calls[0][1];
      expect(savedDocs).toHaveLength(1);
      expect(savedDocs[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    });

    const restricted = (req: Request): Request => {
      (req as unknown as { uploadValidation: unknown }).uploadValidation = {
        restriction: {
          types: [{ extension: '.pdf', mimeType: 'application/pdf' }],
          maxBytes: 20 * 1024 * 1024,
          wrongTypeKey: 'errors.documentUpload.wrongFileTypeDocStore',
          tooLargeKey: 'errors.documentUpload.restrictedFileTooLarge',
        },
      };
      return req;
    };

    it('returns 400 with the empty-or-damaged message for a 0-byte file on a make a claim upload, without calling CDAM', async () => {
      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 0 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.fileEmptyOrDamaged' } });
      expect(mockUploadDocument).not.toHaveBeenCalled();
    });

    it('returns 422 with the empty-or-damaged message when the document store rejects a make a claim upload', async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('rejected', '422', undefined, undefined, {
          status: 422,
          data: { error: 'Your upload contains a disallowed file type' },
        } as never)
      );

      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.fileEmptyOrDamaged' } });
    });

    it("returns 422 with the empty-or-damaged message for CDAM's 500 wrapping a document store 422", async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('wrapped', '500', undefined, undefined, {
          status: 500,
          data: {
            error: '422 UNPROCESSABLE_ENTITY: "Your upload contains a disallowed file type"',
            exception: 'uk.gov.hmcts.reform.ccd.documentam.controller.advice.HttpClientExceptionWrapper',
          },
        } as never)
      );

      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.fileEmptyOrDamaged' } });
    });

    it('keeps the generic try-again message for a CDAM 500 that is not a document store refusal', async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('boom', '500', undefined, undefined, {
          status: 500,
          data: { error: 'Internal Server Error', exception: 'java.lang.NullPointerException' },
        } as never)
      );

      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
    });

    it('returns the empty-or-damaged message when dm-store says the file is below the minimum size', async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('rejected', '422', undefined, undefined, {
          status: 422,
          data: { error: 'Your upload file size is less than allowed limit.' },
        } as never)
      );
      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.fileEmptyOrDamaged' } });
    });

    it.each([
      [
        'a reason in another case',
        { status: 422, data: { error: 'YOUR UPLOAD FILE SIZE IS LESS THAN ALLOWED LIMIT.' } },
      ],
      ['a reason only in message', { status: 422, data: { message: 'Your upload contains a disallowed file type' } }],
      ['a plain text 422 body', { status: 422, data: 'Your upload file size is less than allowed limit.' }],
    ])('returns the empty-or-damaged message for %s', async (_what, response) => {
      mockUploadDocument.mockRejectedValue(new AxiosError('rejected', '422', undefined, undefined, response as never));
      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.fileEmptyOrDamaged' } });
    });

    it('keeps the generic message for an oversize reason that is only in message', async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('rejected', '422', undefined, undefined, {
          status: 422,
          data: { message: 'Your upload file size is more than allowed limit.' },
        } as never)
      );
      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
    });

    it.each([
      ['a password protected PDF', 'Your upload file is password protected.'],
      ['a file over the size limit', 'Your upload file size is more than allowed limit.'],
      ['an unknown reason', 'Something else'],
    ])('keeps the generic try-again message for a 422 about %s, plain or wrapped by CDAM', async (_what, reason) => {
      for (const response of [
        { status: 422, data: { error: reason } },
        { status: 500, data: { error: `422 UNPROCESSABLE_ENTITY: "${reason}"` } },
      ]) {
        mockUploadDocument.mockRejectedValue(
          new AxiosError('rejected', '422', undefined, undefined, response as never)
        );
        const req = restricted(
          makeReqWithDocs({
            file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
          })
        );
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

        await handler(req, res);

        expect(res.status).toHaveBeenCalledWith(502);
        expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
      }
    });

    it("keeps the generic try-again message for CDAM's 500 wrapping a document store failure other than 422", async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('boom', '500', undefined, undefined, {
          status: 500,
          data: {
            error: '503 SERVICE_UNAVAILABLE: "Document store unavailable"',
            exception: 'uk.gov.hmcts.reform.ccd.documentam.controller.advice.HttpClientExceptionWrapper',
          },
        } as never)
      );

      const req = restricted(
        makeReqWithDocs({
          file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
        })
      );
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
    });

    it('keeps the translated generic message for an empty file on other journeys, until the new one is in Welsh', async () => {
      const req = makeReqWithDocs({
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 0 },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
      expect(mockUploadDocument).not.toHaveBeenCalled();
    });

    it('keeps the translated generic message when the document store rejects a file on other journeys', async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('rejected', '422', undefined, undefined, {
          status: 422,
          data: { error: 'Your upload contains a disallowed file type' },
        } as never)
      );

      const req = makeReqWithDocs({
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(422);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
    });

    it('keeps the generic try-again message for a 5xx from CDAM', async () => {
      mockUploadDocument.mockRejectedValue(
        new AxiosError('down', '503', undefined, undefined, { status: 503 } as never)
      );

      const req = makeReqWithDocs({
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadFailed' } });
    });

    it('returns 502 when cdamService throws', async () => {
      mockUploadDocument.mockRejectedValue(new Error('CDAM down'));

      const req = makeReqWithDocs({
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 1024 },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
    });

    it('returns 400 when total upload size exceeds 4GB, deletes orphan CDAM doc', async () => {
      const fourGbMinusOneByte = 4096 * 1024 * 1024 - 1;
      const hugeExistingDoc = {
        value: {
          document: {
            document_url: 'http://dm/doc/huge-uuid',
            document_binary_url: 'http://dm/doc/huge-uuid/binary',
            document_filename: 'huge.pdf',
          },
          contentType: 'application/pdf',
          sizeInBytes: fourGbMinusOneByte,
        },
      };

      const newCdamDoc = {
        document_url: 'http://dm/doc/new-after-cap',
        document_binary_url: 'http://dm/doc/new-after-cap/binary',
        document_filename: 'small.pdf',
        content_type: 'application/pdf',
        size: 10,
      };
      mockUploadDocument.mockResolvedValue(newCdamDoc);
      mockDeleteDocument.mockResolvedValue(undefined);

      const mockReadFresh = jest.fn().mockResolvedValue([hugeExistingDoc]);
      const mockSave = jest.fn().mockResolvedValue(undefined);

      const req = makeReqWithDocs(
        { file: { originalname: 'small.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 10 } },
        [hugeExistingDoc]
      );
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: {
          read: jest.fn().mockResolvedValue([hugeExistingDoc]),
          readFresh: mockReadFresh,
          save: mockSave,
        },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockUploadDocument).toHaveBeenCalled();
      expect(mockReadFresh).toHaveBeenCalled();
      expect(mockDeleteDocument).toHaveBeenCalledWith('http://dm/doc/new-after-cap', 'token');
      expect(mockSave).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });

    describe('when saving the new document fails with a 409', () => {
      const newCdamDoc = {
        document_url: 'http://dm/doc/new-upload',
        document_binary_url: 'http://dm/doc/new-upload/binary',
        document_filename: 'notice.pdf',
        content_type: 'application/pdf',
        size: 10,
      };

      async function uploadWhenSaveThrows(error: Error): Promise<Response> {
        mockUploadDocument.mockResolvedValue(newCdamDoc);
        mockDeleteDocument.mockResolvedValue(undefined);
        const req = makeReqWithDocs({
          file: { originalname: 'notice.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 10 },
        });
        const { findStep } = require('../../../main/steps/index');
        (findStep as jest.Mock).mockReturnValue({
          documentStorage: {
            read: jest.fn().mockResolvedValue([]),
            readFresh: jest.fn().mockResolvedValue([]),
            save: jest.fn().mockRejectedValue(error),
          },
        });
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
        await handler(req, res);
        return res;
      }

      it('deletes the upload and tells the claimant to check their answer when the page no longer applies', async () => {
        const res = await uploadWhenSaveThrows(new UploadNotAskedError());

        expect(mockDeleteDocument).toHaveBeenCalledWith('http://dm/doc/new-upload', 'token');
        expect(res.status).toHaveBeenCalledWith(409);
        expect(res.json).toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadNotAsked' } });
      });

      it('keeps the upload, and does not say the page no longer applies, for a CCD conflict', async () => {
        const res = await uploadWhenSaveThrows(new HTTPError('CCD case service error: conflict', 409));

        expect(mockDeleteDocument).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalledWith({ error: { message: 'errors.documentUpload.uploadNotAsked' } });
      });
    });

    describe('post-upload validation via req.uploadValidation', () => {
      const MB = 1024 * 1024;
      const stepUploadValidation = {
        maxFilenameLength: 255,
        maxDocumentBytes: 1024 * MB,
        maxMediaBytes: 500 * MB,
      };

      it('rejects an image over the media cap before calling CDAM', async () => {
        const req = makeReqWithDocs({
          file: {
            originalname: 'photo.jpg',
            mimetype: 'image/jpeg',
            buffer: Buffer.from(''),
            size: 501 * MB,
          },
          uploadValidation: stepUploadValidation,
        });
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

        await handler(req, res);

        expect(mockUploadDocument).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          error: { message: 'errors.documentUpload.fileTooLargeMedia' },
        });
      });

      it('rejects a document over the document cap before calling CDAM', async () => {
        const req = makeReqWithDocs({
          file: {
            originalname: 'huge.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from(''),
            size: 1025 * MB,
          },
          uploadValidation: stepUploadValidation,
        });
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

        await handler(req, res);

        expect(mockUploadDocument).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          error: { message: 'errors.documentUpload.fileTooLargeDocument' },
        });
      });

      it('allows a 600MB document under the document cap even though it exceeds the media cap', async () => {
        mockUploadDocument.mockResolvedValue({
          document_url: 'http://dm/doc/ok',
          document_binary_url: 'http://dm/doc/ok/binary',
          document_filename: 'doc.pdf',
          content_type: 'application/pdf',
          size: 600 * MB,
        });
        const req = makeReqWithDocs({
          file: {
            originalname: 'doc.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from(''),
            size: 600 * MB,
          },
          uploadValidation: stepUploadValidation,
        });
        const res = { json: jest.fn() } as unknown as Response;

        await handler(req, res);

        expect(mockUploadDocument).toHaveBeenCalled();
      });
    });
  });

  describe('delete handler', () => {
    let handler: (req: Request, res: Response) => Promise<void>;

    beforeEach(() => {
      const postCalls = (mockApp.post as jest.Mock).mock.calls;
      const deleteCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/delete'));
      handler = deleteCall[deleteCall.length - 1];
    });

    it('returns 404 when no index provided', async () => {
      const req = makeReqWithDocs({ body: {} });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it('returns success (idempotent) when docId is not found in fresh state', async () => {
      const req = makeReqWithDocs({ body: { delete: 'unknown-id' } }, [existingDoc]);
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.json).toHaveBeenCalledWith({ success: true });
      expect(mockDeleteDocument).not.toHaveBeenCalled();
    });

    it('deletes by docId using server-side CDAM URL and saves via adapter', async () => {
      mockDeleteDocument.mockResolvedValue(undefined);

      const req = makeReqWithDocs({ body: { delete: 'existing-doc-id' } }, [existingDoc]);

      // Override AFTER makeReqWithDocs so this mock wins
      const mockReadFresh = jest.fn().mockResolvedValue([existingDoc]);
      const mockSave = jest.fn().mockResolvedValue(undefined);
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: {
          read: jest.fn().mockResolvedValue([existingDoc]),
          readFresh: mockReadFresh,
          save: mockSave,
        },
      });

      const res = { json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(mockDeleteDocument).toHaveBeenCalledWith('http://dm/doc/existing-uuid', 'token');
      expect(mockSave).toHaveBeenCalledWith(req, []);
      expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('returns 502 when delete fails', async () => {
      mockDeleteDocument.mockRejectedValue(new Error('CDAM down'));

      const mockReadFresh = jest.fn().mockResolvedValue([existingDoc]);
      const mockSave = jest.fn().mockResolvedValue(undefined);
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: {
          read: jest.fn().mockResolvedValue([existingDoc]),
          readFresh: mockReadFresh,
          save: mockSave,
        },
      });

      const req = makeReqWithDocs({ body: { delete: 'existing-doc-id' } }, [existingDoc]);
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
    });

    it('returns 404 when delete docId is empty', async () => {
      const req = makeReqWithDocs({ body: { delete: '' } }, [existingDoc]);
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it('logs non-Error rejections with String()', async () => {
      mockDeleteDocument.mockRejectedValue('string-error');

      const mockReadFresh = jest.fn().mockResolvedValue([existingDoc]);
      const mockSave = jest.fn().mockResolvedValue(undefined);
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: {
          read: jest.fn().mockResolvedValue([existingDoc]),
          readFresh: mockReadFresh,
          save: mockSave,
        },
      });

      const req = makeReqWithDocs({ body: { delete: 'existing-doc-id' } }, [existingDoc]);
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
    });
  });

  describe('edge cases', () => {
    let uploadHandler: (req: Request, res: Response) => Promise<void>;
    let deleteHandler: (req: Request, res: Response) => Promise<void>;

    beforeEach(() => {
      const postCalls = (mockApp.post as jest.Mock).mock.calls;
      const uploadCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/upload'));
      const deleteCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/delete'));
      uploadHandler = uploadCall[uploadCall.length - 1];
      deleteHandler = deleteCall[deleteCall.length - 1];
    });

    it('upload: escapes HTML-unsafe characters in filename', async () => {
      mockUploadDocument.mockResolvedValue({
        document_url: 'http://dm/doc/u',
        document_binary_url: 'http://dm/doc/u/binary',
        document_filename: 'a&b<c>d"e.pdf',
        content_type: 'application/pdf',
        size: 10,
      });

      const req = makeReqWithDocs({
        file: { originalname: 'a&b<c>d"e.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 10 },
      });
      const res = { json: jest.fn() } as unknown as Response;

      await uploadHandler(req, res);

      const body = (res.json as jest.Mock).mock.calls[0][0];
      expect(body.success.messageText).toContain('a&b<c>d"e.pdf');
      expect(body.success.messageHtml).toContain('a&amp;b&lt;c&gt;d&quot;e.pdf');
    });

    it('upload: returns 502 when user not authenticated', async () => {
      const req = makeReqWithDocs({
        session: undefined,
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 10 },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await uploadHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(mockUploadDocument).not.toHaveBeenCalled();
    });

    it('upload: returns 404 when step has no documentStorage', async () => {
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({ documentStorage: undefined });

      const req = {
        session: { user: { accessToken: 'token' } },
        params: { caseReference: '123', journey: 'respond-to-claim', step: 'upload-document' },
        t: mockT,
        res: { locals: {} },
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 10 },
      } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await uploadHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it('upload: logs non-Error rejections with String()', async () => {
      mockUploadDocument.mockRejectedValue('non-error-reject');

      const req = makeReqWithDocs({
        file: { originalname: 'test.pdf', mimetype: 'application/pdf', buffer: Buffer.from(''), size: 1024 },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await uploadHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
    });

    it('delete: unknown docId against empty fresh state returns success (idempotent)', async () => {
      const req = {
        session: { user: { accessToken: 'token' } },
        params: { caseReference: '123', journey: 'respond-to-claim', step: 'upload-document' },
        app: { locals: { redisClient: {} } },
        t: mockT,
        res: { locals: {} },
        body: { delete: 'unknown-id' },
      } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await deleteHandler(req, res);

      expect(res.json).toHaveBeenCalledWith({ success: true });
    });
  });

  describe('concurrency safety (mutex + refetch)', () => {
    let uploadHandler: (req: Request, res: Response) => Promise<void>;
    let deleteHandler: (req: Request, res: Response) => Promise<void>;

    beforeEach(() => {
      const postCalls = (mockApp.post as jest.Mock).mock.calls;
      const uploadCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/upload'));
      const deleteCall = postCalls.find((c: unknown[]) => (c[0] as string).includes('/delete'));
      uploadHandler = uploadCall[uploadCall.length - 1];
      deleteHandler = deleteCall[deleteCall.length - 1];
    });

    function makeFile(name: string, size: number) {
      return { originalname: name, mimetype: 'application/pdf', buffer: Buffer.from(''), size };
    }

    function makeCdamDoc(uuid: string, name: string, size: number) {
      return {
        document_url: `http://dm/doc/${uuid}`,
        document_binary_url: `http://dm/doc/${uuid}/binary`,
        document_filename: name,
        content_type: 'application/pdf',
        size,
      };
    }

    it('three parallel uploads do not lose entries — refetch sees previous saves', async () => {
      const persisted: unknown[] = [];
      const { findStep } = require('../../../main/steps/index');

      const readFresh = jest.fn().mockImplementation(async () => [...persisted]);
      const save = jest.fn().mockImplementation(async (_req: unknown, docs: unknown[]) => {
        persisted.length = 0;
        persisted.push(...docs);
      });

      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn().mockResolvedValue([]), readFresh, save },
      });

      mockUploadDocument
        .mockResolvedValueOnce(makeCdamDoc('a', 'a.pdf', 1))
        .mockResolvedValueOnce(makeCdamDoc('b', 'b.pdf', 2))
        .mockResolvedValueOnce(makeCdamDoc('c', 'c.pdf', 3));

      const baseReq = {
        session: { user: { accessToken: 'token' } },
        params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document' },
        app: { locals: { redisClient: {} } },
        t: mockT,
        res: { locals: {} },
      };

      const resA = { json: jest.fn() } as unknown as Response;
      const resB = { json: jest.fn() } as unknown as Response;
      const resC = { json: jest.fn() } as unknown as Response;

      await Promise.all([
        uploadHandler({ ...baseReq, file: makeFile('a.pdf', 1) } as unknown as Request, resA),
        uploadHandler({ ...baseReq, file: makeFile('b.pdf', 2) } as unknown as Request, resB),
        uploadHandler({ ...baseReq, file: makeFile('c.pdf', 3) } as unknown as Request, resC),
      ]);

      expect(persisted).toHaveLength(3);
      const filenames = persisted
        .map(d => (d as { value: { document: { document_filename: string } } }).value.document.document_filename)
        .sort();
      expect(filenames).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    });

    it('parallel save + delete are serialized — correct final state', async () => {
      const persisted: unknown[] = [existingDoc];
      const { findStep } = require('../../../main/steps/index');

      const readFresh = jest.fn().mockImplementation(async () => [...persisted]);
      const save = jest.fn().mockImplementation(async (_req: unknown, docs: unknown[]) => {
        persisted.length = 0;
        persisted.push(...docs);
      });

      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn().mockResolvedValue([existingDoc]), readFresh, save },
      });

      mockDeleteDocument.mockResolvedValue(undefined);
      mockUploadDocument.mockResolvedValue(makeCdamDoc('new', 'new.pdf', 99));

      const baseReq = {
        session: { user: { accessToken: 'token' } },
        params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document' },
        app: { locals: { redisClient: {} } },
        t: mockT,
        res: { locals: {} },
      };

      const uploadRes = { json: jest.fn() } as unknown as Response;
      const deleteRes = { json: jest.fn() } as unknown as Response;

      await Promise.all([
        uploadHandler({ ...baseReq, file: makeFile('new.pdf', 99) } as unknown as Request, uploadRes),
        deleteHandler({ ...baseReq, body: { delete: 'existing-doc-id' } } as unknown as Request, deleteRes),
      ]);

      expect(persisted).toHaveLength(1);
      const remaining = persisted[0] as { value: { document: { document_filename: string } } };
      expect(['existing.pdf', 'new.pdf']).toContain(remaining.value.document.document_filename);
    });

    it('parallel uploads are capped using fresh total — second saves fails and deletes orphan CDAM doc', async () => {
      // Each upload is just over half the total cap, so two of them must exceed it.
      const overHalfCapBytes = Math.floor(UPLOAD_MAX_TOTAL_SIZE_BYTES / 2) + 1024;
      const persisted: unknown[] = [];
      const { findStep } = require('../../../main/steps/index');

      const readFresh = jest.fn().mockImplementation(async () => [...persisted]);
      const save = jest.fn().mockImplementation(async (_req: unknown, docs: unknown[]) => {
        persisted.length = 0;
        persisted.push(...docs);
      });

      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn().mockResolvedValue([]), readFresh, save },
      });

      mockUploadDocument
        .mockResolvedValueOnce(makeCdamDoc('first', 'first.pdf', overHalfCapBytes))
        .mockResolvedValueOnce(makeCdamDoc('second', 'second.pdf', overHalfCapBytes));
      mockDeleteDocument.mockResolvedValue(undefined);

      const baseReq = {
        session: { user: { accessToken: 'token' } },
        params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document' },
        app: { locals: { redisClient: {} } },
        t: mockT,
        res: { locals: {} },
      };

      const resA = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
      const resB = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await Promise.all([
        uploadHandler({ ...baseReq, file: makeFile('first.pdf', overHalfCapBytes) } as unknown as Request, resA),
        uploadHandler({ ...baseReq, file: makeFile('second.pdf', overHalfCapBytes) } as unknown as Request, resB),
      ]);

      expect(persisted).toHaveLength(1);
      expect((persisted[0] as { value: { sizeInBytes?: number } }).value.sizeInBytes).toBe(overHalfCapBytes);
      expect(mockDeleteDocument).toHaveBeenCalledTimes(1);
      const rejected = [resA, resB].filter(r =>
        (r.status as jest.Mock).mock.calls.some(([code]: [number]) => code === 400)
      );
      expect(rejected).toHaveLength(1);
    });

    const lockedReq = (caseReference: string, file: ReturnType<typeof makeFile>) =>
      ({
        session: { user: { accessToken: 'token' } },
        params: { caseReference, journey: 'respond-to-claim', step: 'upload-document' },
        app: { locals: { redisClient: {} } },
        t: mockT,
        res: { locals: {} },
        file,
      }) as unknown as Request;

    it('keys the case lock on the normalised case reference', async () => {
      const { withRedisLock } = jest.requireMock('../../../main/modules/redisLock');
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: {
          read: jest.fn().mockResolvedValue([]),
          readFresh: jest.fn().mockResolvedValue([]),
          save: jest.fn().mockResolvedValue(undefined),
        },
      });
      mockUploadDocument.mockResolvedValue(makeCdamDoc('keyed', 'keyed.pdf', 10));
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await uploadHandler(lockedReq(' 1234567890123456 ', makeFile('keyed.pdf', 10)), res);

      expect(withRedisLock).toHaveBeenCalledWith(
        expect.anything(),
        'pcs:case-documents:1234567890123456',
        expect.objectContaining({ waitTimeoutMs: 60_000 }),
        expect.any(Function)
      );
    });

    it('deletes the uploaded CDAM document and returns 502 when the case lock times out', async () => {
      const { withRedisLock, RedisLockTimeoutError } = jest.requireMock('../../../main/modules/redisLock');
      const { findStep } = require('../../../main/steps/index');
      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn(), readFresh: jest.fn(), save: jest.fn() },
      });
      mockUploadDocument.mockResolvedValue(makeCdamDoc('timed-out', 'timed-out.pdf', 10));
      mockDeleteDocument.mockResolvedValue(undefined);
      (withRedisLock as jest.Mock).mockRejectedValueOnce(new RedisLockTimeoutError('lock timed out'));
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      await uploadHandler(lockedReq('1234567890123456', makeFile('timed-out.pdf', 10)), res);

      expect(mockDeleteDocument).toHaveBeenCalledWith('http://dm/doc/timed-out', 'token');
      expect(res.status).toHaveBeenCalledWith(502);
    });

    it('readFresh is called inside the lock — fresh state used, not stale read', async () => {
      const { findStep } = require('../../../main/steps/index');
      const staleDoc = {
        id: 'stale',
        value: { document: { document_url: 'x', document_binary_url: 'x/b', document_filename: 'stale.pdf' } },
      };
      const freshDoc = existingDoc;

      const readFresh = jest.fn().mockResolvedValue([freshDoc]);
      const save = jest.fn().mockResolvedValue(undefined);

      (findStep as jest.Mock).mockReturnValue({
        documentStorage: { read: jest.fn().mockResolvedValue([staleDoc]), readFresh, save },
      });

      mockUploadDocument.mockResolvedValue(makeCdamDoc('new', 'new.pdf', 99));

      const req = {
        session: { user: { accessToken: 'token' } },
        params: { caseReference: '123456', journey: 'respond-to-claim', step: 'upload-document' },
        app: { locals: { redisClient: {} } },
        t: mockT,
        res: { locals: { validatedCase: {} } },
        file: makeFile('new.pdf', 99),
      } as unknown as Request;
      const res = { json: jest.fn() } as unknown as Response;

      await uploadHandler(req, res);

      const body = (res.json as jest.Mock).mock.calls[0][0];
      // readFresh returned [freshDoc], so after append the new doc is at index 1
      expect(body.document.index).toBe(1);
      expect(save).toHaveBeenCalledWith(
        req,
        expect.arrayContaining([freshDoc, expect.objectContaining({ value: expect.any(Object) })])
      );
    });
  });
});
