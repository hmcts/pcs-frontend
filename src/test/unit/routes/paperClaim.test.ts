jest.mock('@services/ccdCaseService', () => ({
  ccdCaseService: { createCaseFromPaper: jest.fn() },
}));

jest.mock('@services/cdamService', () => ({ uploadDocument: jest.fn() }));

jest.mock('@services/pcsApi', () => {
  const { HTTPError } = jest.requireActual('../../../main/HttpError');
  class PaperScanRefusedError extends HTTPError {
    constructor(
      readonly errors: string[],
      status: number
    ) {
      super('refused', status);
    }
  }
  return {
    PaperScanRefusedError,
    createPaperScan: jest.fn(),
    getPaperScan: jest.fn(),
    getPaperScanDocument: jest.fn(),
    getPaperScanReview: jest.fn(),
    savePaperScanAnswers: jest.fn(),
  };
});

import { Application } from 'express';

import { CallbackRejectedError, HTTPError } from '../../../main/HttpError';
import { oidcMiddleware } from '../../../main/middleware';
import start from '../../fixtures/paperClaimReviewStart.json';

import paperClaimRoutes, { STALE_SCAN_AGE_MS } from '@routes/paperClaim';
import { ccdCaseService } from '@services/ccdCaseService';
import { uploadDocument } from '@services/cdamService';
import * as pcsApi from '@services/pcsApi';
import { formFromAnswers } from '@utils/paperClaimReview/form';
import type { PaperClaimReviewRequest, PaperClaimReviewStart } from '@utils/paperClaimReview/types';

type RouteHandler = (req: Request, res: Response, next: jest.Mock) => Promise<void> | void;

const nodeStream = require('stream');
const pipeline: jest.SpyInstance<void, unknown[]> = jest
  .spyOn(nodeStream, 'pipeline')
  .mockImplementation(() => undefined);

const api = pcsApi as unknown as Record<string, jest.Mock> & {
  PaperScanRefusedError: new (errors: string[], status: number) => Error;
};
const Refused = api.PaperScanRefusedError;
const createCaseFromPaper = ccdCaseService.createCaseFromPaper as jest.Mock;

const fixture = start as unknown as PaperClaimReviewStart;
const SCAN = fixture.scanId;
const base = '/paper-claim';
const at = (page: string) => `${base}/${SCAN}${page}`;

function validBody(): Record<string, string> {
  return {
    'propertyAddress-addressLine1': '14 Acacia Avenue',
    'propertyAddress-addressLine2': 'Chorlton',
    'propertyAddress-postTown': 'Manchester',
    'propertyAddress-county': 'Greater Manchester',
    'propertyAddress-postCode': 'M219TB',
    legislativeCountry: 'ENGLAND',
    'claimant-type': 'PERSON',
    'claimant-firstName': 'Priya',
    'claimant-lastName': 'Raman',
    'claimant-address-addressLine1': '3 Harbour Row',
    'claimant-address-postTown': 'Salford',
    'claimant-address-postCode': 'M5 3AA',
    claimantType: 'PRIVATE_LANDLORD',
    grounds: 'ASSURED_GROUND_12',
    'grounds-chosen': 'YES',
    'grounds-set': 'ASSURED_PRIVATE_LANDLORD',
    'defendants-0-nameKnown': 'YES',
    'defendants-0-firstName': 'Tomasz',
    'defendants-0-lastName': 'Kowalski',
    'defendants-0-addressKnown': 'YES',
    'defendants-0-addressSameAsProperty': 'YES',
    'tenancy-type': 'ASSURED_TENANCY',
    'rent-frequency': 'MONTHLY',
    'rent-amount': '650.00',
    'dailyRate-onForm': '21.37',
    'dailyRate-perDayCorrect': 'YES',
    fees: 'PAID',
    'fees-paymentMethod': 'PBA',
    'fees-accountNumber': '1234567',
    'fees-notIncludedReason': 'OTHER',
    'fees-otherReason': 'left over',
    'statementOfTruth-completedBy': 'CLAIMANT',
    'statementOfTruth-agreement': 'BELIEVE_TRUE',
    'statementOfTruth-fullName': 'Priya Raman',
    'statementOfTruth-dateSigned-day': '1',
    'statementOfTruth-dateSigned-month': '3',
    'statementOfTruth-dateSigned-year': '2026',
    action: 'continue',
  };
}

interface SessionStub {
  user: { accessToken: string; roles: string[] };
  save: jest.Mock;
  paperClaimReview?: Record<string, unknown>;
  paperClaimReadingStartedAt?: Record<string, number>;
}

describe('paperClaimRoutes', () => {
  let app: Application;

  const handler = (method: 'get' | 'post', path: string): RouteHandler => {
    const call = (app[method] as jest.Mock).mock.calls.find(
      ([routePath]) => routePath === path.replace(SCAN, ':scanId')
    );
    if (!call) {
      throw new Error(`No handler registered for ${path}`);
    }
    return call[call.length - 1] as RouteHandler;
  };
  const session = (extra: Record<string, unknown> = {}, roles: string[] = ['caseworker']): SessionStub => ({
    user: { accessToken: 'token', roles },
    save: jest.fn((callback: (error?: Error) => void) => callback()),
    ...extra,
  });
  const request = (sessionData: object, body?: Record<string, unknown>, extra: object = {}) =>
    ({
      params: { scanId: SCAN },
      originalUrl: at('/review'),
      session: sessionData,
      body,
      ...extra,
    }) as unknown as Request;
  const response = () => {
    const res = {
      render: jest.fn(),
      redirect: jest.fn(),
      status: jest.fn(),
      send: jest.fn(),
      json: jest.fn(),
      setHeader: jest.fn(),
    };
    res.status.mockReturnValue(res);
    return res;
  };
  const run = async (method: 'get' | 'post', path: string, req: Request, res = response(), next = jest.fn()) => {
    await handler(method, path)(req, res as unknown as Response, next);
    return { res, next };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    app = { get: jest.fn(), post: jest.fn() } as unknown as Application;
    paperClaimRoutes(app);
    api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXTRACTED' });
    api.getPaperScanReview.mockResolvedValue(fixture);
    api.savePaperScanAnswers.mockResolvedValue({ valid: true });
  });

  it.each([
    '/upload',
    '/:scanId/reading',
    '/:scanId/status',
    '/:scanId/review',
    '/:scanId/scan.pdf',
    '/:scanId/check',
    '/:scanId/confirmation',
    '/:scanId/cancel',
  ])('registers GET %s behind sign in', path => {
    expect(app.get).toHaveBeenCalledWith(
      `${base}${path}`,
      oidcMiddleware,
      expect.any(Function),
      expect.any(Function),
      expect.any(Function)
    );
  });

  it('keeps the pages to staff', () => {
    const guard = (app.get as jest.Mock).mock.calls[0][2] as RouteHandler;
    const res = response();
    const next = jest.fn();

    guard(request(session({}, ['citizen'])), res as unknown as Response, next);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  describe('upload', () => {
    const file = (overrides: Record<string, unknown> = {}) => ({
      originalname: 'scan.pdf',
      mimetype: 'application/pdf',
      size: 12,
      buffer: Buffer.from('%PDF-1.7 content'),
      ...overrides,
    });
    const post = (uploaded?: object) => run('post', `${base}/upload`, request(session(), {}, { file: uploaded }));

    it('shows the upload page', async () => {
      const { res } = await run('get', `${base}/upload`, request(session()));

      expect(res.render.mock.calls[0][0]).toBe('paper-claim-review/upload');
    });

    it('uploads the PDF to CDAM, creates the scan and says where to go', async () => {
      (uploadDocument as jest.Mock).mockResolvedValue({
        document_url: 'http://cdam/documents/1',
        document_binary_url: 'http://cdam/documents/1/binary',
        document_filename: 'scan.pdf',
        document_hash: 'hash',
      });
      api.createPaperScan.mockResolvedValue(SCAN);

      const { res } = await post(file());

      expect(uploadDocument).toHaveBeenCalledWith(expect.objectContaining({ originalname: 'scan.pdf' }), 'token');
      expect(api.createPaperScan).toHaveBeenCalledWith('token', {
        url: 'http://cdam/documents/1',
        binaryUrl: 'http://cdam/documents/1/binary',
        filename: 'scan.pdf',
        hashToken: 'hash',
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ scanId: SCAN, next: at('/reading') });
    });

    it.each([
      ['no file', undefined, 'Select the scanned paper claim'],
      ['an empty file', file({ size: 0 }), 'Select the scanned paper claim'],
      [
        'another type of file',
        file({ originalname: 'scan.docx', mimetype: 'application/msword' }),
        'The scanned paper claim must be a PDF',
      ],
      [
        'a file named .pdf that is not a PDF',
        file({ buffer: Buffer.from('MZ not a pdf') }),
        'The scanned paper claim must be a PDF',
      ],
    ])('refuses %s', async (_name, uploaded, message) => {
      const { res } = await post(uploaded);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ errors: [message] });
      expect(uploadDocument).not.toHaveBeenCalled();
    });

    it("gives pcs-api's sentences when it refuses the scan", async () => {
      (uploadDocument as jest.Mock).mockResolvedValue({
        document_url: 'u',
        document_binary_url: 'b',
        document_filename: 'f',
      });
      api.createPaperScan.mockRejectedValue(new Refused(['Not allowed'], 403));

      const { res } = await post(file());

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ errors: ['Not allowed'] });
    });
  });

  describe('reading', () => {
    it('shows the holding page and remembers when it was first shown', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXTRACTION_SUBMITTED' });
      const sessionData = session();

      const { res } = await run('get', at('/reading'), request(sessionData));

      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/reading');
      expect(model).toMatchObject({
        statusUrl: at('/status'),
        nextUrl: at('/review'),
        slow: false,
        expectedReadSeconds: 30,
      });
      expect(
        (sessionData as { paperClaimReadingStartedAt: Record<string, number> }).paperClaimReadingStartedAt[SCAN]
      ).toBeLessThanOrEqual(Date.now());
    });

    it('starts the timer from when pcs-api says the scan was registered, rather than from the page being opened', async () => {
      api.getPaperScan.mockResolvedValue({
        scanId: SCAN,
        status: 'EXTRACTION_SUBMITTED',
        createdAt: new Date(Date.now() - 20_000).toISOString(),
      });

      const { res } = await run('get', at('/reading'), request(session()));

      const model = res.render.mock.calls[0][1];
      expect(model.elapsedMs).toBeGreaterThanOrEqual(20_000);
      expect(model.elapsedMs).toBeLessThan(25_000);
      expect(model.slow).toBe(false);
    });

    it('says it is taking longer than usual once past the expected time', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'AWAITING_EXTRACTION' });

      const { res } = await run(
        'get',
        at('/reading'),
        request(session({ paperClaimReadingStartedAt: { [SCAN]: Date.now() - 61_000 } }))
      );

      expect(res.render.mock.calls[0][1].slow).toBe(true);
    });

    it.each([
      ['EXTRACTED', 'review'],
      ['FAILED', 'review'],
      ['CASE_CREATED', 'confirmation'],
    ])('goes on from %s to the %s', async (status, page) => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status });

      const { res } = await run('get', at('/reading'), request(session()));

      expect(res.redirect).toHaveBeenCalledWith(at(`/${page}`));
    });

    it('shows the expired page, with the way to upload again, rather than redirecting', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXPIRED' });
      const sessionData = session({ paperClaimReadingStartedAt: { [SCAN]: 1 } });

      const { res } = await run('get', at('/reading'), request(sessionData));

      expect(res.status).toHaveBeenCalledWith(410);
      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/expired');
      expect(model).toMatchObject({ uploadUrl: `${base}/upload`, message: 'The scan has expired. Upload it again.' });
      expect(res.redirect).not.toHaveBeenCalled();
      expect(sessionData.paperClaimReadingStartedAt).not.toHaveProperty(SCAN);
    });

    it('answers the poll with the status', async () => {
      const { res } = await run('get', at('/status'), request(session()));

      expect(res.json).toHaveBeenCalledWith({ status: 'EXTRACTED' });
    });

    it("answers someone else's scan as not found", async () => {
      api.getPaperScan.mockRejectedValue(new HTTPError('Paper scan not found', 404));

      const { res } = await run('get', at('/reading'), request(session()));

      expect(res.status).toHaveBeenCalledWith(404);
    });
  });

  describe('scan', () => {
    it('streams the PDF from pcs-api inline, ending the upstream stream if the browser goes', async () => {
      const stream = {};
      api.getPaperScanDocument.mockResolvedValue({ stream, contentType: 'application/pdf', contentLength: '99' });

      const { res } = await run('get', at('/scan.pdf'), request(session()));

      expect(api.getPaperScanDocument).toHaveBeenCalledWith('token', SCAN);
      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
      expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', expect.stringContaining('inline'));
      expect(pipeline).toHaveBeenCalledWith(stream, res, expect.any(Function));
    });

    it('answers a stream that fails before sending anything with a bad gateway error', async () => {
      api.getPaperScanDocument.mockResolvedValue({ stream: {}, contentType: 'application/pdf' });
      const { next } = await run('get', at('/scan.pdf'), request(session()));

      (pipeline.mock.calls[0][2] as (error: Error) => void)(new Error('upstream'));

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 502 }));
    });

    it('says nothing more once the response has been destroyed', async () => {
      api.getPaperScanDocument.mockResolvedValue({ stream: {}, contentType: 'application/pdf' });
      const res = Object.assign(response(), { destroyed: true });
      const { next } = await run('get', at('/scan.pdf'), request(session()), res);

      (pipeline.mock.calls[0][2] as (error: Error) => void)(new Error('browser went'));

      expect(next).not.toHaveBeenCalled();
    });

    it('says nothing more once the PDF has started to be sent', async () => {
      api.getPaperScanDocument.mockResolvedValue({ stream: {}, contentType: 'application/pdf' });
      const res = Object.assign(response(), { headersSent: true });
      const { next } = await run('get', at('/scan.pdf'), request(session()), res);

      (pipeline.mock.calls[0][2] as (error: Error) => void)(new Error('browser went'));

      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('scan ids', () => {
    it.each([
      ['get', '/:scanId/reading'],
      ['get', '/:scanId/review'],
      ['post', '/:scanId/check'],
      ['post', '/:scanId/review'],
    ] as const)('answers %s %s with an id that is not a UUID as not found before calling anything', (method, page) => {
      const call = (app[method] as jest.Mock).mock.calls.find(([routePath]) => routePath === `${base}${page}`);
      const guard = call[3] as RouteHandler;
      const res = response();
      const next = jest.fn();

      guard(request(session(), {}, { params: { scanId: '../cases' } }), res as unknown as Response, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(next).not.toHaveBeenCalled();
      expect(createCaseFromPaper).not.toHaveBeenCalled();
    });
  });

  describe('session tidy-up', () => {
    it('forgets the reading start once the scan has been read', async () => {
      const sessionData = session({ paperClaimReadingStartedAt: { [SCAN]: Date.now() - 5000 } });

      await run('get', at('/reading'), request(sessionData));

      expect(sessionData.paperClaimReadingStartedAt).not.toHaveProperty(SCAN);
    });

    it('forgets the draft and the reading start when the case is confirmed', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'CASE_CREATED', caseReference: '1797509120257899' });
      const sessionData = session({
        paperClaimReview: { [SCAN]: { form: {}, checked: [], savedAt: Date.now() } },
        paperClaimReadingStartedAt: { [SCAN]: 1 },
      });

      await run('get', at('/confirmation'), request(sessionData));

      expect(sessionData.paperClaimReview).not.toHaveProperty(SCAN);
      expect(sessionData.paperClaimReadingStartedAt).not.toHaveProperty(SCAN);
    });

    it('drops drafts and reading timers older than the cleanup age when a new upload is started, and keeps the rest', async () => {
      const old = Date.now() - STALE_SCAN_AGE_MS - 1;
      const other = '9f1e8c3a-7b2f-4a96-8e0d-3c4f9a1b6e27';
      const sessionData = session({
        paperClaimReview: {
          [SCAN]: { form: {}, checked: [], savedAt: old },
          [other]: { form: {}, checked: ['A'], savedAt: Date.now() },
        },
        paperClaimReadingStartedAt: { [SCAN]: old, [other]: Date.now() },
      });

      await run('get', `${base}/upload`, request(sessionData));

      expect(Object.keys(sessionData.paperClaimReview ?? {})).toEqual([other]);
      expect(Object.keys(sessionData.paperClaimReadingStartedAt ?? {})).toEqual([other]);
    });
  });

  describe('review', () => {
    it('renders the review of what was read', async () => {
      const { res } = await run('get', at('/review'), request(session()));

      expect(api.getPaperScanReview).toHaveBeenCalledWith('token', SCAN);
      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/review');
      expect(model).toMatchObject({
        failed: false,
        documentUrl: at('/scan.pdf'),
        initialPage: 1,
        paged: true,
        cancelUrl: at('/cancel'),
      });
      expect(model.answers.claimant.firstName).toBe('Priya');
    });

    it('shows what the caseworker had entered, from the session', async () => {
      const form = formFromAnswers(fixture.answers);
      form.claimant.firstName = 'Changed';

      const { res } = await run(
        'get',
        at('/review'),
        request(session({ paperClaimReview: { [SCAN]: { form, checked: ['PROPERTY_ADDRESS'] } } }))
      );

      const toCheck = (number: number): number =>
        res.render.mock.calls[0][1].scanPages.find((page: { number: number }) => page.number === number).toCheck;
      expect(toCheck(9)).toBe(0);
      expect(toCheck(2)).toBe(1);
      expect(res.render.mock.calls[0][1].answers.claimant.firstName).toBe('Changed');
    });

    it('goes to the reading page while the scan is still being read', async () => {
      api.getPaperScanReview.mockRejectedValue(new Refused(['The scan is still being read.'], 409));
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXTRACTION_SUBMITTED' });

      const { res } = await run('get', at('/review'), request(session()));

      expect(res.redirect).toHaveBeenCalledWith(at('/reading'));
    });

    it('shows the expired page when the review is refused because the scan expired', async () => {
      api.getPaperScanReview.mockRejectedValue(new Refused(['The scan has expired. Upload it again.'], 409));
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXPIRED' });

      const { res } = await run('get', at('/review'), request(session()));

      expect(res.status).toHaveBeenCalledWith(410);
      expect(res.render.mock.calls[0][0]).toBe('paper-claim-review/expired');
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('treats any 409 as the scan having moved on', async () => {
      api.getPaperScanReview.mockRejectedValue(new HTTPError('Conflict', 409));
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXTRACTION_SUBMITTED' });

      const { res } = await run('get', at('/review'), request(session()));

      expect(res.redirect).toHaveBeenCalledWith(at('/reading'));
    });

    it('goes to the confirmation once the case is created', async () => {
      api.getPaperScanReview.mockRejectedValue(new Refused(['Already created.'], 409));
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'CASE_CREATED', caseReference: '1797509120257899' });

      const { res } = await run('get', at('/review'), request(session()));

      expect(res.redirect).toHaveBeenCalledWith(at('/confirmation'));
    });

    it('warns when the scan could not be read, and lets everything be filled in', async () => {
      api.getPaperScanReview.mockResolvedValue({
        ...fixture,
        extraction: { status: 'FAILED', failureReason: 'Too faint' },
        fields: [],
      });

      const { res } = await run('get', at('/review'), request(session()));

      expect(res.render.mock.calls[0][1]).toMatchObject({ failed: true, paged: false });
    });

    describe('continue', () => {
      it('shows the expired page when pcs-api refuses the answers because the scan expired', async () => {
        api.savePaperScanAnswers.mockRejectedValue(new Refused(['The scan has expired. Upload it again.'], 409));
        api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXPIRED' });

        const { res } = await run('post', at('/review'), request(session(), validBody()));

        expect(res.status).toHaveBeenCalledWith(410);
        expect(res.render.mock.calls[0][0]).toBe('paper-claim-review/expired');
      });

      it('goes to the confirmation when pcs-api says the case was already created', async () => {
        api.savePaperScanAnswers.mockRejectedValue(new Refused(['The case has already been created.'], 409));
        api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'CASE_CREATED', caseReference: '1797509120257899' });

        const { res } = await run('post', at('/review'), request(session(), validBody()));

        expect(res.redirect).toHaveBeenCalledWith(at('/confirmation'));
        expect(res.render).not.toHaveBeenCalled();
      });

      it('shows the errors and what was typed when the answers are not valid, without saving', async () => {
        const { res } = await run(
          'post',
          at('/review'),
          request(session(), { ...validBody(), 'claimant-firstName': '' })
        );

        expect(res.status).toHaveBeenCalledWith(400);
        const model = res.render.mock.calls[0][1];
        expect(model.errorSummary.errorList.map((e: { href: string }) => e.href)).toEqual(['#claimant-firstName']);
        expect(api.savePaperScanAnswers).not.toHaveBeenCalled();
      });

      it('opens on the page holding the first answer to put right', async () => {
        const { res } = await run('post', at('/review'), request(session(), { ...validBody(), 'rent-amount': '' }));

        expect(res.status).toHaveBeenCalledWith(400);
        const model = res.render.mock.calls[0][1];
        expect(model.errorSummary.errorList.map((e: { href: string }) => e.href)).toEqual(['#rent-amount']);
        expect(model.initialPage).toBe(10);
      });

      it('saves the answers with pcs-api and goes to check your answers', async () => {
        const sessionData = session();

        const { res } = await run(
          'post',
          at('/review'),
          request(sessionData, { ...validBody(), checked: ['PROPERTY_ADDRESS'] })
        );

        const saved = api.savePaperScanAnswers.mock.calls[0];
        expect(saved[0]).toBe('token');
        expect(saved[1]).toBe(SCAN);
        expect((saved[2] as PaperClaimReviewRequest).propertyAddress.postCode).toBe('M21 9TB');
        expect(res.redirect).toHaveBeenCalledWith(at('/check'));
        expect(
          (sessionData as { paperClaimReview: Record<string, { checked: string[] }> }).paperClaimReview[SCAN].checked
        ).toEqual(['PROPERTY_ADDRESS']);
      });

      it("shows pcs-api's errors in the error summary when it refuses the answers", async () => {
        api.savePaperScanAnswers.mockResolvedValue({
          valid: false,
          errors: ['The postcode is not in England or Wales.'],
        });
        const sessionData = session();

        const { res } = await run('post', at('/review'), request(sessionData, validBody()));

        expect(res.status).toHaveBeenCalledWith(400);
        const [template, model] = res.render.mock.calls[0];
        expect(template).toBe('paper-claim-review/review');
        expect(model.errorSummary.errorList).toEqual([
          { text: 'The postcode is not in England or Wales.', href: '#paper-claim-review-form' },
        ]);
        expect(model.answers.claimant.firstName).toBe('Priya');
        expect(res.redirect).not.toHaveBeenCalled();
      });

      it('shows the new grounds with a notice, not an error, when the answers changed the set', async () => {
        const { res } = await run('post', at('/review'), request(session(), { ...validBody(), 'grounds-set': '' }));

        expect(res.status).toHaveBeenCalledWith(200);
        const [, model] = res.render.mock.calls[0];
        expect(model.groundsNotice).toContain('The grounds for possession have changed');
        expect(model.errorSummary).toBeUndefined();
        expect(api.savePaperScanAnswers).not.toHaveBeenCalled();
      });

      it('adds a claimant without validating or saving', async () => {
        const { res } = await run(
          'post',
          at('/review'),
          request(session(), { ...validBody(), 'claimant-firstName': '', action: 'add-claimant' })
        );

        expect(res.render.mock.calls[0][1].answers.additionalClaimants).toHaveLength(1);
        expect(api.savePaperScanAnswers).not.toHaveBeenCalled();
      });

      it('shows the grounds error and sends nothing when no ground is ticked', async () => {
        const body = { ...validBody() } as Record<string, string>;
        delete body.grounds;

        const { res } = await run('post', at('/review'), request(session(), body));

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.render.mock.calls[0][1].errorSummary.errorList).toEqual([
          { text: 'Select at least one ground for possession.', href: '#grounds' },
        ]);
        expect(api.savePaperScanAnswers).not.toHaveBeenCalled();
      });

      it('adds a defendant without validating or saving', async () => {
        const { res } = await run(
          'post',
          at('/review'),
          request(session(), { ...validBody(), 'claimant-firstName': '', action: 'add-defendant' })
        );

        expect(res.render.mock.calls[0][1].answers.defendants).toHaveLength(2);
        expect(api.savePaperScanAnswers).not.toHaveBeenCalled();
      });
    });
  });

  describe('check your answers', () => {
    beforeEach(() => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'ANSWERS_SAVED' });
      api.getPaperScanReview.mockResolvedValue({
        ...fixture,
        answers: {
          ...fixture.answers,
          claimantType: 'PRIVATE_LANDLORD',
          dailyRate: { onForm: '21.37', perDayCorrect: true },
        },
      });
    });

    it('lists what was saved with links to change it', async () => {
      const { res } = await run('get', at('/check'), request(session()));

      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/check-your-answers');
      expect(model.answerRows[0]).toMatchObject({
        key: { text: 'Property address' },
        actions: { items: [{ href: `${at('/review')}#propertyAddress-addressLine1`, text: 'Change' }] },
      });
    });

    it('shows the expired page rather than check your answers', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXPIRED' });

      const { res } = await run('get', at('/check'), request(session()));

      expect(res.status).toHaveBeenCalledWith(410);
      expect(res.render.mock.calls[0][0]).toBe('paper-claim-review/expired');
      expect(api.getPaperScanReview).not.toHaveBeenCalled();
    });

    it('shows the expired page when the case is refused because the scan expired', async () => {
      createCaseFromPaper.mockRejectedValue(new CallbackRejectedError(['The scan has expired. Upload it again.'], 422));
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXPIRED' });

      const { res } = await run('post', at('/check'), request(session(), { action: 'continue' }));

      expect(res.status).toHaveBeenCalledWith(410);
      expect(res.render.mock.calls[0][0]).toBe('paper-claim-review/expired');
    });

    it('sends the caseworker to the review when nothing is saved', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'EXTRACTED' });

      const { res } = await run('get', at('/check'), request(session()));

      expect(res.redirect).toHaveBeenCalledWith(at('/review'));
    });

    it('creates the case and goes to the confirmation', async () => {
      createCaseFromPaper.mockResolvedValue({ id: '1797509120257899', data: {} });
      const sessionData = session({ paperClaimReview: { [SCAN]: { form: {}, checked: [], savedAt: Date.now() } } });

      const { res } = await run('post', at('/check'), request(sessionData, { action: 'continue' }));

      expect(createCaseFromPaper).toHaveBeenCalledWith('token', SCAN);
      expect(res.redirect).toHaveBeenCalledWith(at('/confirmation'));
      expect((sessionData as { paperClaimReview: object }).paperClaimReview).not.toHaveProperty(SCAN);
    });

    it("shows pcs-api's reasons in an error summary on check your answers when the case is refused", async () => {
      createCaseFromPaper.mockRejectedValue(
        new CallbackRejectedError(['The postcode is not in England or Wales.'], 422)
      );

      const { res } = await run('post', at('/check'), request(session(), { action: 'continue' }));

      expect(res.status).toHaveBeenCalledWith(422);
      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/check-your-answers');
      expect(model.errorSummary.errorList).toEqual([
        { text: 'The postcode is not in England or Wales.', href: '#paper-claim-review-form' },
      ]);
      expect(model.answerRows.length).toBeGreaterThan(5);
    });

    it('goes to the confirmation when the case was already created, rather than showing an error', async () => {
      createCaseFromPaper.mockRejectedValue(new CallbackRejectedError(['This scan has already been used.'], 422));
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'CASE_CREATED', caseReference: '1797509120257899' });

      const { res } = await run('post', at('/check'), request(session(), { action: 'continue' }));

      expect(res.redirect).toHaveBeenCalledWith(at('/confirmation'));
      expect(res.render).not.toHaveBeenCalled();
    });

    it('still shows the reasons the case was refused when the answers cannot be listed', async () => {
      createCaseFromPaper.mockRejectedValue(
        new CallbackRejectedError(['The postcode is not in England or Wales.'], 422)
      );
      api.getPaperScanReview.mockRejectedValue(new HTTPError('boom', 502));

      const { res, next } = await run('post', at('/check'), request(session(), { action: 'continue' }));

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(422);
      const model = res.render.mock.calls[0][1];
      expect(model.errorSummary.errorList[0].text).toBe('The postcode is not in England or Wales.');
      expect(model.answerRows).toEqual([]);
    });

    it('shows the no access page when CCD refuses the user the create event', async () => {
      createCaseFromPaper.mockRejectedValue(new HTTPError('Forbidden', 403));

      const { res } = await run('post', at('/check'), request(session(), { action: 'continue' }));

      expect(res.status).toHaveBeenCalledWith(403);
      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/no-access');
      expect(model.message).toBe('You do not have access to create cases from paper. Ask your team leader for access.');
    });

    it('passes on other failures', async () => {
      const error = new HTTPError('boom', 500);
      createCaseFromPaper.mockRejectedValue(error);

      const { next } = await run('post', at('/check'), request(session(), { action: 'continue' }));

      expect(next).toHaveBeenCalledWith(error);
    });

    it('goes back to the review on Previous', async () => {
      const { res } = await run('post', at('/check'), request(session(), { action: 'previous' }));

      expect(res.redirect).toHaveBeenCalledWith(at('/review'));
      expect(createCaseFromPaper).not.toHaveBeenCalled();
    });
  });

  describe('confirmation', () => {
    it('shows the case reference and a link to the case in Manage Case', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'CASE_CREATED', caseReference: '1797509120257899' });

      const { res } = await run('get', at('/confirmation'), request(session()));

      const [template, model] = res.render.mock.calls[0];
      expect(template).toBe('paper-claim-review/confirmation');
      expect(model.bodyLines).toEqual(['Case number: 1797-5091-2025-7899']);
      expect(model.closeUrl).toBe(
        'https://manage-case.aat.platform.hmcts.net/cases/case-details/PCS/PCS/1797509120257899'
      );
    });

    it('goes to the review when no case has been created', async () => {
      const { res } = await run('get', at('/confirmation'), request(session()));

      expect(res.redirect).toHaveBeenCalledWith(at('/review'));
    });
  });

  it('clears what was entered and returns to Manage Case when cancelled', async () => {
    const sessionData = session({ paperClaimReview: { [SCAN]: { form: {}, checked: [], savedAt: Date.now() } } });

    const { res } = await run('get', at('/cancel'), request(sessionData));

    expect((sessionData as { paperClaimReview: object }).paperClaimReview).not.toHaveProperty(SCAN);
    expect(res.redirect).toHaveBeenCalledWith('https://manage-case.aat.platform.hmcts.net');
  });

  describe('a claim that cannot be created from paper', () => {
    const message = 'This claim cannot be created from paper yet. Process it as you do now.';
    const refusal = {
      code: 'CANNOT_CREATE_FROM_PAPER',
      message,
      reasons: ['Mortgage arrears is ticked in section 3.1 of the N5.', 'Trespass is ticked in section 3.1 of the N5.'],
    };

    beforeEach(() => {
      api.getPaperScanReview.mockResolvedValue({ ...fixture, refusal });
    });

    const shown = (res: ReturnType<typeof response>): { template: string; model: Record<string, unknown> } => ({
      template: res.render.mock.calls[0][0],
      model: res.render.mock.calls[0][1],
    });

    it("shows pcs-api's message and reasons, with the way back to Manage Case, instead of the review", async () => {
      const { res } = await run('get', at('/review'), request(session()));

      const { template, model } = shown(res);
      expect(template).toBe('paper-claim-review/refused');
      expect(model).toMatchObject({ message, reasons: refusal.reasons, cancelUrl: at('/cancel') });
      expect(res.render).toHaveBeenCalledTimes(1);
    });

    it('does not take answers or save anything when they are posted', async () => {
      const { res } = await run('post', at('/review'), request(session(), validBody()));

      expect(shown(res).template).toBe('paper-claim-review/refused');
      expect(api.savePaperScanAnswers).not.toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('does not show check your answers', async () => {
      api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'ANSWERS_SAVED' });

      const { res } = await run('get', at('/check'), request(session()));

      expect(shown(res).template).toBe('paper-claim-review/refused');
    });

    describe('when pcs-api refuses it later', () => {
      beforeEach(() => {
        api.getPaperScanReview.mockResolvedValue(fixture);
      });

      it('shows the same page when it refuses the answers', async () => {
        api.savePaperScanAnswers.mockResolvedValue({ valid: false, errors: [message] });

        const { res } = await run('post', at('/review'), request(session(), validBody()));

        expect(shown(res)).toMatchObject({ template: 'paper-claim-review/refused', model: { message, reasons: [] } });
        expect(res.status).not.toHaveBeenCalledWith(400);
      });

      it('shows the same page, with the reasons, when it refuses to create the case', async () => {
        api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'ANSWERS_SAVED' });
        api.getPaperScanReview.mockResolvedValue({ ...fixture, refusal });
        createCaseFromPaper.mockRejectedValue(new CallbackRejectedError([message], 422));

        const { res } = await run('post', at('/check'), request(session(), { action: 'continue' }));

        expect(shown(res)).toMatchObject({
          template: 'paper-claim-review/refused',
          model: { message, reasons: refusal.reasons },
        });
      });

      it('shows the same page, with the message alone, when it cannot give the reasons', async () => {
        api.getPaperScan.mockResolvedValue({ scanId: SCAN, status: 'ANSWERS_SAVED' });
        createCaseFromPaper.mockRejectedValue(new CallbackRejectedError([message], 422));

        const { res } = await run('post', at('/check'), request(session(), { action: 'continue' }));

        expect(shown(res)).toMatchObject({ template: 'paper-claim-review/refused', model: { message, reasons: [] } });
      });
    });
  });
});
