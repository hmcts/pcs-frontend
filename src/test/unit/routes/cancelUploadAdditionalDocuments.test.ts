import type { Request, Response } from 'express';

import { cancelUploadJourney } from '../../../main/routes/cancelUploadAdditionalDocuments';

jest.mock('../../../main/routes/dashboard', () => ({
  getDashboardUrl: (ref?: string | number) => (ref ? `/dashboard/${ref}` : null),
}));

const mockIsClaimantOfCase = jest.fn();
jest.mock('../../../main/utils/claimantClaims', () => ({
  isClaimantOfCase: (...args: unknown[]) => mockIsClaimantOfCase(...args),
}));

function buildReq(overrides: Partial<Request> = {}): Request {
  return {
    params: { caseReference: '1234567890123456' },
    session: {},
    ...overrides,
  } as unknown as Request;
}

function buildRes(): { res: Response; redirect: jest.Mock } {
  const redirect = jest.fn();
  const res = { redirect } as unknown as Response;
  return { res, redirect };
}

describe('cancelUploadJourney', () => {
  beforeEach(() => {
    mockIsClaimantOfCase.mockReset().mockResolvedValue(false);
  });

  it('clears session uploaded docs for the case and redirects to the dashboard', async () => {
    const req = buildReq({
      session: {
        uploadedDocs: {
          '1234567890123456': [{ id: 'doc-1', value: { foo: 'bar' } }],
          '9999999999999999': [{ id: 'other', value: {} }],
        },
      } as unknown as Request['session'],
    });
    const { res, redirect } = buildRes();

    await cancelUploadJourney(req, res);

    expect(req.session.uploadedDocs?.['1234567890123456']).toBeUndefined();
    expect(req.session.uploadedDocs?.['9999999999999999']).toBeDefined();
    expect(redirect).toHaveBeenCalledWith(302, '/dashboard/1234567890123456');
  });

  it('clears the upload-additional-documents form data for the case only', async () => {
    const req = buildReq({
      session: {
        formData: {
          uploadAdditionalDocuments: {
            '1234567890123456': {
              'confirm-if-these-documents-relate-to-an-application': { relatedApplicationId: 'abc' },
              'upload-your-documents': { documents: ['a.pdf'] },
              'check-your-answers': { something: true },
            },
            '9999999999999999': { 'check-your-answers': { keepMe: true } },
          },
          otherJourney: { '1234567890123456': { 'check-your-answers': { keepMe: true } } },
        },
      } as unknown as Request['session'],
    });
    const { res, redirect } = buildRes();

    await cancelUploadJourney(req, res);

    expect(req.session.formData?.uploadAdditionalDocuments?.['1234567890123456']).toBeUndefined();
    expect(req.session.formData?.uploadAdditionalDocuments?.['9999999999999999']).toEqual({
      'check-your-answers': { keepMe: true },
    });
    expect(req.session.formData?.otherJourney?.['1234567890123456']).toEqual({
      'check-your-answers': { keepMe: true },
    });
    expect(redirect).toHaveBeenCalledWith(302, '/dashboard/1234567890123456');
  });

  it('falls back to /dashboard when caseReference is missing', async () => {
    const req = buildReq({ params: {} as Request['params'], session: {} as Request['session'] });
    const { res, redirect } = buildRes();

    await cancelUploadJourney(req, res);

    expect(redirect).toHaveBeenCalledWith(302, '/dashboard');
  });

  it('redirects the claimant of the case to the claimant dashboard', async () => {
    mockIsClaimantOfCase.mockResolvedValue(true);
    const req = buildReq();
    const { res, redirect } = buildRes();

    await cancelUploadJourney(req, res);

    expect(mockIsClaimantOfCase).toHaveBeenCalledWith(req, '1234567890123456');
    expect(redirect).toHaveBeenCalledWith(302, '/case/1234567890123456/claimant-dashboard');
  });
});
