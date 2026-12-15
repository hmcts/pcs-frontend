import type { Request } from 'express';

import { ccdCaseService } from '@services/ccdCaseService';
import {
  findClaimantCase,
  findClaimantClaim,
  formatClaimantPropertyAddress,
  getClaimantClaims,
  isClaimantOfCase,
  isDraftClaim,
} from '@utils/claimantClaims';
import { isMakeAClaimEnabled } from '@utils/makeAClaimFlags';

jest.mock('@services/ccdCaseService', () => ({
  ccdCaseService: { searchOwnCases: jest.fn(), filterCasesCreatedBy: jest.fn(), getCaseById: jest.fn() },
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
    (ccdCaseService.searchOwnCases as jest.Mock).mockResolvedValue([CASE]);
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

  describe('isDraftClaim', () => {
    it('is true only while the case awaits submission', () => {
      expect(isDraftClaim({ state: 'AWAITING_SUBMISSION_TO_HMCTS' })).toBe(true);
      expect(isDraftClaim({ state: 'PENDING_CASE_ISSUED' })).toBe(false);
    });
  });

  describe('formatClaimantPropertyAddress', () => {
    it('joins the address lines that are present', () => {
      expect(
        formatClaimantPropertyAddress({ addressLine1: '15 Garden Drive', postTown: 'Luton', postcode: 'LU1 1AB' })
      ).toBe('15 Garden Drive, Luton, LU1 1AB');
    });

    it('is undefined without an address', () => {
      expect(formatClaimantPropertyAddress(undefined)).toBeUndefined();
    });
  });

  describe('getClaimantClaims', () => {
    const OTHER = '6543210987654321';

    it('reads the state, payment status and address of each case the citizen created, in search order', async () => {
      (ccdCaseService.searchOwnCases as jest.Mock).mockResolvedValue([OTHER, CASE]);
      (ccdCaseService.filterCasesCreatedBy as jest.Mock).mockResolvedValue([OTHER, CASE]);

      expect(await getClaimantClaims('token', 'user-1')).toEqual([
        expect.objectContaining({ caseReference: OTHER }),
        {
          caseReference: CASE,
          state: 'CASE_ISSUED',
          paymentStatus: 'PAID',
          helpWithFeesReference: null,
          propertyAddress: expect.objectContaining({
            addressLine1: '15 Garden Drive',
            postTown: 'Luton',
            postcode: 'LU1 1AB',
          }),
        },
      ]);
      expect(ccdCaseService.filterCasesCreatedBy).toHaveBeenCalledWith('token', 'user-1', [OTHER, CASE]);
    });

    it('reads the Help with Fees reference that covers the claim fee', async () => {
      (ccdCaseService.getCaseById as jest.Mock).mockResolvedValue({
        id: CASE,
        state: 'CASE_ISSUED',
        data: { citizenPossessionClaim: { submission: { helpWithFeesReference: 'HWF-A1B-23C' } } },
      });

      expect(await getClaimantClaims('token', 'user-1')).toEqual([
        expect.objectContaining({ paymentStatus: null, helpWithFeesReference: 'HWF-A1B-23C' }),
      ]);
    });

    it('drops cases the citizen holds only as a defendant, without reading them', async () => {
      (ccdCaseService.searchOwnCases as jest.Mock).mockResolvedValue([OTHER, CASE]);

      const claims = await getClaimantClaims('token', 'user-1');

      expect(claims.map(claim => claim.caseReference)).toEqual([CASE]);
      expect(ccdCaseService.getCaseById).toHaveBeenCalledTimes(1);
      expect(ccdCaseService.getCaseById).not.toHaveBeenCalledWith('token', OTHER);
    });

    it("lists the cases it can read when one of the citizen's cases cannot be read", async () => {
      const THIRD = '1111222233334444';
      (ccdCaseService.searchOwnCases as jest.Mock).mockResolvedValue([OTHER, CASE, THIRD]);
      (ccdCaseService.filterCasesCreatedBy as jest.Mock).mockResolvedValue([OTHER, CASE, THIRD]);
      (ccdCaseService.getCaseById as jest.Mock).mockImplementation(async (_token: string, id: string) => {
        if (id === CASE) {
          throw new Error('Case read failed');
        }
        return { id, state: 'CASE_ISSUED', data: { citizenPossessionClaim: {} } };
      });

      const claims = await getClaimantClaims('token', 'user-1');

      expect(claims.map(claim => claim.caseReference)).toEqual([OTHER, THIRD]);
    });

    it('has a null payment status and no address for a draft with neither', async () => {
      (ccdCaseService.getCaseById as jest.Mock).mockResolvedValue({
        id: CASE,
        state: 'AWAITING_SUBMISSION_TO_HMCTS',
        data: { citizenPossessionClaim: {} },
      });

      expect(await getClaimantClaims('token', 'user-1')).toEqual([
        {
          caseReference: CASE,
          state: 'AWAITING_SUBMISSION_TO_HMCTS',
          paymentStatus: null,
          helpWithFeesReference: null,
          propertyAddress: undefined,
        },
      ]);
    });

    it('reads the address from the case details tab, as a case read gives it, when the claim has none', async () => {
      (ccdCaseService.getCaseById as jest.Mock).mockResolvedValue({
        id: CASE,
        state: 'AWAITING_SUBMISSION_TO_HMCTS',
        data: {
          detailsTab_PropertyAddress: { AddressLine1: '1 Second Avenue', PostTown: 'London', PostCode: 'W3 7RX' },
          postCode: 'W3 7RX',
        },
      });

      const [claim] = await getClaimantClaims('token', 'user-1');

      expect(claim.propertyAddress).toEqual(
        expect.objectContaining({ addressLine1: '1 Second Avenue', postTown: 'London', postcode: 'W3 7RX' })
      );
    });

    it('falls back to the case list postcode when there is no address', async () => {
      (ccdCaseService.getCaseById as jest.Mock).mockResolvedValue({
        id: CASE,
        state: 'AWAITING_SUBMISSION_TO_HMCTS',
        data: { postCode: 'W3 7RX' },
      });

      const [claim] = await getClaimantClaims('token', 'user-1');

      expect(claim.propertyAddress?.postcode).toBe('W3 7RX');
    });

    it('fails when the search fails', async () => {
      (ccdCaseService.searchOwnCases as jest.Mock).mockRejectedValue(new Error('search down'));
      await expect(getClaimantClaims('token', 'user-1')).rejects.toThrow('search down');
    });

    it('fails when no created case can be read, rather than saying there are no claims', async () => {
      (ccdCaseService.getCaseById as jest.Mock).mockRejectedValue(new Error('read down'));
      await expect(getClaimantClaims('token', 'user-1')).rejects.toThrow('read down');
    });
  });

  describe('findClaimantCase', () => {
    it('reads the case after asking for the citizen’s role on that case alone', async () => {
      expect(await findClaimantCase('token', 'user-1', CASE)).toEqual(
        expect.objectContaining({ id: CASE, state: 'CASE_ISSUED' })
      );
      expect(ccdCaseService.filterCasesCreatedBy).toHaveBeenCalledWith('token', 'user-1', [CASE]);
    });

    it('is undefined for a case the citizen did not create, and does not read it', async () => {
      expect(await findClaimantCase('token', 'user-1', '9999999999999999')).toBeUndefined();
      expect(ccdCaseService.getCaseById).not.toHaveBeenCalled();
    });
  });

  describe('findClaimantClaim', () => {
    it('finds the claim by asking for the citizen’s role on that case alone', async () => {
      expect(await findClaimantClaim('token', 'user-1', CASE)).toEqual(
        expect.objectContaining({ caseReference: CASE, state: 'CASE_ISSUED' })
      );
      expect(ccdCaseService.filterCasesCreatedBy).toHaveBeenCalledWith('token', 'user-1', [CASE]);
      expect(ccdCaseService.searchOwnCases).not.toHaveBeenCalled();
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
