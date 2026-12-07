import type { NextFunction, Request, Response } from 'express';

import { xuiUserHeaderMiddleware } from '../../../main/middleware';

const mockIsLegalRepresentativeUser = jest.fn();
const mockIsStaffUser = jest.fn();

jest.mock('../../../main/steps/utils', () => ({
  isLegalRepresentativeUser: (...args: unknown[]) => mockIsLegalRepresentativeUser(...args),
  isStaffUser: (...args: unknown[]) => mockIsStaffUser(...args),
}));

const mockBuildHeaderModel = jest.fn();
const mockBuildFooterModel = jest.fn();

jest.mock('@hmcts-cft/cft-ui-component-lib', () => ({
  buildHeaderModel: (...args: unknown[]) => mockBuildHeaderModel(...args),
  buildFooterModel: () => mockBuildFooterModel(),
}));

describe('xuiUserHeaderMiddleware', () => {
  let res: Partial<Response>;
  let next: NextFunction;
  const invokeMiddleware = (req: Request): void => {
    (xuiUserHeaderMiddleware as unknown as (request: Request, response: Response, nextFn: NextFunction) => void)(
      req,
      res as Response,
      next
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    res = {
      locals: {},
    };
    next = jest.fn();
  });

  it('sets citizen header mode for non-xui users', () => {
    mockIsLegalRepresentativeUser.mockReturnValue(false);
    mockIsStaffUser.mockReturnValue(false);
    const req = {} as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
    expect(res.locals?.isLegalRepresentative).toBe(false);
    expect(res.locals?.isStaff).toBe(false);
    expect(res.locals?.headerModel).toBeUndefined();
    expect(res.locals?.footerModel).toBeUndefined();
  });

  it.each([
    { isLegalRep: true, isStaff: false },
    { isLegalRep: false, isStaff: true },
  ])('sets xui header mode and transforms sign-out action into /logout link for xui users: %s', params => {
    const headerModel = {
      name: 'header',
      assetsPath: '',
      accountNav: {
        items: [
          { id: 'sign-out', text: 'Sign out', action: 'sign-out' },
          { id: 'other-item', text: 'Other', href: '/other' },
        ],
      },
    };
    const footerModel = { name: 'footer' };
    mockIsLegalRepresentativeUser.mockReturnValue(params.isLegalRep);
    mockIsStaffUser.mockReturnValue(params.isStaff);
    mockBuildHeaderModel.mockReturnValue(headerModel);
    mockBuildFooterModel.mockReturnValue(footerModel);
    const req = {} as unknown as Request;

    invokeMiddleware(req);

    expect(next).toHaveBeenCalled();
    expect(res.locals?.isLegalRepresentative).toBe(params.isLegalRep);
    expect(res.locals?.isStaff).toBe(params.isStaff);
    expect(res.locals?.headerModel).toEqual({
      name: 'header',
      assetsPath: '/assets/ui-component-lib',
      accountNav: {
        items: [
          { id: 'sign-out', text: 'Sign out', href: '/logout' },
          { id: 'other-item', text: 'Other', href: '/other' },
        ],
      },
    });
    expect(res.locals?.footerModel).toEqual(footerModel);
  });
});
