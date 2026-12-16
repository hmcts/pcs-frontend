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
  getClaimFeePaymentOutcome: jest.requireActual('../../../main/services/pcsApi/paymentService')
    .getClaimFeePaymentOutcome,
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

    it('keeps the internal reference a claim fee payment this session started comes back with, against that payment', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments: {
            '1234567890123456': [
              { paymentReference: 'RC-OLDER', internalReference: 'older-internal-reference' },
              { paymentReference: 'RC-123' },
            ],
          },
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

      expect(req.session.claimFeePayments).toEqual({
        '1234567890123456': [
          { paymentReference: 'RC-OLDER', internalReference: 'older-internal-reference' },
          { paymentReference: 'RC-123', internalReference: 'e44c5090-e207-48ac-b8dd-344a63829deb' },
        ],
      });
    });

    it('keeps the first internal reference a claim fee payment came back with, not a later one', async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments: { '1234567890123456': [{ paymentReference: 'RC-123', internalReference: 'first' }] },
          payment: { paymentReference: 'RC-123', caseReference: '1234567890123456' },
          save: jest.fn(callback => {
            callback?.(undefined);
            return req.session;
          }),
        },
        params: { internalReference: 'another-payment' },
      } as unknown as Request;

      await handler(req, { redirect: jest.fn() } as unknown as Response);

      expect(req.session.claimFeePayments).toEqual({
        '1234567890123456': [{ paymentReference: 'RC-123', internalReference: 'first' }],
      });
    });

    it.each([
      [
        'a claim fee payment, as failed so it can be paid again',
        { '1234567890123456': [{ paymentReference: 'RC-123' }] },
        '/fail',
      ],
      ['any other payment, as pending', undefined, '/pending'],
    ])('treats a status Payments does not name on %s', async (_case, claimFeePayments, expected) => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Something new' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments,
          payment: {
            paymentReference: 'RC-123',
            caseReference: '1234567890123456',
            failureRedirectUrl: '/case/1234567890123456/fail',
            pendingRedirectUrl: '/case/1234567890123456/pending',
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

      expect(req.session.claimFeePayments).toBeUndefined();
    });

    it("keeps the claim fee's reference when an application fee on the same case returns", async () => {
      const handler = mockRouterGet.mock.calls[0][2] as (req: Request, res: Response) => Promise<void>;
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Failed' });
      const req = {
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments: {
            '1234567890123456': [{ paymentReference: 'RC-CLAIM', internalReference: 'claim-fee-internal-reference' }],
          },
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

      expect(req.session.claimFeePayments).toEqual({
        '1234567890123456': [{ paymentReference: 'RC-CLAIM', internalReference: 'claim-fee-internal-reference' }],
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

  describe('GET /payment/return/claim-fee', () => {
    const CASE = '1234567890123456';
    const handler = () => mockRouterGet.mock.calls[1][2] as (req: Request, res: Response) => Promise<void>;
    const requestFor = (returnKey: string, internalReference: string, latest = 'RC-LATER') =>
      ({
        session: {
          user: { accessToken: 'token-123' },
          claimFeePayments: {
            [CASE]: [
              { paymentReference: 'RC-EARLIER', returnKey: 'key-earlier' },
              { paymentReference: 'RC-LATER', returnKey: 'key-later' },
            ],
          },
          payment: { paymentReference: latest, caseReference: CASE },
          save: jest.fn(callback => callback?.(undefined)),
        },
        params: { returnKey, internalReference },
      }) as unknown as Request;

    it('registers the claim fee return with oidc middleware', () => {
      expect(mockRouterGet).toHaveBeenCalledWith(
        '/payment/return/claim-fee/:returnKey/:internalReference/confirmation{/:confirmationToken}',
        mockOidcMiddleware,
        expect.any(Function)
      );
    });

    it.each([
      ['key-earlier', 'internal-earlier', 0],
      ['key-later', 'internal-later', 1],
    ])(
      'keeps the internal reference against the payment %s names, whichever returns first',
      async (key, internal, index) => {
        mockGetCardPaymentStatus.mockResolvedValue({ status: 'Success' });
        const req = requestFor(key, internal);
        const res = { redirect: jest.fn() } as unknown as Response;
        await handler()(req, res);
        const payments = req.session.claimFeePayments?.[CASE] ?? [];
        expect(payments[index].internalReference).toBe(internal);
        expect(payments[1 - index].internalReference).toBeUndefined();
        expect(mockGetCardPaymentStatus).toHaveBeenCalledWith('token-123', internal);
        expect(res.redirect).toHaveBeenCalledWith(303, `/case/${CASE}/claim-submitted?status=success`);
      }
    );

    it('sends a declined card to the pay page to say so, and leaves the latest payment in the session alone', async () => {
      mockGetCardPaymentStatus.mockResolvedValue({ status: 'Declined' });
      const req = requestFor('key-earlier', 'internal-earlier');
      const res = { redirect: jest.fn() } as unknown as Response;
      await handler()(req, res);
      expect(res.redirect).toHaveBeenCalledWith(303, `/case/${CASE}/pay-claim-fee?payment=declined`);
      expect(req.session.payment?.paymentReference).toBe('RC-LATER');
    });

    it('goes home for a payment this session did not start', async () => {
      const res = { redirect: jest.fn() } as unknown as Response;
      await handler()(requestFor('key-unknown', 'internal'), res);
      expect(res.redirect).toHaveBeenCalledWith(303, '/');
      expect(mockGetCardPaymentStatus).not.toHaveBeenCalled();
    });
  });
});
