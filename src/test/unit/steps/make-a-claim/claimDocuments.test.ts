import type { Request } from 'express';

import { HTTPError, UploadNotAskedError } from '../../../../main/HttpError';
import { ccdCaseService } from '../../../../main/services/ccdCaseService';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import {
  MAKE_A_CLAIM_UPLOAD,
  claimDocumentStorage,
  uploadPageApplies,
} from '../../../../main/steps/make-a-claim/claimDocuments';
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
  claim => claim.tenancy_TenancyLicenceDocuments,
  (claim, documents) => {
    claim.tenancy_TenancyLicenceDocuments = documents;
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
          tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
          tenancy_HasCopyOfTenancyLicence: 'YES',
          tenancy_TenancyLicenceDocuments: [],
        },
      },
    });
  });

  const savedClaim = () =>
    service.updateDraft.mock.lastCall?.[3].citizenPossessionClaim as { confirmedSections?: string[] } | undefined;

  it('saves the whole claim with the documents, so no other answer is wiped', async () => {
    await storage.save(request, [{ id: 'doc-1', value: { document: DOCUMENT } }]);
    expect(savedClaim()).toMatchObject({
      tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
      tenancy_HasCopyOfTenancyLicence: 'YES',
      tenancy_TenancyLicenceDocuments: [{ id: 'doc-1', value: DOCUMENT }],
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

describe('an upload page that no longer applies (HDPI-10495)', () => {
  const get = (claim: CitizenPossessionClaim) => claim.notice_Documents;
  const set = (claim: CitizenPossessionClaim, documents: CitizenPossessionClaim['notice_Documents']) => {
    claim.notice_Documents = documents;
  };
  const noticeStorage = claimDocumentStorage('upload-notice', get, set);

  beforeEach(() => jest.clearAllMocks());
  const claimSaying = (able: 'YES' | 'NO'): CitizenPossessionClaim => ({
    noticeServed: 'Yes',
    notice_PrivateLandlordAbleToUploadDocument: able,
    ...(able === 'NO' ? { notice_UnableToUploadReason: 'Lost it' } : {}),
  });

  it('applies while the claim says a copy can be uploaded', () => {
    expect(uploadPageApplies(claimSaying('YES'), get, set)).toBe(true);
  });

  it('no longer applies once the claim says no copy can be uploaded', () => {
    expect(uploadPageApplies(claimSaying('NO'), get, set)).toBe(false);
  });

  it('refuses an upload and saves nothing, rather than confirming a file the claim would drop', async () => {
    service.getCaseByIdForEvent.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: claimSaying('NO') } });

    const saving = noticeStorage.save(request, [{ id: 'doc-1', value: { document: DOCUMENT } }]);

    await expect(saving).rejects.toBeInstanceOf(HTTPError);
    await expect(saving).rejects.toBeInstanceOf(UploadNotAskedError);
    expect(service.updateDraft).not.toHaveBeenCalled();
  });

  it('still lets the last document be removed', async () => {
    service.getCaseByIdForEvent.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: claimSaying('NO') } });
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });

    await noticeStorage.save(request, []);

    expect(service.updateDraft).toHaveBeenCalled();
  });

  it('lets a document be removed while others remain on the page', async () => {
    const second = { ...DOCUMENT, document_url: 'http://dm/2', document_binary_url: 'http://dm/2/b' };
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: {
        citizenPossessionClaim: {
          ...claimSaying('NO'),
          notice_Documents: [
            { id: 'doc-1', value: DOCUMENT },
            { id: 'doc-2', value: second },
          ],
        },
      },
    });
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });

    await noticeStorage.save(request, [{ id: 'doc-2', value: { document: second } }]);

    expect(service.updateDraft).toHaveBeenCalled();
  });

  it('still refuses a new upload alongside documents already on the page', async () => {
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { ...claimSaying('NO'), notice_Documents: [{ id: 'doc-1', value: DOCUMENT }] } },
    });
    const added = { ...DOCUMENT, document_url: 'http://dm/3', document_binary_url: 'http://dm/3/b' };

    const saving = noticeStorage.save(request, [
      { id: 'doc-1', value: { document: DOCUMENT } },
      { value: { document: added } },
    ]);

    await expect(saving).rejects.toBeInstanceOf(UploadNotAskedError);
    expect(service.updateDraft).not.toHaveBeenCalled();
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
