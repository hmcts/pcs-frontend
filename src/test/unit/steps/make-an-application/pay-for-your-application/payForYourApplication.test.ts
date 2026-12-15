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

import type { Request } from 'express';

import { step } from '../../../../../main/steps/make-an-application/pay-for-your-application';

type StepHooks = {
  extendGetContent: (req: Request) => Promise<Record<string, unknown>>;
  beforeRedirect: (req: Request) => Promise<void>;
};
const { extendGetContent, beforeRedirect } = step as unknown as StepHooks;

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
  });

  it('does not redirect when the user is not signed in', async () => {
    const { req, redirect } = buildReq();
    delete (req.session as { user?: unknown }).user;

    await expect(beforeRedirect(req)).rejects.toThrow('Authentication required');
    expect(mockCreateCardPaymentRequest).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
