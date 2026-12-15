import type { Request } from 'express';

import { ccdCaseService } from '../../../../main/services/ccdCaseService';
import { MAKE_A_CLAIM_UPLOAD, claimDocumentStorage } from '../../../../main/steps/make-a-claim/claimDocuments';
import { validateFileType } from '../../../../main/utils/documentUploadValidation';
import { ALLOWED_EXTENSIONS } from '../../../../main/utils/fileExtensionValidation';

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
  claim => claim.tenancyLicenceDetails?.TenancyLicenceDocuments,
  (claim, documents) => {
    claim.tenancyLicenceDetails = { ...claim.tenancyLicenceDetails, TenancyLicenceDocuments: documents };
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
          tenancyLicenceDetails: {
            PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
            HasCopyOfTenancyLicence: 'YES',
            TenancyLicenceDocuments: [],
          },
        },
      },
    });
  });

  const savedClaim = () =>
    service.updateDraft.mock.lastCall?.[3].citizenPossessionClaim as { confirmedSections?: string[] } | undefined;

  it('saves the whole claim with the documents, so no other answer is wiped', async () => {
    await storage.save(request, [{ id: 'doc-1', value: { document: DOCUMENT } }]);
    expect(savedClaim()).toMatchObject({
      tenancyLicenceDetails: {
        PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
        HasCopyOfTenancyLicence: 'YES',
        TenancyLicenceDocuments: [{ id: 'doc-1', value: DOCUMENT }],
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

describe('MAKE_A_CLAIM_UPLOAD', () => {
  it('takes the document store extensions except the macro-capable binary Office formats and .xlsb, up to 20MB', () => {
    const refused = new Set(['.doc', '.dot', '.xls', '.xlt', '.xla', '.xlsb', '.ppt', '.pot', '.pps', '.ppa']);
    expect(MAKE_A_CLAIM_UPLOAD.types.map(type => type.extension)).toEqual(
      [...ALLOWED_EXTENSIONS].filter(extension => !refused.has(extension))
    );
    expect(MAKE_A_CLAIM_UPLOAD.maxBytes).toBe(20 * 1024 * 1024);
  });

  it.each([
    ['a.csv', 'text/csv'],
    ['a.csv', 'application/vnd.ms-excel'],
    ['a.rtf', 'application/rtf'],
    ['a.rtf', 'text/rtf'],
    ['a.jpg', 'image/jpeg'],
    ['a.jpeg', 'image/jpeg'],
    ['a.tif', 'image/tiff'],
    ['a.tiff', 'image/x-tiff'],
    ['a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['a.pdf', ''],
  ])('accepts %s sent as "%s"', (name, mime) => {
    expect(validateFileType(mime, name, MAKE_A_CLAIM_UPLOAD)).toBe('ok');
  });

  it.each([
    ['a.pdf', 'image/png'],
    ['a.png', 'application/pdf'],
    ['a.docm', 'application/vnd.ms-word.document.macroEnabled.12'],
    ['a.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12'],
    ['a.xlsb', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12'],
    ['a.doc', 'application/msword'],
    ['a.xls', 'application/vnd.ms-excel'],
    ['a.xla', 'application/vnd.ms-excel'],
    ['a.ppt', 'application/vnd.ms-powerpoint'],
    ['a.ppa', 'application/vnd.ms-powerpoint'],
  ])('refuses %s sent as "%s"', (name, mime) => {
    expect(validateFileType(mime, name, MAKE_A_CLAIM_UPLOAD)).toBe('invalid_type');
  });
});
