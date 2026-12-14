import type { Request } from 'express';

import { ccdCaseService } from '../../../../main/services/ccdCaseService';
import { claimDocumentStorage } from '../../../../main/steps/make-a-claim/claimDocuments';

jest.mock('../../../../main/services/ccdCaseService', () => ({
  ccdCaseService: { updateDraft: jest.fn(), getCaseByIdForEvent: jest.fn() },
}));
jest.mock('../../../../main/steps/utils/userRole', () => ({ getUserToken: () => 'token' }));

const service = ccdCaseService as jest.Mocked<typeof ccdCaseService>;
const CASE = '1777027600017761';
const DOCUMENT = {
  document_url: 'http://dm/1',
  document_filename: 'tenancy.pdf',
  document_binary_url: 'http://dm/1/b',
};

const storage = claimDocumentStorage(
  'upload-tenancy-agreement',
  claim => claim.tenancy?.tenancyAgreementDocuments,
  (claim, documents) => {
    claim.tenancy = { ...claim.tenancy, tenancyAgreementDocuments: documents };
  }
);

const request = { params: { caseReference: CASE } } as unknown as Request;

describe('claimDocumentStorage', () => {
  beforeEach(() => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: {
        citizenPossessionClaim: {
          confirmedSections: ['claimant-cya', 'tenancy-cya'],
          tenancy: { tenancyType: 'ASSURED', tenancyAgreementAvailable: 'YES', tenancyAgreementDocuments: [] },
        },
      },
    });
  });

  const savedClaim = () =>
    service.updateDraft.mock.lastCall?.[3].citizenPossessionClaim as { confirmedSections?: string[] } | undefined;

  it('saves the whole claim with the documents, so no other answer is wiped', async () => {
    await storage.save(request, [{ id: 'doc-1', value: { document: DOCUMENT } }]);
    expect(savedClaim()).toMatchObject({
      tenancy: {
        tenancyType: 'ASSURED',
        tenancyAgreementAvailable: 'YES',
        tenancyAgreementDocuments: [{ id: 'doc-1', value: DOCUMENT }],
      },
    });
  });

  it('withdraws the confirmation of the summary showing the documents when they change', async () => {
    await storage.save(request, [{ id: 'doc-1', value: { document: DOCUMENT } }]);
    expect(savedClaim()?.confirmedSections).toEqual(['claimant-cya']);
  });

  it('keeps the confirmations when the documents are unchanged', async () => {
    await storage.save(request, []);
    expect(savedClaim()?.confirmedSections).toEqual(['claimant-cya', 'tenancy-cya']);
  });
});
