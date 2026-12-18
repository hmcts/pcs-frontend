import {
  PaperScanRefusedError,
  createPaperScan,
  getPaperScan,
  getPaperScanDocument,
  getPaperScanReview,
  savePaperScanAnswers,
} from '@services/pcsApi/paperScanService';
import type { PaperClaimReviewRequest } from '@utils/paperClaimReview/types';

jest.mock('config', () => ({ get: jest.fn().mockReturnValue('http://mock-api') }));

jest.mock('@modules/http', () => ({
  http: { get: jest.fn(), post: jest.fn(), put: jest.fn() },
}));

const mockHttp = require('../../../../main/modules/http').http;

const SCAN = '5d1e8c3a-7b2f-4a96-8e0d-3c4f9a1b6e27';
const auth = { Authorization: 'Bearer token', 'Content-Type': 'application/json' };

describe('paperScanService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('leaves a 401 to the http module, which retries a rotated S2S token', async () => {
    mockHttp.get.mockResolvedValue({ status: 200, data: {} });
    await getPaperScan('token', SCAN);

    const { validateStatus } = mockHttp.get.mock.calls[0][1];

    expect(validateStatus(401)).toBe(false);
    expect([200, 400, 404, 409, 500].every(status => validateStatus(status))).toBe(true);
  });

  describe('createPaperScan', () => {
    const document = {
      url: 'http://cdam/documents/1',
      binaryUrl: 'http://cdam/documents/1/binary',
      filename: 'scan.pdf',
      hashToken: 'h',
    };

    it('posts the CDAM document with the user token and returns the scan id', async () => {
      mockHttp.post.mockResolvedValue({ status: 201, data: { scanId: SCAN } });

      await expect(createPaperScan('token', document)).resolves.toBe(SCAN);

      expect(mockHttp.post).toHaveBeenCalledWith(
        'http://mock-api/paper-scans',
        { document },
        expect.objectContaining({ headers: auth })
      );
    });

    it('takes the existing scan id pcs-api returns, with a 200, when the same document is registered again', async () => {
      mockHttp.post.mockResolvedValue({ status: 200, data: { scanId: SCAN } });

      await expect(createPaperScan('token', document)).resolves.toBe(SCAN);
    });

    it('fails with pcs-api sentences when it refuses', async () => {
      mockHttp.post.mockResolvedValue({ status: 400, data: { errors: ['No document'] } });

      await expect(createPaperScan('token', document)).rejects.toMatchObject({ errors: ['No document'], status: 400 });
    });
  });

  describe('getPaperScan', () => {
    it('reads the scan state', async () => {
      mockHttp.get.mockResolvedValue({ status: 200, data: { scanId: SCAN, status: 'EXTRACTED' } });

      await expect(getPaperScan('token', SCAN)).resolves.toEqual({ scanId: SCAN, status: 'EXTRACTED' });
      expect(mockHttp.get).toHaveBeenCalledWith(`http://mock-api/paper-scans/${SCAN}`, expect.anything());
    });

    it("treats another caseworker's scan as not found", async () => {
      mockHttp.get.mockResolvedValue({ status: 404, data: {} });

      await expect(getPaperScan('token', SCAN)).rejects.toMatchObject({ status: 404 });
    });

    it('does not call pcs-api for an id that is not a UUID', async () => {
      await expect(getPaperScan('token', '../cases')).rejects.toMatchObject({ status: 404 });
      expect(mockHttp.get).not.toHaveBeenCalled();
    });

    it('reports an error from pcs-api as a bad gateway', async () => {
      mockHttp.get.mockResolvedValue({ status: 500, data: {} });

      await expect(getPaperScan('token', SCAN)).rejects.toMatchObject({ status: 502 });
    });
  });

  describe('getPaperScanReview', () => {
    it('reads the review', async () => {
      mockHttp.get.mockResolvedValue({ status: 200, data: { scanId: SCAN } });

      await expect(getPaperScanReview('token', SCAN)).resolves.toEqual({ scanId: SCAN });
      expect(mockHttp.get).toHaveBeenCalledWith(`http://mock-api/paper-scans/${SCAN}/review`, expect.anything());
    });

    it('passes on the sentences of a 409 while the scan is still being read', async () => {
      mockHttp.get.mockResolvedValue({ status: 409, data: { errors: ['The scan is still being read.'] } });

      const error = await getPaperScanReview('token', SCAN).catch(e => e);

      expect(error).toBeInstanceOf(PaperScanRefusedError);
      expect(error).toMatchObject({ status: 409, errors: ['The scan is still being read.'] });
    });
  });

  describe('savePaperScanAnswers', () => {
    const answers = { claimantType: 'PRIVATE_LANDLORD' } as PaperClaimReviewRequest;

    it('puts the answers and reports them saved', async () => {
      mockHttp.put.mockResolvedValue({ status: 200, data: {} });

      await expect(savePaperScanAnswers('token', SCAN, answers)).resolves.toEqual({ valid: true });
      expect(mockHttp.put).toHaveBeenCalledWith(
        `http://mock-api/paper-scans/${SCAN}/answers`,
        answers,
        expect.objectContaining({ headers: auth })
      );
    });

    it('returns the sentences of a 400', async () => {
      mockHttp.put.mockResolvedValue({ status: 400, data: { errors: ['Enter the claimant name'] } });

      await expect(savePaperScanAnswers('token', SCAN, answers)).resolves.toEqual({
        valid: false,
        errors: ['Enter the claimant name'],
      });
    });

    it('fails on anything else', async () => {
      mockHttp.put.mockResolvedValue({ status: 500, data: {} });

      await expect(savePaperScanAnswers('token', SCAN, answers)).rejects.toMatchObject({ status: 502 });
    });
  });

  describe('getPaperScanDocument', () => {
    it('streams the PDF', async () => {
      const stream = { resume: jest.fn() };
      mockHttp.get.mockResolvedValue({
        status: 200,
        data: stream,
        headers: { 'content-type': 'application/pdf', 'content-length': 1234 },
      });

      await expect(getPaperScanDocument('token', SCAN)).resolves.toEqual({
        stream,
        contentType: 'application/pdf',
        contentLength: '1234',
      });
      expect(mockHttp.get).toHaveBeenCalledWith(
        `http://mock-api/paper-scans/${SCAN}/document`,
        expect.objectContaining({ responseType: 'stream' })
      );
    });

    it('fails when pcs-api does not have the document', async () => {
      const stream = { resume: jest.fn() };
      mockHttp.get.mockResolvedValue({ status: 404, data: stream, headers: {} });

      await expect(getPaperScanDocument('token', SCAN)).rejects.toMatchObject({ status: 404 });
      expect(stream.resume).toHaveBeenCalled();
    });
  });
});
