const mockLogger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
};

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

const mockOidcMiddleware = jest.fn((req, res, next) => next());
jest.mock('../../../main/middleware/oidc', () => ({
  oidcMiddleware: mockOidcMiddleware,
}));

const mockGetCardPaymentStatus = jest.fn();
jest.mock('../../../main/services/pcsApi/paymentService', () => ({
  paymentService: {
    getCardPaymentStatus: mockGetCardPaymentStatus,
  },
  getPaymentOutcome: jest.requireActual('../../../main/services/pcsApi/paymentService').getPaymentOutcome,
  isDeclinedPaymentStatus: jest.requireActual('../../../main/services/pcsApi/paymentService').isDeclinedPaymentStatus,
}));

import type { Application, Request, Response } from 'express';

import paymentReturnRoutes from '../../../main/routes/paymentReturn';

describe('paymentReturn routes', () => {
  let app: Application;
  let mockUse: jest.Mock;
  let mockRouterGet: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();

    mockRouterGet = jest.fn();
    mockUse = jest.fn();

    const mockRouter = {
      get: mockRouterGet,
    };

    jest.spyOn(require('express'), 'Router').mockReturnValue(mockRouter);

    app = {
      use: mockUse,
      get: jest.fn((path, ...handlers) => mockRouterGet(path, ...handlers)),
    } as unknown as Application;

    paymentReturnRoutes(app);
  });

  describe('GET /payment/return', () => {
    it('registers route with oidc middleware', () => {
      expect(mockRouterGet).toHaveBeenCalledWith(
        '/payment/return/:internalReference/confirmation{/:confirmationToken}',
        mockOidcMiddleware,
        expect.any(Function)
      );
    });

    it('redirects home when payment reference is missing', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      const req = {
        session: {
          user: { accessToken: 'token-123' },
        },
      } as unknown as Request;

      const res = {
        redirect: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(res.redirect).toHaveBeenCalledWith(303, '/');
    });

    it('returns 401 when access token is missing', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      const req = {
        session: {
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
          },
        },
        params: {
          internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb',
        },
      } as unknown as Request;

      const res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.render).toHaveBeenCalledWith('error', { error: 'Authentication required' });
    });

    it('redirects to success URL and retains payment reference on successful status', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });

      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            successRedirectUrl: '/case/1234567890123456/respond-to-claim/payment-successful',
            failureRedirectUrl: '/case/1234567890123456/respond-to-claim/payment-failed',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: {
          internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb',
        },
      } as unknown as Request;

      const res = {
        redirect: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(mockGetCardPaymentStatus).toHaveBeenCalledWith('token-123', 'e44c5090-e207-48ac-b8dd-344a63829deb');
      expect(res.redirect).toHaveBeenCalledWith(303, '/case/1234567890123456/respond-to-claim/payment-successful');
      expect(req.session.payment).toEqual({
        paymentReference: 'RC-123',
      });
    });

    it('keeps the internal reference of every claim fee payment that comes back, which its status is looked up by', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments: { '1234567890123456': ['RC-OLDER', 'RC-123'] },
          claimFeeInternalReferences: { '1234567890123456': ['older-internal-reference'] },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            successRedirectUrl: '/case/1234567890123456/claim-submitted?status=success',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: { internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb' },
      } as unknown as Request;

      await handler(req, { redirect: jest.fn() } as unknown as Response);

      expect(req.session.claimFeeInternalReferences).toEqual({
        '1234567890123456': ['older-internal-reference', 'e44c5090-e207-48ac-b8dd-344a63829deb'],
      });
    });

    it('keeps no claim fee reference for a payment that is not a claim fee', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            successRedirectUrl: '/case/1234567890123456/respond-to-claim/payment-successful',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: { internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb' },
      } as unknown as Request;

      await handler(req, { redirect: jest.fn() } as unknown as Response);

      expect(req.session.claimFeeInternalReferences).toBeUndefined();
    });

    it("keeps the claim fee's reference when an application fee on the same case returns", async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Failed' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments: { '1234567890123456': ['RC-CLAIM'] },
          claimFeeInternalReferences: { '1234567890123456': ['claim-fee-internal-reference'] },
          payment: {
            paymentReference: 'RC-APPLICATION',
            caseReference: '1234567890123456',
            successRedirectUrl: '/case/1234567890123456/make-an-application/application-submitted?status=success',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: { internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb' },
      } as unknown as Request;

      await handler(req, { redirect: jest.fn() } as unknown as Response);

      expect(req.session.claimFeeInternalReferences).toEqual({
        '1234567890123456': ['claim-fee-internal-reference'],
      });
    });

    it('redirects to success URL when Demo-style confirmation token is present in path', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });

      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            successRedirectUrl: '/case/1234567890123456/respond-to-claim/counter-claim-payment-successful',
            failureRedirectUrl:
              '/case/1234567890123456/respond-to-claim/counter-claim-application-fee-amount?payment=failed',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: {
          internalReference: '1f905214-3af0-4f11-a9e7-8b37133bb645',
          confirmationToken: 'ec9f7e96489a51cd71aa68464833da6597211d811add8f279a6f2423ab58f74f',
        },
      } as unknown as Request;

      const res = {
        redirect: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(mockGetCardPaymentStatus).toHaveBeenCalledWith('token-123', '1f905214-3af0-4f11-a9e7-8b37133bb645');
      expect(res.redirect).toHaveBeenCalledWith(
        303,
        '/case/1234567890123456/respond-to-claim/counter-claim-payment-successful'
      );
    });

    it('redirects to failure URL and clears payment reference on failed status', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Failed' });

      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            failureRedirectUrl: '/case/1234567890123456/respond-to-claim/payment-failed',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: {
          internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb',
        },
      } as unknown as Request;

      const res = {
        redirect: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(res.redirect).toHaveBeenCalledWith(303, '/case/1234567890123456/respond-to-claim/payment-failed');
      expect(req.session.payment).toEqual({
        caseReference: '1234567890123456',
        failureRedirectUrl: '/case/1234567890123456/respond-to-claim/payment-failed',
      });
    });

    it.each([
      ['a declined card to the declined URL when the journey gives one', 'Declined', '/pay?payment=declined'],
      ['any other failure to the failure URL', 'Failed', '/pay?payment=failed'],
    ])('sends %s', async (_case, status, expected) => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            failureRedirectUrl: '/case/1234567890123456/pay?payment=failed',
            declinedRedirectUrl: '/case/1234567890123456/pay?payment=declined',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: { internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb' },
      } as unknown as Request;
      const res = { redirect: jest.fn() } as unknown as Response;

      await handler(req, res);

      expect(res.redirect).toHaveBeenCalledWith(303, `/case/1234567890123456${expected}`);
      expect(req.session.payment?.paymentReference).toBeUndefined();
    });

    it('redirects to pending URL and keeps session state on pending status', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Created' });

      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            pendingRedirectUrl: '/payment/return',
            failureRedirectUrl: '/case/1234567890123456/respond-to-claim/payment-failed',
          },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: {
          internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb',
        },
      } as unknown as Request;

      const res = {
        redirect: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(res.redirect).toHaveBeenCalledWith(303, '/payment/return');
      expect(req.session.payment).toBeDefined();
    });

    it('falls back to default case path when status check fails', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;

      mockGetCardPaymentStatus.mockRejectedValue(new Error('status lookup failed'));

      const req = {
        session: {
          user: { accessToken: 'token-123' },
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
          },
        },
        params: {
          internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb',
        },
      } as unknown as Request;

      const res = {
        redirect: jest.fn(),
      } as unknown as Response;

      await handler(req, res);

      expect(res.redirect).toHaveBeenCalledWith(303, '/case/1234567890123456');
    });
  });
});
