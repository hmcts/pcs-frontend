/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, ccd } from './makeAClaimHarness';

const PROPERTY = {
  'property-addressLine1': '15 Garden Drive',
  'property-town': 'Luton',
  'property-postcode': 'LU1 1AB',
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

let app: TestApp;
afterEach(() => app?.close());

describe('with the journey switched off', () => {
  beforeEach(async () => {
    app = await bootMakeAClaim({ enabled: false });
  });

  it.each([
    '/make-a-claim',
    '/make-a-claim/claimant-type',
    '/make-a-claim/not-private-landlord',
    '/make-a-claim/trespass',
    '/make-a-claim/trespass-ineligible',
    '/make-a-claim/property-address',
    '/make-a-claim/property-country',
    '/make-a-claim/property-ineligible',
    '/make-a-claim/property-no-court',
  ])('does not exist at %s', async path => {
    expect((await app.get(path)).status).toBe(404);
  });

  it('refuses posts too', async () => {
    expect((await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' })).status).toBe(404);
  });
});

describe('before a claim exists', () => {
  it('lets anyone read the start page and answer the claimant type, then asks them to sign in', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    const start = await app.get('/make-a-claim');
    expect(start.status).toBe(200);
    expect(text(start.text)).toContain('Make a property possession claim online');

    const answered = await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    expect(answered.location).toBe('/make-a-claim/trespass');
    expect((await app.get('/make-a-claim/trespass')).location).toBe('/login');
  });

  it('shows the claim fee from the fees register, asked for with only the service token', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    ccd.claimIssueFee = { amount: '404.00', code: 'FEE0412', version: 4 };
    const start = text((await app.get('/make-a-claim')).text);
    expect(start).toContain('It costs £404 to make a claim. You can pay using a debit or credit card.');
    expect(ccd.claimIssueFeeRequests).toEqual(['Bearer s2s-token']);
  });

  it('shows pence when the fee is not a whole number of pounds', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    ccd.claimIssueFee = { amount: '404.50', code: 'FEE0412', version: 5 };
    expect(text((await app.get('/make-a-claim')).text)).toContain('It costs £404.50 to make a claim.');
  });

  it('asks the fees register on every visit', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    await app.get('/make-a-claim');
    ccd.claimIssueFee = { amount: '500.00', code: 'FEE0412', version: 5 };
    expect(text((await app.get('/make-a-claim')).text)).toContain('It costs £500 to make a claim.');
    expect(ccd.claimIssueFeeRequests).toHaveLength(2);
  });

  it('shows no amount, and still the page, when the fee cannot be looked up', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    ccd.claimIssueFee = 503;
    const start = await app.get('/make-a-claim');
    expect(start.status).toBe(200);
    const shown = text(start.text);
    expect(shown).toContain('There is a fee to make a claim. You can pay using a debit or credit card.');
    expect(shown).not.toContain('£');
    expect(shown).toContain('Start now');
  });

  it('shows the Welsh text, and tries again after a failed lookup', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    ccd.claimIssueFee = 503;
    await app.get('/make-a-claim');
    ccd.claimIssueFee = { amount: '404.00', code: 'FEE0412', version: 4 };
    expect(text((await app.get('/make-a-claim?lang=cy')).text)).toContain(
      'cyIt costs £404 to make a claim. You can pay using a debit or credit card.'
    );
  });

  it('turns away claimants who are not private landlords', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    const answered = await app.post('/make-a-claim/claimant-type', { claimantType: 'MORTGAGE_LENDER' });
    expect(answered.location).toBe('/make-a-claim/not-private-landlord');
    expect(text((await app.get('/make-a-claim/not-private-landlord')).text)).toContain('Only private landlords');
  });

  it('turns away claims against trespassers', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    expect((await app.post('/make-a-claim/trespass', { isTrespass: 'yes' })).location).toBe(
      '/make-a-claim/trespass-ineligible'
    );
    expect(text((await app.get('/make-a-claim/trespass-ineligible')).text)).toContain('form N5');
  });

  it('asks the Wales claimant type of a cross-border property in Wales', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED', legislativeCountries: ['England', 'Wales'] };
    await app.post('/make-a-claim/property-address', PROPERTY);
    ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
    expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'Wales' })).location).toBe(
      '/make-a-claim/wales-claimant-type'
    );
  });

  it('asks for the property address with the finder label, hint and manual link the design shows', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    const body = text((await app.get('/make-a-claim/property-address')).text);
    expect(body).toContain('Enter address details Enter a UK postcode');
    expect(body).toContain('Enter address manually');
  });

  it('explains that no court was found for the postcode', async () => {
    app = await bootMakeAClaim();
    const page = new JSDOM((await app.get('/make-a-claim/property-no-court')).text).window.document;

    expect(page.title).toMatch(/^You cannot use this service –/);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('You cannot use this service');
    expect(
      [...page.querySelectorAll('main p.govuk-body')].slice(0, 2).map(p => p.textContent?.replace(/\s+/g, ' ').trim())
    ).toEqual([
      'We cannot find the court that deals with claims for this property’s postcode.',
      'Check the postcode you entered is correct. If it is, contact us for help.',
    ]);
    const exit = page.querySelector('main a.govuk-button');
    expect(exit?.textContent?.trim()).toBe('Close and return to the GOV.UK homepage');
    expect(exit?.getAttribute('href')).toBe('https://www.gov.uk');
  });

  it('explains that only a property in England or Wales can be claimed for', async () => {
    app = await bootMakeAClaim();
    const page = new JSDOM((await app.get('/make-a-claim/property-ineligible')).text).window.document;

    expect(page.title).toMatch(/^You cannot use this service –/);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('You cannot use this service');
    const paragraphs = [...page.querySelectorAll('main p.govuk-body')].map(p =>
      p.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(paragraphs.slice(0, 2)).toEqual([
      'You can only make a possession claim against a property in England or Wales using this service.',
      'If your property is in Scotland you can use your local sheriff court (opens in new tab). There’s a different process in Northern Ireland (opens in new tab).',
    ]);
    expect(
      [...page.querySelectorAll('main p.govuk-body a[target="_blank"]')].slice(0, 2).map(a => a.textContent)
    ).toEqual([
      'your local sheriff court (opens in new tab)',
      'a different process in Northern Ireland (opens in new tab)',
    ]);
    const exit = page.querySelector('main a.govuk-button');
    expect(exit?.textContent?.trim()).toBe('Close and return to the GOV.UK homepage');
    expect(exit?.getAttribute('href')).toBe('https://www.gov.uk');
  });

  describe('checking the property as soon as the claimant gives it', () => {
    const giveProperty = async (): Promise<string | undefined> => {
      await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      return (await app.post('/make-a-claim/property-address', PROPERTY)).location;
    };

    it.each([
      [{ status: 'ELIGIBLE', legislativeCountry: 'England' }, '/make-a-claim/who-is-claiming'],
      [{ status: 'ELIGIBLE', legislativeCountry: 'Wales' }, '/make-a-claim/wales-claimant-type'],
      [{ status: 'NOT_ENGLAND_OR_WALES' }, '/make-a-claim/property-ineligible'],
      [{ status: 'NO_COURT' }, '/make-a-claim/property-no-court'],
      [{ status: 'LEGISLATIVE_COUNTRY_REQUIRED' }, '/make-a-claim/property-country'],
    ])('sends a property pcs-api finds %j to %s', async (eligibility, page) => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = eligibility;
      expect(await giveProperty()).toBe(page);
      expect(ccd.eligibilityChecks).toEqual([{ postcode: 'LU1 1AB' }]);
    });

    it('has an empty, hidden error summary for the address finder to show its errors in', async () => {
      app = await bootMakeAClaim();
      await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      const summary = new JSDOM((await app.get('/make-a-claim/property-address')).text).window.document.querySelector(
        '.govuk-error-summary'
      );
      expect(summary?.hasAttribute('hidden')).toBe(true);
      expect(summary?.querySelector('.govuk-error-summary__title')?.textContent?.trim()).toBe('There is a problem');
      expect(summary?.querySelectorAll('.govuk-error-summary__list li')).toHaveLength(0);
    });

    it('stops the claimant on the error page when the check fails', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = 503;
      await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      const response = await app.post('/make-a-claim/property-address', PROPERTY);
      expect(response.location).toBeUndefined();
      expect(response.status).toBeGreaterThanOrEqual(500);
    });

    it('checks a cross-border property again once the claimant says it is in England', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
      await giveProperty();
      ccd.propertyEligibility = { status: 'NO_COURT' };
      expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'England' })).location).toBe(
        '/make-a-claim/property-no-court'
      );
      expect(ccd.eligibilityChecks[1]).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'England' });
    });

    it('asks who is claiming after an eligible cross-border property in England', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
      expect(await giveProperty()).toBe('/make-a-claim/property-country');
      expect((await app.get('/make-a-claim/property-country')).status).toBe(200);
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
      expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'England' })).location).toBe(
        '/make-a-claim/who-is-claiming'
      );
    });

    describe('a cross-border property that pcs-api lists the countries of', () => {
      const country = '/make-a-claim/property-country';
      const givenCountries = async (legislativeCountries: string[]) => {
        ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED', legislativeCountries };
        expect(await giveProperty()).toBe(country);
      };
      const radios = (html: string) =>
        [...new JSDOM(html).window.document.querySelectorAll('input[name="legislativeCountry"]')].map(
          input => (input as HTMLInputElement).value
        );

      it('asks for those countries, in that order', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['England', 'Scotland']);
        const html = (await app.get(country)).text;
        const document = new JSDOM(html).window.document;
        expect(document.title).toMatch(/^Is the property in England or Scotland\? –/);
        expect(document.querySelector('h1')?.textContent?.trim()).toBe('Is the property in England or Scotland?');
        expect(text(html)).toContain('The postcode you gave covers an area on both sides of the border');
        expect(radios(html)).toEqual(['England', 'Scotland']);
        expect(text(html)).toContain('Scotland');
      });

      it('lists more than two as A, B or C', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['Wales', 'England', 'Scotland']);
        const html = (await app.get(country)).text;
        expect(new JSDOM(html).window.document.querySelector('h1')?.textContent?.trim()).toBe(
          'Is the property in Wales, England or Scotland?'
        );
        expect(radios(html)).toEqual(['Wales', 'England', 'Scotland']);
      });

      it('follows the country pcs-api finds, not the answer, for a postcode that is not on a border', async () => {
        app = await bootMakeAClaim();
        ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
        expect(await giveProperty()).toBe('/make-a-claim/wales-claimant-type');
        expect((await app.post(country, { legislativeCountry: 'England' })).location).toBe(
          '/make-a-claim/wales-claimant-type'
        );
      });

      it('keeps the countries to choose between when the check fails', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['England', 'Scotland']);
        ccd.propertyEligibility = 503;
        expect((await app.post(country, { legislativeCountry: 'England' })).status).toBeGreaterThanOrEqual(500);
        expect(radios((await app.get(country)).text)).toEqual(['England', 'Scotland']);
      });

      it('asks for England or Wales when pcs-api gives no list', async () => {
        app = await bootMakeAClaim();
        ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
        await giveProperty();
        const html = (await app.get(country)).text;
        expect(new JSDOM(html).window.document.querySelector('h1')?.textContent?.trim()).toBe(
          'Is the property in England or Wales?'
        );
        expect(radios(html)).toEqual(['England', 'Wales']);
      });

      it('asks for an answer, and for one of the countries offered', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['England', 'Scotland']);
        const unanswered = await app.post(country, {});
        expect(text(unanswered.text)).toContain('Select which country the property is in');
        const notOffered = await app.post(country, { legislativeCountry: 'Wales' });
        expect(notOffered.location).toBeUndefined();
        expect(text(notOffered.text)).toContain('Select which country the property is in');
        expect(radios(notOffered.text)).toEqual(['England', 'Scotland']);
        expect(ccd.eligibilityChecks).toHaveLength(1);
      });

      it('sends a choice outside England and Wales to the property ineligible page', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['England', 'Scotland']);
        ccd.propertyEligibility = { status: 'NOT_ENGLAND_OR_WALES' };
        expect((await app.post(country, { legislativeCountry: 'Scotland' })).location).toBe(
          '/make-a-claim/property-ineligible'
        );
        expect(ccd.eligibilityChecks[1]).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'Scotland' });
      });

      it('carries on for England', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['England', 'Scotland']);
        ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
        expect((await app.post(country, { legislativeCountry: 'England' })).location).toBe(
          '/make-a-claim/who-is-claiming'
        );
        expect(ccd.eligibilityChecks[1]).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'England' });
      });
    });

    it('checks a cross-border property again in Wales, then asks the Wales claimant type', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
      await giveProperty();
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
      expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'Wales' })).location).toBe(
        '/make-a-claim/wales-claimant-type'
      );
      expect(ccd.eligibilityChecks[1]).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'Wales' });
    });

    it('sends a Scottish property to the property ineligible page', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'NOT_ENGLAND_OR_WALES' };
      await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      const given = await app.post('/make-a-claim/property-address', {
        'property-addressLine1': '1 Union Street',
        'property-town': 'Aberdeen',
        'property-postcode': 'AB10 1XG',
      });
      expect(given.location).toBe('/make-a-claim/property-ineligible');
      expect(ccd.eligibilityChecks).toEqual([{ postcode: 'AB10 1XG' }]);
    });

    it('takes a property in England whose court is not in the pilot', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
      await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      const given = await app.post('/make-a-claim/property-address', {
        'property-addressLine1': '1 Oxford Road',
        'property-town': 'Manchester',
        'property-postcode': 'M13 9PL',
      });
      expect(given.location).toBe('/make-a-claim/who-is-claiming');
    });
  });
});
