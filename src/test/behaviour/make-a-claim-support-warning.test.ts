/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const FLAGS = { 'cui-your-support-enabled': true };
const PCQ_FLAGS = { ...FLAGS, 'release-1.3-enabled': true, 'cui-pcq-enabled': true };

const CLAIM = {
  eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' },
  claimant: {
    individualOrOrganisation: 'INDIVIDUAL',
    firstName: 'Billy',
    lastName: 'Wright',
    address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
    emailAddress: 'pl-0001@example.test',
    contactByPhone: 'NO',
    contactByText: 'NO',
  },
};

const flag = (id: string, status: string) => ({
  id,
  value: {
    name: 'Phone hearing',
    name_cy: 'Phone hearing',
    status,
    flagCode: 'RA0033',
    path: [{ id: 'p1', value: 'Party' }],
  },
});
const SUPPORT_FLAGS = { partyName: 'Billy Wright', roleOnCase: 'Claimant', details: [flag('flag-1', 'Requested')] };
const withSupport = (answers: Record<string, unknown> = {}) => ({
  ...CLAIM,
  supportFlags: SUPPORT_FLAGS,
  ...answers,
});

/** Another tab saves the claim, moving the draft version on and keeping everything else. */
const savedElsewhere = () => {
  const claim = ccd.stored!.citizenPossessionClaim!;
  ccd.stored!.citizenPossessionClaim = { ...claim, draftVersion: Number(claim.draftVersion) + 1 };
};

let app: TestApp;
afterEach(() => app?.close());

const document = async (path: string) => new JSDOM((await app.get(path)).text).window.document;

/** What the warning page's button posts, and where it posts it to. */
async function confirmation(path: string) {
  const page = await document(path);
  const form = page.querySelector('form')!;
  return {
    action: form.getAttribute('action')!,
    body: Object.fromEntries(
      [...form.querySelectorAll<HTMLInputElement>('input[type="hidden"]')]
        .filter(input => input.name !== '_csrf')
        .map(input => [input.name, input.value])
    ),
    page,
  };
}

describe('the Cancel link on Your Support (HDPI-10597 AC01)', () => {
  it('shows a Cancel link to the page saying the support request has not been changed', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const page = await document(claimPath('your-support'));
    const cancel = [...page.querySelectorAll('main a')].find(a => a.textContent?.trim() === 'Cancel');
    expect(cancel?.getAttribute('href')).toBe(claimPath('your-support-not-changed'));
  });

  it('shows the Cancel link when Your Support is off too', async () => {
    app = await bootMakeAClaim();
    givenClaim(CLAIM);
    const page = await document(claimPath('your-support'));
    expect([...page.querySelectorAll('main a')].map(a => a.textContent?.trim())).toContain('Cancel');
  });

  it('does not put a Cancel link on the equality questions', async () => {
    app = await bootMakeAClaim({ flags: PCQ_FLAGS });
    givenClaim(CLAIM);
    const page = await document(claimPath('equality-and-diversity'));
    expect([...page.querySelectorAll('main a')].map(a => a.textContent?.trim())).not.toContain('Cancel');
  });

  it('shows the page with its heading and a green Continue button, saving nothing by being opened', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const before = storedClaim();
    const page = await document(claimPath('your-support-not-changed'));
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Your support request has not been changed');
    expect(page.title).toContain('Your support request has not been changed');
    const button = page.querySelector('main form button')!;
    expect(button.textContent?.trim()).toBe('Continue');
    expect(button.classList.contains('govuk-button--warning')).toBe(false);
    expect(button.classList.contains('govuk-button--secondary')).toBe(false);
    expect(page.querySelector('main form a.govuk-link')).toBeNull();
    expect(storedClaim()).toEqual(before);
    expect(ccd.draftSaves).toEqual([]);
  });

  it('takes Continue to the claim task list, saving nothing and keeping the support requests', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const before = storedClaim();
    const { action, body } = await confirmation(claimPath('your-support-not-changed'));
    const response = await app.post(action, body);
    expect(response.location).toBe(claimPath('task-list'));
    expect(storedClaim()).toEqual(before);
    expect(ccd.draftSaves).toEqual([]);
  });

  it('keeps the Change link through Cancel, and Continue returns to check your answers', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const before = storedClaim();
    const support = await document(`${claimPath('your-support')}?returnTo=check-your-answers`);
    const cancel = [...support.querySelectorAll('main a')].find(a => a.textContent?.trim() === 'Cancel')!;
    const notChanged = `${claimPath('your-support-not-changed')}?returnTo=check-your-answers`;
    expect(cancel.getAttribute('href')).toBe(notChanged);
    const { action, body, page } = await confirmation(notChanged);
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `${claimPath('your-support')}?returnTo=check-your-answers`
    );
    expect((await app.post(action, body)).location).toBe(claimPath('check-your-answers'));
    expect(storedClaim()).toEqual(before);
  });

  it('is never reached as the next page of the claim', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('your-support'), { choice: 'skip' });
    expect(answered.location).not.toContain('your-support-not-changed');
  });
});

describe('the warning before earlier support requests are cleared (HDPI-10597 AC02 to AC05)', () => {
  const warning = claimPath('delete-support-requests');

  it('warns instead of continuing when support was asked for, and saves nothing (AC02)', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const before = storedClaim();
    const response = await app.post(claimPath('your-support'), { choice: 'skip' });
    expect(response.location).toBe(warning);
    expect(storedClaim()).toEqual(before);
    expect(ccd.draftSaves).toEqual([]);
  });

  it('shows the warning page with its text, a warning Continue button and a Go back link (AC02)', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const { page, action, body } = await confirmation(warning);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe(
      'Are you sure you do not want to answer these questions?'
    );
    expect(page.title).toContain('Are you sure you do not want to answer these questions?');
    expect(
      [...page.querySelectorAll('main .govuk-grid-column-two-thirds > p.govuk-body')]
        .slice(0, 2)
        .map(p => p.textContent?.trim())
    ).toEqual([
      'You’ve already provided some information about the support you need from the court.',
      'If you continue, your previous answers will be deleted.',
    ]);
    const button = page.querySelector('main form button')!;
    expect(button.textContent?.trim()).toBe('Continue');
    expect(button.classList.contains('govuk-button--warning')).toBe(true);
    const goBack = page.querySelector('main form a.govuk-link');
    expect(goBack?.textContent?.trim()).toBe('Go back');
    expect(goBack?.getAttribute('href')).toBe(claimPath('your-support'));
    expect(action).toBe(claimPath('your-support'));
    expect(body).toMatchObject({ choice: 'skip', confirmClearSupport: 'yes' });
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(claimPath('your-support'));
  });

  it('clears the requests on Continue and goes to language used (AC03)', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const { action, body } = await confirmation(warning);
    const response = await app.post(action, body);
    expect(response.location).toBe(claimPath('language-used'));
    expect(storedClaim().supportFlags).toEqual({ ...SUPPORT_FLAGS, details: [] });
    expect(JSON.stringify(ccd.draftSaves.at(-1))).not.toContain('Phone hearing');
  });

  it('goes to the equality questions after clearing when PCQ is open (AC03)', async () => {
    app = await bootMakeAClaim({ flags: PCQ_FLAGS });
    givenClaim(withSupport());
    const { action, body } = await confirmation(warning);
    const response = await app.post(action, body);
    expect(response.location).toBe(claimPath('equality-and-diversity'));
    expect(storedClaim().supportFlags).toEqual({ ...SUPPORT_FLAGS, details: [] });
  });

  it('keeps the rest of the claim when clearing the requests (AC03)', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport({ languageUsed: 'WELSH', additionalReasonsForPossession: { hasReasons: 'NO' } }));
    const { action, body } = await confirmation(warning);
    await app.post(action, body);
    expect(storedClaim()).toMatchObject({
      languageUsed: 'WELSH',
      additionalReasonsForPossession: { hasReasons: 'NO' },
    });
    expect(storedClaim().claimant).toEqual(CLAIM.claimant);
  });

  it('keeps the requests unchanged when the claimant goes back (AC04)', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    await app.post(claimPath('your-support'), { choice: 'skip' });
    const back = await document(claimPath('your-support'));
    expect(back.querySelector('h1')?.textContent?.trim()).toBe('Tell us if you need support');
    expect(storedClaim().supportFlags).toEqual(SUPPORT_FLAGS);
  });

  it('goes straight on with no warning when there are no requests (AC05)', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
    givenClaim({ ...CLAIM, supportFlags: { ...SUPPORT_FLAGS, details: [] } });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
    givenClaim({
      ...CLAIM,
      supportFlags: { ...SUPPORT_FLAGS, details: [flag('flag-2', 'Inactive')] },
    });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
  });

  it('does not warn when the claimant goes on to the questions', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const response = await app.post(claimPath('your-support'), { choice: 'continue' });
    expect(response.location).toBe('https://cui-ra.test/start');
    expect(storedClaim().supportFlags).toEqual(SUPPORT_FLAGS);
  });

  it('sends the warning page back to Your Support when there is nothing to clear', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    expect((await app.get(warning)).location).toBe(claimPath('your-support'));
  });

  it('keeps the Change link the claimant came from through the warning and Go back', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const post = await app.post(`${claimPath('your-support')}?returnTo=check-your-answers`, { choice: 'skip' });
    expect(post.location).toBe(`${warning}?returnTo=check-your-answers`);
    const { page, action } = await confirmation(post.location!);
    const question = `${claimPath('your-support')}?returnTo=check-your-answers`;
    expect(action).toBe(question);
    expect(page.querySelector('main form a.govuk-link')?.getAttribute('href')).toBe(question);
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(question);
  });

  it('refuses the change from an out-of-date page at the guard, keeping the requests saved since', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const staleVersion = String(storedClaim().draftVersion);
    savedElsewhere();
    const response = await app.post(claimPath('your-support'), { choice: 'skip', draftVersion: staleVersion });
    expect(response.location).toBe(`${claimPath('check-your-answers')}?submitError=DRAFT_CHANGED`);
  });

  it('carries the version through the warning, and refuses a confirmation after another save', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(withSupport());
    const shown = await document(claimPath('your-support'));
    const version = shown.querySelector<HTMLInputElement>('input[name="draftVersion"]')!.value;
    const post = await app.post(claimPath('your-support'), { choice: 'skip', draftVersion: version });
    expect(post.location).toBe(`${warning}?draftVersion=${version}`);
    const { action, body } = await confirmation(post.location!);
    expect(body.draftVersion).toBe(version);
    savedElsewhere();
    expect((await app.get(post.location!)).location).toBe(
      `${claimPath('check-your-answers')}?submitError=DRAFT_CHANGED`
    );
    expect((await app.post(action, body)).location).toBe(
      `${claimPath('check-your-answers')}?submitError=DRAFT_CHANGED`
    );
    expect(storedClaim().supportFlags).toEqual(SUPPORT_FLAGS);
  });
});
