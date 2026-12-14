/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const PROPERTY = {
  'property-addressLine1': '15 Garden Drive',
  'property-town': 'Luton',
  'property-postcode': 'LU1 1AB',
};
const WHO_IS_CLAIMING = '/make-a-claim/who-is-claiming';
const NEED = '/make-a-claim/do-you-need-help-paying-the-fee';
const APPLIED = '/make-a-claim/have-you-already-applied-for-help-with-fees';
const MUST_APPLY = '/make-a-claim/you-need-to-apply-for-help-with-your-claim-fee';
const START_CHECK_YOUR_ANSWERS = '/make-a-claim/check-your-answers';

const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' };
const CLAIM_NEED = claimPath('do-you-need-help-paying-the-fee');
const CLAIM_APPLIED = claimPath('have-you-already-applied-for-help-with-fees');
const CLAIM_MUST_APPLY = claimPath('you-need-to-apply-for-help-with-your-claim-fee');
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

function links(html: string): (string | null)[] {
  return [...documentOf(html).querySelectorAll('main a')].map(link => link.getAttribute('href'));
}

/** Answers the questions before Help with Fees as an eligible private landlord claiming for themselves. */
async function answerUpToWhoIsClaiming(): Promise<string | undefined> {
  await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
  await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
  await app.post('/make-a-claim/property-address', PROPERTY);
  return (await app.post(WHO_IS_CLAIMING, { whoIsClaiming: 'MYSELF' })).location;
}

async function startRows(): Promise<{ key?: string; value?: string; href?: string | null }[]> {
  const page = documentOf((await app.get(START_CHECK_YOUR_ANSWERS)).text);
  return [...page.querySelectorAll('.govuk-summary-list__row')].map(row => ({
    key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
    value: row.querySelector('.govuk-summary-list__value')?.textContent?.trim(),
    href: row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
  }));
}

let app: TestApp;
afterEach(() => app?.close());

describe('do you need help paying the claim fee, asked before the claim exists', () => {
  it('is asked straight after who the claim is for, before anything is created', async () => {
    app = await bootMakeAClaim();

    expect(await answerUpToWhoIsClaiming()).toBe(NEED);
    expect(ccd.createRequests).toEqual([]);
  });

  it('asks the question as the general application does, with Continue and a Back link to who the claim is for', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();

    const page = await app.get(NEED);

    const content = text(page.text);
    expect(page.status).toBe(200);
    expect(documentOf(page.text).querySelector('h1')?.textContent?.trim()).toBe(
      'Do you need help paying the claim fee?'
    );
    expect(content).toContain('Do you need help paying the claim fee?');
    expect(content).toContain('You’ll see the claim fee before you pay.');
    expect(content).toContain('You may be able to get help paying the fee if you (one or more of the following):');
    expect(content).toContain('are on certain benefits');
    expect(content).toContain('have little or no savings');
    expect(content).toContain('have low income');
    expect(content).toContain('I need help paying the fee');
    expect(content).toContain('I do not need help paying the fee');
    expect(content).toContain('Continue');
    expect(content).not.toContain('Save for later');
    expect(backLink(page.text)).toBe(WHO_IS_CLAIMING);
  });

  it('shows the Welsh text copied from the general application where it is the same', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();

    const content = text((await app.get(`${NEED}?lang=cy`)).text);

    expect(content).toContain('yn cael budd-daliadau penodol');
    expect(content).toContain('Rwyf angen help i dalu’r ffi');
  });

  it('asks for an answer', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();

    expect(errors((await app.post(NEED, {})).text)).toEqual(['Confirm whether you need help paying the fee']);
  });

  it('goes on to check the answers when no help is needed', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();

    expect((await app.post(NEED, { helpWithFeesNeeded: 'no' })).location).toBe(START_CHECK_YOUR_ANSWERS);
  });

  it('goes on to whether the claimant has applied when they need help', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();

    expect((await app.post(NEED, { helpWithFeesNeeded: 'yes' })).location).toBe(APPLIED);
  });

  it('is not asked of a claimant who has not yet said who the claim is for', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });

    expect((await app.get(NEED)).location).toBe(WHO_IS_CLAIMING);
    expect((await app.get(APPLIED)).location).toBe(NEED);
  });
});

describe('have you already applied for help with fees, asked before the claim exists', () => {
  const needingHelp = async () => {
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'yes' });
  };

  it('asks the question and reveals the reference under Yes, with a Back link to the question before', async () => {
    app = await bootMakeAClaim();
    await needingHelp();

    const page = await app.get(APPLIED);

    const content = text(page.text);
    expect(content).toContain('Have you already applied for help with fees?');
    expect(content).toContain('Enter your Help with Fees reference number');
    expect(content).toContain(
      'This reference must not have been used for a previous application. For example, HWF-A1B-23C'
    );
    expect(content).not.toContain('Save for later');
    expect(documentOf(page.text).querySelector('input[name="alreadyAppliedForHwf.hwfReference"]')).not.toBeNull();
    expect(backLink(page.text)).toBe(NEED);
  });

  it('asks for an answer, and for the reference when Yes is chosen without one', async () => {
    app = await bootMakeAClaim();
    await needingHelp();

    expect(errors((await app.post(APPLIED, {})).text)).toEqual([
      'Confirm whether you have already applied for help with fees',
    ]);
    expect(
      errors((await app.post(APPLIED, { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': ' ' })).text)
    ).toEqual(['You must enter a reference number for Help with Fees']);
  });

  it.each(['12345', 'HWF-A1B-23', 'HWF-A1B-23CD', 'ABC-A1B-23C', 'H'.repeat(61)])(
    'refuses %j as not in the Help with Fees format',
    async reference => {
      app = await bootMakeAClaim();
      await needingHelp();

      const page = await app.post(APPLIED, {
        alreadyAppliedForHwf: 'yes',
        'alreadyAppliedForHwf.hwfReference': reference,
      });

      expect(errors(page.text)).toEqual([
        'Enter your Help with Fees reference number in the correct format, for example HWF-A1B-23C',
      ]);
    }
  );

  it('gives the format error in Welsh as a placeholder until it is translated', async () => {
    app = await bootMakeAClaim();
    await needingHelp();

    const page = await app.post(`${APPLIED}?lang=cy`, {
      alreadyAppliedForHwf: 'yes',
      'alreadyAppliedForHwf.hwfReference': '12345',
    });

    expect(errors(page.text)).toEqual([
      'cyEnter your Help with Fees reference number in the correct format, for example HWF-A1B-23C',
    ]);
  });

  it.each(['HWF-A1B-23C', 'hwf-a1b-23c', 'HWFA1B23C', ' HWF A1B 23C '])(
    'takes %j and goes on to check the answers',
    async reference => {
      app = await bootMakeAClaim();
      await needingHelp();

      const answered = await app.post(APPLIED, {
        alreadyAppliedForHwf: 'yes',
        'alreadyAppliedForHwf.hwfReference': reference,
      });

      expect(answered.location).toBe(START_CHECK_YOUR_ANSWERS);
    }
  );

  it('sends No to the page that says the claimant must apply', async () => {
    app = await bootMakeAClaim();
    await needingHelp();

    expect((await app.post(APPLIED, { alreadyAppliedForHwf: 'no' })).location).toBe(MUST_APPLY);
  });
});

describe('you need to apply for help with your claim fee, before the claim exists', () => {
  const notApplied = async () => {
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'yes' });
    await app.post(APPLIED, { alreadyAppliedForHwf: 'no' });
  };

  it('tells the claimant to apply, links to enter the reference, and goes back to the start of the questions', async () => {
    app = await bootMakeAClaim();
    await notApplied();

    const page = await app.get(MUST_APPLY);

    const content = text(page.text);
    expect(content).toContain('You need to apply for help with your claim fee');
    expect(content).toContain('Help with Fees (GOV.UK, opens in a new tab) before you can continue with this claim.');
    expect(content).toContain(
      'If you receive any benefit that qualifies you for Help with Fees, you must include evidence of it when you apply online for Help with Fees.'
    );
    expect(links(page.text)).toEqual(
      expect.arrayContaining(['https://www.gov.uk/get-help-with-court-fees', APPLIED, '/make-a-claim'])
    );
    expect(content).toContain('Return to your claim');
    expect(documentOf(page.text).querySelector('main form')).toBeNull();
    expect(backLink(page.text)).toBe(APPLIED);
  });

  it('keeps the answers, so the claimant can come back and enter the reference', async () => {
    app = await bootMakeAClaim();
    await notApplied();
    await app.get('/make-a-claim');

    const answered = await app.post(APPLIED, {
      alreadyAppliedForHwf: 'yes',
      'alreadyAppliedForHwf.hwfReference': 'HWF-A1B-23C',
    });

    expect(answered.location).toBe(START_CHECK_YOUR_ANSWERS);
    expect((await app.get(START_CHECK_YOUR_ANSWERS)).status).toBe(200);
  });

  it('creates no claim', async () => {
    app = await bootMakeAClaim();
    await notApplied();

    expect((await app.get(START_CHECK_YOUR_ANSWERS)).location).toBe(APPLIED);
    expect((await app.post(START_CHECK_YOUR_ANSWERS, {})).location).toBe(APPLIED);
    expect(ccd.createRequests).toEqual([]);
  });
});

describe('the check page before the claim is created', () => {
  it('shows that no help is needed, with a Change link to the question', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'no' });

    expect((await startRows()).slice(-1)).toEqual([
      { key: 'Do you need help paying the claim fee?', value: 'I do not need help paying the fee', href: NEED },
    ]);
  });

  it('shows the reference as Help with Fees issues it, each answer with a Change link', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'yes' });
    await app.post(APPLIED, { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': 'hwf a1b23c' });

    expect((await startRows()).slice(-3)).toEqual([
      { key: 'Do you need help paying the claim fee?', value: 'I need help paying the fee', href: NEED },
      { key: 'Have you already applied for help with fees?', value: 'Yes', href: APPLIED },
      { key: 'Help with Fees reference number', value: 'HWF-A1B-23C', href: APPLIED },
    ]);
    expect(backLink((await app.get(START_CHECK_YOUR_ANSWERS)).text)).toBe(APPLIED);
  });

  it('lets the claimant change the answer and come back to it', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'no' });

    expect((await app.post(NEED, { helpWithFeesNeeded: 'yes' })).location).toBe(APPLIED);
    expect(
      (await app.post(APPLIED, { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': 'HWF-A1B-23C' }))
        .location
    ).toBe(START_CHECK_YOUR_ANSWERS);
    expect((await startRows()).at(-1)?.value).toBe('HWF-A1B-23C');
  });

  it('forgets whether the claimant applied once they say they do not need help', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'yes' });
    await app.post(APPLIED, { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': 'HWF-A1B-23C' });
    await app.post(NEED, { helpWithFeesNeeded: 'no' });

    expect((await startRows()).map(row => row.key)).not.toContain('Help with Fees reference number');
    await app.post(START_CHECK_YOUR_ANSWERS, {});
    expect(ccd.createRequests[0].data.citizenPossessionClaim.helpWithFees).toEqual({ needHwf: 'NO' });
  });

  it('sends a claimant who has not answered it to the question rather than creating the claim', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();

    expect((await app.get(START_CHECK_YOUR_ANSWERS)).location).toBe(NEED);
    expect((await app.post(START_CHECK_YOUR_ANSWERS, {})).location).toBe(NEED);
    expect(ccd.createRequests).toEqual([]);
  });

  it('creates the claim with the Help with Fees answers, which its first draft keeps', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    await app.post(NEED, { helpWithFeesNeeded: 'yes' });
    await app.post(APPLIED, { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': 'hwf-a1b-23c' });

    expect((await app.post(START_CHECK_YOUR_ANSWERS, {})).location).toBe(claimPath('eligible'));

    const helpWithFees = { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' };
    expect(ccd.createRequests[0].data.citizenPossessionClaim.helpWithFees).toEqual(helpWithFees);
    expect(storedClaim().helpWithFees).toEqual(helpWithFees);
  });
});

describe('the task list', () => {
  it('has no Help with fees task, and opens check your answers without one', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'NO' } });

    const page = text((await app.get(TASK_LIST)).text);

    expect(page).toMatch(/Your claim About you and your contact preferences Available/);
    expect(page).not.toMatch(/Help with fees (Available|In progress|Done)/);
  });
});

describe('the Help with Fees pages of a claim already created', () => {
  it('ask whether the claimant needs help, with a Back link to the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    const page = await app.get(CLAIM_NEED);

    expect(text(page.text)).toContain('Do you need help paying the claim fee?');
    expect(text(page.text)).toContain('Save and continue');
    expect(backLink(page.text)).toBe(TASK_LIST);
  });

  it('save No, forgetting whether the claimant applied and the reference', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      eligibility: ELIGIBILITY,
      helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
    });

    const answered = await app.post(CLAIM_NEED, { helpWithFeesNeeded: 'no' });

    expect(answered.location).toBe(TASK_LIST);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'NO' });
  });

  it('go on from Yes to whether the claimant has applied', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY });

    expect((await app.post(CLAIM_NEED, { helpWithFeesNeeded: 'yes' })).location).toBe(CLAIM_APPLIED);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES' });
  });

  it('save the reference as Help with Fees issues it, and refuse one not in that format', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const refused = await app.post(CLAIM_APPLIED, {
      alreadyAppliedForHwf: 'yes',
      'alreadyAppliedForHwf.hwfReference': '12345',
    });
    expect(errors(refused.text)).toEqual([
      'Enter your Help with Fees reference number in the correct format, for example HWF-A1B-23C',
    ]);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES' });

    const answered = await app.post(CLAIM_APPLIED, {
      alreadyAppliedForHwf: 'yes',
      'alreadyAppliedForHwf.hwfReference': ' hwf-a1b-23c ',
    });
    expect(answered.location).toBe(TASK_LIST);
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' });
  });

  it('send No to the page that says the claimant must apply, which goes back to the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES' } });

    const answered = await app.post(CLAIM_APPLIED, { alreadyAppliedForHwf: 'no' });
    expect(answered.location).toBe(CLAIM_MUST_APPLY);

    const page = await app.get(CLAIM_MUST_APPLY);
    expect(links(page.text)).toEqual(expect.arrayContaining([CLAIM_APPLIED, TASK_LIST]));
    expect(backLink(page.text)).toBe(CLAIM_APPLIED);
  });

  it('keep the way back to check your answers on the link to enter the reference', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ELIGIBILITY, helpWithFees: { needHwf: 'YES', appliedForHwf: 'NO' } });

    const page = await app.get(`${CLAIM_MUST_APPLY}?returnTo=check-your-answers`);

    expect(links(page.text)).toContain(`${CLAIM_APPLIED}?returnTo=check-your-answers`);
    expect(backLink(page.text)).toBe(`${CLAIM_APPLIED}?returnTo=check-your-answers`);
  });
});
