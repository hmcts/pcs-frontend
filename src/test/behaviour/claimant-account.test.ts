/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { formatCaseReferenceForDisplay } from '../../main/utils/caseReference';

import { CASE_REFERENCE, type TestApp, bootMakeAClaim, ccd, givenClaim } from './makeAClaimHarness';


const SUBMISSION = { submission: { serviceRequestReference: 'SR-1', feeAmount: '40400' } };
const PAID = { submission: { ...SUBMISSION.submission, paymentStatus: 'PAID' } };

let app: TestApp;
afterEach(() => app?.close());

async function pageOf(path: string): Promise<Document> {
  return new JSDOM((await app.get(path)).text).window.document;
}

function linkNamed(page: Document, name: string): HTMLAnchorElement | undefined {
  return [...page.querySelectorAll('a')].find(a => a.textContent?.trim() === name);
}

describe('your property possession account', () => {
  it('lists a draft claim linking to its task list', async () => {
    app = await bootMakeAClaim();
    givenClaim({});

    const page = await pageOf('/claims');

    expect(page.querySelector('h1')?.textContent).toBe('Your property possession account');
    expect(page.querySelector('h2')?.textContent).toBe('Claims you’ve made');
    expect([...page.querySelectorAll('th')].map(th => th.textContent?.trim())).toEqual([
      'Claim state',
      'Claim number',
      'Property postcode',
    ]);
    expect(linkNamed(page, 'Draft claim')?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/make-a-claim/task-list`);
    expect(page.querySelector('tbody')?.textContent).toContain(formatCaseReferenceForDisplay(CASE_REFERENCE));
  });

  it('shows each claim’s property postcode upper-cased, and leaves the cell empty without one', async () => {
    app = await bootMakeAClaim();
    givenClaim({ propertyAddress: { AddressLine1: '1 High St', PostCode: 'w3 7rx' } });

    let page = await pageOf('/claims');
    expect([...page.querySelectorAll('tbody td')].map(td => td.textContent?.trim())[2]).toBe('W3 7RX');

    givenClaim({ propertyAddress: { AddressLine1: '1 High St' } });
    page = await pageOf('/claims');
    expect([...page.querySelectorAll('tbody td')].map(td => td.textContent?.trim())[2]).toBe('');
  });

  it('has no Back link when the claimant has just signed in', async () => {
    app = await bootMakeAClaim();

    expect((await pageOf('/claims')).querySelector('.govuk-back-link')).toBeNull();
  });

  it('has no Back link while the journey is switched off', async () => {
    app = await bootMakeAClaim({ enabled: false });

    expect((await pageOf('/claims')).querySelector('.govuk-back-link')).toBeNull();
  });

  it('finds the claims through CCD, asking for the citizen’s own case roles', async () => {
    app = await bootMakeAClaim();
    givenClaim({});

    await pageOf('/claims');

    expect(ccd.searches).toEqual([expect.objectContaining({ query: { match_all: {} }, size: 100 })]);
    expect(ccd.roleSearches).toEqual([{ case_ids: [CASE_REFERENCE], user_ids: ['landlord-uid'] }]);
  });

  it('does not list a case the citizen is a defendant in', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    ccd.storedCaseIsTheirs = false;

    const page = await pageOf('/claims');

    expect(linkNamed(page, 'Draft claim')).toBeUndefined();
    expect(page.querySelector('main')?.textContent).toContain('You have not made any claims.');
  });

  it('lists a submitted claim linking to its dashboard', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');

    const page = await pageOf('/claims');

    expect(linkNamed(page, 'Submitted claim')?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/claimant-dashboard`);
  });

  it('says a submitted claim whose fee is not paid is unpaid, and links to its dashboard', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMISSION, 'PENDING_CASE_ISSUED');

    const page = await pageOf('/claims');

    expect(linkNamed(page, 'Claim fee not paid')?.getAttribute('href')).toBe(
      `/case/${CASE_REFERENCE}/claimant-dashboard`
    );

    givenClaim(PAID, 'CASE_ISSUED');
    expect(linkNamed(await pageOf('/claims'), 'Submitted claim')).toBeDefined();
  });

  it('still shows the claims against the citizen and the make a claim button when the claims made cannot be listed', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    ccd.claimsAgainst = [{ caseReference: '1111222233334444', claimantName: 'Acme Ltd', propertyPostcode: 'SW1A 1AA' }];
    ccd.caseRolesFail = true;

    const response = await app.get('/claims');
    const page = new JSDOM(response.text).window.document;

    expect(response.status).toBe(200);
    expect(page.querySelector('main')?.textContent).toContain('We cannot show the claims you’ve made at the moment.');
    expect(page.querySelector('main')?.textContent).not.toContain('You have not made any claims.');
    expect(linkNamed(page, 'Make a housing possession claim')?.getAttribute('href')).toBe('/make-a-claim');
    expect(linkNamed(page, 'View claim')?.getAttribute('href')).toBe('/case/1111222233334444/dashboard');
  });

  it('offers to make a claim, whether or not the claimant has made any', async () => {
    app = await bootMakeAClaim();

    const page = await pageOf('/claims');

    expect(linkNamed(page, 'Make a housing possession claim')?.getAttribute('href')).toBe('/make-a-claim');
    expect(page.querySelector('main')?.textContent).toContain('You have not made any claims.');
    expect(page.querySelector('main')?.textContent).toContain('Contact us for help');
  });

  it('keeps the claims made against the claimant in a second section', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    ccd.claimsAgainst = [{ caseReference: '1111222233334444', claimantName: 'Acme Ltd', propertyPostcode: 'SW1A 1AA' }];

    const page = await pageOf('/claims');

    const headings = [...(page.querySelector('main')?.querySelectorAll('h2') ?? [])].map(h => h.textContent);
    expect(headings).toEqual(['Claims you’ve made', 'Claims made against you']);
    expect(linkNamed(page, 'View claim')?.getAttribute('href')).toBe('/case/1111222233334444/dashboard');
  });

  it('shows only the claims against a citizen while the journey is switched off', async () => {
    app = await bootMakeAClaim({ enabled: false });
    givenClaim({});
    ccd.claimsAgainst = [{ caseReference: '1111222233334444', claimantName: 'Acme Ltd', propertyPostcode: 'SW1A 1AA' }];

    const page = await pageOf('/claims');

    expect(page.querySelector('h1')?.textContent).toBe('Your Possession Claims account');
    expect(linkNamed(page, 'Make a housing possession claim')).toBeUndefined();
    expect(linkNamed(page, 'Draft claim')).toBeUndefined();
    expect(linkNamed(page, 'View claim')).toBeDefined();
  });
});

describe('claimant dashboard', () => {
  it('shows the property address, claim state, claim form, documents and contact details', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMISSION, 'PENDING_CASE_ISSUED');

    const page = await pageOf(`/case/${CASE_REFERENCE}/claimant-dashboard`);

    expect(page.querySelector('h1')?.textContent?.trim()).toBe('15 Garden Drive, Luton, LU1 1AB');
    expect(page.body.textContent).toContain('Case number: 1777 0276 0001 7761');
    expect(page.body.textContent).toContain('You’ve made a property possession claim');
    expect(linkNamed(page, 'View the claim')?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/view-documents`);
    expect(linkNamed(page, 'View documents')?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/view-documents`);
    expect(page.body.textContent).toContain('Contact us for help');
    expect(linkNamed(page, 'Find out about mediation')?.getAttribute('href')).toBe(
      'https://www.gov.uk/guidance/a-guide-to-civil-mediation'
    );
  });

  it('never offers the claimant a general application, which the case does not allow them', async () => {
    app = await bootMakeAClaim();
    const name = 'Ask the court to make an order (make a general application)';

    givenClaim(SUBMISSION, 'PENDING_CASE_ISSUED');
    expect(linkNamed(await pageOf(`/case/${CASE_REFERENCE}/claimant-dashboard`), name)).toBeUndefined();

    givenClaim(PAID, 'CASE_ISSUED');
    const page = await pageOf(`/case/${CASE_REFERENCE}/claimant-dashboard`);
    expect(linkNamed(page, name)).toBeUndefined();
    expect(page.body.textContent).not.toContain('Applications');
  });

  it('links an unpaid submitted claim to its fee payment, and stops once it is paid', async () => {
    app = await bootMakeAClaim();

    givenClaim(SUBMISSION, 'PENDING_CASE_ISSUED');
    expect(
      linkNamed(await pageOf(`/case/${CASE_REFERENCE}/claimant-dashboard`), 'Pay the claim fee')?.getAttribute('href')
    ).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee`);

    givenClaim(PAID, 'CASE_ISSUED');
    expect(linkNamed(await pageOf(`/case/${CASE_REFERENCE}/claimant-dashboard`), 'Pay the claim fee')).toBeUndefined();
  });

  it('sends a draft claim to its task list', async () => {
    app = await bootMakeAClaim();
    givenClaim({});

    const response = await app.get(`/case/${CASE_REFERENCE}/claimant-dashboard`);

    expect(response.location).toBe(`/case/${CASE_REFERENCE}/make-a-claim/task-list`);
  });

  it('is not found for a case the citizen did not create', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');
    ccd.storedCaseIsTheirs = false;

    expect((await app.get(`/case/${CASE_REFERENCE}/claimant-dashboard`)).status).toBe(404);
  });

  it('is not found while the journey is switched off', async () => {
    app = await bootMakeAClaim({ enabled: false });
    givenClaim(PAID, 'CASE_ISSUED');

    expect((await app.get(`/case/${CASE_REFERENCE}/claimant-dashboard`)).status).toBe(404);
  });

  it('is where the documents page goes back to for the claimant', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');

    const page = await pageOf(`/case/${CASE_REFERENCE}/view-documents`);

    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `/case/${CASE_REFERENCE}/claimant-dashboard`
    );
  });

  it('is not where the documents page goes back to for someone else', async () => {
    app = await bootMakeAClaim();
    givenClaim(PAID, 'CASE_ISSUED');
    ccd.storedCaseIsTheirs = false;

    const page = await pageOf(`/case/${CASE_REFERENCE}/view-documents`);

    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/dashboard`);
  });
});
