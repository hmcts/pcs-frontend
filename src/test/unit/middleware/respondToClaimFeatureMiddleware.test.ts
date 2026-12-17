import type { NextFunction, Request, Response } from 'express';

jest.mock('@utils/isRespondToClaimEnabledForUser', () => ({
  isRespondToClaimEnabledForUser: jest.fn(),
}));

jest.mock('../../../main/middleware/handleRespondToClaimDisabled', () => ({
  handleRespondToClaimDisabled: jest.fn(),
}));

import { handleRespondToClaimDisabled, respondToClaimFeatureMiddleware } from '../../../main/middleware';

import { isRespondToClaimEnabledForUser } from '@utils/isRespondToClaimEnabledForUser';

const mockIsRespondToClaimEnabledForUser = isRespondToClaimEnabledForUser as jest.MockedFunction<
  typeof isRespondToClaimEnabledForUser
>;

const mockHandleRespondToClaimDisabled = handleRespondToClaimDisabled as jest.MockedFunction<
  typeof handleRespondToClaimDisabled
>;

const makeReq = (): Request =>
  ({
    params: { caseReference: '1234567890123456' },
    res: { locals: {} },
  }) as unknown as Request;

describe('respondToClaimFeatureMiddleware', () => {
  let res: Partial<Response>;
  let next: NextFunction;

  const invokeMiddleware = async (req: Request): Promise<void> => {
    req.res = res as Response;
    await respondToClaimFeatureMiddleware(req, res as Response, next);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    next = jest.fn();
    res = {
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
      locals: {},
    };
  });

  it('calls next when respond-to-claim is enabled for the user', async () => {
    mockIsRespondToClaimEnabledForUser.mockResolvedValue(true);

    await invokeMiddleware(makeReq());

    expect(next).toHaveBeenCalledTimes(1);
    expect(mockHandleRespondToClaimDisabled).not.toHaveBeenCalled();
  });

  it('redirects when respond-to-claim is disabled for the user', async () => {
    mockIsRespondToClaimEnabledForUser.mockResolvedValue(false);

    await invokeMiddleware(makeReq());

    expect(next).not.toHaveBeenCalled();
    expect(mockHandleRespondToClaimDisabled).toHaveBeenCalled();
  });
});
