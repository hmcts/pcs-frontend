/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { CASE_REFERENCE, type TestApp, bootMakeAClaim, ccd, givenClaim } from './makeAClaimHarness';

const SUBMISSION = { submission: { serviceRequestReference: 'SR-1', feeAmount: '40400' } };
const PAID = { submission: { ...SUBMISSION.submission, paymentStatus: 'PAID' } };
const HELP_WITH_FEES = { submission: { helpWithFeesReference: 'HWF-A1B-23C' } };

const DASHBOARD = `/case/${CASE_REFERENCE}/claimant-dashboard`;
const MAKE_AN_APPLICATION = `/case/${CASE_REFERENCE}/make-an-application/choose-an-application`;
const UPLOAD_DOCUMENTS = `/case/${CASE_REFERENCE}/upload-additional-documents/start-evidence-upload`;
const GENERAL_APPLICATION_LINK = 'Ask the court to make an order (make a general application)';
const UPLOAD_LINK = 'Upload additional documents';

let app: TestApp;
afterEach(() => app?.close());

async function pageOf(path: string): Promise<Document> {
  return new JSDOM((await app.get(path)).text).window.document;
}

function linkNamed(page: Document, name: string): HTMLAnchorElement | undefined {
  return [...page.querySelectorAll('a')].find(a => a.textContent?.trim() === name);
}

describe('claimant dashboard: I want to...', () => {
  it.each([
    ['paid by card', PAID],
    ['covered by Help with Fees', HELP_WITH_FEES],
  ])('links to making an application and uploading documents once the claim fee is %s', async (_how, claim) => {
    app = await bootMakeAClaim();
    givenClaim(claim, 'CASE_ISSUED');

    const page = await pageOf(DASHBOARD);

    const aside = page.querySelector('aside');
    expect(aside?.querySelector('h2')?.textContent).toBe('I want to...');
    expect(linkNamed(page, GENERAL_APPLICATION_LINK)?.getAttribute('href')).toBe(MAKE_AN_APPLICATION);
    expect(linkNamed(page, UPLOAD_LINK)?.getAttribute('href')).toBe(UPLOAD_DOCUMENTS);
  });

  it('still offers them once the court has moved the claim on', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'HEARING_READINESS');

    const page = await pageOf(DASHBOARD);

    expect(linkNamed(page, GENERAL_APPLICATION_LINK)).toBeDefined();
    expect(linkNamed(page, UPLOAD_LINK)).toBeDefined();
  });

  it('offers them as soon as the claim is submitted, while it awaits its fee', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMISSION, 'PENDING_CASE_ISSUED');

    const page = await pageOf(DASHBOARD);

    expect(page.querySelector('aside h2')?.textContent).toBe('I want to...');
    expect(linkNamed(page, GENERAL_APPLICATION_LINK)?.getAttribute('href')).toBe(MAKE_AN_APPLICATION);
    expect(linkNamed(page, UPLOAD_LINK)?.getAttribute('href')).toBe(UPLOAD_DOCUMENTS);
    expect(linkNamed(page, 'Pay the claim fee')).toBeDefined();
  });

  it('opens both journeys while the claim awaits its fee, each with a way back to the claimant dashboard', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMISSION, 'PENDING_CASE_ISSUED');

    const application = await pageOf(MAKE_AN_APPLICATION);
    const upload = await pageOf(UPLOAD_DOCUMENTS);

    expect(application.querySelector('h1')?.textContent).toBe('Choose an application');
    expect(linkNamed(application, 'Cancel')?.getAttribute('href')).toBe(DASHBOARD);
    expect(upload.querySelector('h1')?.textContent).toBe('Upload additional documents');
    expect(upload.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(DASHBOARD);
  });

  it('shows the links in Welsh', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');

    const page = await pageOf(`${DASHBOARD}?lang=cy`);

    expect(linkNamed(page, 'Gofyn i’r llys wneud gorchymyn (gwneud cais cyffredinol)')?.getAttribute('href')).toBe(
      MAKE_AN_APPLICATION
    );
    expect(linkNamed(page, 'Uwchlwytho dogfennau ychwanegol')?.getAttribute('href')).toBe(UPLOAD_DOCUMENTS);
  });
});

describe('the claimant making an application', () => {
  it('opens the journey without the defendant respond to a claim flag, and cancels back to the claimant dashboard', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');

    const response = await app.get(MAKE_AN_APPLICATION);
    const page = new JSDOM(response.text).window.document;

    expect(response.status).toBe(200);
    expect(page.querySelector('h1')?.textContent).toBe('Choose an application');
    expect(linkNamed(page, 'Cancel')?.getAttribute('href')).toBe(DASHBOARD);
  });

  it('is not offered the defendant application to stop or delay the eviction', async () => {
    app = await bootMakeAClaim({ flags: { 'defendant-general-applications-r-2': true } });
    givenClaim(PAID, 'CASE_ISSUED');

    const page = await pageOf(MAKE_AN_APPLICATION);

    const options = [...page.querySelectorAll('input[name="typeOfApplication"]')].map(input =>
      input.getAttribute('value')
    );
    expect(options.length).toBeGreaterThan(0);
    expect(options).not.toContain('SUSPEND');
  });

  it('still offers a defendant the application to stop or delay the eviction', async () => {
    app = await bootMakeAClaim({
      flags: { 'cui-respond-to-claim-enabled': true, 'defendant-general-applications-r-2': true },
    });
    givenClaim(PAID, 'CASE_ISSUED');
    ccd.storedCaseIsTheirs = false;

    const page = await pageOf(MAKE_AN_APPLICATION);

    const options = [...page.querySelectorAll('input[name="typeOfApplication"]')].map(input =>
      input.getAttribute('value')
    );
    expect(options).toContain('SUSPEND');
  });

  it('is still sent to the case dashboard when it is someone else, such as a defendant, and their flag is off', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');
    ccd.storedCaseIsTheirs = false;

    const response = await app.get(MAKE_AN_APPLICATION);

    expect(response.status).toBe(303);
    expect(response.location).toBe(`/case/${CASE_REFERENCE}/dashboard`);
  });

  it('lets a defendant in with their flag on, cancelling to the case dashboard', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-respond-to-claim-enabled': true } });
    givenClaim(PAID, 'CASE_ISSUED');
    ccd.storedCaseIsTheirs = false;

    const page = await pageOf(MAKE_AN_APPLICATION);

    expect(page.querySelector('h1')?.textContent).toBe('Choose an application');
    expect(linkNamed(page, 'Cancel')?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/dashboard`);
  });
});

describe('the claimant uploading additional documents', () => {
  it('opens the journey with a way back to the claimant dashboard', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');

    const response = await app.get(UPLOAD_DOCUMENTS);
    const page = new JSDOM(response.text).window.document;

    expect(response.status).toBe(200);
    expect(page.querySelector('h1')?.textContent).toBe('Upload additional documents');
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(DASHBOARD);
  });

  it('cancels back to the claimant dashboard', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');

    const response = await app.get(`/case/${CASE_REFERENCE}/upload-additional-documents/cancel`);

    expect(response.location).toBe(DASHBOARD);
  });

  it('is still sent to the case dashboard when it is a defendant and their flag is off', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');
    ccd.storedCaseIsTheirs = false;

    const response = await app.get(UPLOAD_DOCUMENTS);

    expect(response.location).toBe(`/case/${CASE_REFERENCE}/dashboard`);
  });
});
