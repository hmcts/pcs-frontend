jest.mock('../../../../../main/modules/steps', () => ({
  createFormStep: jest.fn(config => config),
}));

jest.mock('@modules/logger', () => ({
  Logger: { getLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }) },
}));

jest.mock('@modules/steps/flow', () => ({
  getStepUrl: jest.fn(
    (stepName: string, _flowConfig: unknown, caseReference: string) =>
      `/case/${caseReference}/make-an-application/${stepName}`
  ),
}));

jest.mock('config', () => ({
  get: jest.fn(() => 'https://pcs.example/payment/return'),
}));

const mockCreateCardPaymentRequest = jest.fn();
jest.mock('@services/pcsApi/paymentService', () => ({
  paymentService: { createCardPaymentRequest: mockCreateCardPaymentRequest },
  mapRequestLanguageToPaymentLanguage: jest.fn(() => 'en'),
}));

import type { NextFunction, Request, Response } from 'express';

import { step } from '../../../../../main/steps/make-an-application/pay-for-your-application';

type StepHooks = {
  extendGetContent: (req: Request) => Promise<Record<string, unknown>>;
  beforeRedirect: (req: Request) => Promise<void>;
};
const { extendGetContent, beforeRedirect } = step as unknown as StepHooks;
const getMiddleware = (step.middleware ?? []).slice(-1)[0] as (req: Request, res: Response, next: NextFunction) => void;

const CASE_REFERENCE = '1234567890123456';

const buildReq = (
  payment: Record<string, unknown> | null = {
    caseReference: CASE_REFERENCE,
    serviceRequestReference: 'SR-1',
    feeAmount: 123,
  }
) => {
  const redirect = jest.fn();
  const save = jest.fn((cb: (err?: unknown) => void) => cb());
  const req = {
    language: 'en',
    session: { user: { accessToken: 'token' }, payment: payment ?? undefined, save },
    res: { locals: { validatedCase: { id: CASE_REFERENCE } }, redirect },
  } as unknown as Request;
  return { req, redirect };
};

describe('pay-for-your-application', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateCardPaymentRequest.mockResolvedValue({
      paymentReference: 'RC-1',
      nextUrl: 'https://pay.example/card-details/abc',
    });
  });

  it('shows the fee without creating a card payment', async () => {
    const { req } = buildReq();

    await expect(extendGetContent(req)).resolves.toEqual({ feeAmount: 123 });
    expect(mockCreateCardPaymentRequest).not.toHaveBeenCalled();
  });

  it('refuses to show the page without a payment session', async () => {
    const { req } = buildReq(null);

    await expect(extendGetContent(req)).rejects.toThrow('No payment session set up');
  });

  it("refuses to show or charge another case's application fee", async () => {
    const { req, redirect } = buildReq({
      caseReference: '6543210987654321',
      serviceRequestReference: 'SR-2',
      feeAmount: 303,
    });

    await expect(extendGetContent(req)).rejects.toThrow('Payment error');
    await expect(beforeRedirect(req)).rejects.toThrow('Payment error');
    expect(mockCreateCardPaymentRequest).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('refuses a payment session that does not say which case it is for', async () => {
    const { req } = buildReq({ serviceRequestReference: 'SR-1', feeAmount: 123 });

    await expect(beforeRedirect(req)).rejects.toThrow('Payment error');
    expect(mockCreateCardPaymentRequest).not.toHaveBeenCalled();
  });

  it('creates the card payment on Continue to payment and redirects to the payment page', async () => {
    const { req, redirect } = buildReq();

    await beforeRedirect(req);

    expect(mockCreateCardPaymentRequest).toHaveBeenCalledWith('token', 'SR-1', {
      amount: 123,
      language: 'en',
      returnUrl: 'https://pcs.example/payment/return',
    });
    expect(redirect).toHaveBeenCalledWith(303, 'https://pay.example/card-details/abc');
  });

  it('records where the payment returns to before leaving the service', async () => {
    const { req } = buildReq();

    await beforeRedirect(req);

    const base = '/case/1234567890123456/make-an-application';
    expect(req.session.payment).toEqual({
      caseReference: CASE_REFERENCE,
      serviceRequestReference: 'SR-1',
      feeAmount: 123,
      paymentReference: 'RC-1',
      successRedirectUrl: `${base}/application-submitted?status=success`,
      pendingRedirectUrl: `${base}/application-submitted?status=pending`,
      failureRedirectUrl: `${base}/payment-unsuccessful`,
    });
    expect(req.session.save).toHaveBeenCalled();
    expect(req.session.applicationFeePayments).toEqual({ [CASE_REFERENCE]: 'RC-1' });
  });

  describe('after the fee has been paid', () => {
    // What the payment return leaves once the payment comes back paid or pending.
    const paidReq = () => {
      const built = buildReq({ paymentReference: 'RC-1' });
      built.req.session.applicationFeePayments = { [CASE_REFERENCE]: 'RC-1' };
      return built;
    };
    const submitted = '/case/1234567890123456/make-an-application/application-submitted';

    it('sends Continue to payment to "Application submitted" without starting another payment', async () => {
      const { req, redirect } = paidReq();

      // The form's POST handler reads the page content before beforeRedirect, so neither may refuse.
      await expect(extendGetContent(req)).resolves.toEqual({});
      await beforeRedirect(req);

      expect(mockCreateCardPaymentRequest).not.toHaveBeenCalled();
      expect(redirect).toHaveBeenCalledWith(303, submitted);
    });

    it('sends the page to "Application submitted" when the user comes Back to it', () => {
      const { req } = paidReq();
      const res = { locals: { validatedCase: { id: CASE_REFERENCE } }, redirect: jest.fn() } as unknown as Response;
      const next = jest.fn();

      getMiddleware(req, res, next);

      expect(res.redirect).toHaveBeenCalledWith(303, submitted);
      expect(next).not.toHaveBeenCalled();
    });

    it("still shows the page for a payment that isn't this case's application fee", () => {
      const { req } = paidReq();
      req.session.applicationFeePayments = { [CASE_REFERENCE]: 'RC-OLDER' };
      const res = { locals: { validatedCase: { id: CASE_REFERENCE } }, redirect: jest.fn() } as unknown as Response;
      const next = jest.fn();

      getMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('shows the page again after a failed payment, so the user can try again', () => {
      // A failed payment drops only its payment reference, keeping the fee.
      const { req } = buildReq();
      req.session.applicationFeePayments = { [CASE_REFERENCE]: 'RC-1' };
      const res = { locals: { validatedCase: { id: CASE_REFERENCE } }, redirect: jest.fn() } as unknown as Response;
      const next = jest.fn();

      getMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });

  it('does not redirect when the user is not signed in', async () => {
    const { req, redirect } = buildReq();
    delete (req.session as { user?: unknown }).user;

    await expect(beforeRedirect(req)).rejects.toThrow('Authentication required');
    expect(mockCreateCardPaymentRequest).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
