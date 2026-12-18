import type { NextFunction, Request, Response } from 'express';

const mockIsStaffUser = jest.fn();
const mockClearFormData = jest.fn();
const mockGetStaffRedirectUrl = jest.fn();

jest.mock('@modules/steps', () => ({
  clearFormData: (...args: unknown[]) => mockClearFormData(...args),
}));

jest.mock('../../../main/middleware/staffXuiRedirect', () => ({
  getStaffRedirectUrl: (...args: unknown[]) => mockGetStaffRedirectUrl(...args),
}));

jest.mock('../../../main/steps/utils', () => ({
  isStaffUser: (...args: unknown[]) => mockIsStaffUser(...args),
}));

import { xuiEventCancelMiddleware } from '../../../main/middleware';

describe('xuiEventCancelMiddleware', () => {
  let res: Partial<Response>;
  let next: NextFunction;

  const invokeMiddleware = async (path: string, cancel: boolean | undefined): Promise<void> => {
    const req = {
      path,
      query: {
        cancel: cancel ? cancel.toString() : undefined,
      },
    } as unknown as Request;
    await xuiEventCancelMiddleware(req, res as Response, next);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    res = { redirect: jest.fn() };
    next = jest.fn();
  });

  it('passes through requests which are not for staff user', async () => {
    mockIsStaffUser.mockReturnValue(false);

    await invokeMiddleware('/case/1234567890123456/some-event/some-step', true);

    expect(next).toHaveBeenCalled();
    expect(mockClearFormData).not.toHaveBeenCalled();
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it('passes through requests which are not case event URLs', async () => {
    mockIsStaffUser.mockReturnValue(true);

    await invokeMiddleware('/something-else/some-path', true);

    expect(next).toHaveBeenCalled();
    expect(mockClearFormData).not.toHaveBeenCalled();
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it.each([false, undefined])(
    'passes through case event requests which do not have the cancel query set to true',
    async cancelQueryParam => {
      mockIsStaffUser.mockReturnValue(true);

      await invokeMiddleware('/case/1234567890123456/some-event/some-step', cancelQueryParam);

      expect(next).toHaveBeenCalled();
      expect(mockClearFormData).not.toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled();
    }
  );

  it('clears form data and redirects when cancel query param is true', async () => {
    mockIsStaffUser.mockReturnValue(true);

    const requestUrl = '/case/1234567890123456/some-event/some-step';
    const expectedXuiUrl = 'some XUI URL';
    mockGetStaffRedirectUrl.mockReturnValue(expectedXuiUrl);

    await invokeMiddleware(requestUrl, true);

    expect(next).not.toHaveBeenCalled();
    expect(mockClearFormData).toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(303, expectedXuiUrl);
    expect(mockGetStaffRedirectUrl).toHaveBeenCalledWith(requestUrl);
  });
});
