/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' };
const NEED = claimPath('do-you-need-help-paying-the-fee');
const APPLIED = claimPath('have-you-already-applied-for-help-with-fees');
const MUST_APPLY = claimPath('you-need-to-apply-for-help-with-your-claim-fee');
const TASK_LIST = claimPath('task-list');

function documentOf(html: string): Document {
  return new JSDOM(html).window.document;
}

function text(html: string): string {
  return documentOf(html).body.textContent?.replace(/\s+/g, ' ') ?? '';
}

function backLink(html: string): string | null | undefined {
  return documentOf(html).querySelector('.govuk-back-link')?.getAttribute('href');
}

function errors(html: string): string[] {
  return [...documentOf(html).querySelectorAll('.govuk-error-summary__list a')].map(
    link => link.textContent?.trim() ?? ''
  );
}

let app: TestApp;
afterEach(() => app?.close());

describe('the Help with fees task', () => {
  it('is the first task of the claim, and open before anything else is answered', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const page = text((await app.get(TASK_LIST)).text);

    expect(page).toMatch(/Your claim.*Help with fees Available.*About you and your contact preferences Available/);
    const link = [...documentOf((await app.get(TASK_LIST)).text).querySelectorAll('a')].find(
      anchor => anchor.textContent?.trim() === 'Help with fees'
    );
    expect(link?.getAttribute('href')).toBe(NEED);
  });

  it('keeps check your answers closed until it is done', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Check your answers and submit Not available yet');
  });

  it('is in progress once the claimant needs help and has not yet given a reference', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees In progress');
  });

  it('is done when the claimant does not need help', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'NO' } });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees Done');
  });

  it('is done when the claimant has applied and given the reference', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
    });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees Done');
  });

  it('stays in progress when the claimant needs help but has not applied for it', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES', appliedForHwf: 'NO' } });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees In progress');
  });
});

describe('do you need help paying the claim fee', () => {
  it('asks the question as the general application does, with a Back link to the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const page = await app.get(NEED);

    const content = text(page.text);
    expect(content).toContain('Do you need help paying the claim fee?');
    expect(content).toContain('You’ll see the claim fee before you pay.');
    expect(content).toContain('You may be able to get help paying the fee if you (one or more of the following):');
    expect(content).toContain('are on certain benefits');
    expect(content).toContain('have little or no savings');
    expect(content).toContain('have low income');
    expect(content).toContain('I need help paying the fee');
    expect(content).toContain('I do not need help paying the fee');
    expect(content).toContain('Save and continue');
    expect(content).toContain('Save for later');
    expect(backLink(page.text)).toBe(TASK_LIST);
  });

  it('shows the Welsh text copied from the general application where it is the same', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const content = text((await app.get(`${NEED}?lang=cy`)).text);

    expect(content).toContain('yn cael budd-daliadau penodol');
    expect(content).toContain('Rwyf angen help i dalu’r ffi');
  });

  it('asks for an answer, and saves nothing without one', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const page = await app.post(NEED, {});

    expect(errors(page.text)).toEqual(['Confirm whether you need help paying the fee']);
    expect(storedClaim().helpWithFees).toBeUndefined();
  });

  it('saves No and returns to the task list, with the task done', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const answered = await app.post(NEED, { helpWithFeesNeeded: 'no' });

    expect(answered.location).toBe(TASK_LIST);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'NO' });
    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees Done');
  });

  it('saves Yes and goes on to whether the claimant has applied', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const answered = await app.post(NEED, { helpWithFeesNeeded: 'yes' });

    expect(answered.location).toBe(`${APPLIED}?nav=1`);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES' });
  });

  it('shows the saved answer again', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const radio = documentOf((await app.get(NEED)).text).querySelector<HTMLInputElement>(
      'input[name="helpWithFeesNeeded"][value="yes"]'
    );

    expect(radio?.checked).toBe(true);
  });

  it('does not count Save for later without an answer as done', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    await app.post(NEED, { action: 'saveForLater' });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees Available');
  });

  it('forgets whether the claimant applied, and the reference, when they no longer need help', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
    });

    await app.post(NEED, { helpWithFeesNeeded: 'no' });

    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'NO' });
  });
});

describe('have you already applied for help with fees', () => {
  it('asks the question and reveals the reference under Yes, with a Back link to the question before', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const page = await app.get(APPLIED);

    const content = text(page.text);
    expect(content).toContain('Have you already applied for help with fees?');
    expect(content).toContain('Enter your Help with Fees reference number');
    expect(content).toContain(
      'This reference must not have been used for a previous application. For example, HWF-A1B-23C'
    );
    expect(content).toContain('Save for later');
    expect(documentOf(page.text).querySelector('input[name="alreadyAppliedForHwf.hwfReference"]')).not.toBeNull();
    expect(backLink(page.text)).toBe(NEED);
  });

  it('asks for an answer', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    expect(errors((await app.post(APPLIED, {})).text)).toEqual([
      'Confirm whether you have already applied for help with fees',
    ]);
  });

  it('asks for the reference when Yes is chosen without one', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const page = await app.post(APPLIED, { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': '  ' });

    expect(errors(page.text)).toEqual(['You must enter a reference number for Help with Fees']);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES' });
  });

  it('refuses a reference longer than pcs-api keeps', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const page = await app.post(APPLIED, {
      alreadyAppliedForHwf: 'yes',
      'alreadyAppliedForHwf.hwfReference': 'H'.repeat(61),
    });

    expect(errors(page.text)).toHaveLength(1);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES' });
  });

  it('saves the reference and returns to the task list, with the task done', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const answered = await app.post(APPLIED, {
      alreadyAppliedForHwf: 'yes',
      'alreadyAppliedForHwf.hwfReference': ' HWF-A1B-23C ',
    });

    expect(answered.location).toBe(TASK_LIST);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' });
    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees Done');
  });

  it('shows the saved answer and reference again', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
    });

    const page = documentOf((await app.get(APPLIED)).text);

    expect(page.querySelector<HTMLInputElement>('input[name="alreadyAppliedForHwf"][value="yes"]')?.checked).toBe(true);
    expect(page.querySelector<HTMLInputElement>('input[name="alreadyAppliedForHwf.hwfReference"]')?.value).toBe(
      'HWF-A1B-23C'
    );
  });

  it('sends No to the page that says the claimant must apply', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const answered = await app.post(APPLIED, {
      alreadyAppliedForHwf: 'no',
      'alreadyAppliedForHwf.hwfReference': 'HWF-A1B-23C',
    });

    expect(answered.location).toBe(`${MUST_APPLY}?nav=1`);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES', appliedForHwf: 'NO' });
  });

  it('does not count Save for later without an answer as done', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    await app.post(APPLIED, { action: 'saveForLater' });

    expect(text((await app.get(TASK_LIST)).text)).toContain('Help with fees In progress');
  });
});

describe('you need to apply for help with your claim fee', () => {
  it('tells the claimant to apply, with the link to Help with Fees and to enter the reference', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES', appliedForHwf: 'NO' } });

    const page = await app.get(MUST_APPLY);

    const content = text(page.text);
    expect(content).toContain('You need to apply for help with your claim fee');
    expect(content).toContain('Help with Fees (GOV.UK, opens in a new tab) before you can continue with this claim.');
    expect(content).toContain('You should enter the reference number when you return to this claim.');
    expect(content).toContain(
      'If you receive any benefit that qualifies you for Help with Fees, you must include evidence of it when you apply online for Help with Fees.'
    );
    const links = [...documentOf(page.text).querySelectorAll('main a')].map(link => link.getAttribute('href'));
    expect(links).toContain('https://www.gov.uk/get-help-with-court-fees');
    expect(links).toContain(APPLIED);
    expect(links).toContain(TASK_LIST);
    expect(text(page.text)).toContain('Return to your claim');
    expect(documentOf(page.text).querySelector('main form')).toBeNull();
    expect(backLink(page.text)).toBe(APPLIED);
  });

  it('keeps the way back to check your answers on the link to enter the reference', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES', appliedForHwf: 'NO' } });

    const page = await app.get(`${MUST_APPLY}?returnTo=check-your-answers`);

    const links = [...documentOf(page.text).querySelectorAll('main a')].map(link => link.getAttribute('href'));
    expect(links).toContain(`${APPLIED}?returnTo=check-your-answers`);
    expect(backLink(page.text)).toBe(`${APPLIED}?returnTo=check-your-answers`);
  });
});
