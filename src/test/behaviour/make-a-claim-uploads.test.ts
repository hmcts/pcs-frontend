/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { ALLOWED_EXTENSIONS } from '../../main/utils/fileExtensionValidation';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim } from './makeAClaimHarness';

const MB = 1024 * 1024;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const WRONG_TYPE =
  'The selected file must be a DOCX/DOTX, XLSX/XLTX, PPTX/POTX/PPSX, PDF, TXT/RTF/CSV, JPG/JPEG, PNG, BMP, TIF/TIFF';
const EMPTY_OR_DAMAGED = 'The selected file is empty or damaged. Check the file and upload it again.';
const UPLOAD_FAILED = 'The selected file could not be uploaded – try again';
const TOO_LARGE = 'The selected file must be smaller than 20MB';
const HINT =
  'You can upload the following file types: DOCX (Word), XLSX (Excel), PPTX (PowerPoint), PDF, RTF, TXT, CSV, JPG/JPEG, PNG, BMP, TIF/TIFF. Each file must be smaller than 20MB.';
const REFUSED = new Set(['.doc', '.dot', '.xls', '.xlt', '.xla', '.xlsb', '.ppt', '.pot', '.pps', '.ppa']);
const ACCEPTED_EXTENSIONS = [...ALLOWED_EXTENSIONS].filter(extension => !REFUSED.has(extension)).join(',');
const UPLOAD_STEPS = [
  'upload-tenancy-agreement',
  'upload-occupation-contract',
  'upload-notice',
  'upload-rent-statement',
  'upload-epc',
  'upload-gas-safety',
  'upload-eicr',
  'upload-other-documents',
];

const small = (name: string, type: string) => ({ name, type, content: Buffer.from('content') });

let app: TestApp;
afterEach(() => app?.close());

const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF' };
const WALES = { ...ELIGIBILITY, legislativeCountry: 'Wales' };

/** Answers under which each upload page is asked: a page the claim doesn't ask for sends the claimant back. */
const ASKED: Record<string, Record<string, unknown>> = {
  'upload-tenancy-agreement': { tenancy: { tenancyAgreementAvailable: 'YES' } },
  'upload-occupation-contract': { eligibility: WALES, tenancy: { tenancyAgreementAvailable: 'YES' } },
  'upload-notice': { notice: { noticeServed: 'YES', noticeAvailable: 'YES' } },
  'upload-rent-statement': { rentArrears: { rentFrequency: 'OTHER' } },
  'upload-epc': { eligibility: WALES, tenancy: { hasEnergyPerformanceCertificate: 'YES' } },
  'upload-gas-safety': { eligibility: WALES, tenancy: { hasGasSafetyReport: 'YES' } },
  'upload-eicr': { eligibility: WALES, tenancy: { hasElectricalInstallationConditionReport: 'YES' } },
};

async function bootWithClaim(step = 'upload-rent-statement'): Promise<void> {
  app = await bootMakeAClaim();
  givenClaim({ eligibility: ELIGIBILITY, ...ASKED[step] });
}

describe('every make a claim upload page', () => {
  it.each(UPLOAD_STEPS)('%s offers every allowed file type, with the hint', async step => {
    await bootWithClaim(step);
    const response = await app.get(claimPath(step));
    expect(response.status).toBe(200);
    const document = new JSDOM(response.text).window.document;
    expect(document.querySelector('input[type="file"]')?.getAttribute('accept')).toBe(ACCEPTED_EXTENSIONS);
    expect(
      document.querySelector('[data-module="moj-multi-file-upload"]')?.getAttribute('data-allowed-extensions')
    ).toBe(ACCEPTED_EXTENSIONS);
    expect(document.querySelector('[data-module="moj-multi-file-upload"]')?.getAttribute('data-max-file-size-mb')).toBe(
      '20'
    );
    expect(document.querySelector('[data-module="moj-multi-file-upload"]')?.getAttribute('data-error-wrong-type')).toBe(
      WRONG_TYPE
    );
    expect(
      document.querySelector('[data-module="moj-multi-file-upload"]')?.getAttribute('data-error-file-too-large')
    ).toBe(TOO_LARGE);
    expect(document.querySelector('.govuk-hint')?.textContent?.trim()).toBe(HINT);
  });

  it.each(UPLOAD_STEPS)('%s refuses a macro-enabled .docm', async step => {
    await bootWithClaim(step);
    const response = await app.upload(
      `${claimPath(step)}/upload`,
      small('statement.docm', 'application/vnd.ms-word.document.macroEnabled.12')
    );
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(WRONG_TYPE);
    expect(ccd.cdamUploads).toBe(0);
  });
});

describe('uploading a rent statement', () => {
  const upload = (file: { name: string; type: string; content: Buffer }) =>
    app.upload(`${claimPath('upload-rent-statement')}/upload`, file);

  it.each([
    ['statement.xlsm', 'application/vnd.ms-excel'],
    ['statement.docm', 'application/vnd.ms-word.document.macroEnabled.12'],
    ['statement.xlsb', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12'],
    ['statement.doc', 'application/msword'],
    ['statement.xls', 'application/vnd.ms-excel'],
    ['statement.xla', 'application/vnd.ms-excel'],
    ['statement.ppt', 'application/vnd.ms-powerpoint'],
    ['statement.ppa', 'application/vnd.ms-powerpoint'],
    ['statement.exe', 'application/octet-stream'],
    ['statement.mp4', 'video/mp4'],
    ['statement.pdf', DOCX],
    ['statement.docx', 'application/pdf'],
  ])('refuses %s sent as %s', async (name, type) => {
    await bootWithClaim();
    const response = await upload(small(name, type));
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(WRONG_TYPE);
    expect(ccd.cdamUploads).toBe(0);
  });

  it('refuses a PDF over 20MB', async () => {
    await bootWithClaim();
    const response = await upload({ name: 'statement.pdf', type: 'application/pdf', content: Buffer.alloc(21 * MB) });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(TOO_LARGE);
    expect(ccd.cdamUploads).toBe(0);
  });

  it.each([
    ['statement.pdf', 'application/pdf'],
    ['statement.docx', DOCX],
    ['statement.xlsx', XLSX],
    ['statement.csv', 'text/csv'],
    ['statement.csv', 'application/vnd.ms-excel'],
    ['statement.rtf', 'text/rtf'],
    ['statement.rtf', 'application/msword'],
    ['statement.txt', 'text/plain'],
    ['statement.jpg', 'image/jpeg'],
    ['statement.png', 'image/png'],
    ['statement.tif', 'image/tiff'],
    ['statement.tiff', 'image/x-tiff'],
    ['statement.bmp', 'image/bmp'],
    ['statement.pdf', 'application/octet-stream'],
  ])('accepts %s sent as %s', async (name, type) => {
    await bootWithClaim();
    const response = await upload(small(name, type));
    expect(response.status).toBe(200);
    expect(ccd.cdamUploads).toBe(1);
  });

  it('accepts a PDF of exactly 20MB', async () => {
    await bootWithClaim();
    const response = await upload({ name: 'statement.pdf', type: 'application/pdf', content: Buffer.alloc(20 * MB) });
    expect(response.status).toBe(200);
  });

  it('tells the user an empty file is empty or damaged, without sending it on', async () => {
    await bootWithClaim();
    const response = await upload({ name: 'statement.pdf', type: 'application/pdf', content: Buffer.alloc(0) });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.text).error.message).toBe(EMPTY_OR_DAMAGED);
    expect(ccd.cdamUploads).toBe(0);
  });

  it('tells the user a file the document store refuses is empty or damaged', async () => {
    await bootWithClaim();
    ccd.cdamUploadFails = 'refused';
    const response = await upload(small('statement.pdf', 'application/pdf'));
    expect(response.status).toBe(422);
    expect(JSON.parse(response.text).error.message).toBe(EMPTY_OR_DAMAGED);
  });

  it('keeps the generic try-again message when CDAM fails with a 500 of its own', async () => {
    await bootWithClaim();
    ccd.cdamUploadFails = 500;
    const response = await upload(small('statement.pdf', 'application/pdf'));
    expect(response.status).toBe(502);
    expect(JSON.parse(response.text).error.message).toBe(UPLOAD_FAILED);
  });

  it('keeps the generic try-again message when CDAM fails for another reason', async () => {
    await bootWithClaim();
    ccd.cdamUploadFails = 503;
    const response = await upload(small('statement.pdf', 'application/pdf'));
    expect(response.status).toBe(502);
    expect(JSON.parse(response.text).error.message).toBe(UPLOAD_FAILED);
  });
});

describe('an upload page the claim no longer asks for', () => {
  const NO_COPY = {
    eligibility: ELIGIBILITY,
    notice: { noticeServed: 'YES', noticeAvailable: 'NO', noticeUnavailableReason: 'Lost' },
  };

  it('sends the claimant back to the question when opened by its address', async () => {
    app = await bootMakeAClaim();
    givenClaim(NO_COPY);
    expect((await app.get(claimPath('upload-notice'))).location).toBe(claimPath('notice-available'));
    expect((await app.get(`${claimPath('upload-notice')}?returnTo=notice-cya`)).location).toBe(
      `${claimPath('notice-available')}?returnTo=notice-cya`
    );
  });

  it('refuses an upload from a page left open in another tab, saving nothing', async () => {
    app = await bootMakeAClaim();
    givenClaim(NO_COPY);
    const response = await app.upload(`${claimPath('upload-notice')}/upload`, small('notice.pdf', 'application/pdf'));
    expect(response.status).toBe(409);
    expect(JSON.parse(response.text).error.message).toBe(
      'Your claim was changed in another tab or window. Go back and check your answer'
    );
    expect(ccd.draftSaves).toEqual([]);
  });

  it('still takes an upload the claim asks for', async () => {
    app = await bootMakeAClaim();
    givenClaim(ASKED['upload-notice']);
    const response = await app.upload(`${claimPath('upload-notice')}/upload`, small('notice.pdf', 'application/pdf'));
    expect(response.status).toBe(200);
    expect(ccd.draftSaves).toHaveLength(1);
  });
});
