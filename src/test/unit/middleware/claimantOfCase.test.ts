import type { NextFunction, Request, Response } from 'express';

jest.mock('@utils/claimantClaims', () => ({ isClaimantOfCase: jest.fn() }));
jest.mock('@utils/isRespondToClaimEnabledForUser', () => ({ isRespondToClaimEnabledForRelease: jest.fn() }));
jest.mock('@utils/getLaunchDarklyFlag', () => ({ getLaunchDarklyFlag: jest.fn() }));
jest.mock('../../../main/middleware/respondToClaimFeatureMiddleware', () => ({
  respondToClaimFeatureMiddleware: jest.fn(),
}));

import { caseTaskFeatureMiddleware, claimantOfCaseMiddleware } from '../../../main/middleware/claimantOfCase';
import { respondToClaimFeatureMiddleware } from '../../../main/middleware/respondToClaimFeatureMiddleware';

import { isClaimantOfCase } from '@utils/claimantClaims';
import { getLaunchDarklyFlag } from '@utils/getLaunchDarklyFlag';
import { isRespondToClaimEnabledForRelease } from '@utils/isRespondToClaimEnabledForUser';

const CASE = '1234567890123456';

function res(locals: Record<string, unknown> = {}): Response {
  return { locals } as unknown as Response;
}

describe('claimantOfCaseMiddleware', () => {
  beforeEach(() => jest.clearAllMocks());

  it('records that the user is the claimant of the validated case', async () => {
    (isClaimantOfCase as jest.Mock).mockResolvedValue(true);
    const req = {} as Request;
    const response = res({ validatedCase: { id: CASE } });
    const next = jest.fn() as NextFunction;

    await claimantOfCaseMiddleware(req, response, next);

    expect(isClaimantOfCase).toHaveBeenCalledWith(req, CASE);
    expect(response.locals.claimantOfCase).toBe(true);
    expect(next).toHaveBeenCalledWith();
  });

  it('records that someone else, such as a defendant, is not the claimant', async () => {
    (isClaimantOfCase as jest.Mock).mockResolvedValue(false);
    const response = res({ validatedCase: { id: CASE } });

    await claimantOfCaseMiddleware({} as Request, response, jest.fn());

    expect(response.locals.claimantOfCase).toBe(false);
  });

  it('does not ask without a validated case', async () => {
    const response = res();

    await claimantOfCaseMiddleware({} as Request, response, jest.fn());

    expect(isClaimantOfCase).not.toHaveBeenCalled();
    expect(response.locals.claimantOfCase).toBe(false);
  });
});

describe('caseTaskFeatureMiddleware', () => {
  beforeEach(() => jest.clearAllMocks());

  it('gates a defendant with the respond to a claim gate, as before', async () => {
    const req = {} as Request;
    const response = res({ claimantOfCase: false });
    const next = jest.fn() as NextFunction;

    await caseTaskFeatureMiddleware(req, response, next);

    expect(respondToClaimFeatureMiddleware).toHaveBeenCalledWith(req, response, next);
    expect(next).not.toHaveBeenCalled();
  });

  it('lets the claimant through whatever the respond to a claim flag, setting the release flags the pages read', async () => {
    (isRespondToClaimEnabledForRelease as jest.Mock).mockResolvedValue(true);
    (getLaunchDarklyFlag as jest.Mock).mockResolvedValue(false);
    const response = res({ claimantOfCase: true });
    const next = jest.fn() as NextFunction;

    await caseTaskFeatureMiddleware({} as Request, response, next);

    expect(respondToClaimFeatureMiddleware).not.toHaveBeenCalled();
    expect(response.locals.release12Enabled).toBe(true);
    expect(response.locals.release14Enabled).toBe(false);
    expect(next).toHaveBeenCalledWith();
  });
});
