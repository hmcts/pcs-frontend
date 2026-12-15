/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' } };

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

let app: TestApp;
afterEach(() => app?.close());

const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
const heading = (document: Document) => document.querySelector('h1')?.textContent?.trim();
const backHref = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
const buttons = (document: Document) =>
  [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
const rowsOf = async (path: string) =>
  [...(await page(path)).querySelectorAll('.govuk-summary-list__row')].map(row => ({
    key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
    value: row.querySelector('.govuk-summary-list__value')?.textContent?.trim(),
    href: row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
  }));
const circumstancesStatus = async () =>
  text((await app.get(claimPath('task-list'))).text).match(
    /Circumstances (Available|In progress|Done|Not available yet)/
  )?.[1];

describe('Circumstances', () => {
  it('explains what is asked, offers Continue and Cancel, and goes back to the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const document = await page(claimPath('circumstances'));
    expect(document.title).toMatch(/^Circumstances – /);
    expect(heading(document)).toBe('Circumstances');
    const body = text(document.body.innerHTML);
    expect(body).toContain('You will now be asked questions about:');
    expect(body).toContain(
      'This information will be used by the judge to understand each party’s financial and personal situation.'
    );
    expect(body).toContain('The defendants will be able to see your answers.');
    expect([...document.querySelectorAll('main li')].map(li => li.textContent?.trim())).toEqual([
      'the defendants’ circumstances',
      'your circumstances',
    ]);
    expect(buttons(document)).toEqual(['Continue']);
    expect(text(document.body.innerHTML)).toContain('Cancel');
    expect(backHref(document)).toBe(claimPath('task-list'));
  });

  it('goes on to the defendants’ circumstances', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    expect((await app.post(claimPath('circumstances'), {})).location).toBe(
      `${claimPath('defendant-circumstances')}?nav=1`
    );
  });
});

describe('the defendants’ circumstances', () => {
  it('asks an optional answer of up to 950 characters, with Save and continue and Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const document = await page(claimPath('defendant-circumstances'));
    expect(document.title).toMatch(/^The defendants’ circumstances – /);
    expect(heading(document)).toBe('Provide information about the defendants’ circumstances (optional)');
    expect(text(document.body.innerHTML)).toContain(
      'If you have any information about the defendants’ circumstances that you think the court should be aware of, you can share it here.'
    );
    expect(document.querySelector('.govuk-character-count')?.getAttribute('data-maxlength')).toBe('950');
    expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
    expect(backHref(document)).toContain(claimPath('circumstances'));
  });

  it('saves the answer, goes on to the claimant’s circumstances and shows the answer again', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const saved = await app.post(claimPath('defendant-circumstances'), {
      defendantCircumstances: 'The tenant has lost their job',
    });
    expect(saved.location).toBe(`${claimPath('claimant-circumstances')}?nav=1`);
    expect(storedClaim().defendantCircumstances?.defendantCircumstancesInfo).toBe('The tenant has lost their job');
    expect((await page(claimPath('defendant-circumstances'))).querySelector('textarea')?.textContent).toContain(
      'The tenant has lost their job'
    );
  });

  it('counts an empty answer as answered, and goes on', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const saved = await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: '' });
    expect(saved.location).toBe(`${claimPath('claimant-circumstances')}?nav=1`);
    expect(storedClaim().defendantCircumstances?.defendantCircumstancesInfo).toBe('');
    expect(storedClaim().defendantCircumstancesAnswered).toBe('YES');
  });

  it('does not answer the page on Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: '', action: 'saveForLater' });
    expect(storedClaim().defendantCircumstancesAnswered).toBeUndefined();
  });

  it('refuses more than 950 characters and emoji', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const tooLong = await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: 'a'.repeat(951) });
    expect(text(tooLong.text)).toContain('Must be 950 characters or less');
    const emoji = await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: 'Fine 😀' });
    expect(text(emoji.text)).toContain(
      'The defendants’ circumstances must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
    );
    expect(storedClaim().circumstances).toBeUndefined();
  });
});

describe('your circumstances', () => {
  it('asks an optional answer of up to 950 characters, going back to the defendants’ circumstances', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const document = await page(claimPath('claimant-circumstances'));
    expect(document.title).toMatch(/^Your circumstances – /);
    expect(heading(document)).toBe('Provide information about your circumstances (optional)');
    expect(text(document.body.innerHTML)).toContain(
      'You can ask the court to take financial or other information into account when making its decision whether or not to grant an order for possession.'
    );
    expect(document.querySelector('.govuk-character-count')?.getAttribute('data-maxlength')).toBe('950');
    expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
    expect(backHref(document)).toContain(claimPath('defendant-circumstances'));
  });

  it('saves the answer, goes on to check your answers and shows the answer again', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const saved = await app.post(claimPath('claimant-circumstances'), {
      claimantCircumstances: 'I rely on the rent to pay my mortgage',
    });
    expect(saved.location).toBe(`${claimPath('situation-cya')}?nav=1`);
    expect(storedClaim().claimantCircumstances?.claimantCircumstancesDetails).toBe(
      'I rely on the rent to pay my mortgage'
    );
    expect((await page(claimPath('claimant-circumstances'))).querySelector('textarea')?.textContent).toContain(
      'I rely on the rent to pay my mortgage'
    );
  });

  it('counts an empty answer as answered, and goes on', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const saved = await app.post(claimPath('claimant-circumstances'), { claimantCircumstances: '' });
    expect(saved.location).toBe(`${claimPath('situation-cya')}?nav=1`);
    expect(storedClaim().claimantCircumstances?.claimantCircumstancesDetails).toBe('');
    expect(storedClaim().claimantCircumstancesAnswered).toBe('YES');
  });

  it('refuses more than 950 characters', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const tooLong = await app.post(claimPath('claimant-circumstances'), { claimantCircumstances: 'a'.repeat(951) });
    expect(text(tooLong.text)).toContain('Must be 950 characters or less');
  });
});

describe('the circumstances check your answers page', () => {
  const BOTH_BLANK = {
    defendantCircumstances: { defendantCircumstancesInfo: '' },
    claimantCircumstances: { claimantCircumstancesDetails: '' },
  } as const;
  const BOTH_ANSWERED = { defendantCircumstancesAnswered: 'YES', claimantCircumstancesAnswered: 'YES' } as const;
  const ANSWERED = {
    ...STARTED,

    defendantCircumstances: { defendantCircumstancesInfo: 'The tenant has lost their job' },
    claimantCircumstances: { claimantCircumstancesDetails: '' },
    ...BOTH_ANSWERED,
  };

  it('shows a Circumstances card with each answer and a Change link to its page', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED);
    const document = await page(claimPath('situation-cya'));
    expect(document.title).toMatch(/^Check your answers – /);
    expect(heading(document)).toBe('Check your answers');
    expect(document.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Circumstances');
    const rows = await rowsOf(claimPath('situation-cya'));
    expect(rows.map(row => [row.key, row.value, row.href?.split('?')[0]])).toEqual([
      [
        'Provide information about the defendants’ circumstances (optional)',
        'The tenant has lost their job',
        claimPath('defendant-circumstances'),
      ],
      ['Provide information about your circumstances (optional)', 'Not answered', claimPath('claimant-circumstances')],
    ]);
    expect(backHref(document)).toContain(claimPath('claimant-circumstances'));
  });

  it('says Not answered for a page that was never continued from', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...STARTED, defendantCircumstances: { defendantCircumstancesInfo: 'Half written' } });
    const rows = await rowsOf(claimPath('situation-cya'));
    expect(rows.map(row => row.value)).toEqual(['Half written', 'Not answered']);
  });

  it('keeps the section Done when Save for later is pressed on a blank answered page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...STARTED,
      ...BOTH_BLANK,
      ...BOTH_ANSWERED,
      confirmedSections: ['situation-cya'],
    });
    expect(await circumstancesStatus()).toBe('Done');
    await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: '', action: 'saveForLater' });
    expect(await circumstancesStatus()).toBe('Done');
  });

  it('returns to the task list on Save and continue, and marks the section Done', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED);
    expect(await circumstancesStatus()).toBe('In progress');
    const continued = await app.post(claimPath('situation-cya'), {});
    expect(continued.location).toBe(claimPath('task-list'));
    expect(storedClaim().confirmedSections).toContain('situation-cya');
    expect(await circumstancesStatus()).toBe('Done');
  });

  it('is not done until both questions are answered and the summary is continued from', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...STARTED, ...BOTH_BLANK, ...BOTH_ANSWERED });
    expect(await circumstancesStatus()).toBe('In progress');
    givenClaim({
      ...STARTED,
      defendantCircumstances: { defendantCircumstancesInfo: '' },
      defendantCircumstancesAnswered: 'YES',
      confirmedSections: ['situation-cya'],
    });
    expect(await circumstancesStatus()).toBe('In progress');
    givenClaim({
      ...STARTED,
      ...BOTH_BLANK,
      ...BOTH_ANSWERED,
      confirmedSections: ['situation-cya'],
    });
    expect(await circumstancesStatus()).toBe('Done');
  });

  it('is reachable from the task list while the earlier sections are not built', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    expect(await circumstancesStatus()).toBe('Available');
  });
});
