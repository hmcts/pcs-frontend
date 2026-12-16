/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { formatCaseReferenceForDisplay } from '../../main/utils/caseReference';

import {
  CASE_REFERENCE,
  type TestApp,
  bootMakeAClaim,
  ccd,
  claimPath,
  givenClaim,
  storedClaim,
} from './makeAClaimHarness';
import { withGrounds } from './makeAClaimHarness';

const PROPERTY = {
  'property-addressLine1': '15 Garden Drive',
  'property-town': 'Luton',
  'property-postcode': 'LU1 1AB',
};

/** The About you answers after the claimant's name, all answered, as they are saved on the claimant. */
const ABOUT_YOU_AFTER_NAME = {
  address: { AddressLine1: '1 Claimant Road', PostTown: 'Luton', PostCode: 'LU2 2CD' },
  contactByEmail: 'YES',
  emailAddress: 'pl-0001@example.test',
  contactByPhone: 'YES',
  phoneNumber: '07700 900 982',
  contactByText: 'NO',
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

let app: TestApp;
afterEach(() => app?.close());

const CHECK_YOUR_ANSWERS = '/make-a-claim/check-your-answers';

const NEED_HELP_WITH_FEES = '/make-a-claim/do-you-need-help-paying-the-fee';

/** Answers "Myself", then that no help is needed paying the fee, and gives where that goes: the check page. */
async function claimForMyself(): Promise<string | undefined> {
  await app.post('/make-a-claim/who-is-claiming', { whoIsClaiming: 'MYSELF' });
  return (await app.post(NEED_HELP_WITH_FEES, { helpWithFeesNeeded: 'no' })).location;
}

/** Answers "Myself" and the Help with Fees question, and continues from the check page, where the claim is created. */
async function confirmMyself(): Promise<string | undefined> {
  await claimForMyself();
  return (await app.post(CHECK_YOUR_ANSWERS, {})).location;
}

describe('with the journey switched off', () => {
  beforeEach(async () => {
    app = await bootMakeAClaim({ enabled: false });
    givenClaim({});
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
    '/make-a-claim/who-is-claiming',
    '/make-a-claim/solicitor-ineligible',
    '/make-a-claim/litigation-friend-ineligible',
    '/make-a-claim/agent-ineligible',
    CHECK_YOUR_ANSWERS,
    claimPath('eligible'),
    claimPath('task-list'),
  ])('does not exist at %s', async path => {
    expect((await app.get(path)).status).toBe(404);
  });

  it('refuses posts too', async () => {
    expect((await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' })).status).toBe(404);
    expect((await app.post(claimPath('eligible'), {})).status).toBe(404);
    expect(ccd.createRequests).toEqual([]);
  });
});

describe('before a claim exists', () => {
  it('lets anyone read the start page, then asks them to sign in for the first question', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    const start = await app.get('/make-a-claim');
    expect(start.status).toBe(200);
    expect(text(start.text)).toContain('Make a property possession claim online');
    const startNow = [...new JSDOM(start.text).window.document.querySelectorAll('a')].find(
      a => a.textContent?.trim() === 'Start now'
    );
    expect(startNow?.getAttribute('href')).toBe('/make-a-claim/trespass');

    expect((await app.get('/make-a-claim/trespass')).location).toBe('/login');
    expect((await app.get('/make-a-claim/claimant-type')).location).toBe('/login');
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
    app = await bootMakeAClaim();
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

  const answerUpToWhoIsClaiming = async () => {
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
  };
  const exitPage = async (path: string) => {
    const page = new JSDOM((await app.get(path)).text).window.document;
    return {
      title: page.title,
      heading: page.querySelector('h1')?.textContent?.trim(),
      paragraphs: [...page.querySelectorAll('main .govuk-grid-column-two-thirds p.govuk-body')].map(p =>
        p.textContent?.trim()
      ),
      links: [...page.querySelectorAll('main .govuk-grid-column-two-thirds a')].map(a => ({
        text: a.textContent?.trim(),
        href: a.getAttribute('href'),
        target: a.getAttribute('target'),
      })),
      back: page.querySelector('.govuk-back-link')?.getAttribute('href'),
    };
  };

  it('turns away a solicitor on a page of their own', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    expect((await app.post('/make-a-claim/who-is-claiming', { whoIsClaiming: 'SOLICITOR' })).location).toBe(
      '/make-a-claim/solicitor-ineligible'
    );
    const page = await exitPage('/make-a-claim/solicitor-ineligible');
    expect(page.title).toMatch(/^You cannot use this service –/);
    expect(page.heading).toBe('You cannot use this service');
    expect(page.paragraphs).toEqual(['Solicitors must make possession claims using MyHMCTS.']);
    expect(page.links).toEqual([
      { text: 'MyHMCTS', href: 'https://manage-case.platform.hmcts.net', target: null },
      { text: 'Close and return to GOV.UK', href: 'https://www.gov.uk', target: null },
    ]);
    expect(page.back).toBe('/make-a-claim/who-is-claiming');
    expect(ccd.createRequests).toEqual([]);
  });

  it('turns away a litigation friend on a page of their own', async () => {
    app = await bootMakeAClaim();
    await answerUpToWhoIsClaiming();
    expect((await app.post('/make-a-claim/who-is-claiming', { whoIsClaiming: 'LITIGATION_FRIEND' })).location).toBe(
      '/make-a-claim/litigation-friend-ineligible'
    );
    const page = await exitPage('/make-a-claim/litigation-friend-ineligible');
    expect(page.title).toMatch(/^You cannot use this service –/);
    expect(page.heading).toBe('You cannot use this service');
    expect(page.paragraphs).toEqual([
      'You cannot use this service to make a claim as a litigation friend.',
      'Use form N5 to make a claim for possession of property (opens in new tab).',
    ]);
    expect(page.links).toEqual([
      {
        text: 'form N5 to make a claim for possession of property (opens in new tab)',
        href: 'https://www.gov.uk/government/publications/form-n5-claim-form-for-possession-of-property',
        target: '_blank',
      },
      { text: 'Close and return to GOV.UK', href: 'https://www.gov.uk', target: null },
    ]);
    expect(page.back).toBe('/make-a-claim/who-is-claiming');
    expect(ccd.createRequests).toEqual([]);
  });

  it('no longer has the page that turned away both', async () => {
    app = await bootMakeAClaim();
    expect((await app.get('/make-a-claim/not-litigant-in-person')).status).toBe(404);
  });

  it('turns away an agent on a page of their own', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
    expect((await app.post('/make-a-claim/who-is-claiming', { whoIsClaiming: 'AGENT' })).location).toBe(
      '/make-a-claim/agent-ineligible'
    );
    expect(text((await app.get('/make-a-claim/agent-ineligible')).text)).toContain(
      'Agents cannot make claims on behalf of a landlord. The landlord must make the claim instead.'
    );
    expect(ccd.createRequests).toEqual([]);
  });

  describe('the check page before the claim is created', () => {
    const rowsOf = async () => {
      const page = new JSDOM((await app.get(CHECK_YOUR_ANSWERS)).text).window.document;
      return [...page.querySelectorAll('.govuk-summary-list__row')].map(row => ({
        key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
        value: [...(row.querySelector('.govuk-summary-list__value')?.childNodes ?? [])]
          .map(node => node.textContent?.trim())
          .filter(Boolean),
        href: row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
        hidden: row.querySelector('.govuk-summary-list__actions .govuk-visually-hidden')?.textContent?.trim(),
      }));
    };
    const answer = async () => {
      await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    };
    const england = [
      {
        key: 'Is your claim against trespassers?',
        value: ['No – my claim is against a tenant, contract holder or licensee'],
        href: '/make-a-claim/trespass',
        hidden: 'Is your claim against trespassers?',
      },
      {
        key: 'Property address',
        value: ['15 Garden Drive', 'Luton', 'LU1 1AB'],
        href: '/make-a-claim/property-address',
        hidden: 'Property address',
      },
      {
        key: 'What type of claimant are you?',
        value: ['Private landlord'],
        href: '/make-a-claim/claimant-type',
        hidden: 'What type of claimant are you?',
      },
      {
        key: 'Who are you making this claim for?',
        value: ['Myself – I’m the claimant'],
        href: '/make-a-claim/who-is-claiming',
        hidden: 'Who are you making this claim for?',
      },
      {
        key: 'Do you need help paying the claim fee?',
        value: ['I do not need help paying the fee'],
        href: NEED_HELP_WITH_FEES,
        hidden: 'Do you need help paying the claim fee?',
      },
    ];

    it('is reached by answering Myself, and creates nothing', async () => {
      app = await bootMakeAClaim();
      await answer();
      await app.post('/make-a-claim/property-address', PROPERTY);
      expect(await claimForMyself()).toBe(CHECK_YOUR_ANSWERS);
      expect(ccd.createRequests).toEqual([]);
      expect(ccd.searches).toEqual([]);
    });

    it('shows the answers of a property in England, with a warning, a Continue button and a Back link', async () => {
      app = await bootMakeAClaim();
      await answer();
      await app.post('/make-a-claim/property-address', PROPERTY);
      await claimForMyself();
      const shown = await app.get(CHECK_YOUR_ANSWERS);
      const page = new JSDOM(shown.text).window.document;

      expect(page.title).toMatch(/^Check your answers before you start your claim –/);
      expect(page.querySelector('h1')?.textContent?.trim()).toBe('Check your answers before you start your claim');
      expect(await rowsOf()).toEqual(england);
      expect(page.querySelector('.govuk-warning-text__text')?.textContent).toContain(
        'You cannot change these answers after you continue.'
      );
      const button = page.querySelector('form button[value="continue"]');
      expect(button?.textContent?.trim()).toBe('Continue');
      expect(button?.getAttribute('data-prevent-double-click')).toBe('true');
      expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(NEED_HELP_WITH_FEES);
      expect(text(shown.text)).not.toContain('Save for later');
    });

    it('shows which country a cross-border property is in, in the question’s own words', async () => {
      app = await bootMakeAClaim();
      await answer();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED', legislativeCountries: ['England', 'Wales'] };
      await app.post('/make-a-claim/property-address', PROPERTY);
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
      await app.post('/make-a-claim/property-country', { legislativeCountry: 'England' });
      await claimForMyself();

      expect(await rowsOf()).toEqual([
        ...england.slice(0, 2),
        {
          key: 'Is the property in England or Wales?',
          value: ['England'],
          href: '/make-a-claim/property-country',
          hidden: 'Is the property in England or Wales?',
        },
        ...england.slice(2),
      ]);
    });

    it('shows a property in Wales the same answers as one in England, with one claimant type', async () => {
      app = await bootMakeAClaim();
      await answer();
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
      await app.post('/make-a-claim/property-address', PROPERTY);
      await claimForMyself();

      expect(await rowsOf()).toEqual(england);
    });

    it('goes back to it from the country once Myself is answered', async () => {
      app = await bootMakeAClaim();
      await answer();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
      await app.post('/make-a-claim/property-address', PROPERTY);
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
      await app.post('/make-a-claim/property-country', { legislativeCountry: 'Wales' });
      await claimForMyself();

      expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'Wales' })).location).toBe(
        CHECK_YOUR_ANSWERS
      );
      expect(ccd.createRequests).toEqual([]);
    });

    it('lets the claimant change an answer, carry on, and come back to it', async () => {
      app = await bootMakeAClaim();
      await answer();
      await app.post('/make-a-claim/property-address', PROPERTY);
      await claimForMyself();

      const change = (await rowsOf()).find(row => row.key === 'Property address')?.href;
      expect(change).toBe('/make-a-claim/property-address');
      expect((await app.get(change!)).status).toBe(200);
      expect((await app.post(change!, { ...PROPERTY, 'property-addressLine1': '17 Garden Drive' })).location).toBe(
        '/make-a-claim/claimant-type'
      );
      expect((await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' })).location).toBe(
        '/make-a-claim/who-is-claiming'
      );
      expect(await claimForMyself()).toBe(CHECK_YOUR_ANSWERS);
      expect((await rowsOf())[1].value).toEqual(['17 Garden Drive', 'Luton', 'LU1 1AB']);
    });

    it('creates the claim when the claimant continues', async () => {
      app = await bootMakeAClaim();
      await answer();
      await app.post('/make-a-claim/property-address', PROPERTY);
      await claimForMyself();
      expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe(claimPath('eligible'));
      expect(ccd.createRequests).toHaveLength(1);
    });

    it('creates a new claim even when the claimant already has a draft', async () => {
      app = await bootMakeAClaim();
      givenClaim({ eligibility: { claimantType: 'PRIVATE_LANDLORD', isTrespass: 'NO', whoIsClaiming: 'MYSELF' } });
      await answer();
      await app.post('/make-a-claim/property-address', PROPERTY);
      await claimForMyself();
      expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe(claimPath('eligible'));
      expect(ccd.createRequests).toHaveLength(1);
      expect(ccd.searches).toEqual([]);
    });

    it('sends a claimant to the page for what pcs-api refuses', async () => {
      app = await bootMakeAClaim();
      ccd.refuseCreate = 'POSTCODE_NOT_ASSIGNED_TO_COURT';
      await answer();
      await app.post('/make-a-claim/property-address', PROPERTY);
      await claimForMyself();
      expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe('/make-a-claim/property-no-court');
    });

    it.each([
      ['nothing answered', async () => undefined],
      [
        'not Myself',
        async () => {
          await answer();
          await app.post('/make-a-claim/property-address', PROPERTY);
          await app.post('/make-a-claim/who-is-claiming', { whoIsClaiming: 'AGENT' });
        },
      ],
      [
        'a claim against trespassers',
        async () => {
          await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
          await app.post('/make-a-claim/trespass', { isTrespass: 'yes' });
          await app.post('/make-a-claim/property-address', PROPERTY);
          await claimForMyself();
        },
      ],
      [
        'no property address',
        async () => {
          await answer();
          await claimForMyself();
        },
      ],
    ])('sends answers that do not make the claimant eligible (%s) back to the start', async (_name, given) => {
      app = await bootMakeAClaim();
      await given();
      expect((await app.get(CHECK_YOUR_ANSWERS)).location).toBe('/make-a-claim');
      expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe('/make-a-claim');
      expect(ccd.createRequests).toEqual([]);
    });

    it('needs the claimant to be signed in', async () => {
      app = await bootMakeAClaim({ signedIn: false });
      expect((await app.get(CHECK_YOUR_ANSWERS)).location).toBe('/login');
    });
  });

  it('does not create a second claim when the claimant goes back to check their answers', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
    expect(await confirmMyself()).toBe(claimPath('eligible'));

    expect((await app.get(CHECK_YOUR_ANSWERS)).location).toBe('/make-a-claim');
    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe('/make-a-claim');
    expect(ccd.createRequests).toHaveLength(1);
  });

  it('creates the claim for an eligible private landlord with their eligibility answers', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    expect((await app.post('/make-a-claim/property-address', PROPERTY)).location).toBe('/make-a-claim/claimant-type');

    expect(await claimForMyself()).toBe(CHECK_YOUR_ANSWERS);
    expect(ccd.createRequests).toEqual([]);

    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe(claimPath('eligible'));
    expect(ccd.createRequests).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({ id: 'citizenCreatePossessionClaim' }),
        data: {
          citizenPossessionClaim: {
            propertyAddress: { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' },
            eligibility: { claimantType: 'PRIVATE_LANDLORD', isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
            helpWithFees: { needHwf: 'NO' },
          },
        },
      }),
    ]);
    expect(text((await app.get(claimPath('eligible'))).text)).toContain('You’re eligible to use this service');

    await app.post(claimPath('individual-or-organisation'), { individualOrOrganisation: 'INDIVIDUAL' });
    expect(ccd.draftSaves[0]).toMatchObject({
      pageId: 'citizenMakePossessionClaimcitizenMakePossessionClaimDraftSavePage',
      case_reference: CASE_REFERENCE,
      event: { id: 'citizenMakePossessionClaim' },
    });
    expect(ccd.draftSaves[0].event_data.citizenPossessionClaim.draftVersion).toBe(1);
    expect(storedClaim()).toEqual({
      propertyAddress: { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' },
      eligibility: {
        claimantType: 'PRIVATE_LANDLORD',
        isTrespass: 'NO',
        whoIsClaiming: 'MYSELF',
        legislativeCountry: 'England',
      },
      helpWithFees: { needHwf: 'NO' },
      claimant: { clientClaimantType: 'INDIVIDUAL' },
      draftVersion: 2,
    });
  });

  it('asks which country a cross-border property is in, and creates the claim for England', async () => {
    app = await bootMakeAClaim();
    ccd.refuseCreate = 'LEGISLATIVE_COUNTRY_REQUIRED';
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
    await claimForMyself();
    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe('/make-a-claim/property-country');
    expect(text((await app.get('/make-a-claim/property-country')).text)).toContain(
      'Is the property in England or Wales?'
    );

    ccd.refuseCreate = undefined;
    expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'England' })).location).toBe(
      CHECK_YOUR_ANSWERS
    );
    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe(claimPath('eligible'));
    expect(ccd.createRequests[1].data.citizenPossessionClaim.eligibility.legislativeCountry).toBe('England');
  });

  it('asks the country again for a cross-border property in a later claim', async () => {
    app = await bootMakeAClaim();
    ccd.refuseCreate = 'LEGISLATIVE_COUNTRY_REQUIRED';
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
    await claimForMyself();
    await app.post(CHECK_YOUR_ANSWERS, {});
    await app.post('/make-a-claim/property-country', { legislativeCountry: 'England' });
    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe(claimPath('eligible'));
    ccd.stored!.state = 'PENDING_CASE_ISSUED';

    await app.get('/make-a-claim');
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', { ...PROPERTY, 'property-addressLine1': '17 Garden Drive' });
    await claimForMyself();
    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe('/make-a-claim/property-country');
  });

  it('stops a double click on the buttons that create the claim', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
    ccd.refuseCreate = 'LEGISLATIVE_COUNTRY_REQUIRED';
    await claimForMyself();
    await app.post(CHECK_YOUR_ANSWERS, {});
    for (const page of [CHECK_YOUR_ANSWERS, '/make-a-claim/property-country']) {
      const shown = await app.get(page);
      expect(shown.status).toBe(200);
      const form = new JSDOM(shown.text).window.document;
      expect(form.querySelector('button[value="continue"]')?.getAttribute('data-prevent-double-click')).toBe('true');
    }
  });

  it('asks the claimant type for a cross-border property in Wales before creating the claim', async () => {
    app = await bootMakeAClaim();
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED', legislativeCountries: ['England', 'Wales'] };
    await app.post('/make-a-claim/property-address', PROPERTY);
    ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
    expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'Wales' })).location).toBe(
      '/make-a-claim/claimant-type'
    );
    expect(ccd.createRequests).toEqual([]);
  });

  it.each([
    ['PROPERTY_NOT_IN_ENGLAND_OR_WALES', '/make-a-claim/property-ineligible'],
    ['POSTCODE_NOT_ASSIGNED_TO_COURT', '/make-a-claim/property-no-court'],
  ])('sends a property pcs-api refuses with %s to %s', async (refusal, page) => {
    app = await bootMakeAClaim();
    ccd.refuseCreate = refusal;
    ccd.propertyEligibility = 503;
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', { ...PROPERTY, 'property-postcode': 'AB10 1XG' });

    await claimForMyself();

    expect((await app.post(CHECK_YOUR_ANSWERS, {})).location).toBe(page);
  });

  it('explains that no court was found for the postcode', async () => {
    app = await bootMakeAClaim();
    const page = new JSDOM((await app.get('/make-a-claim/property-no-court')).text).window.document;

    expect(page.title).toMatch(/^You cannot use this service –/);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('You cannot use this service');
    expect(
      [...page.querySelectorAll('main .govuk-grid-column-two-thirds p.govuk-body')]
        .slice(0, 2)
        .map(p => p.textContent?.replace(/\s+/g, ' ').trim())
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
    const paragraphs = [...page.querySelectorAll('main .govuk-grid-column-two-thirds p.govuk-body')].map(p =>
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
      [{ status: 'ELIGIBLE', legislativeCountry: 'England' }, '/make-a-claim/claimant-type'],
      [{ status: 'ELIGIBLE', legislativeCountry: 'Wales' }, '/make-a-claim/claimant-type'],
      [{ status: 'NOT_ENGLAND_OR_WALES' }, '/make-a-claim/property-ineligible'],
      [{ status: 'NO_COURT' }, '/make-a-claim/property-no-court'],
      [{ status: 'LEGISLATIVE_COUNTRY_REQUIRED' }, '/make-a-claim/property-country'],
    ])('sends a property pcs-api finds %j to %s', async (eligibility, page) => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = eligibility;
      expect(await giveProperty()).toBe(page);
      expect(ccd.eligibilityChecks).toEqual([{ postcode: 'LU1 1AB' }]);
      expect(ccd.createRequests).toEqual([]);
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
      expect(ccd.createRequests).toEqual([]);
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
      expect(ccd.createRequests).toEqual([]);
    });

    it('asks the claimant type after an eligible cross-border property in England, then creates the claim', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
      expect(await giveProperty()).toBe('/make-a-claim/property-country');
      expect((await app.get('/make-a-claim/property-country')).status).toBe(200);
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
      expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'England' })).location).toBe(
        '/make-a-claim/claimant-type'
      );
      expect(ccd.createRequests).toEqual([]);
      expect(await confirmMyself()).toBe(claimPath('eligible'));
      expect(ccd.createRequests[0].data.citizenPossessionClaim.eligibility.legislativeCountry).toBe('England');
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
        expect(await giveProperty()).toBe('/make-a-claim/claimant-type');
        expect((await app.post(country, { legislativeCountry: 'England' })).location).toBe(
          '/make-a-claim/claimant-type'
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
        expect(ccd.createRequests).toEqual([]);
      });

      it('carries on for England', async () => {
        app = await bootMakeAClaim();
        await givenCountries(['England', 'Scotland']);
        ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
        expect((await app.post(country, { legislativeCountry: 'England' })).location).toBe(
          '/make-a-claim/claimant-type'
        );
        expect(ccd.eligibilityChecks[1]).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'England' });
      });
    });

    it('checks a cross-border property again in Wales, then asks the claimant type', async () => {
      app = await bootMakeAClaim();
      ccd.propertyEligibility = { status: 'LEGISLATIVE_COUNTRY_REQUIRED' };
      await giveProperty();
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
      expect((await app.post('/make-a-claim/property-country', { legislativeCountry: 'Wales' })).location).toBe(
        '/make-a-claim/claimant-type'
      );
      expect(ccd.eligibilityChecks[1]).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'Wales' });
      expect(
        new JSDOM((await app.get('/make-a-claim/claimant-type')).text).window.document
          .querySelector('.govuk-back-link')
          ?.getAttribute('href')
      ).toBe('/make-a-claim/property-country');

      expect(await confirmMyself()).toBe(claimPath('eligible'));
      expect(ccd.createRequests[0].data.citizenPossessionClaim.eligibility.legislativeCountry).toBe('Wales');
    });

    it('sends a Scottish property to the property ineligible page without creating the claim', async () => {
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
      expect(ccd.createRequests).toEqual([]);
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
      expect(given.location).toBe('/make-a-claim/claimant-type');
      expect(await confirmMyself()).toBe(claimPath('eligible'));
      expect(storedClaim().eligibility.legislativeCountry).toBe('England');
    });
  });

  describe('a property in Wales', () => {
    const giveWelshProperty = async (): Promise<string | undefined> => {
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'Wales' };
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      return (
        await app.post('/make-a-claim/property-address', {
          'property-addressLine1': '1 Test Street',
          'property-town': 'Betws-y-Coed',
          'property-postcode': 'LL24 0BE',
        })
      ).location;
    };

    const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
    const claimantTypes = (document: Document) =>
      [...document.querySelectorAll('input[name="claimantType"]')].map(input => ({
        value: (input as HTMLInputElement).value,
        label: document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim(),
      }));

    it('asks the claimant type straight after the address, offering the Wales claimant types', async () => {
      app = await bootMakeAClaim();
      expect(await giveWelshProperty()).toBe('/make-a-claim/claimant-type');
      const question = await page('/make-a-claim/claimant-type');
      expect(question.title).toMatch(/^What type of claimant are you\? –/);
      expect(question.querySelector('h1')?.textContent?.trim()).toBe('What type of claimant are you?');
      expect(claimantTypes(question)).toEqual([
        { value: 'PRIVATE_LANDLORD', label: 'Private landlord' },
        { value: 'COMMUNITY_LANDLORD', label: 'Registered community landlord' },
        { value: 'MORTGAGE_LENDER', label: 'Mortgage provider' },
      ]);
      expect(question.querySelector('.govuk-back-link')?.getAttribute('href')).toBe('/make-a-claim/property-address');
    });

    it('offers a property in England the England claimant types', async () => {
      app = await bootMakeAClaim();
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      await app.post('/make-a-claim/property-address', PROPERTY);
      expect(claimantTypes(await page('/make-a-claim/claimant-type')).map(type => type.label)).toEqual([
        'Private landlord',
        'Registered provider of social housing (housing association or local authority)',
        'Mortgage provider',
      ]);
    });

    it('does not accept a claimant type of the other country', async () => {
      app = await bootMakeAClaim();
      await giveWelshProperty();
      const refused = await app.post('/make-a-claim/claimant-type', { claimantType: 'SOCIAL_LANDLORD' });
      expect(refused.location).toBeUndefined();
      expect(text(refused.text)).toContain('Select what type of claimant you are');
    });

    it('turns away a community landlord, naming community landlords', async () => {
      app = await bootMakeAClaim();
      await giveWelshProperty();
      expect((await app.post('/make-a-claim/claimant-type', { claimantType: 'COMMUNITY_LANDLORD' })).location).toBe(
        '/make-a-claim/not-private-landlord'
      );
      const exit = text((await app.get('/make-a-claim/not-private-landlord')).text);
      expect(exit).toContain('Only private landlords can use this service.');
      expect(exit).toContain('If you’re a registered community landlord or a mortgage provider, use MyHMCTS instead.');
      expect(exit).not.toContain('social housing');
    });

    it('forgets a claimant type the new property’s country does not offer, and keeps one it does', async () => {
      app = await bootMakeAClaim();
      await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
      await app.post('/make-a-claim/property-address', PROPERTY);
      await app.post('/make-a-claim/claimant-type', { claimantType: 'SOCIAL_LANDLORD' });
      await giveWelshProperty();
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
      await app.post('/make-a-claim/property-address', PROPERTY);
      expect(
        (await page('/make-a-claim/claimant-type')).querySelector('input[name="claimantType"]:checked')
      ).toBeNull();

      await giveWelshProperty();
      await app.post('/make-a-claim/claimant-type', { claimantType: 'MORTGAGE_LENDER' });
      ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
      await app.post('/make-a-claim/property-address', PROPERTY);
      expect(
        (await page('/make-a-claim/claimant-type'))
          .querySelector('input[name="claimantType"]:checked')
          ?.getAttribute('value')
      ).toBe('MORTGAGE_LENDER');
    });

    it('asks a private landlord who is claiming after the claimant type, then creates the claim', async () => {
      app = await bootMakeAClaim();
      await giveWelshProperty();
      expect((await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' })).location).toBe(
        '/make-a-claim/who-is-claiming'
      );
      expect(
        (await page('/make-a-claim/who-is-claiming')).querySelector('.govuk-back-link')?.getAttribute('href')
      ).toBe('/make-a-claim/claimant-type');

      expect(await confirmMyself()).toBe(claimPath('eligible'));
      expect(ccd.createRequests[0].data.citizenPossessionClaim.eligibility).toEqual({
        claimantType: 'PRIVATE_LANDLORD',
        isTrespass: 'NO',
        whoIsClaiming: 'MYSELF',
      });
      expect(storedClaim().eligibility.legislativeCountry).toBe('Wales');
    });

    it('no longer has a Wales claimant type page', async () => {
      app = await bootMakeAClaim();
      await giveWelshProperty();
      expect((await app.get('/make-a-claim/wales-claimant-type')).status).toBe(404);
    });
  });
});

describe('once the claim is created', () => {
  const createClaim = async () => {
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    await app.post('/make-a-claim/property-address', PROPERTY);
    expect(await confirmMyself()).toBe(claimPath('eligible'));
  };

  it('tells the claimant they are eligible and what they will need', async () => {
    app = await bootMakeAClaim();
    await createClaim();
    const shown = await app.get(claimPath('eligible'));
    expect(shown.status).toBe(200);
    const page = new JSDOM(shown.text).window.document;

    expect(page.title).toMatch(/^You’re eligible to use this service –/);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('You’re eligible to use this service');
    const paragraphs = [...page.querySelectorAll('main .govuk-grid-column-two-thirds p.govuk-body')].filter(
      p => !p.closest('form')
    );
    expect(paragraphs.map(p => p.textContent?.trim())).toEqual([
      'Based on the information you’ve provided, you’re eligible to use this service.',
      'To finish making your claim, you’ll need:',
      'The defendants will be able to see your answers to the questions and any documents you upload.',
      'Your claim will save as you go, so you can stop and return to it if you need to.',
      'You can review and edit your answers before you submit your claim.',
      'You must sign a statement of truth before you submit your claim. This certifies that you believe that the information you’re providing is true.',
    ]);
    expect([...page.querySelectorAll('main ul.govuk-list--bullet li')].map(li => li.textContent?.trim())).toEqual([
      'the address of the property you’re claiming possession of',
      'information about the tenancy or licence',
      'information about your grounds for possession',
      'details about the notice you served',
      'details of the people who are in possession of the property who you are making the claim against (the defendants)',
      'copies of relevant documents, including the tenancy agreement, notice and a rent statement (if your claim is on the grounds of rent arrears)',
    ]);
    const buttons = [...page.querySelectorAll('form button')].map(button => button.textContent?.trim());
    expect(buttons).toEqual(['Start now']);
    expect(page.querySelector('form a')?.getAttribute('href')).toBe(claimPath('task-list'));
  });

  it('starts the claimant on the task list', async () => {
    app = await bootMakeAClaim();
    await createClaim();
    expect((await app.post(claimPath('eligible'), {})).location).toBe(claimPath('task-list'));
  });

  it('is shown in Welsh', async () => {
    app = await bootMakeAClaim();
    await createClaim();
    expect(text((await app.get(`${claimPath('eligible')}?lang=cy`)).text)).toContain(
      'cyYou’re eligible to use this service'
    );
  });

  it('is not shown for a case the claimant cannot see', async () => {
    app = await bootMakeAClaim();
    expect((await app.get(claimPath('eligible'))).status).toBe(403);
    expect((await app.post(claimPath('eligible'), {})).status).toBe(403);
  });

  it('needs the claimant to be signed in', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    expect((await app.get(claimPath('eligible'))).location).toBe('/login');
  });
});

describe('the task list', () => {
  const RENT_ARREARS_CLAIM = withGrounds({}, { hasRentArrearsGrounds: 'YES' });

  const taskList = async () => new JSDOM((await app.get(claimPath('task-list'))).text).window.document;

  const rows = (page: Document) =>
    [...page.querySelectorAll('.govuk-task-list__item')].map(item => ({
      section: item.querySelector('.govuk-task-list__name-and-hint')?.textContent?.trim(),
      href: item.querySelector('a')?.getAttribute('href') ?? undefined,
      status: item.querySelector('.govuk-tag')?.textContent?.trim(),
      colour: [...(item.querySelector('.govuk-tag')?.classList ?? [])].find(name => name.startsWith('govuk-tag--')),
    }));

  const statusOf = (page: Document, section: string) => rows(page).find(row => row.section === section)?.status;

  it('is where Start now on the eligible page goes', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    const started = await app.post(claimPath('eligible'), {});
    expect(started.location).toBe(claimPath('task-list'));
    expect((await app.get(started.location!)).status).toBe(200);
  });

  it('shows the property address, the case number and a Back link to the claimant account', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    const page = await taskList();
    expect(page.title).toMatch(/^Your claim – /);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('15 Garden Drive, Luton, LU1 1AB');
    expect(text(page.body.innerHTML)).toContain(`Case number: ${formatCaseReferenceForDisplay('1777027600017761')}`);
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe('/claims');
  });

  it('groups the sections in order, each linking to its first page', async () => {
    app = await bootMakeAClaim();
    givenClaim(RENT_ARREARS_CLAIM);
    const page = await taskList();
    expect([...page.querySelectorAll('main h2')].map(h2 => h2.textContent?.trim())).toEqual([
      '1. Your claim',
      '2. Provide evidence',
      '3. Review and submit',
      'Help and support',
    ]);
    expect(rows(page).map(({ section, href }) => [section, href])).toEqual([
      ['About you and your contact preferences', claimPath('your-details')],
      ['About the defendants', claimPath('defendant-details')],
      ['About the tenancy and your grounds for possession', claimPath('tenancy-details')],
      ['About the notice you served', claimPath('notice-details')],
      ['Proof of rent arrears', claimPath('rent-arrears')],
      ['Circumstances', claimPath('circumstances')],
      ['Upload documents', claimPath('upload-other-documents')],
      ['Check your answers and submit', undefined],
    ]);
  });

  it.each([
    ['Yes', withGrounds({}, { hasRentArrearsGrounds: 'YES' }), true],
    ['No', withGrounds({}, { hasRentArrearsGrounds: 'NO' }), false],
    ['not answered', {}, false],
  ])('shows Proof of rent arrears only for a rent arrears claim (%s)', async (_answer, claim, shown) => {
    app = await bootMakeAClaim();
    givenClaim(claim);
    expect(rows(await taskList()).some(row => row.section === 'Proof of rent arrears')).toBe(shown);
  });

  it('shows a new claim’s sections as Available, in blue, and check your answers as Not available yet, in grey', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    expect(rows(await taskList()).map(({ status, colour }) => [status, colour])).toEqual([
      ...Array(6).fill(['Available', 'govuk-tag--blue']),
      ['Not available yet', 'govuk-tag--grey'],
    ]);
  });

  it('shows a section with some of its questions answered as In progress, in yellow', async () => {
    app = await bootMakeAClaim();
    givenClaim(RENT_ARREARS_CLAIM);
    const tenancy = rows(await taskList()).find(
      row => row.section === 'About the tenancy and your grounds for possession'
    );
    expect([tenancy?.status, tenancy?.colour]).toEqual(['In progress', 'govuk-tag--yellow']);
  });

  it('shows a section as Done, in green, once its check your answers page is continued from', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright', ...ABOUT_YOU_AFTER_NAME },
      hasAdditionalClaimants: 'NO',
      confirmedSections: ['claimant-cya'],
    });
    const about = rows(await taskList()).find(row => row.section === 'About you and your contact preferences');
    expect([about?.status, about?.colour]).toEqual(['Done', 'govuk-tag--green']);
  });

  it('confirms the tenancy and the notice sections separately', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        {
          tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
          tenancy_TenancyLicenceDate: '2022-09-27',
          tenancy_HasCopyOfTenancyLicence: 'NO',
          tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost in a flood',
          confirmedSections: ['tenancy-cya'],
        },
        { hasRentArrearsGrounds: 'NO', otherGrounds: ['OTHER'], otherGroundsDetails: 'Subletting' }
      )
    );
    const page = await taskList();
    expect(statusOf(page, 'About the tenancy and your grounds for possession')).toBe('Done');
    expect(statusOf(page, 'About the notice you served')).toBe('Available');
  });

  it('keeps check your answers waiting, without a link, while Upload documents is not done', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...RENT_ARREARS_CLAIM,
      confirmedSections: ['claimant-cya', 'defendant-cya', 'tenancy-cya', 'notice-cya', 'arrears-cya', 'situation-cya'],
    });
    const page = await taskList();
    expect(statusOf(page, 'Upload documents')).toBe('Available');
    const checkAndSubmit = rows(page).find(row => row.section === 'Check your answers and submit');
    expect(checkAndSubmit).toMatchObject({ status: 'Not available yet', href: undefined });
  });

  it('lists the help and support links', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    const page = await taskList();
    const help = [...page.querySelectorAll('main ul.govuk-list a')].map(link =>
      link.childNodes[0]?.textContent?.trim()
    );
    expect(help).toEqual([
      'Help with fees',
      'Find out about mediation',
      'What to expect at a hearing',
      'Represent myself at a hearing',
      'Find legal advice',
      'Find information about my court',
    ]);
  });

  it('is shown in Welsh', async () => {
    app = await bootMakeAClaim();
    givenClaim({});
    expect(text((await app.get(`${claimPath('task-list')}?lang=cy`)).text)).toContain('cyCase number:');
  });

  it('sends the claimant on to the claim fee once the claim is no longer a draft', async () => {
    app = await bootMakeAClaim();
    givenClaim({}, 'PENDING_CASE_ISSUED');
    expect((await app.get(claimPath('task-list'))).location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee`);
  });

  it('needs the claimant to be signed in', async () => {
    app = await bootMakeAClaim({ signedIn: false });
    expect((await app.get(claimPath('task-list'))).location).toBe('/login');
  });

  describe('the eligible page and the task list', () => {
    it('has no Back link on the eligible page, and tells screen reader users the help links open in a new tab', async () => {
      app = await bootMakeAClaim();
      givenClaim({});
      const eligible = new JSDOM((await app.get(claimPath('eligible'))).text).window.document;
      expect(eligible.querySelector('.govuk-back-link')).toBeNull();
      const taskListPage = new JSDOM((await app.get(claimPath('task-list'))).text).window.document;
      const help = [...taskListPage.querySelectorAll('a[target="_blank"]')].find(a =>
        a.textContent?.includes('Help with fees')
      );
      expect(help?.textContent).toContain('(opens in new tab)');
    });
  });
});

describe('saving the claim’s answers', () => {
  const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' } };
  const NAMED = {
    ...STARTED,
    claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright' },
  };
  const ANSWERED = {
    ...STARTED,
    claimant: { ...NAMED.claimant, ...ABOUT_YOU_AFTER_NAME },
    hasAdditionalClaimants: 'NO',
  };

  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const buttons = (document: Document) =>
    [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
  const links = (document: Document) =>
    [...document.querySelectorAll('form ~ p a, form p a')].map(link => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);
  const lastSave = () => ccd.draftSaves[ccd.draftSaves.length - 1] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const taskListText = async () => text((await app.get(claimPath('task-list'))).text);

  describe('which buttons a page offers', () => {
    it('offers Save and continue and Save for later on a question page', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      for (const step of ['individual-or-organisation', 'claimant-name', 'organisation-name']) {
        expect(buttons(await page(claimPath(step)))).toEqual(['Save and continue', 'Save for later']);
      }
    });

    it('offers Save and continue and Save for later on a section check your answers page', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      expect(buttons(await page(claimPath('claimant-cya')))).toEqual(['Save and continue', 'Save for later']);
    });

    it('offers only Continue, and a Cancel link to the task list, on an interstitial page', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const interstitial = await page(claimPath('your-details'));
      expect(interstitial.querySelector('h1')?.textContent?.trim()).toBe('About you and your contact preferences');
      expect(buttons(interstitial)).toEqual(['Continue']);
      expect(links(interstitial)).toEqual([['Cancel', claimPath('task-list')]]);
    });

    it('goes on from the interstitial page without saving', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const continued = await app.post(claimPath('your-details'), {});
      expect(continued.location).toMatch(new RegExp(`^${claimPath('individual-or-organisation')}`));
      expect(ccd.draftSaves).toEqual([]);
    });

    it('offers only Continue, with no Cancel link, before the claim exists', async () => {
      app = await bootMakeAClaim();
      const question = await page('/make-a-claim/trespass');
      expect(buttons(question)).toEqual(['Continue']);
      expect(question.body.textContent).not.toContain('Save for later');
      expect(question.body.textContent).not.toContain('Cancel');
    });
  });

  describe('Save and continue', () => {
    it('saves each answer to the draft and goes on through the About you pages to their summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const typed = await app.post(claimPath('individual-or-organisation'), { individualOrOrganisation: 'INDIVIDUAL' });
      expect(typed.location).toMatch(new RegExp(`^${claimPath('claimant-name')}`));
      expect(storedClaim().claimant).toEqual({ clientClaimantType: 'INDIVIDUAL' });

      const named = await app.post(claimPath('claimant-name'), { firstName: ' Billy ', lastName: 'Wright' });
      expect(named.location).toMatch(new RegExp(`^${claimPath('claimant-address')}`));
      expect(storedClaim().claimant).toEqual({
        clientClaimantType: 'INDIVIDUAL',
        firstName: 'Billy',
        lastName: 'Wright',
      });

      const addressed = await app.post(claimPath('claimant-address'), {
        'claimant-addressLine1': '1 Claimant Road',
        'claimant-town': 'Luton',
        'claimant-postcode': 'lu2 2cd',
      });
      expect(addressed.location).toMatch(new RegExp(`^${claimPath('claimant-email')}`));
      const emailed = await app.post(claimPath('claimant-email'), { useAccountEmail: 'yes' });
      expect(emailed.location).toMatch(new RegExp(`^${claimPath('claimant-phone')}`));
      const phoned = await app.post(claimPath('claimant-phone'), {
        contactByPhone: 'yes',
        'contactByPhone.phoneNumber': '07700 900 982',
      });
      expect(phoned.location).toMatch(new RegExp(`^${claimPath('claimant-text-message')}`));
      const texted = await app.post(claimPath('claimant-text-message'), { contactByText: 'no' });
      expect(texted.location).toMatch(new RegExp(`^${claimPath('multiple-claimants')}`));
      const alone = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' });
      expect(alone.location).toMatch(new RegExp(`^${claimPath('claimant-cya')}`));
      expect(storedClaim().claimant).toEqual({
        clientClaimantType: 'INDIVIDUAL',
        firstName: 'Billy',
        lastName: 'Wright',
        ...ABOUT_YOU_AFTER_NAME,
      });
      expect(storedClaim().eligibility).toMatchObject(STARTED.eligibility);
      expect(lastSave().pageId).toBe('citizenMakePossessionClaimcitizenMakePossessionClaimDraftSavePage');
    });

    it('asks a registered company for its name, and goes on to the postal address', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const typed = await app.post(claimPath('individual-or-organisation'), {
        individualOrOrganisation: 'ORGANISATION',
      });
      expect(typed.location).toMatch(new RegExp(`^${claimPath('organisation-name')}`));
      expect(storedClaim().claimant).toEqual({ clientClaimantType: 'ORGANISATION' });

      const question = new JSDOM((await app.get(typed.location!)).text).window.document;
      expect(question.title).toMatch(/^What is your company or organisation’s name\? – /);
      expect(question.querySelector('h1')?.textContent?.trim()).toBe('What is your company or organisation’s name?');
      expect(question.querySelector('label[for="organisationName"]')?.textContent?.trim()).toBe(
        'Company or organisation’s name'
      );
      expect(question.querySelector('input[name="organisationName"]')?.getAttribute('spellcheck')).toBe('false');
      expect(question.querySelector('.govuk-back-link')?.getAttribute('href')).toMatch(
        new RegExp(`^${claimPath('individual-or-organisation')}`)
      );

      const named = await app.post(claimPath('organisation-name'), { organisationName: ' Acme Lettings Ltd ' });
      expect(named.location).toMatch(new RegExp(`^${claimPath('claimant-address')}`));
      expect(storedClaim().claimant).toEqual({
        clientClaimantType: 'ORGANISATION',
        organisationName: 'Acme Lettings Ltd',
      });
    });

    it.each([
      ['', 'Enter your company or organisation name'],
      ['A'.repeat(61), 'Must be 60 characters or less'],
      [
        'Acme 🏠 Ltd',
        'Company or organisation’s name must only include letters a to z, and special characters such as hyphens, spaces and apostrophes',
      ],
    ])('refuses the company name %j', async (organisationName, message) => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, claimant: { clientClaimantType: 'ORGANISATION' } });
      const refused = await app.post(claimPath('organisation-name'), { organisationName });
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain(message);
      expect(ccd.draftSaves).toEqual([]);
    });

    it.each([
      [
        'a registered company',
        { clientClaimantType: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright' },
        'ORGANISATION',
      ],
      ['an individual', { clientClaimantType: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' }, 'INDIVIDUAL'],
    ])('drops the other kind of name when the claimant changes to %s', async (_answer, claimant, changedTo) => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, claimant });
      await app.post(claimPath('individual-or-organisation'), { individualOrOrganisation: changedTo });
      expect(storedClaim().claimant).toEqual({ clientClaimantType: changedTo });
    });

    it('still checks the answers, and saves nothing when one is missing', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const refused = await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: '' });
      expect(refused.status).toBe(400);
      const document = new JSDOM(refused.text).window.document;
      expect(document.title).toMatch(/^Error: What is your name\? – /);
      expect(text(refused.text)).toContain('Enter your last name');
      expect(ccd.draftSaves).toEqual([]);
      expect(storedClaim().claimant).toBeUndefined();
    });

    it('asks a type of claimant to be chosen', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const refused = await app.post(claimPath('individual-or-organisation'), {});
      expect(text(refused.text)).toContain('Select whether you’re claiming as an individual or a registered company');
      expect(ccd.draftSaves).toEqual([]);
    });

    it('refuses a name longer together than pcs-api can keep', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const refused = await app.post(claimPath('claimant-name'), {
        firstName: 'A'.repeat(30),
        lastName: 'B'.repeat(30),
      });
      expect(text(refused.text)).toContain('Your first and last name together must be 60 characters or fewer');
      expect(ccd.draftSaves).toEqual([]);
      expect(
        (await app.post(claimPath('claimant-name'), { firstName: 'A'.repeat(29), lastName: 'B'.repeat(30) })).status
      ).toBe(303);
    });
  });

  describe('Save for later', () => {
    it('saves the page’s answers and returns to the task list', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const saved = await app.post(claimPath('individual-or-organisation'), {
        individualOrOrganisation: 'INDIVIDUAL',
        action: 'saveForLater',
      });
      expect(saved.location).toBe(claimPath('task-list'));
      expect(storedClaim().claimant).toEqual({ clientClaimantType: 'INDIVIDUAL' });
    });

    it('does not check the answers, and saves what was given', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, claimant: { clientClaimantType: 'INDIVIDUAL' } });
      const saved = await app.post(claimPath('claimant-name'), {
        firstName: 'Billy',
        lastName: '',
        action: 'saveForLater',
      });
      expect(text((await app.get(saved.location!)).text)).not.toContain('There is a problem');
      expect(saved.location).toBe(claimPath('task-list'));
      expect(storedClaim().claimant).toEqual({ clientClaimantType: 'INDIVIDUAL', firstName: 'Billy' });
      expect(await taskListText()).toContain('About you and your contact preferences In progress');
    });

    it('keeps an answer the claimant cleared cleared', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      await app.post(claimPath('claimant-name'), { firstName: '', lastName: 'Wright', action: 'saveForLater' });
      expect(storedClaim().claimant).toEqual({ clientClaimantType: 'INDIVIDUAL', lastName: 'Wright' });
    });

    it('shows the saved answers when the claimant comes back to the page', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright', action: 'saveForLater' });
      const returned = await page(claimPath('claimant-name'));
      expect(returned.querySelector<HTMLInputElement>('input[name="firstName"]')?.value).toBe('Billy');
      expect(returned.querySelector<HTMLInputElement>('input[name="lastName"]')?.value).toBe('Wright');
    });

    it('shows the saved claimant type and company name when the claimant comes back', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...STARTED,
        claimant: { clientClaimantType: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' },
      });
      expect(
        (await page(claimPath('individual-or-organisation'))).querySelector<HTMLInputElement>(
          'input[name="individualOrOrganisation"]:checked'
        )?.value
      ).toBe('ORGANISATION');
      expect(
        (await page(claimPath('organisation-name'))).querySelector<HTMLInputElement>('input[name="organisationName"]')
          ?.value
      ).toBe('Acme Lettings Ltd');
    });

    it('keeps the section in progress when only the first line of the address is saved', async () => {
      app = await bootMakeAClaim();
      givenClaim(ANSWERED);
      await app.post(claimPath('claimant-address'), {
        'claimant-addressLine1': '1 Claimant Road',
        'claimant-town': '',
        'claimant-postcode': '',
        action: 'saveForLater',
      });
      expect(storedClaim().claimant.address).toEqual({ AddressLine1: '1 Claimant Road' });
      await app.post(claimPath('claimant-cya'), {});
      expect(await taskListText()).toContain('About you and your contact preferences In progress');
    });
  });

  describe('the draft version each page was shown with', () => {
    it('is held by the page and sent with its save', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const shown = (await page(claimPath('claimant-name'))).querySelector<HTMLInputElement>(
        'input[name="draftVersion"]'
      );
      expect(shown?.value).toBe('1');
      await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright', draftVersion: '1' });
      expect(lastSave().event_data.citizenPossessionClaim.draftVersion).toBe(1);
      expect(storedClaim().draftVersion).toBe(2);
      expect(
        (await page(claimPath('claimant-name'))).querySelector<HTMLInputElement>('input[name="draftVersion"]')?.value
      ).toBe('2');
    });

    it('is not shown on the interstitial page’s form as an answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const interstitial = await page(claimPath('your-details'));
      expect([...interstitial.querySelectorAll('form input')].map(input => input.getAttribute('name'))).not.toContain(
        'firstName'
      );
    });

    it.each([
      ['Save and continue', 'continue'],
      ['Save for later', 'saveForLater'],
    ])(
      "refuses a %s from a page shown before another tab saved, and explains on the section's check your answers page",
      async (_button, action) => {
        app = await bootMakeAClaim();
        givenClaim(NAMED);
        await app.post(claimPath('claimant-name'), { firstName: 'Bill', lastName: 'Wright', draftVersion: '1' });
        const stale = await app.post(claimPath('claimant-name'), {
          firstName: 'William',
          lastName: 'Wright',
          draftVersion: '1',
          action,
        });
        expect(stale.location).toBe(`${claimPath('claimant-cya')}?submitError=DRAFT_CHANGED`);
        expect(storedClaim().claimant.firstName).toBe('Bill');
      }
    );

    it('refuses confirming a section from a check your answers page shown before another tab saved', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      await app.post(claimPath('claimant-name'), { firstName: 'Bill', lastName: 'Wright', draftVersion: '1' });
      const stale = await app.post(claimPath('claimant-cya'), { draftVersion: '1', action: 'continue' });
      expect(stale.location).toBe(`${claimPath('claimant-cya')}?submitError=DRAFT_CHANGED`);
      expect(storedClaim().confirmedSections ?? []).not.toContain('claimant-cya');
    });

    it('refuses a save when the claim was changed elsewhere while the page was being saved', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      ccd.changeDraftBeforeNextSave = true;
      const saved = await app.post(claimPath('claimant-name'), {
        firstName: 'Bill',
        lastName: 'Wright',
        draftVersion: '1',
      });
      expect(saved.location).toBe(`${claimPath('claimant-cya')}?submitError=DRAFT_CHANGED`);
      expect(storedClaim().claimant).toMatchObject({ firstName: 'Billy', lastName: 'Changed in another tab' });
      const shown = (await app.get(saved.location as string)).text;
      expect(shown).toContain(
        'Your claim was changed in another tab or window. Check your answers below, then continue'
      );
      expect(shown).not.toContain('submit your claim again');
    });

    it('takes a double-clicked page as one save, not a change made elsewhere', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const body = { firstName: 'Billy', lastName: 'Wright', draftVersion: '1' };
      const [first, second] = await Promise.all([
        app.post(claimPath('claimant-name'), body),
        app.post(claimPath('claimant-name'), body),
      ]);
      expect([first.location, second.location].map(location => location?.split('?')[0])).toEqual([
        claimPath('claimant-address'),
        claimPath('claimant-address'),
      ]);
      expect(storedClaim().claimant).toEqual({ firstName: 'Billy', lastName: 'Wright' });
    });
  });

  describe('the About you check your answers page', () => {
    it('shows each answer with a link to change it', async () => {
      app = await bootMakeAClaim();
      givenClaim(ANSWERED);
      const summary = await page(claimPath('claimant-cya'));
      expect(summary.querySelector('h1')?.textContent?.trim()).toBe('Check your answers');
      expect(summary.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe(
        'About you and your contact preferences'
      );
      const rows = [...summary.querySelectorAll('.govuk-summary-list__row')].map(row => [
        row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__value')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
      ]);
      expect(rows).toEqual([
        [
          'Are you claiming as an individual or a registered company?',
          'An individual',
          `${claimPath('individual-or-organisation')}?returnTo=claimant-cya`,
        ],
        ['What is your name?', 'Billy Wright', `${claimPath('claimant-name')}?returnTo=claimant-cya`],
        [
          'Your postal address',
          '1 Claimant RoadLutonLU2 2CD',
          `${claimPath('claimant-address')}?returnTo=claimant-cya`,
        ],
        [
          'Do you want to receive email updates to pl-0001@example.test?',
          'Yes',
          `${claimPath('claimant-email')}?returnTo=claimant-cya`,
        ],
        [
          'Do you want to be contacted by telephone?',
          'Yes07700 900 982',
          `${claimPath('claimant-phone')}?returnTo=claimant-cya`,
        ],
        [
          'Are you happy to be contacted by text message?',
          'No',
          `${claimPath('claimant-text-message')}?returnTo=claimant-cya`,
        ],
      ]);
    });

    it('shows a registered company’s name in place of a first and last name', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...STARTED,
        claimant: { clientClaimantType: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' },
      });
      const summary = await page(claimPath('claimant-cya'));
      const rows = [...summary.querySelectorAll('.govuk-summary-list__row')].map(row => [
        row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__value')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
      ]);
      expect(rows).toEqual([
        [
          'Are you claiming as an individual or a registered company?',
          'A registered company',
          `${claimPath('individual-or-organisation')}?returnTo=claimant-cya`,
        ],
        [
          'What is your company or organisation’s name?',
          'Acme Lettings Ltd',
          `${claimPath('organisation-name')}?returnTo=claimant-cya`,
        ],
        ['Your postal address', 'Not answered', `${claimPath('claimant-address')}?returnTo=claimant-cya`],
        [
          'Do you want to receive email updates to pl-0001@example.test?',
          'Not answered',
          `${claimPath('claimant-email')}?returnTo=claimant-cya`,
        ],
        [
          'Do you want to be contacted by telephone?',
          'Not answered',
          `${claimPath('claimant-phone')}?returnTo=claimant-cya`,
        ],
        [
          'Are you happy to be contacted by text message?',
          'Not answered',
          `${claimPath('claimant-text-message')}?returnTo=claimant-cya`,
        ],
      ]);
    });

    it('confirms the section on Save and continue, once, and returns to the task list', async () => {
      app = await bootMakeAClaim();
      givenClaim(ANSWERED);
      expect(await taskListText()).toContain('About you and your contact preferences In progress');
      expect((await app.post(claimPath('claimant-cya'), {})).location).toBe(claimPath('task-list'));
      expect(storedClaim().confirmedSections).toEqual(['claimant-cya']);
      expect(await taskListText()).toContain('About you and your contact preferences Done');

      const saves = ccd.draftSaves.length;
      await app.post(claimPath('claimant-cya'), {});
      expect(ccd.draftSaves).toHaveLength(saves);
    });

    it('returns to the task list on Save for later without confirming the section', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const saved = await app.post(claimPath('claimant-cya'), { action: 'saveForLater' });
      expect(saved.location).toBe(claimPath('task-list'));
      expect(storedClaim().confirmedSections).toBeUndefined();
      expect(await taskListText()).toContain('About you and your contact preferences In progress');
    });

    it('needs confirming again once an answer it shows changes', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, confirmedSections: ['claimant-cya', 'tenancy-cya'] });
      await app.post(claimPath('claimant-name'), { firstName: 'Bill', lastName: 'Wright' });
      expect(storedClaim().confirmedSections).toEqual(['tenancy-cya']);
      expect(await taskListText()).toContain('About you and your contact preferences In progress');
    });

    it('stays confirmed when a page is saved without a change, or saved for later', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ANSWERED, confirmedSections: ['claimant-cya'] });
      await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright', action: 'saveForLater' });
      await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright' });
      expect(storedClaim().confirmedSections).toEqual(['claimant-cya']);
      expect(await taskListText()).toContain('About you and your contact preferences Done');
    });

    it('ignores confirmations sent in the form', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      await app.post(claimPath('claimant-name'), {
        firstName: 'Billy',
        lastName: 'Wright',
        confirmedSections: ['claimant-cya', 'tenancy-cya'],
      });
      expect(storedClaim().confirmedSections).toBeUndefined();
      await app.post(claimPath('claimant-cya'), { confirmedSections: ['tenancy-cya'] });
      expect(storedClaim().confirmedSections).toEqual(['claimant-cya']);
    });
  });

  describe('telling pcs-api a save was a Save for later', () => {
    it('tells pcs-api the save was a Save for later, so it emails the claimant', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright', action: 'saveForLater' });
      expect(lastSave().event_data.citizenPossessionClaim.saveForLater).toBe('YES');
      expect(storedClaim().saveForLater).toBeUndefined();
    });

    it('does not tell pcs-api a Save and continue was a Save for later', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      await app.post(claimPath('claimant-name'), { firstName: 'Billy', lastName: 'Wright' });
      expect(ccd.draftSaves).toHaveLength(1);
      expect(lastSave().event_data.citizenPossessionClaim).not.toHaveProperty('saveForLater');
    });

    it('saves the claim as it is from a section check your answers page, keeping what was confirmed', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, confirmedSections: ['tenancy-cya'] });
      const saved = await app.post(claimPath('claimant-cya'), { action: 'saveForLater' });
      expect(saved.location).toBe(claimPath('task-list'));
      expect(lastSave().event_data.citizenPossessionClaim).toMatchObject({
        claimant: NAMED.claimant,
        confirmedSections: ['tenancy-cya'],
        saveForLater: 'YES',
      });
      expect(storedClaim().confirmedSections).toEqual(['tenancy-cya']);
    });
  });

  it('is shown in Welsh', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    expect(text((await app.get(`${claimPath('claimant-name')}?lang=cy`)).text)).toContain('cyWhat is your name?');
  });
});

describe('the claimant’s contact details', () => {
  const NAMED = {
    eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
    claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright' },
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const backLink = async (step: string) =>
    (await page(claimPath(step))).querySelector('.govuk-back-link')?.getAttribute('href')?.split('?')[0];
  const radios = (document: Document, name: string) =>
    [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].map(input => [
      document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim(),
      input.checked,
    ]);
  const ADDRESS = {
    'claimant-addressLine1': '1 Claimant Road',
    'claimant-town': 'Luton',
    'claimant-postcode': 'LU2 2CD',
  };

  describe('the postal address', () => {
    it.each([
      ['an individual', NAMED.claimant, 'claimant-name'],
      ['a registered company', { clientClaimantType: 'ORGANISATION', organisationName: 'Acme' }, 'organisation-name'],
    ])('is asked after the name of %s, and goes back to it', async (_kind, claimant, namePage) => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, claimant });
      expect(await backLink('claimant-address')).toBe(claimPath(namePage));
    });

    it('asks with the address finder', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const document = await page(claimPath('claimant-address'));
      expect(document.title).toMatch(/^What is your postal address\? – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('What is your postal address?');
      const shown = text(document.body.innerHTML);
      expect(shown).toContain('Enter address details Enter a UK postcode');
      expect(shown).toContain('Find address');
      expect(shown).toContain('Enter address manually');
      expect([...document.querySelectorAll('form button')].map(button => button.textContent?.trim())).toEqual(
        expect.arrayContaining(['Save and continue', 'Save for later'])
      );
    });

    it('saves an address entered by hand and goes on to email updates', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const saved = await app.post(claimPath('claimant-address'), { ...ADDRESS, 'claimant-postcode': 'lu2 2cd' });
      expect(saved.location).toMatch(new RegExp(`^${claimPath('claimant-email')}`));
      expect(storedClaim().claimant.address).toEqual({
        AddressLine1: '1 Claimant Road',
        PostTown: 'Luton',
        PostCode: 'LU2 2CD',
      });
    });

    it('asks for each required part of the address and a real postcode', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const empty = text((await app.post(claimPath('claimant-address'), {})).text);
      expect(empty).toContain('Enter the first line of your address');
      expect(empty).toContain('Enter the town or city of your address');
      expect(empty).toContain('Enter the postcode of your address');
      expect(
        text((await app.post(claimPath('claimant-address'), { ...ADDRESS, 'claimant-postcode': 'NOPE' })).text)
      ).toContain('Enter a real postcode, like LU1 1AB');
      expect(ccd.draftSaves).toEqual([]);
    });

    it('shows the saved address, with the manual fields open', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, claimant: { ...NAMED.claimant, address: ABOUT_YOU_AFTER_NAME.address } });
      const document = await page(claimPath('claimant-address'));
      expect(document.querySelector('#claimant-enterManuallyDetails')?.hasAttribute('open')).toBe(true);
      expect(document.querySelector<HTMLInputElement>('input[name="claimant-addressLine1"]')?.value).toBe(
        '1 Claimant Road'
      );
      expect(document.querySelector<HTMLInputElement>('input[name="claimant-postcode"]')?.value).toBe('LU2 2CD');
    });
  });

  describe('email updates', () => {
    it('asks whether to use the account email, and goes back to the postal address', async () => {
      app = await bootMakeAClaim({ email: 'billy.wright@email.com' });
      givenClaim(NAMED);
      const document = await page(claimPath('claimant-email'));
      expect(document.title).toMatch(/^Email updates – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe(
        'Do you want to receive email updates to billy.wright@email.com?'
      );
      expect(text(document.body.innerHTML)).toContain('Important documents like orders will always be sent by post');
      expect(radios(document, 'useAccountEmail')).toEqual([
        ['Yes', false],
        ['No', false],
      ]);
      expect(document.querySelector('label[for="useAccountEmail.emailAddress"]')?.textContent?.trim()).toBe(
        'What email address do you want updates to be sent to?'
      );
      expect(await backLink('claimant-email')).toBe(claimPath('claimant-address'));
    });

    it.each([
      [{ useAccountEmail: 'yes' }, { contactByEmail: 'YES', emailAddress: 'billy.wright@email.com' }],
      [
        { useAccountEmail: 'no', 'useAccountEmail.emailAddress': 'updates@example.com' },
        { contactByEmail: 'NO', emailAddress: 'updates@example.com' },
      ],
    ])('saves %j and goes on to the telephone question', async (body, saved) => {
      app = await bootMakeAClaim({ email: 'billy.wright@email.com' });
      givenClaim(NAMED);
      const answered = await app.post(claimPath('claimant-email'), body);
      expect(answered.location).toMatch(new RegExp(`^${claimPath('claimant-phone')}`));
      expect(storedClaim().claimant).toMatchObject(saved);
    });

    it.each([
      [{}, 'Select whether you want email updates to this address'],
      [{ useAccountEmail: 'no' }, 'Enter the email address you want updates to be sent to'],
      [
        { useAccountEmail: 'no', 'useAccountEmail.emailAddress': 'not-an-email' },
        'Enter an email address in the correct format, like name@example.com',
      ],
      [
        { useAccountEmail: 'no', 'useAccountEmail.emailAddress': `${'a'.repeat(243)}@example.com` },
        'Must be 254 characters or less',
      ],
    ])('refuses %j', async (body, message) => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const refused = await app.post(claimPath('claimant-email'), body);
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain(message);
      expect(ccd.draftSaves).toEqual([]);
    });

    it('asks for another address when the account email is too long to keep, and never saves it', async () => {
      const longEmail = `pl-${'x'.repeat(250)}@example.test`;
      app = await bootMakeAClaim({ email: longEmail });
      givenClaim(NAMED);
      const document = await page(claimPath('claimant-email'));
      expect(document.title).toMatch(/^Email updates – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe(
        'What email address do you want updates to be sent to?'
      );
      expect(document.querySelector('.govuk-inset-text')?.textContent?.trim()).toBe(
        'The email address on your account is too long for us to use. Email addresses can be up to 254 characters.'
      );
      expect(radios(document, 'useAccountEmail')).toEqual([['Another email address', true]]);

      await app.post(claimPath('claimant-email'), { useAccountEmail: 'yes' });
      expect(JSON.stringify(storedClaim() ?? {})).not.toContain(longEmail);
      await app.post(claimPath('claimant-email'), {
        useAccountEmail: 'no',
        'useAccountEmail.emailAddress': 'short@example.test',
      });
      expect(storedClaim().claimant).toMatchObject({ contactByEmail: 'NO', emailAddress: 'short@example.test' });
    });

    it.each([
      [{ contactByEmail: 'YES', emailAddress: 'pl-0001@example.test' }, 'yes', ''],
      [{ contactByEmail: 'NO', emailAddress: 'updates@example.com' }, 'no', 'updates@example.com'],
    ])('shows the saved answer %j', async (saved, checked, email) => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, claimant: { ...NAMED.claimant, ...saved } });
      const document = await page(claimPath('claimant-email'));
      expect(document.querySelector<HTMLInputElement>('input[name="useAccountEmail"]:checked')?.value).toBe(checked);
      expect(document.querySelector<HTMLInputElement>('input[name="useAccountEmail.emailAddress"]')?.value ?? '').toBe(
        email
      );
    });
  });

  describe('the telephone question', () => {
    it('keeps About you in progress, even once its summary is continued from, while Yes has no phone number', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...NAMED,
        claimant: { ...NAMED.claimant, ...ABOUT_YOU_AFTER_NAME },
        hasAdditionalClaimants: 'NO',
        confirmedSections: ['claimant-cya'],
      });
      const status = async () =>
        text((await app.get(claimPath('task-list'))).text).match(
          /About you and your contact preferences (In progress|Done)/
        )?.[1];
      expect(await status()).toBe('Done');
      await app.post(claimPath('claimant-phone'), {
        contactByPhone: 'yes',
        'contactByPhone.phoneNumber': '',
        action: 'saveForLater',
      });
      expect(storedClaim().claimant).toMatchObject({ contactByPhone: 'YES' });
      expect(storedClaim().claimant.phoneNumber).toBeUndefined();
      await app.post(claimPath('claimant-cya'), {});
      expect(storedClaim().confirmedSections).toEqual(['claimant-cya']);
      expect(await status()).toBe('In progress');
    });

    it('asks whether the claimant can be phoned, and goes back to email updates', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const document = await page(claimPath('claimant-phone'));
      expect(document.title).toMatch(/^Do you want to be contacted by telephone\? – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Do you want to be contacted by telephone?');
      expect(text(document.body.innerHTML)).toContain(
        'We might need to contact you by telephone with urgent updates about your case'
      );
      expect(radios(document, 'contactByPhone')).toEqual([
        ['Yes', false],
        ['No', false],
      ]);
      expect(document.querySelector('label[for="contactByPhone.phoneNumber"]')?.textContent?.trim()).toBe(
        'UK phone number'
      );
      expect(await backLink('claimant-phone')).toBe(claimPath('claimant-email'));
    });

    it.each([
      [{ contactByPhone: 'yes', 'contactByPhone.phoneNumber': '07700 900 982' }, '07700 900 982'],
      [{ contactByPhone: 'no', 'contactByPhone.phoneNumber': '07700 900 982' }, undefined],
    ])('saves %j and goes on to the text message question', async (body, phoneNumber) => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, claimant: { ...NAMED.claimant, contactByPhone: 'YES', phoneNumber: '01632 960 001' } });
      const answered = await app.post(claimPath('claimant-phone'), body);
      expect(answered.location).toMatch(new RegExp(`^${claimPath('claimant-text-message')}`));
      expect(storedClaim().claimant.phoneNumber).toBe(phoneNumber);
    });

    it.each([
      [{}, 'Select whether you want to be contacted by telephone'],
      [{ contactByPhone: 'yes' }, 'Enter your phone number'],
      [
        { contactByPhone: 'yes', 'contactByPhone.phoneNumber': '12345' },
        'Enter a UK phone number, like 01632 960 001 or 07700 900 982',
      ],
      [
        { contactByPhone: 'yes', 'contactByPhone.phoneNumber': '+44 7 7 0 0 9 0 0 9 8 2' },
        'Must be 20 characters or less',
      ],
    ])('refuses %j', async (body, message) => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const refused = await app.post(claimPath('claimant-phone'), body);
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain(message);
      expect(ccd.draftSaves).toEqual([]);
    });

    it.each([
      [{ contactByPhone: 'YES', phoneNumber: '07700 900 982' }, 'yes', '07700 900 982'],
      [{ contactByPhone: 'NO' }, 'no', ''],
    ])('shows the saved answer %j', async (saved, checked, number) => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, claimant: { ...NAMED.claimant, ...saved } });
      const document = await page(claimPath('claimant-phone'));
      expect(document.querySelector<HTMLInputElement>('input[name="contactByPhone"]:checked')?.value).toBe(checked);
      expect(document.querySelector<HTMLInputElement>('input[name="contactByPhone.phoneNumber"]')?.value ?? '').toBe(
        number
      );
    });
  });

  describe('the text message question', () => {
    const post = (body: Record<string, string>) => app.post(claimPath('claimant-text-message'), body);

    it('asks as the respond to claim journey does, and goes back to the telephone question', async () => {
      app = await bootMakeAClaim();
      givenClaim(NAMED);
      const document = await page(claimPath('claimant-text-message'));
      expect(document.title).toMatch(/^Contact by text message –/);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Contact by text message');
      expect(document.querySelector('main .govuk-grid-column-two-thirds p.govuk-body')?.textContent?.trim()).toBe(
        'We might also send updates about your case by text message.'
      );
      expect(document.querySelector('legend')?.textContent?.trim()).toBe(
        'Are you happy to be contacted by text message?'
      );
      expect(radios(document, 'contactByText')).toEqual([
        ['Yes', false],
        ['No', false],
      ]);
      expect(document.querySelector('label[for="contactByText.textMessageNumber"]')?.textContent?.trim()).toBe(
        'UK mobile number'
      );
      expect(await backLink('claimant-text-message')).toBe(claimPath('claimant-phone'));
    });

    it('is required when Yes is chosen, even when the claimant gave a phone number', async () => {
      app = await bootMakeAClaim();
      givenClaim({ claimant: { contactByPhone: 'YES', phoneNumber: '07700900982' } });
      const refused = await post({ contactByText: 'yes' });
      expect(text(refused.text)).toContain('Enter a UK mobile number');
      expect(storedClaim().claimant).toEqual({ contactByPhone: 'YES', phoneNumber: '07700900982' });
    });

    it('asks for an answer', async () => {
      app = await bootMakeAClaim();
      givenClaim({ claimant: { contactByPhone: 'NO' } });
      expect(text((await post({})).text)).toContain('Select if you want to be contacted by text message.');
    });

    it.each(['07700 90098', '01632 960 001', '+447700900982', 'abc'])(
      'refuses %s as a UK mobile number',
      async number => {
        app = await bootMakeAClaim();
        givenClaim({ claimant: { contactByPhone: 'NO' } });
        const refused = await post({ contactByText: 'yes', 'contactByText.textMessageNumber': number });
        expect(text(refused.text)).toContain('Enter a UK mobile number, like 07700 900 982');
        expect(storedClaim().claimant).toEqual({ contactByPhone: 'NO' });
      }
    );

    it('saves a UK mobile number, even when it is the same as the phone number', async () => {
      app = await bootMakeAClaim();
      givenClaim({ claimant: { contactByPhone: 'YES', phoneNumber: '07700900982' } });
      await post({ contactByText: 'yes', 'contactByText.textMessageNumber': '07700900982' });
      expect(storedClaim().claimant).toEqual({
        contactByPhone: 'YES',
        phoneNumber: '07700900982',
        contactByText: 'YES',
        textMessageNumber: '07700900982',
      });
    });

    it('needs no number for No, and drops one given before', async () => {
      app = await bootMakeAClaim();
      givenClaim({ claimant: { contactByPhone: 'NO', contactByText: 'YES', textMessageNumber: '07700900111' } });
      expect((await post({ contactByText: 'no' })).status).toBe(303);
      expect(storedClaim().claimant).toEqual({ contactByPhone: 'NO', contactByText: 'NO' });
    });

    it.each([
      [{ contactByText: 'YES', textMessageNumber: '07700 900 111' }, 'yes', '07700 900 111'],
      [{ contactByText: 'NO' }, 'no', ''],
    ])('shows the saved answer %j', async (saved, checked, number) => {
      app = await bootMakeAClaim();
      givenClaim({ ...NAMED, claimant: { ...NAMED.claimant, ...saved } });
      const document = await page(claimPath('claimant-text-message'));
      expect(document.querySelector<HTMLInputElement>('input[name="contactByText"]:checked')?.value).toBe(checked);
      expect(
        document.querySelector<HTMLInputElement>('input[name="contactByText.textMessageNumber"]')?.value ?? ''
      ).toBe(number);
    });
  });

  it('shows another email address under No, and the plain question when the account email is too long', async () => {
    const rowsOf = async (path: string) =>
      new Map(
        [...(await page(path)).querySelectorAll('.govuk-summary-list__row')].map(row => [
          row.querySelector('.govuk-summary-list__key')?.textContent?.trim() ?? '',
          row.querySelector('.govuk-summary-list__value')?.innerHTML.replace(/<br>/g, ' | ').trim() ?? '',
        ])
      );
    const claim = {
      ...NAMED,
      claimant: {
        ...NAMED.claimant,
        ...ABOUT_YOU_AFTER_NAME,
        contactByEmail: 'NO',
        emailAddress: 'updates@example.com',
      },
      hasAdditionalClaimants: 'NO',
    };
    app = await bootMakeAClaim({ email: 'billy.wright@email.com' });
    givenClaim(claim);
    expect(
      (await rowsOf(claimPath('claimant-cya'))).get('Do you want to receive email updates to billy.wright@email.com?')
    ).toBe('No | updates@example.com');
    app.close();

    app = await bootMakeAClaim({ email: `pl-${'x'.repeat(250)}@example.test` });
    givenClaim(claim);
    expect((await rowsOf(claimPath('claimant-cya'))).get('What email address do you want updates to be sent to?')).toBe(
      'updates@example.com'
    );
  });

  it('is shown in Welsh', async () => {
    app = await bootMakeAClaim();
    givenClaim(NAMED);
    expect(text((await app.get(`${claimPath('claimant-phone')}?lang=cy`)).text)).toContain(
      'cyDo you want to be contacted by telephone?'
    );
  });
});

describe('other claimants and the About you summary', () => {
  const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' } };
  const ANSWERED = {
    ...STARTED,
    claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'Jo', lastName: 'Smith', ...ABOUT_YOU_AFTER_NAME },
    hasAdditionalClaimants: 'NO',
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const buttons = (document: Document) =>
    [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
  const backLink = (document: Document) =>
    document.querySelector('.govuk-back-link')?.getAttribute('href')?.split('?')[0];
  const rowsOf = async (path: string) =>
    [...(await page(path)).querySelectorAll('.govuk-summary-list__row')].map(row => [
      row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
      row.querySelector('.govuk-summary-list__value')?.innerHTML.replace(/<br>/g, ' | ').trim(),
    ]);
  const statusOfAboutYou = async () =>
    text((await app.get(claimPath('task-list'))).text).match(
      /About you and your contact preferences (Available|In progress|Done)/
    )?.[1];

  describe('the multiple claimants question', () => {
    it('is asked after the text message question, and goes back to it', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const texted = await app.post(claimPath('claimant-text-message'), { contactByText: 'no' });
      expect(texted.location).toMatch(new RegExp(`^${claimPath('multiple-claimants')}`));
      const document = await page(claimPath('multiple-claimants'));
      expect(document.title).toMatch(/^Do you want to add another claimant to this claim\? – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe(
        'Do you want to add another claimant to this claim?'
      );
      expect(text(document.body.innerHTML)).toContain(
        'As you are making this claim, you are a claimant. Other claimants might be people who share ownership of the property with you.'
      );
      expect(
        [...document.querySelectorAll('input[name="multipleClaimants"] + label')].map(label =>
          label.textContent?.trim()
        )
      ).toEqual(['Yes', 'No']);
      expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
      expect(backLink(document)).toBe(claimPath('claimant-text-message'));
    });

    it('saves No and goes on to the section’s check your answers', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const answered = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' });
      expect(answered.location).toMatch(new RegExp(`^${claimPath('claimant-cya')}`));
      expect(storedClaim().hasAdditionalClaimants).toBe('NO');
    });

    it('saves Yes and goes on to the first additional claimant, leaving the section in progress', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ANSWERED, claimant: { ...ANSWERED.claimant }, hasAdditionalClaimants: undefined });
      const answered = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' });
      expect(answered.location).toBe(`${claimPath('additional-claimant-type')}?index=0`);
      expect(storedClaim().hasAdditionalClaimants).toBe('YES');
      await app.post(claimPath('claimant-cya'), {});
      expect(await statusOfAboutYou()).toBe('In progress');
    });

    it('returns to the task list on Save for later, whatever the answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const saved = await app.post(claimPath('multiple-claimants'), {
        multipleClaimants: 'yes',
        action: 'saveForLater',
      });
      expect(saved.location).toBe(claimPath('task-list'));
      expect(storedClaim().hasAdditionalClaimants).toBe('YES');
    });

    it('asks for an answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const refused = await app.post(claimPath('multiple-claimants'), {});
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain('Select whether you want to add another claimant');
      expect(ccd.draftSaves).toEqual([]);
    });

    it('shows the saved answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(ANSWERED);
      expect(
        (await page(claimPath('multiple-claimants'))).querySelector<HTMLInputElement>(
          'input[name="multipleClaimants"]:checked'
        )?.value
      ).toBe('no');
    });
  });

  describe('the About you check your answers page', () => {
    it('shows one card, goes back to the multiple claimants question and returns to the task list as Done', async () => {
      app = await bootMakeAClaim();
      givenClaim(ANSWERED);
      const document = await page(claimPath('claimant-cya'));
      expect(document.title).toMatch(/^Check your answers – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Check your answers');
      expect(
        [...document.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())
      ).toEqual(['About you and your contact preferences']);
      expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
      expect(backLink(document)).toBe(claimPath('multiple-claimants'));

      expect((await app.post(claimPath('claimant-cya'), {})).location).toBe(claimPath('task-list'));
      expect(await statusOfAboutYou()).toBe('Done');
    });

    it('has no row for the multiple claimants answer, and shows each answer on its own line', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED,
        claimant: {
          ...ANSWERED.claimant,
          contactByEmail: 'NO',
          emailAddress: 'updates@example.com',
          contactByText: 'YES',
          textMessageNumber: '07700 900 111',
        },
      });
      expect(await rowsOf(claimPath('claimant-cya'))).toEqual([
        ['Are you claiming as an individual or a registered company?', 'An individual'],
        ['What is your name?', 'Jo Smith'],
        ['Your postal address', '1 Claimant Road | Luton | LU2 2CD'],
        ['Do you want to receive email updates to pl-0001@example.test?', 'No | updates@example.com'],
        ['Do you want to be contacted by telephone?', 'Yes | 07700 900 982'],
        ['Are you happy to be contacted by text message?', 'Yes | 07700 900 111'],
      ]);
    });

    it('shows No for a claimant who does not want calls', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ANSWERED, claimant: { ...ANSWERED.claimant, contactByPhone: 'NO', phoneNumber: undefined } });
      expect(await rowsOf(claimPath('claimant-cya'))).toContainEqual([
        'Do you want to be contacted by telephone?',
        'No',
      ]);
    });

    it('shows neither name row until the claimant says whether they are an individual or a company', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      expect((await rowsOf(claimPath('claimant-cya'))).map(([label]) => label)).toEqual([
        'Are you claiming as an individual or a registered company?',
        'Your postal address',
        'Do you want to receive email updates to pl-0001@example.test?',
        'Do you want to be contacted by telephone?',
        'Are you happy to be contacted by text message?',
      ]);
      expect((await rowsOf(claimPath('claimant-cya'))).every(([, value]) => value === 'Not answered')).toBe(true);
    });
  });
});

describe('additional claimants', () => {
  const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' } };
  const CLAIMANT = {
    clientClaimantType: 'INDIVIDUAL',
    firstName: 'Billy',
    lastName: 'Wright',
    ...ABOUT_YOU_AFTER_NAME,
  };
  const ASKED = { ...STARTED, claimant: { ...CLAIMANT }, hasAdditionalClaimants: 'YES' };
  const JO = {
    claimantType: 'INDIVIDUAL',
    firstName: 'Jo',
    lastName: 'Smith',
    address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
    emailAddress: 'jo@example.test',
    contactByPhone: 'NO',
    contactByText: 'NO',
  };
  const WITH_JO = { ...ASKED, additionalClaimants: [{ id: 'one', value: JO }] };
  const at = (step: string, index = 0) => `${claimPath(step)}?index=${index}`;
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const buttons = (document: Document) =>
    [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
  const backLink = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
  const heading = (document: Document) => document.querySelector('h1')?.textContent?.trim();
  const hint = (document: Document) => document.querySelector('.govuk-hint')?.textContent?.trim();
  const radioLabels = (document: Document, name: string) =>
    [...document.querySelectorAll(`input[name="${name}"] + label`)].map(label => label.textContent?.trim());
  const statusOfAboutYou = async () =>
    text((await app.get(claimPath('task-list'))).text).match(
      /About you and your contact preferences (Available|In progress|Done)/
    )?.[1];

  describe('the multiple claimants question', () => {
    it('goes on to the next claimant’s type on Yes', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, claimant: CLAIMANT, hasAdditionalClaimants: 'NO' });
      const answered = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' });
      expect(answered.location).toBe(at('additional-claimant-type'));
      expect(storedClaim().hasAdditionalClaimants).toBe('YES');
      expect(heading(await page(answered.location!))).toBe(
        'Is the next claimant an individual or a registered company?'
      );
    });

    it('is asked afresh once a claimant is added, and Yes asks for a new one', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect(
        (await page(claimPath('multiple-claimants'))).querySelector('input[name="multipleClaimants"]:checked')
      ).toBeNull();
      expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
        at('additional-claimant-type', 1)
      );
    });

    it('finishes an unanswered claimant before asking for a new one', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ASKED,
        additionalClaimants: [
          { id: 'one', value: JO },
          { id: 'two', value: { claimantType: 'INDIVIDUAL' } },
        ],
      });
      expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
        at('additional-claimant-type', 1)
      );
    });

    it('keeps the answered claimants on No and drops an unfinished one', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ASKED,
        additionalClaimants: [
          { id: 'one', value: JO },
          { id: 'two', value: { claimantType: 'ORGANISATION' } },
        ],
      });
      const answered = await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' });
      expect(answered.location).toMatch(new RegExp(`^${claimPath('claimant-cya')}`));
      expect(storedClaim().hasAdditionalClaimants).toBe('YES');
      expect(storedClaim().additionalClaimants.map((claimant: { id: string }) => claimant.id)).toEqual(['one']);
    });

    it('drops the additional claimants on No when none was finished', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ASKED, additionalClaimants: [{ id: 'one', value: { claimantType: 'INDIVIDUAL' } }] });
      await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' });
      expect(storedClaim().hasAdditionalClaimants).toBe('NO');
      expect(storedClaim().additionalClaimants).toBeUndefined();
    });
  });

  describe('the pages for each claimant', () => {
    it('asks an individual’s type, name, address, email, telephone and text message, then whether there is another', async () => {
      app = await bootMakeAClaim();
      givenClaim(ASKED);
      expect(
        (await app.post(at('additional-claimant-type'), { individualOrOrganisation: 'INDIVIDUAL' })).location
      ).toBe(at('additional-claimant-name'));
      expect((await app.post(at('additional-claimant-name'), { firstName: 'Jo', lastName: 'Smith' })).location).toBe(
        at('additional-claimant-address')
      );
      expect(
        (
          await app.post(at('additional-claimant-address'), {
            'additionalClaimant-addressLine1': '1 Low Road',
            'additionalClaimant-town': 'Leeds',
            'additionalClaimant-postcode': 'ls1 1aa',
          })
        ).location
      ).toBe(at('additional-claimant-email'));
      expect((await app.post(at('additional-claimant-email'), { emailAddress: 'jo@example.test' })).location).toBe(
        at('additional-claimant-phone')
      );
      expect(
        (
          await app.post(at('additional-claimant-phone'), {
            contactByPhone: 'yes',
            'contactByPhone.phoneNumber': '07700 900 982',
          })
        ).location
      ).toBe(at('additional-claimant-text-message'));
      expect(
        (
          await app.post(at('additional-claimant-text-message'), {
            contactByText: 'yes',
            'contactByText.textMessageNumber': '07700 900 111',
          })
        ).location
      ).toBe(claimPath('multiple-claimants'));

      expect(storedClaim().additionalClaimants).toEqual([
        {
          id: expect.any(String),
          value: {
            claimantType: 'INDIVIDUAL',
            firstName: 'Jo',
            lastName: 'Smith',
            address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
            emailAddress: 'jo@example.test',
            contactByPhone: 'YES',
            phoneNumber: '07700 900 982',
            contactByText: 'YES',
            textMessageNumber: '07700 900 111',
          },
        },
      ]);
    });

    it('asks a company for its name, dropping the name of the individual it replaces', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect(
        (await app.post(at('additional-claimant-type'), { individualOrOrganisation: 'ORGANISATION' })).location
      ).toBe(at('additional-claimant-organisation-name'));
      expect(
        (await app.post(at('additional-claimant-organisation-name'), { organisationName: 'Acme Lettings Ltd' }))
          .location
      ).toBe(at('additional-claimant-address'));
      expect(storedClaim().additionalClaimants[0].value).toMatchObject({
        claimantType: 'ORGANISATION',
        organisationName: 'Acme Lettings Ltd',
      });
      expect(storedClaim().additionalClaimants[0].value.firstName).toBeUndefined();
    });

    it('shows the type question', async () => {
      app = await bootMakeAClaim();
      givenClaim(ASKED);
      const document = await page(at('additional-claimant-type'));
      expect(document.title).toMatch(/^Is the next claimant an individual or a registered company\? – /);
      expect(heading(document)).toBe('Is the next claimant an individual or a registered company?');
      expect(hint(document)).toBe('If they are registered on Companies House as a landlord, they are a company.');
      expect(radioLabels(document, 'individualOrOrganisation')).toEqual(['An individual', 'A registered company']);
      expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
      expect(backLink(document)).toBe(claimPath('multiple-claimants'));
    });

    it('shows the name pages', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const name = await page(at('additional-claimant-name'));
      expect(name.title).toMatch(/^What is their name\? – /);
      expect(heading(name)).toBe('What is their name?');
      expect(name.querySelector('label[for="firstName"]')?.textContent?.trim()).toBe('First name');
      expect(name.querySelector('label[for="lastName"]')?.textContent?.trim()).toBe('Last name');
      expect(buttons(name)).toEqual(['Save and continue', 'Save for later']);
      expect(backLink(name)).toBe(at('additional-claimant-type'));

      const company = await page(at('additional-claimant-organisation-name'));
      expect(company.title).toMatch(/^What is their company or organisation’s name\? – /);
      expect(heading(company)).toBe('What is their company or organisation’s name?');
      expect(company.querySelector('label[for="organisationName"]')?.textContent?.trim()).toBe(
        'Company or organisation’s name'
      );
      expect(backLink(company)).toBe(at('additional-claimant-type'));
    });

    it('shows the postal address page, going back to the name the claimant was asked', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const document = await page(at('additional-claimant-address'));
      expect(document.title).toMatch(/^What is their postal address\? – /);
      expect(heading(document)).toBe('What is their postal address?');
      expect(text(document.body.innerHTML)).toContain('Enter a UK postcode');
      expect(text(document.body.innerHTML)).toContain('Find address');
      expect(text(document.body.innerHTML)).toContain('Enter address manually');
      expect(backLink(document)).toBe(at('additional-claimant-name'));

      givenClaim({
        ...ASKED,
        additionalClaimants: [{ id: 'one', value: { claimantType: 'ORGANISATION' } }],
      });
      expect(backLink(await page(at('additional-claimant-address')))).toBe(at('additional-claimant-organisation-name'));
    });

    it('shows the email page', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const document = await page(at('additional-claimant-email'));
      expect(document.title).toMatch(/^What is their email address\? – /);
      expect(heading(document)).toBe('What is their email address?');
      expect(hint(document)).toBe('Important documents like orders will always be sent by post');
      expect(document.querySelector<HTMLInputElement>('input[name="emailAddress"]')?.value).toBe('jo@example.test');
      expect(backLink(document)).toBe(at('additional-claimant-address'));
    });

    it('shows the telephone question, with the number for Yes', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const document = await page(at('additional-claimant-phone'));
      expect(document.title).toMatch(/^Do they want to be contacted by telephone\? – /);
      expect(heading(document)).toBe('Do they want to be contacted by telephone?');
      expect(text(document.body.innerHTML)).toContain(
        'We might need to contact you by telephone with urgent updates about your case'
      );
      expect(radioLabels(document, 'contactByPhone')).toEqual(['Yes', 'No']);
      expect(document.querySelector('label[for="contactByPhone.phoneNumber"]')?.textContent?.trim()).toBe(
        'UK phone number'
      );
      expect(backLink(document)).toBe(at('additional-claimant-email'));
    });

    it('shows the text message question, with the mobile number for Yes', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const document = await page(at('additional-claimant-text-message'));
      expect(document.title).toMatch(/^Contact by text message – /);
      expect(heading(document)).toBe('Contact by text message');
      expect(text(document.body.innerHTML)).toContain('We might also send updates about the case by text message.');
      expect(document.querySelector('legend')?.textContent?.trim()).toBe(
        'Are they happy to be contacted by text message?'
      );
      expect(radioLabels(document, 'contactByText')).toEqual(['Yes', 'No']);
      expect(document.querySelector('label[for="contactByText.textMessageNumber"]')?.textContent?.trim()).toBe(
        'UK mobile number'
      );
      expect(backLink(document)).toBe(at('additional-claimant-phone'));
    });

    it('shows each saved answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const checked = async (step: string, name: string) =>
        (await page(at(step))).querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value;
      expect(await checked('additional-claimant-type', 'individualOrOrganisation')).toBe('INDIVIDUAL');
      expect((await page(at('additional-claimant-name'))).querySelector<HTMLInputElement>('#lastName')?.value).toBe(
        'Smith'
      );
      expect(
        (await page(at('additional-claimant-address'))).querySelector<HTMLInputElement>(
          'input[name="additionalClaimant-addressLine1"]'
        )?.value
      ).toBe('1 Low Road');
      expect(await checked('additional-claimant-phone', 'contactByPhone')).toBe('no');
      expect(await checked('additional-claimant-text-message', 'contactByText')).toBe('no');
    });

    it('says what to answer when a page is left empty, and saves nothing', async () => {
      app = await bootMakeAClaim();
      givenClaim(ASKED);
      const refused = async (step: string, body: Record<string, string> = {}) => {
        const response = await app.post(at(step), body);
        expect(response.status).toBe(400);
        return text(response.text);
      };
      expect(await refused('additional-claimant-type')).toContain(
        'Select whether the next claimant is an individual or a registered company'
      );
      expect(await refused('additional-claimant-name')).toContain('Enter their first name');
      expect(await refused('additional-claimant-name')).toContain('Enter their last name');
      expect(await refused('additional-claimant-organisation-name')).toContain(
        'Enter their company or organisation’s name'
      );
      expect(await refused('additional-claimant-address')).toContain('Enter the first line of their address');
      expect(await refused('additional-claimant-email', { emailAddress: 'x' })).toContain(
        'Enter an email address in the correct format, like name@example.com'
      );
      expect(await refused('additional-claimant-phone')).toContain(
        'Select whether they want to be contacted by telephone'
      );
      expect(await refused('additional-claimant-phone', { contactByPhone: 'yes' })).toContain(
        'Enter their phone number'
      );
      expect(await refused('additional-claimant-text-message')).toContain(
        'Select if they want to be contacted by text message.'
      );
      expect(await refused('additional-claimant-text-message', { contactByText: 'yes' })).toContain(
        'Enter a UK mobile number'
      );
      expect(
        await refused('additional-claimant-text-message', {
          contactByText: 'yes',
          'contactByText.textMessageNumber': '01632 960 001',
        })
      ).toContain('Enter a UK mobile number, like 07700 900 982');
      expect(ccd.draftSaves).toEqual([]);
    });

    it('takes a blank email as no email', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ASKED, additionalClaimants: [{ id: 'one', value: { ...JO, emailAddress: undefined } }] });
      expect((await app.post(at('additional-claimant-email'), { emailAddress: '' })).location).toBe(
        at('additional-claimant-phone')
      );
      expect(storedClaim().additionalClaimants[0].value.emailAddress).toBe('');
    });

    it('returns to the task list on Save for later, leaving the section in progress', async () => {
      app = await bootMakeAClaim();
      givenClaim(ASKED);
      const saved = await app.post(at('additional-claimant-type'), {
        individualOrOrganisation: 'INDIVIDUAL',
        action: 'saveForLater',
      });
      expect(saved.location).toBe(claimPath('task-list'));
      expect(storedClaim().additionalClaimants[0].value).toEqual({ claimantType: 'INDIVIDUAL' });
      expect(await statusOfAboutYou()).toBe('In progress');
    });

    it('keeps the claimant the page is about when the language is switched', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const document = await page(at('additional-claimant-name', 1));
      expect(document.querySelector('a.language')?.getAttribute('href')).toBe('?index=1&lang=cy');
      expect(text((await app.get(`${at('additional-claimant-name')}&lang=cy`)).text)).toContain(
        'cyWhat is their name?'
      );
    });
  });

  describe('the About you check your answers page', () => {
    const rowsOf = (document: Document, cardId: string) =>
      [
        ...(document
          .querySelector(`#summary-${cardId}`)
          ?.closest('.govuk-summary-card')
          ?.querySelectorAll('.govuk-summary-list__row') ?? []),
      ].map(row => [
        row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__value')?.innerHTML.replace(/<br>/g, ' | ').trim(),
      ]);
    const links = (document: Document) =>
      [...document.querySelectorAll('.govuk-summary-list__actions a')].map(link => link.getAttribute('href'));

    it('shows a card for each additional claimant, with Change and Remove links', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...WITH_JO,
        additionalClaimants: [
          { id: 'one', value: { ...JO, contactByPhone: 'YES', phoneNumber: '07700 900 982' } },
          {
            id: 'two',
            value: { claimantType: 'ORGANISATION', organisationName: 'Acme Ltd', emailAddress: '' },
          },
        ],
      });
      const document = await page(claimPath('claimant-cya'));
      expect(
        [...document.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())
      ).toEqual(['About you and your contact preferences', 'Additional claimant 1', 'Additional claimant 2']);
      expect(rowsOf(document, 'additionalClaimant1')).toEqual([
        ['Is the next claimant an individual or a registered company?', 'An individual'],
        ['What is their name?', 'Jo Smith'],
        ['What is their postal address?', '1 Low Road | Leeds | LS1 1AA'],
        ['What is their email address?', 'jo@example.test'],
        ['Do they want to be contacted by telephone?', 'Yes | 07700 900 982'],
        ['Are they happy to be contacted by text message?', 'No'],
      ]);
      expect(rowsOf(document, 'additionalClaimant2')).toEqual([
        ['Is the next claimant an individual or a registered company?', 'A registered company'],
        ['What is their company or organisation’s name?', 'Acme Ltd'],
        ['What is their postal address?', 'Not answered'],
        ['What is their email address?', 'Not provided'],
        ['Do they want to be contacted by telephone?', 'Not answered'],
        ['Are they happy to be contacted by text message?', 'Not answered'],
      ]);
      expect(links(document)).toEqual(
        expect.arrayContaining([
          `${at('additional-claimant-type')}&returnTo=claimant-cya`,
          `${claimPath('remove-claimant')}?id=one&returnTo=claimant-cya`,
          `${at('additional-claimant-name')}&returnTo=claimant-cya`,
          `${at('additional-claimant-text-message')}&returnTo=claimant-cya`,
          `${claimPath('remove-claimant')}?id=two&returnTo=claimant-cya`,
          `${at('additional-claimant-organisation-name', 1)}&returnTo=claimant-cya`,
        ])
      );
    });

    it('is Done once the additional claimants are answered, there are no more, and the summary is continued from', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' })).location).toBe(
        `${claimPath('claimant-cya')}?nav=1`
      );
      expect(storedClaim().additionalClaimantsConfirmed).toBe('YES');
      expect(await statusOfAboutYou()).toBe('In progress');
      await app.post(claimPath('claimant-cya'), {});
      expect(await statusOfAboutYou()).toBe('Done');
    });

    it('asks the claimants question again when the claimant left it unanswered after finishing a claimant', async () => {
      app = await bootMakeAClaim();
      givenClaim(ASKED);
      await app.post(at('additional-claimant-type'), { individualOrOrganisation: 'INDIVIDUAL' });
      expect(storedClaim().additionalClaimantsConfirmed).toBe('NO');
      givenClaim({ ...storedClaim(), additionalClaimants: [{ id: 'one', value: JO }] });
      expect((await app.post(at('additional-claimant-text-message'), { contactByText: 'no' })).location).toBe(
        claimPath('multiple-claimants')
      );

      const resumed = await app.post(claimPath('claimant-text-message'), { contactByText: 'no' });
      expect(resumed.location).toBe(`${claimPath('multiple-claimants')}?nav=1`);
      const changed = await app.post(`${claimPath('claimant-text-message')}?returnTo=claimant-cya`, {
        contactByText: 'no',
      });
      expect(changed.location).toBe(`${claimPath('multiple-claimants')}?returnTo=claimant-cya`);
      await app.post(claimPath('claimant-cya'), {});
      expect(await statusOfAboutYou()).toBe('In progress');
    });

    it('shows a No to more claimants back, and asks again once another claimant is added', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...WITH_JO, additionalClaimantsConfirmed: 'YES' });
      const checked = async () =>
        (await page(claimPath('multiple-claimants'))).querySelector<HTMLInputElement>(
          'input[name="multipleClaimants"]:checked'
        )?.value;
      expect(await checked()).toBe('no');
      expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
        at('additional-claimant-type', 1)
      );
      expect(storedClaim().additionalClaimantsConfirmed).toBe('NO');
      expect(await checked()).toBeUndefined();
    });

    it('stays in progress while an additional claimant is unanswered', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ASKED, additionalClaimants: [{ id: 'one', value: { ...JO, contactByText: undefined } }] });
      await app.post(claimPath('claimant-cya'), {});
      expect(await statusOfAboutYou()).toBe('In progress');
    });
  });

  describe('the Back link of the other claimants question', () => {
    it("goes to the lead claimant's text message page the first time it is asked", async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, claimant: CLAIMANT, hasAdditionalClaimants: 'NO' });
      expect(backLink(await page(claimPath('multiple-claimants')))?.split('?')[0]).toBe(
        claimPath('claimant-text-message')
      );
    });

    it("goes to the last additional claimant's text message page once a claimant has been added", async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...WITH_JO,
        additionalClaimants: [...WITH_JO.additionalClaimants, { id: 'two', value: { ...JO, firstName: 'Al' } }],
      });
      expect(backLink(await page(claimPath('multiple-claimants')))).toBe(at('additional-claimant-text-message', 1));
    });

    it('goes to the summary when opened from a Change link', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect(backLink(await page(`${claimPath('multiple-claimants')}?returnTo=claimant-cya`))).toBe(
        claimPath('claimant-cya')
      );
    });
  });

  describe('removing an additional claimant', () => {
    const TWO = {
      ...ASKED,
      additionalClaimants: [
        { id: 'one', value: JO },
        { id: 'two', value: { ...JO, firstName: 'Al', lastName: 'Jones' } },
      ],
      confirmedSections: ['claimant-cya'],
    };
    const removePath = `${claimPath('remove-claimant')}?id=two`;

    it('asks to confirm, with Continue only, going back to the summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      const document = await page(removePath);
      expect(document.title).toMatch(/^Remove a claimant – /);
      expect(heading(document)).toBe('Are you sure you want to remove Al Jones from the claim?');
      expect(radioLabels(document, 'confirmRemove')).toEqual(['Yes', 'No']);
      expect(buttons(document)).toEqual(['Continue']);
      expect(backLink(document)).toBe(claimPath('claimant-cya'));
    });

    it('asks for an answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      const refused = await app.post(removePath, {});
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain('Select whether you want to remove this claimant');
      expect(storedClaim().additionalClaimants).toHaveLength(2);
    });

    it('keeps the claimant on No', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      expect((await app.post(removePath, { confirmRemove: 'no' })).location).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants).toHaveLength(2);
    });

    it('removes the claimant on Yes, and the summary needs continuing from again', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      expect((await app.post(removePath, { confirmRemove: 'yes' })).location).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants.map((claimant: { id: string }) => claimant.id)).toEqual(['one']);
      expect(storedClaim().hasAdditionalClaimants).toBe('YES');
      expect(await statusOfAboutYou()).toBe('In progress');
    });

    it('answers No to other claimants once the last is removed', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      await app.post(`${claimPath('remove-claimant')}?id=one`, { confirmRemove: 'yes' });
      expect(storedClaim().hasAdditionalClaimants).toBe('NO');
      expect(storedClaim().additionalClaimants).toBeUndefined();
      expect(text((await app.get(claimPath('claimant-cya'))).text)).not.toContain('Additional claimant');
    });

    it('sends a link to a claimant no longer on the claim to the summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      expect((await app.get(`${claimPath('remove-claimant')}?id=gone`)).location).toBe(claimPath('claimant-cya'));
    });
  });
});

describe('the defendants’ names and addresses for service', () => {
  const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' } };
  const ONE_DEFENDANT = {
    ...STARTED,
    defendants: [
      {
        id: 'first',
        value: {
          nameKnown: 'YES',
          firstName: 'Sam',
          lastName: 'Smith',
          addressKnown: 'YES',
          addressSameAsPossession: 'YES',
        },
      },
    ],
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const buttons = (document: Document) =>
    [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
  const backLink = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
  const paragraphs = (document: Document) =>
    [...document.querySelectorAll('main p.govuk-body')].map(paragraph => paragraph.textContent?.trim());
  const radioLabels = (document: Document, name: string) =>
    [...document.querySelectorAll(`input[name="${name}"] + label`)].map(label => label.textContent?.trim());
  const OTHER_ADDRESS = {
    'defendant-addressLine1': '2 Other Road',
    'defendant-town': 'Luton',
    'defendant-postcode': 'lu2 2bb',
  };

  describe('About the defendants', () => {
    it('explains what is asked, offers only Continue, and goes back to the task list', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const document = await page(claimPath('defendant-details'));
      expect(document.title).toMatch(/^About the defendants – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('About the defendants');
      expect(paragraphs(document)).toEqual(
        expect.arrayContaining([
          'You must now provide details of the person or people you’re making the claim against. This could be your tenant, licensee or occupation contract holder.',
          'You do not need to include anyone under the age of 18 living in the property.',
          'They will be known as the ‘defendants’.',
          'We’ll ask for:',
        ])
      );
      expect([...document.querySelectorAll('main ul.govuk-list--bullet li')].map(li => li.textContent?.trim())).toEqual(
        ['their name', 'their address for service (the address where they should receive post to)']
      );
      expect(buttons(document)).toEqual(['Continue']);
      expect(backLink(document)).toBe(claimPath('task-list'));
    });

    it('goes on to the first defendant’s name', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const continued = await app.post(claimPath('defendant-details'), {});
      expect(continued.location?.split('?')[0]).toBe(claimPath('defendant-name'));
      expect(ccd.draftSaves).toEqual([]);
    });
  });

  describe('the defendant’s name', () => {
    it('asks about the first defendant with the persons unknown hint, and goes back to About the defendants', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const document = await page(claimPath('defendant-name'));
      expect(document.title).toMatch(/^Do you know the defendant’s name\? – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Do you know the defendant’s name?');
      expect(text(document.body.innerHTML)).toContain(
        'If you do not know their name, the claim will be made against ‘persons unknown’.'
      );
      expect(radioLabels(document, 'nameKnown')).toEqual(['Yes', 'No']);
      expect(document.querySelector('label[for="nameKnown.firstName"]')?.textContent?.trim()).toBe('First name');
      expect(document.querySelector('label[for="nameKnown.lastName"]')?.textContent?.trim()).toBe('Last name');
      expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
      expect(backLink(document)?.split('?')[0]).toBe(claimPath('defendant-details'));
    });

    it('asks about a later defendant without the hint, going back to the defendants list', async () => {
      app = await bootMakeAClaim();
      givenClaim(ONE_DEFENDANT);
      const document = await page(`${claimPath('defendant-name')}?index=1`);
      expect(document.title).toMatch(/^Do you know the next defendant’s name\? – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Do you know the next defendant’s name?');
      expect(text(document.body.innerHTML)).not.toContain('If you do not know their name');
      expect(backLink(document)).toBe(claimPath('additional-defendants'));
    });

    it.each([
      ['the first', '', { nameKnown: 'yes', 'nameKnown.firstName': ' Sam ', 'nameKnown.lastName': 'Smith' }],
      ['the first', '', { nameKnown: 'no' }],
      ['a second', '?index=1', { nameKnown: 'yes', 'nameKnown.firstName': 'Jo', 'nameKnown.lastName': 'Bloggs' }],
      ['a second', '?index=1', { nameKnown: 'no' }],
    ])('goes on from %s defendant’s name %j to their address for service', async (_which, query, body) => {
      app = await bootMakeAClaim();
      givenClaim(query ? ONE_DEFENDANT : STARTED);
      const answered = await app.post(`${claimPath('defendant-name')}${query}`, body);
      expect(answered.location).toMatch(new RegExp(`^${claimPath('defendant-address')}${query.replace('?', '\\?')}`));
    });

    it('keeps a later defendant when the claimant switches language, and when the answer is refused', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ONE_DEFENDANT,
        defendants: [...ONE_DEFENDANT.defendants, { id: 'second', value: { nameKnown: 'NO' } }],
      });
      const toggle = (document: Document) =>
        document.querySelector('.govuk-language-toggle a, a.language')?.getAttribute('href');
      const english = await page(`${claimPath('defendant-name')}?index=1`);
      expect(toggle(english)).toBe('?index=1&lang=cy');

      const welsh = await page(`${claimPath('defendant-name')}?index=1&lang=cy`);
      expect(welsh.querySelector('h1')?.textContent?.trim()).toBe('cyDo you know the next defendant’s name?');
      expect(welsh.querySelector<HTMLInputElement>('input[name="nameKnown"]:checked')?.value).toBe('no');
      expect(toggle(welsh)).toBe('?index=1&lang=en');

      const refused = new JSDOM((await app.post(`${claimPath('defendant-name')}?index=1`, {})).text).window.document;
      expect(refused.querySelector('h1')?.textContent?.trim()).toBe('Do you know the next defendant’s name?');
      expect(toggle(refused)).toBe('?index=1&lang=cy');
    });

    it('saves a known name, and no name when it is not known', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      await app.post(claimPath('defendant-name'), {
        nameKnown: 'yes',
        'nameKnown.firstName': ' Sam ',
        'nameKnown.lastName': 'Smith',
      });
      expect(storedClaim().defendants).toEqual([
        { id: expect.any(String), value: { nameKnown: 'YES', firstName: 'Sam', lastName: 'Smith' } },
      ]);
      await app.post(claimPath('defendant-name'), {
        nameKnown: 'no',
        'nameKnown.firstName': 'Sam',
        'nameKnown.lastName': 'Smith',
      });
      expect(storedClaim().defendants.map((item: { value: unknown }) => item.value)).toEqual([{ nameKnown: 'NO' }]);
    });

    it('saves a later defendant after the first, and reopens the defendants list', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ONE_DEFENDANT, defendantsConfirmed: 'YES' });
      await app.post(`${claimPath('defendant-name')}?index=1`, { nameKnown: 'no' });
      expect(storedClaim().defendants.map((item: { id: string }) => item.id)).toEqual(['first', expect.any(String)]);
      expect(storedClaim().defendants[1].value).toEqual({ nameKnown: 'NO' });
      expect(storedClaim().defendantsConfirmed).toBe('NO');
    });

    it('keeps the defendants list confirmed when a defendant already added is changed', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ONE_DEFENDANT, defendantsConfirmed: 'YES' });
      await app.post(claimPath('defendant-name'), { nameKnown: 'no' });
      expect(storedClaim().defendantsConfirmed).toBe('YES');
    });

    it.each([
      [{}, 'Select whether you know the defendant’s name'],
      [{ nameKnown: 'yes', 'nameKnown.lastName': 'Smith' }, 'Enter the defendant’s first name'],
      [{ nameKnown: 'yes', 'nameKnown.firstName': 'Sam' }, 'Enter the defendant’s last name'],
      [
        { nameKnown: 'yes', 'nameKnown.firstName': 'A'.repeat(61), 'nameKnown.lastName': 'Smith' },
        'Must be 60 characters or less',
      ],
      [
        { nameKnown: 'yes', 'nameKnown.firstName': 'Sam', 'nameKnown.lastName': 'B'.repeat(61) },
        'Must be 60 characters or less',
      ],
      [
        { nameKnown: 'yes', 'nameKnown.firstName': 'Sam 🏠', 'nameKnown.lastName': 'Smith' },
        'First name must only include letters a to z, and special characters such as hyphens, spaces and apostrophes',
      ],
    ])('refuses %j', async (body, message) => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const refused = await app.post(claimPath('defendant-name'), body);
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain(message);
      expect(ccd.draftSaves).toEqual([]);
    });

    it('has no limit on the first and last name together', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      const saved = await app.post(claimPath('defendant-name'), {
        nameKnown: 'yes',
        'nameKnown.firstName': 'A'.repeat(60),
        'nameKnown.lastName': 'B'.repeat(60),
      });
      expect(saved.status).toBe(303);
    });

    it('shows the saved answer of the defendant the page is about', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...STARTED,
        defendants: [
          { id: 'first', value: { nameKnown: 'YES', firstName: 'Sam', lastName: 'Smith' } },
          { id: 'second', value: { nameKnown: 'NO' } },
        ],
      });
      const first = await page(claimPath('defendant-name'));
      expect(first.querySelector<HTMLInputElement>('input[name="nameKnown"]:checked')?.value).toBe('yes');
      expect(first.querySelector<HTMLInputElement>('input[name="nameKnown.firstName"]')?.value).toBe('Sam');
      expect(first.querySelector<HTMLInputElement>('input[name="nameKnown.lastName"]')?.value).toBe('Smith');
      const second = await page(`${claimPath('defendant-name')}?index=1`);
      expect(second.querySelector<HTMLInputElement>('input[name="nameKnown"]:checked')?.value).toBe('no');
    });
  });

  describe('the defendant’s address for service', () => {
    it.each([
      ['named', { nameKnown: 'YES', firstName: 'Sam', lastName: 'Smith' }, 'Sam Smith'],
      ['not named', { nameKnown: 'NO' }, 'the defendant'],
    ])('asks whether a %s defendant is served at the property', async (_state, defendant, shownName) => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, defendants: [{ id: 'first', value: defendant }] });
      const document = await page(claimPath('defendant-address'));
      expect(document.title).toMatch(/^Defendant’s address for service – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe(
        `Is ${shownName}’s address for service 15 Garden Drive, Luton, LU1 1AB?`
      );
      const shown = text(document.body.innerHTML);
      const hint = document.getElementById(
        document.querySelector('fieldset')?.getAttribute('aria-describedby')?.split(' ')[0] ?? ''
      );
      expect(
        [...(hint?.querySelectorAll('p.govuk-body') ?? [])].map(paragraph => paragraph.textContent?.trim())
      ).toEqual([
        'An address for service is where someone will receive court documents about the claim by post.',
        'If you’re not sure where a defendant is living, you should provide their last known address.',
      ]);
      expect(radioLabels(document, 'sameAsProperty')).toEqual(['Yes', 'No, they have a different address for service']);
      expect(shown).toContain('What is their address for service? Enter a UK postcode');
      expect(shown).toContain('Find address');
      expect(shown).toContain('Enter an address manually');
      expect(buttons(document)).toEqual(['Find address', 'Save and continue', 'Save for later']);
      expect(backLink(document)?.split('?')[0]).toBe(claimPath('defendant-name'));
    });

    it('goes back to a later defendant’s name', async () => {
      app = await bootMakeAClaim();
      givenClaim(ONE_DEFENDANT);
      expect(backLink(await page(`${claimPath('defendant-address')}?index=1`))).toBe(
        `${claimPath('defendant-name')}?index=1`
      );
    });

    it('needs no address when it is the property, and saves none', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...STARTED,
        defendants: [
          {
            id: 'first',
            value: {
              nameKnown: 'NO',
              addressSameAsPossession: 'NO',
              correspondenceAddress: { AddressLine1: 'Old', PostTown: 'Luton' },
            },
          },
        ],
      });
      const answered = await app.post(claimPath('defendant-address'), { sameAsProperty: 'yes' });
      expect(answered.status).toBe(303);
      expect(storedClaim().defendants[0].value).toEqual({
        nameKnown: 'NO',
        addressSameAsPossession: 'YES',
        addressKnown: 'YES',
      });
    });

    it('saves a different address for service', async () => {
      app = await bootMakeAClaim();
      givenClaim(ONE_DEFENDANT);
      await app.post(claimPath('defendant-address'), { sameAsProperty: 'no', ...OTHER_ADDRESS });
      expect(storedClaim().defendants[0].value).toMatchObject({
        addressSameAsPossession: 'NO',
        addressKnown: 'YES',
        correspondenceAddress: { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' },
      });
    });

    it.each(['', '?index=1'])('goes on from defendant-address%s to the defendants list', async query => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ONE_DEFENDANT,
        defendants: [...ONE_DEFENDANT.defendants, { id: 'second', value: { nameKnown: 'NO' } }],
      });
      const answered = await app.post(`${claimPath('defendant-address')}${query}`, { sameAsProperty: 'yes' });
      expect(answered.location?.split('?')[0]).toBe(claimPath('additional-defendants'));
    });

    it('asks for an answer, and for the address when it is not the property', async () => {
      app = await bootMakeAClaim();
      givenClaim(ONE_DEFENDANT);
      expect(text((await app.post(claimPath('defendant-address'), {})).text)).toContain(
        'Select whether this is the defendant’s address for service'
      );
      expect(text((await app.post(claimPath('defendant-address'), { sameAsProperty: 'no' })).text)).toContain(
        'Enter the first line of the defendant’s address'
      );
      expect(ccd.draftSaves).toEqual([]);
    });

    it('shows the saved answer of the defendant the page is about', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...STARTED,
        defendants: [
          { id: 'first', value: { nameKnown: 'NO', addressKnown: 'YES', addressSameAsPossession: 'YES' } },
          {
            id: 'second',
            value: {
              nameKnown: 'NO',
              addressKnown: 'YES',
              addressSameAsPossession: 'NO',
              correspondenceAddress: { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' },
            },
          },
        ],
      });
      const first = await page(claimPath('defendant-address'));
      expect(first.querySelector<HTMLInputElement>('input[name="sameAsProperty"]:checked')?.value).toBe('yes');
      const second = await page(`${claimPath('defendant-address')}?index=1`);
      expect(second.querySelector<HTMLInputElement>('input[name="sameAsProperty"]:checked')?.value).toBe('no');
      expect(second.querySelector<HTMLInputElement>('input[name="defendant-addressLine1"]')?.value).toBe(
        '2 Other Road'
      );
      expect(second.querySelector<HTMLInputElement>('input[name="defendant-postcode"]')?.value).toBe('LU2 2BB');
    });
  });

  it('leaves the defendants in progress once a page is saved', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    await app.post(claimPath('defendant-name'), { nameKnown: 'no', action: 'saveForLater' });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants In progress');
  });

  it.each([
    ['Done', { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' }],
    ['In progress', { AddressLine1: '2 Other Road' }],
  ])('shows the defendants %s with a confirmed address for service of %j', async (status, address) => {
    app = await bootMakeAClaim();
    givenClaim({
      ...STARTED,
      defendants: [
        {
          id: 'first',
          value: {
            nameKnown: 'NO',
            addressKnown: 'YES',
            addressSameAsPossession: 'NO',
            correspondenceAddress: address,
          },
        },
      ],
      defendantsConfirmed: 'YES',
      confirmedSections: ['defendant-cya'],
    });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain(`About the defendants ${status}`);
  });
});

describe('adding, removing and checking the defendants', () => {
  const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' } };
  const SAM = {
    nameKnown: 'YES',
    firstName: 'Sam',
    lastName: 'Smith',
    addressKnown: 'YES',
    addressSameAsPossession: 'YES',
  };
  const UNKNOWN = {
    nameKnown: 'NO',
    addressKnown: 'YES',
    addressSameAsPossession: 'NO',
    correspondenceAddress: { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' },
  };
  const ALEX = {
    nameKnown: 'YES',
    firstName: 'Alex',
    lastName: 'Jones',
    addressKnown: 'YES',
    addressSameAsPossession: 'YES',
  };
  const withDefendants = (...values: Record<string, unknown>[]) => ({
    ...STARTED,
    defendants: values.map((value, index) => ({ id: `defendant-${index + 1}`, value })),
  });
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const buttons = (document: Document) =>
    [...document.querySelectorAll('form button')].map(button => button.textContent?.trim());
  const backLink = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
  const defendantsStatus = async () =>
    text((await app.get(claimPath('task-list'))).text).match(/About the defendants (Available|In progress|Done)/)?.[1];
  const rowsOf = async (path: string) =>
    [...(await page(path)).querySelectorAll('.govuk-summary-list__row')].map(row => ({
      label: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
      value: row.querySelector('.govuk-summary-list__value')?.innerHTML.replace(/<br>/g, ' | ').trim(),
      links: [...row.querySelectorAll('.govuk-summary-list__actions a')].map(link => ({
        text: link.childNodes[0]?.textContent?.trim(),
        href: link.getAttribute('href'),
        hidden: link.querySelector('.govuk-visually-hidden')?.textContent?.trim(),
      })),
    }));

  describe('the add another defendant question', () => {
    it('is asked after the first defendant’s address for service, and goes back to it', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants({ nameKnown: 'NO' }));
      const answered = await app.post(claimPath('defendant-address'), { sameAsProperty: 'yes' });
      expect(answered.location?.split('?')[0]).toBe(claimPath('additional-defendants'));
      expect(backLink(await page(claimPath('additional-defendants')))?.split('?')[0]).toBe(
        claimPath('defendant-address')
      );
    });

    it('lists the defendants added, named or persons unknown, under the question', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(SAM, UNKNOWN));
      const document = await page(claimPath('additional-defendants'));
      expect(document.title).toMatch(/^Do you need to add another defendant\? – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Do you need to add another defendant?');
      const headings = [...document.querySelectorAll('h1, h2')].map(heading => heading.textContent?.trim());
      expect(headings.indexOf('Do you need to add another defendant?')).toBeLessThan(
        headings.indexOf('Defendants you’ve added')
      );
      expect([...document.querySelectorAll('main ul li')].map(item => item.textContent?.trim())).toEqual(
        expect.arrayContaining(['Sam Smith', 'Persons unknown'])
      );
      expect(text(document.body.innerHTML)).toContain(
        'You do not need to include anyone under the age of 18 living in the property.'
      );
      expect(
        [...document.querySelectorAll('input[name="additionalDefendants"] + label')].map(label =>
          label.textContent?.trim()
        )
      ).toEqual(['Yes', 'No']);
      expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
    });

    it.each([
      [[SAM], 'yes', `${claimPath('defendant-name')}?index=1`],
      [[SAM, UNKNOWN], 'yes', `${claimPath('defendant-name')}?index=2`],
      [[SAM, UNKNOWN], 'no', claimPath('defendant-cya')],
    ])('goes on from %j defendants with %s', async (defendants, additionalDefendants, next) => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(...defendants));
      const answered = await app.post(claimPath('additional-defendants'), { additionalDefendants });
      expect(answered.location?.split('?nav')[0]).toBe(next);
    });

    it('adds defendants one after another, back to the question each time', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(SAM));
      await app.post(claimPath('additional-defendants'), { additionalDefendants: 'yes' });
      expect((await app.post(`${claimPath('defendant-name')}?index=1`, { nameKnown: 'no' })).location).toBe(
        `${claimPath('defendant-address')}?index=1`
      );
      const addressed = await app.post(`${claimPath('defendant-address')}?index=1`, {
        sameAsProperty: 'no',
        'defendant-addressLine1': '2 Other Road',
        'defendant-town': 'Luton',
        'defendant-postcode': 'LU2 2BB',
      });
      expect(addressed.location).toBe(claimPath('additional-defendants'));
      expect(storedClaim().defendants[1].value).toEqual(UNKNOWN);
      expect(
        [...(await page(claimPath('additional-defendants'))).querySelectorAll('main ul li')].map(item =>
          item.textContent?.trim()
        )
      ).toEqual(expect.arrayContaining(['Sam Smith', 'Persons unknown']));
    });

    it('confirms the list on No, shows No when the claimant comes back, and never shows Yes', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(SAM));
      const checked = async () =>
        (await page(claimPath('additional-defendants'))).querySelector<HTMLInputElement>(
          'input[name="additionalDefendants"]:checked'
        )?.value;
      await app.post(claimPath('additional-defendants'), { additionalDefendants: 'no' });
      expect(storedClaim().defendantsConfirmed).toBe('YES');
      expect(await checked()).toBe('no');
      await app.post(claimPath('additional-defendants'), { additionalDefendants: 'yes' });
      expect(storedClaim().defendantsConfirmed).toBe('NO');
      expect(await checked()).toBeUndefined();
    });

    it('reopens the list, and stops showing No, once a new defendant is named', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...withDefendants(SAM), defendantsConfirmed: 'YES' });
      await app.post(`${claimPath('defendant-name')}?index=1`, { nameKnown: 'no' });
      expect(storedClaim().defendantsConfirmed).toBe('NO');
      expect(
        (await page(claimPath('additional-defendants'))).querySelector('input[name="additionalDefendants"]:checked')
      ).toBeNull();
    });

    it('goes back to the last defendant’s address for service', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(SAM, UNKNOWN));
      expect(backLink(await page(claimPath('additional-defendants')))).toBe(
        `${claimPath('defendant-address')}?index=1`
      );
      givenClaim(withDefendants(SAM));
      expect(backLink(await page(claimPath('additional-defendants')))).toBe(claimPath('defendant-address'));
    });

    it.each([
      ['additional-defendants', ''],
      ['defendant-name', '?index=1'],
      ['defendant-address', '?index=1'],
    ])('adds nothing and keeps the list confirmed when %s%s is saved for later unanswered', async (step, query) => {
      app = await bootMakeAClaim();
      givenClaim({ ...withDefendants(SAM), defendantsConfirmed: 'YES' });
      const saved = await app.post(`${claimPath(step)}${query}`, { action: 'saveForLater' });
      expect(saved.location).toBe(claimPath('task-list'));
      expect(storedClaim().defendants.map((item: { id: string }) => item.id)).toEqual(['defendant-1']);
      expect(storedClaim().defendantsConfirmed).toBe('YES');
    });

    it('asks for an answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(SAM));
      const refused = await app.post(claimPath('additional-defendants'), {});
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain('Select whether you need to add another defendant');
      expect(ccd.draftSaves).toEqual([]);
    });
  });

  describe('the section’s status', () => {
    it.each([
      ['no defendant question answered', STARTED, 'Available'],
      ['the first defendant’s name only', withDefendants({ nameKnown: 'NO' }), 'In progress'],
      [
        'No to another, with a later defendant’s address unanswered',
        { ...withDefendants(SAM, { nameKnown: 'NO' }), defendantsConfirmed: 'YES' },
        'In progress',
      ],
      [
        'a later defendant said to be known but with no name saved',
        {
          ...withDefendants(SAM, { ...ALEX, firstName: undefined, lastName: undefined }),
          defendantsConfirmed: 'YES',
          confirmedSections: ['defendant-cya'],
        },
        'In progress',
      ],
      [
        'the first defendant said to be known but with no name saved',
        {
          ...withDefendants({ ...SAM, lastName: undefined }),
          defendantsConfirmed: 'YES',
          confirmedSections: ['defendant-cya'],
        },
        'In progress',
      ],
      [
        'every answer given and the summary continued from',
        { ...withDefendants(SAM, UNKNOWN), defendantsConfirmed: 'YES', confirmedSections: ['defendant-cya'] },
        'Done',
      ],
    ])('is shown for %s', async (_state, claim, status) => {
      app = await bootMakeAClaim();
      givenClaim(claim);
      expect(await defendantsStatus()).toBe(status);
    });

    it('goes to Done once the list is confirmed and its summary continued from', async () => {
      app = await bootMakeAClaim();
      givenClaim(STARTED);
      await app.post(claimPath('defendant-name'), { nameKnown: 'no' });
      await app.post(claimPath('defendant-address'), { sameAsProperty: 'yes' });
      expect(await defendantsStatus()).toBe('In progress');
      await app.post(claimPath('additional-defendants'), { additionalDefendants: 'no' });
      expect(await defendantsStatus()).toBe('In progress');
      expect((await app.post(claimPath('defendant-cya'), {})).location).toBe(claimPath('task-list'));
      expect(await defendantsStatus()).toBe('Done');

      await app.post(claimPath('additional-defendants'), { additionalDefendants: 'yes' });
      await app.post(`${claimPath('defendant-name')}?index=1`, { nameKnown: 'no' });
      expect(await defendantsStatus()).toBe('In progress');
    });

    it('stays in progress when a later defendant’s address for service is saved with only its first line', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...withDefendants(SAM, { nameKnown: 'NO' }), defendantsConfirmed: 'YES' });
      await app.post(`${claimPath('defendant-address')}?index=1`, {
        sameAsProperty: 'no',
        'defendant-addressLine1': '2 Other Road',
        action: 'saveForLater',
      });
      expect(storedClaim().defendants[1].value).toMatchObject({
        addressSameAsPossession: 'NO',
        correspondenceAddress: { AddressLine1: '2 Other Road' },
      });
      await app.post(claimPath('defendant-cya'), {});
      expect(await defendantsStatus()).toBe('In progress');
    });
  });

  describe('the defendants check your answers page', () => {
    it('shows the card, goes back to the add another defendant question and offers both buttons', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...withDefendants(SAM), defendantsConfirmed: 'YES' });
      const document = await page(claimPath('defendant-cya'));
      expect(document.title).toMatch(/^Check your answers – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Check your answers');
      expect(
        [...document.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())
      ).toEqual(['About the defendants']);
      expect(buttons(document)).toEqual(['Save and continue', 'Save for later']);
      expect(backLink(document)?.split('?')[0]).toBe(claimPath('additional-defendants'));
    });

    it('shows each defendant’s rows in order, with Change links and a Remove link for later defendants', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...withDefendants(SAM, ALEX, UNKNOWN), additionalDefendants: 'YES', defendantsConfirmed: 'YES' });
      const property = '15 Garden Drive, Luton, LU1 1AB';
      const change = (href: string, hidden: string) => ({
        text: 'Change',
        href,
        hidden: `${hidden} (About the defendants)`,
      });
      const remove = (id: string, hidden: string) => ({
        text: 'Remove',
        href: `${claimPath('remove-defendant')}?id=${id}&returnTo=defendant-cya`,
        hidden: `${hidden} (About the defendants)`,
      });
      const rows = await rowsOf(claimPath('defendant-cya'));
      expect(rows).toEqual([
        {
          label: 'Do you know the defendant’s name?',
          value: 'Yes, Sam Smith',
          links: [change(`${claimPath('defendant-name')}?returnTo=defendant-cya`, 'Do you know the defendant’s name?')],
        },
        {
          label: `Is Sam Smith’s address for service ${property}?`,
          value: 'Yes',
          links: [
            change(
              `${claimPath('defendant-address')}?returnTo=defendant-cya`,
              `Is Sam Smith’s address for service ${property}?`
            ),
          ],
        },
        {
          label: 'Do you know the next defendant’s name?',
          value: 'Yes, Alex Jones',
          links: [
            change(
              `${claimPath('defendant-name')}?index=1&returnTo=defendant-cya`,
              'Do you know the next defendant’s name?'
            ),
            remove('defendant-2', 'Defendant 2 name Alex Jones'),
          ],
        },
        {
          label: `Is Alex Jones’s address for service ${property}?`,
          value: 'Yes',
          links: [
            change(
              `${claimPath('defendant-address')}?index=1&returnTo=defendant-cya`,
              `Is Alex Jones’s address for service ${property}?`
            ),
          ],
        },
        {
          label: 'Do you know the next defendant’s name?',
          value: 'No',
          links: [
            change(
              `${claimPath('defendant-name')}?index=2&returnTo=defendant-cya`,
              'Do you know the next defendant’s name?'
            ),
            remove('defendant-3', 'Defendant 3 name Persons unknown'),
          ],
        },
        {
          label: `Is the defendant’s address for service ${property}?`,
          value: 'No | 2 Other Road | Luton | LU2 2BB',
          links: [
            change(
              `${claimPath('defendant-address')}?index=2&returnTo=defendant-cya`,
              `Is the defendant’s address for service ${property}?`
            ),
          ],
        },
        {
          label: 'Do you need to add another defendant?',
          value: 'No',
          links: [
            change(
              `${claimPath('additional-defendants')}?returnTo=defendant-cya`,
              'Do you need to add another defendant?'
            ),
          ],
        },
      ]);
    });

    it('shows the claimant’s No to adding another defendant, however many were added', async () => {
      app = await bootMakeAClaim();
      givenClaim(withDefendants(SAM, ALEX));
      await app.post(claimPath('additional-defendants'), { additionalDefendants: 'no' });
      const rows = await rowsOf(claimPath('defendant-cya'));
      expect(rows.at(-1)).toMatchObject({ label: 'Do you need to add another defendant?', value: 'No' });
    });

    it('links a defendant saved without an id by position, and shows an unanswered address as Not answered', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...STARTED, defendants: [{ id: 'defendant-1', value: SAM }, { value: { nameKnown: 'NO' } }] });
      const rows = await rowsOf(claimPath('defendant-cya'));
      expect(rows[2].links[1]?.href).toBe(`${claimPath('remove-defendant')}?index=1&returnTo=defendant-cya`);
      expect(rows[3].value).toBe('Not answered');
    });
  });

  describe('removing a defendant', () => {
    const TWO = { ...withDefendants(SAM, ALEX), defendantsConfirmed: 'YES', confirmedSections: ['defendant-cya'] };
    const removePath = `${claimPath('remove-defendant')}?id=defendant-2`;

    it('asks to confirm, with Continue only, going back to the summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      const document = await page(removePath);
      expect(document.title).toMatch(/^Remove a defendant – /);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe(
        'Are you sure you want to remove Alex Jones from the claim?'
      );
      expect(
        [...document.querySelectorAll('input[name="confirmRemove"] + label')].map(label => label.textContent?.trim())
      ).toEqual(['Yes', 'No']);
      expect(buttons(document)).toEqual(['Continue']);
      expect(backLink(document)).toBe(claimPath('defendant-cya'));
    });

    it('stays on the same defendant when the claimant switches language, and when the answer is refused', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      const toggle = (document: Document) => document.querySelector('a.language')?.getAttribute('href');
      expect(toggle(await page(removePath))).toBe('?id=defendant-2&lang=cy');
      const refused = new JSDOM((await app.post(removePath, {})).text).window.document;
      expect(toggle(refused)).toBe('?id=defendant-2&lang=cy');
    });

    it('removes the defendant on Yes, and the summary needs continuing from again', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      expect((await app.post(removePath, { confirmRemove: 'yes' })).location).toBe(claimPath('defendant-cya'));
      expect(storedClaim().defendants.map((item: { id: string }) => item.id)).toEqual(['defendant-1']);
      expect(await defendantsStatus()).toBe('In progress');
      await app.post(claimPath('defendant-cya'), {});
      expect(await defendantsStatus()).toBe('Done');
    });

    it('keeps the defendant on No', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      expect((await app.post(removePath, { confirmRemove: 'no' })).location).toBe(claimPath('defendant-cya'));
      expect(storedClaim().defendants).toHaveLength(2);
      expect(await defendantsStatus()).toBe('Done');
    });

    it('asks for an answer', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      const refused = await app.post(removePath, {});
      expect(refused.status).toBe(400);
      expect(text(refused.text)).toContain('Select whether you want to remove this defendant');
    });

    it('sends a link to a defendant no longer on the claim, or the first, to the summary', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      expect((await app.get(`${claimPath('remove-defendant')}?id=gone`)).location).toBe(claimPath('defendant-cya'));
      expect((await app.get(`${claimPath('remove-defendant')}?index=1`)).location).toBe(claimPath('defendant-cya'));
      await app.post(removePath, { confirmRemove: 'yes' });
      expect((await app.post(removePath, { confirmRemove: 'yes' })).location).toBe(claimPath('defendant-cya'));
      expect(storedClaim().defendants).toHaveLength(1);
    });

    it('never removes the first defendant', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO);
      await app.post(`${claimPath('remove-defendant')}?id=defendant-1`, { confirmRemove: 'yes' });
      expect(storedClaim().defendants).toHaveLength(2);
    });
  });
});

describe('changing an answer from a check your answers page', () => {
  const STARTED = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' } };
  const CLAIMANT = {
    clientClaimantType: 'INDIVIDUAL',
    firstName: 'Billy',
    lastName: 'Wright',
    ...ABOUT_YOU_AFTER_NAME,
  };
  const ABOUT_YOU = { ...STARTED, claimant: CLAIMANT, hasAdditionalClaimants: 'NO' };
  const JO = {
    claimantType: 'INDIVIDUAL',
    firstName: 'Jo',
    lastName: 'Smith',
    address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
    emailAddress: 'jo@example.test',
    contactByPhone: 'NO',
    contactByText: 'NO',
  };
  const WITH_JO = {
    ...STARTED,
    claimant: { ...CLAIMANT },
    hasAdditionalClaimants: 'YES',
    additionalClaimants: [
      { id: 'one', value: JO },
      { id: 'two', value: { ...JO, firstName: 'Al', lastName: 'Jones' } },
    ],
    additionalClaimantsConfirmed: 'YES',
  };
  const SAM = {
    nameKnown: 'YES',
    firstName: 'Sam',
    lastName: 'Smith',
    addressKnown: 'YES',
    addressSameAsPossession: 'YES',
  };
  const ALEX = { ...SAM, firstName: 'Alex', lastName: 'Jones' };
  const TWO_DEFENDANTS = {
    ...STARTED,
    defendants: [
      { id: 'defendant-1', value: SAM },
      { id: 'defendant-2', value: ALEX },
    ],
    defendantsConfirmed: 'YES',
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const actionLinks = async (path: string) =>
    [...(await page(path)).querySelectorAll('.govuk-summary-list__actions a')].map(link => link.getAttribute('href'));

  it('returns to the About you summary after a change from it', async () => {
    app = await bootMakeAClaim();
    givenClaim(ABOUT_YOU);
    const links = await actionLinks(claimPath('claimant-cya'));
    expect(links).toContain(`${claimPath('claimant-address')}?returnTo=claimant-cya`);
    expect(links.every(link => link?.endsWith('returnTo=claimant-cya'))).toBe(true);

    const changed = await app.post(`${claimPath('claimant-address')}?returnTo=claimant-cya`, {
      'claimant-addressLine1': '2 Claimant Road',
      'claimant-town': 'Luton',
      'claimant-postcode': 'LU2 2CD',
    });
    expect(changed.location).toBe(claimPath('claimant-cya'));
    expect(storedClaim().claimant.address.AddressLine1).toBe('2 Claimant Road');
  });

  it('asks a question a change opens before returning to the summary', async () => {
    app = await bootMakeAClaim();
    givenClaim(ABOUT_YOU);
    const opened = await app.post(`${claimPath('individual-or-organisation')}?returnTo=claimant-cya`, {
      individualOrOrganisation: 'ORGANISATION',
    });
    expect(opened.location).toBe(`${claimPath('organisation-name')}?returnTo=claimant-cya`);
    const answered = await app.post(`${claimPath('organisation-name')}?returnTo=claimant-cya`, {
      organisationName: 'Acme Lettings Ltd',
    });
    expect(answered.location).toBe(claimPath('claimant-cya'));
  });

  it('goes to the task list on Save for later after a change', async () => {
    app = await bootMakeAClaim();
    givenClaim(ABOUT_YOU);
    const saved = await app.post(`${claimPath('claimant-name')}?returnTo=claimant-cya`, {
      firstName: 'Bill',
      lastName: 'Wright',
      action: 'saveForLater',
    });
    expect(saved.location).toBe(claimPath('task-list'));
  });

  it('asks for the summary again after an answer changes, returning to it from a Change link', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ABOUT_YOU, confirmedSections: ['claimant-cya'] });
    const changed = await app.post(`${claimPath('claimant-name')}?returnTo=claimant-cya`, {
      firstName: 'Bill',
      lastName: 'Wright',
    });
    expect(changed.location).toBe(claimPath('claimant-cya'));
    expect(storedClaim().confirmedSections ?? []).not.toContain('claimant-cya');
    expect((await app.post(claimPath('claimant-cya'), {})).location).toBe(claimPath('task-list'));
    expect(storedClaim().confirmedSections).toContain('claimant-cya');
  });

  it('ignores a returnTo that is not one of the journey summaries', async () => {
    app = await bootMakeAClaim();
    givenClaim(ABOUT_YOU);
    for (const returnTo of ['https://example.com', 'task-list']) {
      const changed = await app.post(`${claimPath('claimant-name')}?returnTo=${encodeURIComponent(returnTo)}`, {
        firstName: 'Bill',
        lastName: 'Wright',
      });
      expect(changed.location).toMatch(new RegExp(`^${claimPath('claimant-address')}(\\?|$)`));
    }
  });

  describe('the Back link of a page opened from a Change link', () => {
    const backLink = async (path: string) => (await page(path)).querySelector('.govuk-back-link')?.getAttribute('href');

    it('goes to the summary the Change link came from, not the page before', async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      expect(await backLink(claimPath('claimant-name'))).not.toBe(claimPath('claimant-cya'));
      expect(await backLink(`${claimPath('claimant-name')}?returnTo=claimant-cya`)).toBe(claimPath('claimant-cya'));
    });

    it('goes to the summary from an additional claimant page, which still names the claimant', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect(await backLink(`${claimPath('additional-claimant-address')}?index=1`)).toBe(
        `${claimPath('additional-claimant-name')}?index=1`
      );
      const path = `${claimPath('additional-claimant-address')}?index=1&returnTo=claimant-cya`;
      const document = await page(path);
      expect(document.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(claimPath('claimant-cya'));
      expect(document.querySelector<HTMLInputElement>('input[name="additionalClaimant-addressLine1"]')?.value).toBe(
        '1 Low Road'
      );
    });

    it('goes to the defendants summary from a later defendant’s address', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO_DEFENDANTS);
      expect(await backLink(`${claimPath('defendant-address')}?index=1`)).toBe(
        `${claimPath('defendant-name')}?index=1`
      );
      expect(await backLink(`${claimPath('defendant-address')}?index=1&returnTo=defendant-cya`)).toBe(
        claimPath('defendant-cya')
      );
    });

    it('goes to the summary from a page the change opened', async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      const opened = await app.post(`${claimPath('individual-or-organisation')}?returnTo=claimant-cya`, {
        individualOrOrganisation: 'ORGANISATION',
      });
      expect(await backLink(opened.location!)).toBe(claimPath('claimant-cya'));
    });

    it('keeps going to the summary, and keeps returnTo on the form, when the answer is refused', async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      const refused = await app.post(`${claimPath('claimant-name')}?returnTo=claimant-cya`, {
        firstName: '',
        lastName: '',
      });
      expect(refused.status).toBe(400);
      const document = new JSDOM(refused.text).window.document;
      expect(document.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(claimPath('claimant-cya'));
      expect(document.querySelector('a.language, .govuk-language-toggle a')?.getAttribute('href')).toBe(
        '?returnTo=claimant-cya&lang=cy'
      );
      // An empty action posts back to the page's own address, query and all.
      expect(document.querySelector('form')?.getAttribute('action')).toBe('');
    });
  });

  it('keeps returnTo on the language toggle of a page opened from a Change link', async () => {
    app = await bootMakeAClaim();
    givenClaim(ABOUT_YOU);
    const document = await page(`${claimPath('claimant-name')}?returnTo=claimant-cya`);
    expect(document.querySelector('.govuk-language-toggle a, a.language')?.getAttribute('href')).toBe(
      '?returnTo=claimant-cya&lang=cy'
    );
  });

  describe('additional claimants', () => {
    it('returns to the summary after a change to an additional claimant who is fully answered', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect(await actionLinks(claimPath('claimant-cya'))).toContain(
        `${claimPath('additional-claimant-name')}?index=1&returnTo=claimant-cya`
      );
      const changed = await app.post(`${claimPath('additional-claimant-name')}?index=1&returnTo=claimant-cya`, {
        firstName: 'Alan',
        lastName: 'Jones',
      });
      expect(changed.location).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants[1].value.firstName).toBe('Alan');
    });

    it('asks the question a change to an additional claimant opens before returning', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const opened = await app.post(`${claimPath('additional-claimant-type')}?index=0&returnTo=claimant-cya`, {
        individualOrOrganisation: 'ORGANISATION',
      });
      expect(opened.location).toBe(
        `${claimPath('additional-claimant-organisation-name')}?index=0&returnTo=claimant-cya`
      );
      const answered = await app.post(
        `${claimPath('additional-claimant-organisation-name')}?index=0&returnTo=claimant-cya`,
        { organisationName: 'Acme Lettings Ltd' }
      );
      expect(answered.location).toBe(claimPath('claimant-cya'));
    });

    it('returns to the summary from a Remove link, whether or not the claimant is removed', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      const remove = `${claimPath('remove-claimant')}?id=two&returnTo=claimant-cya`;
      expect(await actionLinks(claimPath('claimant-cya'))).toContain(remove);
      expect((await app.post(remove, { confirmRemove: 'no' })).location).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants).toHaveLength(2);
      expect((await app.post(remove, { confirmRemove: 'yes' })).location).toBe(claimPath('claimant-cya'));
      expect(storedClaim().additionalClaimants).toHaveLength(1);
    });
  });

  describe('defendants', () => {
    it("returns to the defendants summary after changing a later defendant, but asks a new one's address and whether there are more", async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO_DEFENDANTS);
      expect(await actionLinks(claimPath('defendant-cya'))).toContain(
        `${claimPath('defendant-name')}?index=1&returnTo=defendant-cya`
      );
      const changed = await app.post(`${claimPath('defendant-name')}?index=1&returnTo=defendant-cya`, {
        nameKnown: 'no',
      });
      expect(changed.location).toBe(claimPath('defendant-cya'));

      const added = await app.post(`${claimPath('defendant-name')}?index=2&returnTo=defendant-cya`, {
        nameKnown: 'no',
      });
      expect(added.location).toBe(`${claimPath('defendant-address')}?index=2&returnTo=defendant-cya`);
      const addressed = await app.post(`${claimPath('defendant-address')}?index=2&returnTo=defendant-cya`, {
        sameAsProperty: 'yes',
      });
      expect(addressed.location).toBe(`${claimPath('additional-defendants')}?returnTo=defendant-cya`);
      const confirmed = await app.post(`${claimPath('additional-defendants')}?returnTo=defendant-cya`, {
        additionalDefendants: 'no',
      });
      expect(confirmed.location).toBe(claimPath('defendant-cya'));
    });

    it('removes a defendant from a Remove link on the defendants summary, returning to it', async () => {
      app = await bootMakeAClaim();
      givenClaim(TWO_DEFENDANTS);
      const remove = `${claimPath('remove-defendant')}?id=defendant-2&returnTo=defendant-cya`;
      expect(await actionLinks(claimPath('defendant-cya'))).toContain(remove);
      expect((await app.post(remove, { confirmRemove: 'no' })).location).toBe(claimPath('defendant-cya'));
      expect(storedClaim().defendants).toHaveLength(2);
      expect((await app.post(remove, { confirmRemove: 'yes' })).location).toBe(claimPath('defendant-cya'));
      expect(storedClaim().defendants).toHaveLength(1);
    });
  });
});
