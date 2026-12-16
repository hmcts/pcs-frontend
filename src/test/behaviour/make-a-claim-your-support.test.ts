/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import {
  CASE_REFERENCE,
  type TestApp,
  bootMakeAClaim,
  ccd,
  claimPath,
  givenClaim,
  storedClaim,
} from './makeAClaimHarness';

const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' };

const CLAIMANT = {
  clientClaimantType: 'INDIVIDUAL',
  firstName: 'Billy',
  lastName: 'Wright',
  address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
  emailAddress: 'pl-0001@example.test',
  contactByPhone: 'NO',
  contactByText: 'NO',
};

const SUPPORT_FLAGS = {
  partyName: 'Billy Wright',
  roleOnCase: 'Claimant',
  details: [
    {
      id: 'flag-1',
      value: {
        name: 'Step free / wheelchair access',
        name_cy: 'Step free / wheelchair access',
        status: 'Requested',
        flagCode: 'RA0019',
        path: [{ id: 'p1', value: 'Party' }],
      },
    },
  ],
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

function buttons(html: string): string[] {
  return [...new JSDOM(html).window.document.querySelectorAll('main button')].map(
    button => button.textContent?.trim() ?? ''
  );
}

let app: TestApp;
afterEach(() => app?.close());

describe('the hand-off to Your Support', () => {
  const CLAIM = { eligibility: ELIGIBILITY, claimant: CLAIMANT };

  it('shows the support page with its two choices when Your Support is on', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('your-support'))).text;
    const page = text(html);
    expect(page).toContain('Tell us if you need support');
    expect(page).toContain('Examples:');
    expect(buttons(html)).toEqual(['Continue to the questions', 'I do not need any support at this time']);
  });

  it('shows the support page content word for word, with the find a court link opening in a new tab (AC01 to AC03)', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('your-support'))).text;
    const document = new JSDOM(html).window.document;
    const main = document.querySelector('main');
    // Read the text from the DOM (a <br> counts as a space) rather than stripping tags with a regex.
    const clean = (node: Element) => {
      const copy = node.cloneNode(true) as Element;
      copy.querySelectorAll('br').forEach(br => br.replaceWith(' '));
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
    };
    expect(document.title).toMatch(/^Tell us if you need support – /);
    expect([...document.querySelectorAll('h1')].map(clean)).toEqual(['Tell us if you need support']);
    expect([...(main?.querySelectorAll('form') ?? [])]).toHaveLength(1);
    const form = main?.querySelector('form');
    const content = [...(main?.querySelectorAll('.govuk-grid-column-two-thirds > :is(h2, p, ul)') ?? [])].filter(
      node => !form?.contains(node)
    );
    expect(content.map(node => `${node.tagName.toLowerCase()}: ${clean(node)}`)).toEqual([
      'h2: Asking for a reasonable adjustment',
      'p: Some people need support to access information and use our services. We call this a reasonable adjustment.',
      'p: Examples:',
      'ul: step-free access to the court bringing support with you to the hearing, like an assistance dog documents in an alternative format, like large print regular breaks during a hearing to make you feel more comfortable',
      'p: You can ask for a reasonable adjustment now by selecting ‘Continue to the questions’, or at any time during your case by selecting ‘Your support’ from your case overview.',
      'p: Once you’ve submitted your request for support, it’ll be reviewed by the court or a judge. We’ll keep you updated on the status of the request in your account. If we need more information we’ll contact you by the preferred method you’ve already chosen.',
      'h2: Asking for something else',
      'p: You must contact the court directly to ask for something else for you or someone else who’s coming to court to support you.',
      'p: Other support includes:',
      'ul: communication and documents in Welsh or to speak Welsh at your hearing a language interpreter special measures, like giving evidence in private, because you’re vulnerable',
      'h2: Contact the court by email',
      'p: Use the find a court or tribunal service (opens in new tab) to get your local court’s email address. If you do not know the name of your local court, select the ‘Money’ category and then the ‘Housing’ category to find it.',
      'h2: Contact the court by telephone',
      'p: 0300 123 7050 Monday to Friday, 8.30am to 5pm.',
      'p: Find out about call charges (opens in new tab).',
    ]);
    const link = [...(main?.querySelectorAll('a') ?? [])].find(
      a => clean(a) === 'find a court or tribunal service (opens in new tab)'
    );
    expect(link?.getAttribute('href')).toBe('https://www.gov.uk/find-court-tribunal');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
  });

  it('has a Back link to the general application question', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('your-support'))).text;
    const back = new JSDOM(html).window.document.querySelector('.govuk-back-link')?.getAttribute('href');
    expect(back).toMatch(new RegExp(`^${claimPath('general-application')}`));
  });

  it('offers only the skip button when Your Support is off', async () => {
    app = await bootMakeAClaim();
    givenClaim(CLAIM);
    const page = await app.get(claimPath('your-support'));
    expect(buttons(page.text)).toEqual(['I do not need any support at this time']);
  });

  it('sends the claimant to Your Support with the case as the correlation id and a way back', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim({ ...CLAIM, supportFlags: SUPPORT_FLAGS });
    const answered = await app.post(claimPath('your-support'), { choice: 'continue' });
    expect(answered.location).toBe('https://cui-ra.test/start');
    expect(ccd.cuiRaRequests).toHaveLength(1);
    expect(ccd.cuiRaRequests[0]).toMatchObject({
      correlationId: CASE_REFERENCE,
      hmctsServiceId: 'AAA3',
      masterFlagCode: 'RA0001',
      existingFlags: { partyName: 'Billy Wright', roleOnCase: 'Claimant' },
    });
    expect(ccd.cuiRaRequests[0].callbackUrl).toMatch(
      new RegExp(`/case/${CASE_REFERENCE}/make-a-claim/reasonable-adjustments/callback/:id$`)
    );
    expect((ccd.cuiRaRequests[0].existingFlags as { details: unknown[] }).details).toHaveLength(1);
  });

  it('goes on to the language used without Your Support when no support is needed and PCQ is off', async () => {
    app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('your-support'), { choice: 'skip' });
    expect(answered.location).toBe(claimPath('language-used'));
    expect(ccd.cuiRaRequests).toEqual([]);
  });

  it('offers the equality questions next when PCQ is on and up', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim(CLAIM);
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(
      claimPath('equality-and-diversity')
    );
  });

  it('does not offer the equality questions when PCQ is down', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim(CLAIM);
    ccd.pcqStatus = 'DOWN';
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
  });

  it('offers the equality questions again after Skip or leaving PCQ part way, and not once completed', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim({ ...CLAIM, pcqId: 'reserved' });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(
      claimPath('equality-and-diversity')
    );
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'SKIP' });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(
      claimPath('equality-and-diversity')
    );
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
  });

  it('goes on to the language used when the equality questions were completed', async () => {
    app = await bootMakeAClaim({ flags: { 'release-1.3-enabled': true, 'cui-pcq-enabled': true } });
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
    expect((await app.post(claimPath('your-support'), { choice: 'skip' })).location).toBe(claimPath('language-used'));
  });

  describe('Back on the language used', () => {
    const FLAGS = { 'release-1.3-enabled': true, 'cui-pcq-enabled': true };
    const backHref = (html: string) =>
      new JSDOM(html).window.document.querySelector('.govuk-back-link')?.getAttribute('href');
    const backOnPage = async () => backHref((await app.get(claimPath('language-used'))).text);
    const backOnError = async () => {
      const res = await app.post(claimPath('language-used'), {});
      expect(res.status).toBe(400);
      return backHref(res.text);
    };

    it('goes back to Your Support when PCQ is off', async () => {
      app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
      givenClaim(CLAIM);
      expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('your-support')}`));
    });

    it('goes back to the equality questions when PCQ is up and they are not completed', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      for (const answers of [{}, { pcqId: 'reserved' }, { equalityQuestionsChoice: 'SKIP' }]) {
        givenClaim({ ...CLAIM, ...answers });
        expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('equality-and-diversity')}`));
      }
    });

    it('goes back to Your Support when PCQ is down, whether or not they skipped', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqStatus = 'DOWN';
      for (const answers of [{}, { equalityQuestionsChoice: 'SKIP' }]) {
        givenClaim({ ...CLAIM, ...answers });
        expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('your-support')}`));
      }
    });

    it('goes back to Your Support once PCQ was completed, without a health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
      expect(await backOnPage()).toMatch(new RegExp(`^${claimPath('your-support')}`));
      // A recorded choice short-circuits before PCQ is asked about its health.
      expect(ccd.pcqHealthChecks).toBe(0);
    });

    it('checks PCQ once to render the page, and not at all on a save that goes on', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, equalityQuestionsChoice: 'SKIP' });
      await app.get(claimPath('language-used'));
      expect(ccd.pcqHealthChecks).toBe(1);
      ccd.pcqHealthChecks = 0;
      const saved = await app.post(claimPath('language-used'), { languageUsed: 'ENGLISH' });
      expect(saved.status).toBe(303);
      expect(ccd.pcqHealthChecks).toBe(0);
    });

    it('keeps the Back link rule when the page is shown again with an error', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, equalityQuestionsChoice: 'SKIP' });
      expect(await backOnError()).toMatch(new RegExp(`^${claimPath('equality-and-diversity')}`));
      ccd.pcqStatus = 'DOWN';
      expect(await backOnError()).toMatch(new RegExp(`^${claimPath('your-support')}`));
    });
  });

  describe('on return from Your Support', () => {
    const callback = (id = 'payload-1') => `/case/${CASE_REFERENCE}/make-a-claim/reasonable-adjustments/callback/${id}`;
    const flags = {
      replacementFlags: {
        partyName: 'Billy Wright',
        roleOnCase: 'Claimant',
        details: [
          {
            id: 'flag-1',
            value: { name: 'Step free / wheelchair access', status: 'Requested', path: [{ name: 'Party' }] },
          },
        ],
      },
    };

    it('keeps the flags with the claim and carries on to the next page', async () => {
      app = await bootMakeAClaim({
        flags: { 'cui-your-support-enabled': true, 'release-1.3-enabled': true, 'cui-pcq-enabled': true },
      });
      givenClaim(CLAIM);
      ccd.cuiRaPayload = { action: 'submit', correlationId: CASE_REFERENCE, ...flags };
      const returned = await app.get(callback());
      expect(returned.location).toBe(claimPath('equality-and-diversity'));
      expect(storedClaim().claimant).toEqual(CLAIM.claimant);
      expect(storedClaim().supportFlags).toEqual({
        partyName: 'Billy Wright',
        roleOnCase: 'Claimant',
        details: [
          {
            id: 'flag-1',
            value: {
              name: 'Step free / wheelchair access',
              status: 'Requested',
              path: [{ value: 'Party' }],
            },
          },
        ],
      });
    });

    it('saves nothing when the claimant cancels, or the payload is for another case', async () => {
      app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
      givenClaim(CLAIM);
      ccd.cuiRaPayload = { action: 'cancel', correlationId: CASE_REFERENCE, ...flags };
      expect((await app.get(callback())).location).toBe(claimPath('language-used'));
      ccd.cuiRaPayload = { action: 'submit', correlationId: '1111111111111111', ...flags };
      expect((await app.get(callback())).location).toBe(claimPath('language-used'));
      expect(storedClaim().supportFlags).toBeUndefined();
      expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
      expect(storedClaim().pcqId).toBeUndefined();
      expect(storedClaim().languageUsed).toBeUndefined();
    });

    it('goes to the Your Support error page when Your Support cannot say what was answered', async () => {
      app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
      givenClaim(CLAIM);
      ccd.cuiRaPayloadFails = true;
      const returned = await app.get(callback());
      expect(returned.location).toBe(claimPath('your-support-error'));
      expect(storedClaim().supportFlags).toBeUndefined();
      expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
      expect(storedClaim().pcqId).toBeUndefined();
      expect(storedClaim().languageUsed).toBeUndefined();
      const error = await app.get(claimPath('your-support-error'));
      expect(error.status).toBe(200);
      expect(text(error.text)).toContain('There was a problem with the support questions. Try again.');
      expect(error.text).toContain(`href="${claimPath('language-used')}"`);
      expect(new JSDOM(error.text).window.document.querySelector('main a.govuk-button')?.getAttribute('href')).toBe(
        claimPath('your-support')
      );
    });

    it('saves the flags again on the draft as it now is when another tab saved first', async () => {
      app = await bootMakeAClaim({ flags: { 'cui-your-support-enabled': true } });
      givenClaim(CLAIM);
      ccd.cuiRaPayload = { action: 'submit', correlationId: CASE_REFERENCE, ...flags };
      ccd.changeDraftBeforeNextSave = true;
      const returned = await app.get(callback());
      expect(returned.location).toBe(claimPath('language-used'));
      expect(storedClaim().supportFlags.details).toHaveLength(1);
      expect(storedClaim().claimant.lastName).toBe('Changed in another tab');
      expect(ccd.cuiRaPayloadFetches).toBe(1);
    });
  });
});

describe('the hand-off to the PCQ equality questions', () => {
  const CLAIM = { eligibility: ELIGIBILITY, claimant: CLAIMANT };
  const FLAGS = { 'release-1.3-enabled': true, 'cui-pcq-enabled': true };

  it('shows the equality page with its two choices', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('equality-and-diversity'))).text;
    expect(text(html)).toContain('These are optional questions about you');
    expect(buttons(html)).toEqual(['Continue to the questions', 'I do not want to answer these questions']);
  });

  describe('when the page is opened by URL', () => {
    it('goes on to the language used when PCQ is down', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim(CLAIM);
      ccd.pcqStatus = 'DOWN';
      expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
    });

    it('goes on to the language used when PCQ is off', async () => {
      app = await bootMakeAClaim();
      givenClaim(CLAIM);
      expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
    });

    it('goes on once PCQ was handed off, without a health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
      ccd.pcqHealthChecks = 0;
      expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
      expect(ccd.pcqHealthChecks).toBe(0);
    });

    it('shows Continue when PCQ is up, after one health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      givenClaim(CLAIM);
      ccd.pcqHealthChecks = 0;
      const page = await app.get(claimPath('equality-and-diversity'));
      expect(buttons(page.text)).toContain('Continue to the questions');
      expect(ccd.pcqHealthChecks).toBe(1);
    });
  });

  it('hands the claimant to PCQ with the case, a reserved id and the way back, and records that it did', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    const url = new URL(answered.location ?? '');
    expect(url.origin + url.pathname).toBe(`${process.env.PCQ_URL}/service-endpoint`);
    const params = url.searchParams;
    expect(params.get('serviceId')).toBe('PCS');
    expect(params.get('actor')).toBe('APPLICANT');
    expect(params.get('partyId')).toBe('landlord-uid');
    expect(params.get('ccdCaseId')).toBe(CASE_REFERENCE);
    expect(params.get('returnUrl')).toMatch(
      new RegExp(`/case/${CASE_REFERENCE}/make-a-claim/language-used\\?pcqReturn=1$`)
    );
    expect(params.get('returnUrl')).not.toMatch(/^https?:/);
    for (const secure of ['token', 'authTag', 'iv', 'salt']) {
      expect(params.get(secure)).toBeTruthy();
    }
    // The id is reserved, and the questions are recorded as answered only once PCQ sends the claimant back
    expect(storedClaim().pcqId).toBe(params.get('pcqId'));
    expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
  });

  it('does not send the claimant to PCQ a second time', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().equalityQuestionsChoice).toBe('CONTINUE');
    expect(storedClaim().pcqId).toBe('reserved');
  });

  it('shows the equality page again after Skip, with both buttons, and hands them to PCQ if they now continue', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'SKIP' });
    const page = await app.get(claimPath('equality-and-diversity'));
    expect(page.status).toBe(200);
    expect(buttons(page.text)).toEqual(['Continue to the questions', 'I do not want to answer these questions']);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    const url = new URL(answered.location ?? '');
    expect(url.origin + url.pathname).toBe(`${process.env.PCQ_URL}/service-endpoint`);
    expect(storedClaim().pcqId).toBe(url.searchParams.get('pcqId'));
  });

  it('does not show the equality page again once PCQ was completed', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
    expect((await app.get(claimPath('equality-and-diversity'))).location).toBe(claimPath('language-used'));
  });

  it('sends a claimant who left PCQ part way back under the id already reserved', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, pcqId: 'reserved' });
    const page = await app.get(claimPath('equality-and-diversity'));
    expect(page.status).toBe(200);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    const url = new URL(answered.location ?? '');
    expect(url.origin + url.pathname).toBe(`${process.env.PCQ_URL}/service-endpoint`);
    expect(url.searchParams.get('pcqId')).toBe('reserved');
    expect(storedClaim().pcqId).toBe('reserved');
    expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
  });

  it('records the questions as answered when PCQ sends the claimant back, and shows the page without the marker', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, pcqId: 'reserved' });
    const returned = await app.get(`${claimPath('language-used')}?pcqReturn=1`);
    expect(returned.location).toBe(claimPath('language-used'));
    expect(storedClaim().equalityQuestionsChoice).toBe('CONTINUE');
    expect(storedClaim().pcqId).toBe('reserved');
  });

  it('goes on to the language used when the claimant declines, recording that they did', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'skip' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().equalityQuestionsChoice).toBe('SKIP');
    expect(storedClaim().pcqId).toBeUndefined();
  });

  it('keeps the PCQ choice when the claimant skips after already going to PCQ', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim({ ...CLAIM, equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'skip' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().equalityQuestionsChoice).toBe('CONTINUE');
    expect(storedClaim().pcqId).toBe('reserved');
  });

  it('carries on without recording an answer when PCQ is unavailable', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);
    ccd.pcqStatus = 'DOWN';
    const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
    expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
    expect(storedClaim().supportFlags).toBeUndefined();
    expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
    expect(storedClaim().pcqId).toBeUndefined();
    expect(storedClaim().languageUsed).toBeUndefined();
  });

  it('carries on to the language used, recording nothing, when the PCQ link cannot be built', async () => {
    app = await bootMakeAClaim({ flags: FLAGS });
    givenClaim(CLAIM);

    const spy = jest.spyOn(require('../../main/services/pcq/pcqLink'), 'pcqUrlFor').mockImplementation(() => {
      throw new Error('no token key');
    });
    try {
      const answered = await app.post(claimPath('equality-and-diversity'), { choice: 'continue' });
      expect(answered.status).toBe(303);
      expect(answered.location).toBe(`${claimPath('language-used')}?nav=1`);
      expect(storedClaim().supportFlags).toBeUndefined();
      expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
      expect(storedClaim().pcqId).toBeUndefined();
      expect(storedClaim().languageUsed).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the language used page', () => {
  const CLAIM = { eligibility: ELIGIBILITY, claimant: CLAIMANT };

  it('asks which language the claim was completed in, with its three options and hint (AC12)', async () => {
    app = await bootMakeAClaim();
    givenClaim(CLAIM);
    const html = (await app.get(claimPath('language-used'))).text;
    const document = new JSDOM(html).window.document;
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(
      'Which language did you use to complete this claim?'
    );
    expect(text(html)).toContain(
      'If someone else helped you to answer a question, ask them if they answered any questions in Welsh.'
    );
    expect([...document.querySelectorAll('main .govuk-radios__label')].map(label => label.textContent?.trim())).toEqual(
      ['English', 'Welsh', 'English and Welsh']
    );
  });

  it('saves the language and goes on to check your answers (AC13)', async () => {
    app = await bootMakeAClaim();
    givenClaim(CLAIM);
    const saved = await app.post(claimPath('language-used'), { languageUsed: 'ENGLISH' });
    expect(saved.location).toBe(`${claimPath('check-your-answers')}?nav=1`);
    expect(storedClaim().languageUsed).toBe('ENGLISH');
  });

  it('asks for an answer', async () => {
    app = await bootMakeAClaim();
    givenClaim(CLAIM);
    const unanswered = await app.post(claimPath('language-used'), {});
    expect(
      [...new JSDOM(unanswered.text).window.document.querySelectorAll('.govuk-error-summary__list a')].map(link =>
        link.textContent?.trim()
      )
    ).toEqual(['Select which language you used to complete this claim']);
    expect(storedClaim().supportFlags).toBeUndefined();
    expect(storedClaim().equalityQuestionsChoice).toBeUndefined();
    expect(storedClaim().pcqId).toBeUndefined();
    expect(storedClaim().languageUsed).toBeUndefined();
  });
});
