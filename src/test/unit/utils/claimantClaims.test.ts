import { ccdCaseService } from '@services/ccdCaseService';
import { findClaimantCase } from '@utils/claimantClaims';

jest.mock('@services/ccdCaseService', () => ({
  ccdCaseService: { filterCasesCreatedBy: jest.fn(), getCaseById: jest.fn() },
}));

const CASE = '1234567890123456';

describe('claimantClaims', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (ccdCaseService.filterCasesCreatedBy as jest.Mock).mockImplementation(
      async (_token: string, _user: string, ids: string[]) => ids.filter(id => id === CASE)
    );
    (ccdCaseService.getCaseById as jest.Mock).mockImplementation(async (_token: string, id: string) => ({
      id,
      state: 'CASE_ISSUED',
      data: { citizenPossessionClaim: { submission: { paymentStatus: 'PAID' } } },
    }));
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

    it('is undefined for a reference that is not a case reference, without asking CCD', async () => {
      expect(await findClaimantCase('token', 'user-1', '../etc')).toBeUndefined();
      expect(ccdCaseService.filterCasesCreatedBy).not.toHaveBeenCalled();
    });
  });
});
