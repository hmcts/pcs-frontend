import type { Request } from 'express';

import { ccdCaseService } from '@services/ccdCaseService';
import { findClaimantClaim, isClaimantOfCase } from '@utils/claimantClaims';
import { isMakeAClaimEnabled } from '@utils/makeAClaimFlags';

jest.mock('@services/ccdCaseService', () => ({
  ccdCaseService: { filterCasesCreatedBy: jest.fn(), getCaseById: jest.fn() },
}));
jest.mock('@utils/makeAClaimFlags', () => ({ isMakeAClaimEnabled: jest.fn() }));
jest.mock('@modules/logger', () => ({
  Logger: { getLogger: jest.fn(() => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() })) },
}));

const CASE = '1234567890123456';

function reqWithRoles(roles: string[], accessToken: string | null = 'token'): Request {
  return { session: { user: { accessToken, uid: 'user-1', roles } } } as unknown as Request;
}

describe('claimantClaims', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isMakeAClaimEnabled as jest.Mock).mockResolvedValue(true);
    (ccdCaseService.filterCasesCreatedBy as jest.Mock).mockImplementation(
      async (_token: string, _user: string, ids: string[]) => ids.filter(id => id === CASE)
    );
    (ccdCaseService.getCaseById as jest.Mock).mockImplementation(async (_token: string, id: string) => ({
      id,
      state: 'CASE_ISSUED',
      data: {
        citizenPossessionClaim: {
          submission: { paymentStatus: 'PAID' },
          propertyAddress: { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' },
        },
      },
    }));
  });

  describe('findClaimantClaim', () => {
    it('finds the claim by asking for the citizen’s role on that case alone', async () => {
      expect(await findClaimantClaim('token', 'user-1', CASE)).toEqual(
        expect.objectContaining({ caseReference: CASE, state: 'CASE_ISSUED' })
      );
      expect(ccdCaseService.filterCasesCreatedBy).toHaveBeenCalledWith('token', 'user-1', [CASE]);
    });

    it('is undefined for a case the citizen did not create, and does not read it', async () => {
      expect(await findClaimantClaim('token', 'user-1', '9999999999999999')).toBeUndefined();
      expect(ccdCaseService.getCaseById).not.toHaveBeenCalled();
    });

    it('is undefined for a reference that is not a case reference, without asking CCD', async () => {
      expect(await findClaimantClaim('token', 'user-1', '../etc')).toBeUndefined();
      expect(ccdCaseService.filterCasesCreatedBy).not.toHaveBeenCalled();
    });
  });

  describe('isClaimantOfCase', () => {
    it('is true for a citizen who created the case', async () => {
      expect(await isClaimantOfCase(reqWithRoles(['citizen']), CASE)).toBe(true);
    });

    it('is false for a case they did not create', async () => {
      expect(await isClaimantOfCase(reqWithRoles(['citizen']), '9999999999999999')).toBe(false);
    });

    it('is false while the journey is switched off', async () => {
      (isMakeAClaimEnabled as jest.Mock).mockResolvedValue(false);
      expect(await isClaimantOfCase(reqWithRoles(['citizen']), CASE)).toBe(false);
    });

    it.each([['caseworker-pcs-solicitor'], ['caseworker']])(
      'is false for the %s role, without asking CCD',
      async role => {
        expect(await isClaimantOfCase(reqWithRoles([role]), CASE)).toBe(false);
        expect(ccdCaseService.filterCasesCreatedBy).not.toHaveBeenCalled();
      }
    );

    it('is false when CCD fails', async () => {
      (ccdCaseService.filterCasesCreatedBy as jest.Mock).mockRejectedValue(new Error('down'));
      expect(await isClaimantOfCase(reqWithRoles(['citizen']), CASE)).toBe(false);
    });

    it('is false without a user id in the session', async () => {
      const req = { session: { user: { accessToken: 'token', roles: ['citizen'] } } } as unknown as Request;
      expect(await isClaimantOfCase(req, CASE)).toBe(false);
    });

    it('is false when signed out', async () => {
      expect(await isClaimantOfCase(reqWithRoles(['citizen'], null), CASE)).toBe(false);
    });
  });
});
