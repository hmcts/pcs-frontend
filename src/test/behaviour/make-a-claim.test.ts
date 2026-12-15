/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { todayInLondon } from '../../main/utils/formatLocalisedDate';

import {
  CASE_REFERENCE,
  type TestApp,
  bootMakeAClaim,
  ccd,
  claimPath,
  givenClaim,
  storedClaim,
} from './makeAClaimHarness';

const PROPERTY = {
  'property-addressLine1': '15 Garden Drive',
  'property-town': 'Luton',
  'property-postcode': 'LU1 1AB',
};

const ALL_SECTION_CYAS = ['claimant-cya', 'defendant-cya', 'tenancy-cya', 'notice-cya', 'arrears-cya', 'situation-cya'];

/** Every question answered but the proof of rent arrears, and every section summary continued from. */
const ANSWERED_CLAIM = {
  confirmedSections: ALL_SECTION_CYAS,
  eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
  claimant: {
    individualOrOrganisation: 'INDIVIDUAL',
    firstName: 'Billy',
    lastName: 'Wright',
    address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
    emailAddress: 'pl-0001@example.test',
    contactByPhone: 'YES',
    phoneNumber: '07700900982',
    contactByText: 'NO',
    multipleClaimants: 'NO',
  },
  defendants: [
    {
      value: {
        nameKnown: 'YES',
        firstName: 'Brian',
        lastName: 'Springford',
        addressKnown: 'YES',
        addressSameAsProperty: 'YES',
      },
    },
  ],
  helpWithFees: { needHwf: 'NO' },
  additionalDefendants: 'NO',
  defendantsConfirmed: 'YES',
  tenancy: {
    tenancyType: 'ASSURED',
    tenancyStartDate: '2018-01-15',
    tenancyAgreementAvailable: 'NO',
    noTenancyAgreementReason: 'Lost in a flood',
  },
  grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' },
  notice: {
    noticeServed: 'YES',
    noticeType: 'NOTICE_SEEKING_POSSESSION',
    noticeMethods: ['PERSONALLY_HANDED'],
    handedToName: 'Brad Dolan',
    handedDate: '2026-06-09',
    noticeAvailable: 'NO',
    noticeUnavailableReason: 'Lost',
  },
  rentArrears: {
    rentAmount: '100000',
    rentFrequency: 'MONTHLY',
    arrearsAtNoticeDate: '300000',
    currentArrears: '300000',
    currentArrearsDate: '2026-11-06',
    moneyJudgmentWanted: 'NO',
    recoverySteps: 'Sent two letters',
  },
  circumstances: {
    defendantCircumstances: '',
    claimantCircumstances: '',
    defendantCircumstancesAnswered: 'YES',
    claimantCircumstancesAnswered: 'YES',
  },
  otherInformation: {
    otherDocuments: [],
    hasOtherReasons: 'NO',
    generalApplicationIntent: 'NO',
    languageUsed: 'ENGLISH',
  },
};

const STATEMENT_DOCUMENTS = [{ value: { document: { document_filename: 'statement.pdf' } } }];

/** A claim with every section done, so check your answers is open. */
/** The Wales landlord answers that let a claim go ahead: written terms served, licensed, and each document served. */
const WALES_LANDLORD_ANSWERS = {
  writtenTermsServed: 'YES',
  writtenTermsService: { methods: ['FIRST_CLASS_POST'], postedDate: '2022-09-20' },
  writtenTermsAvailable: 'NO',
  noWrittenTermsReason: 'Lost',
  rentSmartWalesLicensed: 'YES',
  landlordRegistrationNumber: 'RN1',
  depositReceived: 'NO',
  houseInMultipleOccupation: 'NO',
  energyPerformanceServed: 'NO',
  noEnergyPerformanceServedReason: 'Not issued',
  gasSafetyReportServed: 'NO',
  noGasSafetyReportServedReason: 'No gas supply',
  electricalInstallationServed: 'NO',
  noElectricalInstallationServedReason: 'Not inspected',
} as const;

const COMPLETE_CLAIM = {
  ...ANSWERED_CLAIM,
  rentArrears: {
    ...ANSWERED_CLAIM.rentArrears,
    proofType: 'UPLOAD_STATEMENT',
    rentStatementDocuments: STATEMENT_DOCUMENTS,
  },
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

/** What the remove payment page posts back: the fields it carries naming the payment it showed. */
async function removalFor(path: string): Promise<Record<string, string>> {
  const document = new JSDOM((await app.get(path)).text).window.document;
  return Object.fromEntries(
    [...document.querySelectorAll<HTMLInputElement>('form input[type="hidden"]')]
      .filter(input => input.name !== '_csrf')
      .map(input => [input.name, input.value])
  );
}

/** A rent statement runs to today, so the tests of one fix it. Only the clock is faked. */
function fixToday(isoDate = '2026-08-31'): void {
  jest.useFakeTimers({
    now: new Date(`${isoDate}T12:00:00Z`),
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'queueMicrotask',
      'performance',
      'hrtime',
    ],
  });
}

afterEach(() => {
  jest.useRealTimers();
});

describe('with the journey switched off', () => {
  beforeEach(async () => {
    app = await bootMakeAClaim({ enabled: false });
    givenClaim(ANSWERED_CLAIM);
  });

  it.each([
    '/make-a-claim',
    '/make-a-claim/claimant-type',
    '/make-a-claim/who-is-claiming',
    claimPath('task-list'),
    claimPath('rent-amount'),
    `/case/${CASE_REFERENCE}/make-a-claim/upload-notice/upload`,
    `/case/${CASE_REFERENCE}/pay-claim-fee`,
    `/case/${CASE_REFERENCE}/claim-submitted`,
  ])('does not exist at %s', async path => {
    expect((await app.get(path)).status).toBe(404);
  });

  it('refuses posts too', async () => {
    expect((await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' })).status).toBe(404);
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
      givenClaim(ANSWERED_CLAIM);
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
      claimant: { individualOrOrganisation: 'INDIVIDUAL' },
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

describe('the task list', () => {
  it('groups the tasks as the design does, with the rent arrears task only for a rent arrears claim', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ANSWERED_CLAIM.eligibility, grounds: { hasRentArrearsGrounds: 'NO' } });
    const page = text((await app.get(claimPath('task-list'))).text);
    expect(page).not.toContain('Check you’re eligible');
    expect(page).not.toContain('Other information');
    expect(page).toMatch(
      /Your claim.*About you and your contact preferences Available.*About the defendants Available.*About the tenancy and your grounds for possession In progress.*About the notice you served Available.*Circumstances Available.*Provide evidence.*Upload documents Available.*Review and submit.*Check your answers and submit Not available yet/
    );
    expect(page).not.toContain('Proof of rent arrears');
  });

  it('opens checking your answers once every section is done', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const page = text((await app.get(claimPath('task-list'))).text);
    expect(page).toContain('Proof of rent arrears In progress');
    expect(page).toContain('Upload documents Done');
    givenClaim({ ...COMPLETE_CLAIM, otherInformation: { otherDocuments: [] } });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Check your answers and submit Available');
    givenClaim(COMPLETE_CLAIM);
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Check your answers and submit In progress');
  });

  it('keeps check your answers closed until the documents task is done', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE_CLAIM,
      otherInformation: { ...COMPLETE_CLAIM.otherInformation, otherDocuments: undefined },
    });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain(
      'Check your answers and submit Not available yet'
    );
    expect((await app.get(claimPath('check-your-answers'))).location).toBe(claimPath('upload-other-documents'));
  });

  it('has no Back link on the eligible page, and tells screen reader users the help links open in a new tab', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const eligible = new JSDOM((await app.get(claimPath('eligible'))).text).window.document;
    expect(eligible.querySelector('.govuk-back-link')).toBeNull();
    const taskList = new JSDOM((await app.get(claimPath('task-list'))).text).window.document;
    const help = [...taskList.querySelectorAll('a[target="_blank"]')].find(a =>
      a.textContent?.includes('Help with fees')
    );
    expect(help?.textContent).toContain('(opens in new tab)');
  });

  it('has a Back link to the claimant account page', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const page = new JSDOM((await app.get(claimPath('task-list'))).text).window.document;
    expect(page.querySelector('.govuk-back-link')?.getAttribute('href')).toBe('/claims');
  });

  it('starts the check your answers task with the final questions, and asks one left unanswered first', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...COMPLETE_CLAIM, otherInformation: { otherDocuments: [] } });
    const page = new JSDOM((await app.get(claimPath('task-list'))).text).window.document;
    const link = [...page.querySelectorAll('a')].find(a => a.textContent?.includes('Check your answers and submit'));
    expect(link?.getAttribute('href')).toBe(claimPath('other-information'));
    expect((await app.get(claimPath('check-your-answers'))).location).toBe(claimPath('other-reasons'));
  });

  it('returns to the task list from the documents task and from the tenancy summary', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    expect((await app.post(claimPath('upload-other-documents'), { action: 'continue' })).location).toBe(
      claimPath('task-list')
    );
    expect((await app.post(claimPath('tenancy-cya'), { action: 'continue' })).location).toBe(claimPath('task-list'));
  });
});

describe('every page renders', () => {
  it('with a rent statement created', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        proofType: 'TABLE',
        rentDueDay: 1,
        moneyJudgmentWanted: 'NO',
        recoverySteps: 'Sent two letters',
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-02',
              amountPaid: '50000',
            },
          },
        ],
      },
    });
    const { stepRegistry } = await import('../../main/steps/make-a-claim/stepRegistry');
    // No ground needs a reason and there is no additional claimant in this claim, so those pages send the claimant on.
    // The equality questions are not open when PCQ is off, so that page sends the claimant on.
    // Upload pages this claim doesn't ask for send the claimant back to the question before them.
    const redirected: Record<string, string> = {
      'ground-reason': claimPath('other-grounds'),
      'remove-claimant': claimPath('claimant-cya'),
      'upload-tenancy-agreement': claimPath('tenancy-agreement'),
      'upload-occupation-contract': claimPath('tenancy-agreement'),
      'upload-written-terms': claimPath('tenancy-agreement'),
      'upload-notice': claimPath('notice-available'),
      'upload-rent-statement': claimPath('arrears-proof'),
      'upload-epc': claimPath('task-list'),
      'upload-gas-safety': claimPath('task-list'),
      'upload-eicr': claimPath('task-list'),
      'upload-hmo-licence': claimPath('task-list'),
      'uploaded-documents': claimPath('task-list'),
      'equality-and-diversity': claimPath('language-used'),
      // There are no support requests to warn about.
      'delete-support-requests': claimPath('your-support'),
    };
    const failures: string[] = [];
    for (const name of Object.keys(stepRegistry)) {
      const response = await app.get(
        `${claimPath(name)}?period=2026-06-01&row=0&datePaid=2026-06-02&amountPaid=50000&index=0&from=arrears-proof`
      );
      if (redirected[name] ? response.location !== redirected[name] : response.status !== 200) {
        failures.push(`${name}: ${response.status} ${text(response.text).slice(0, 200)}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('the occupation contract for a property in Wales', () => {
  const WALES_ELIGIBILITY = { ...ANSWERED_CLAIM.eligibility, legislativeCountry: 'Wales' };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const radios = (document: Document) =>
    [...document.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim());

  it('asks about the occupation contract instead of the tenancy', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: WALES_ELIGIBILITY });

    expect((await app.post(claimPath('tenancy-details'), {})).location).toMatch(
      new RegExp(`^${claimPath('occupation-contract-type')}`)
    );
    const contractType = await page(claimPath('occupation-contract-type'));
    expect(contractType.title).toMatch(/^What type of occupation contract or licence is in place, or was in place\? –/);
    expect(contractType.querySelector('h1')?.textContent?.trim()).toBe(
      'What type of occupation contract or licence is in place, or was in place?'
    );
    expect(radios(contractType)).toEqual(['Standard contract', 'Secure contract', 'Other']);
    expect(contractType.querySelector('input[name="occupationContractType"]:checked')).toBeNull();
    expect(
      contractType
        .querySelector('label[for="occupationContractType.otherOccupationContractDetails"]')
        ?.textContent?.trim()
    ).toBe('Give details of the type of occupation contract or licence');
  });

  it('asks a property in England about the tenancy', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: { ...ANSWERED_CLAIM.eligibility, legislativeCountry: 'England' } });
    expect((await app.post(claimPath('tenancy-details'), {})).location).toMatch(
      new RegExp(`^${claimPath('tenancy-type')}`)
    );
  });

  it('saves the occupation contract, its start date and whether the agreement can be uploaded', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: WALES_ELIGIBILITY });

    const missingDetails = await app.post(claimPath('occupation-contract-type'), { occupationContractType: 'OTHER' });
    expect(text(missingDetails.text)).toContain('Enter the type of occupation contract or licence');
    expect(
      (await app.post(claimPath('occupation-contract-type'), { occupationContractType: 'STANDARD_CONTRACT' })).location
    ).toMatch(new RegExp(`^${claimPath('occupation-contract-start-date')}`));
    expect(storedClaim().tenancy).toEqual({ occupationContractType: 'STANDARD_CONTRACT' });

    const startDate = await page(claimPath('occupation-contract-start-date'));
    expect(startDate.querySelector('h1')?.textContent?.trim()).toBe(
      'When did the occupation contract or licence begin?'
    );
    expect(text(startDate.body.innerHTML)).toContain('For example, 27 9 2022');
    expect(
      (
        await app.post(claimPath('occupation-contract-start-date'), {
          'occupationContractStartDate-day': '27',
          'occupationContractStartDate-month': '9',
          'occupationContractStartDate-year': '2022',
        })
      ).location
    ).toMatch(new RegExp(`^${claimPath('occupation-contract-agreement')}`));
    expect(storedClaim().tenancy.tenancyStartDate).toBe('2022-09-27');

    const agreement = await page(claimPath('occupation-contract-agreement'));
    expect(agreement.querySelector('h1')?.textContent?.trim()).toBe(
      'Can you upload a copy of the occupation contract or licence agreement?'
    );
    expect(text(agreement.body.innerHTML)).toContain('You’ll be able to upload it on the next screen');
    expect(text(agreement.body.innerHTML)).toContain(
      'Explain why you cannot upload a copy of the occupation contract or licence agreement'
    );
    expect(
      (await app.post(claimPath('occupation-contract-agreement'), { tenancyAgreementAvailable: 'yes' })).location
    ).toMatch(new RegExp(`^${claimPath('upload-occupation-contract')}`));

    const upload = await page(claimPath('upload-occupation-contract'));
    expect(upload.querySelector('h1')?.textContent?.trim()).toBe('Upload occupation contract or licence agreement');
    expect(text(upload.body.innerHTML)).toContain(
      'Upload a signed copy of the occupation contract or licence agreement.'
    );
    expect(text(upload.body.innerHTML)).toContain("For example, 'licence agreement - 15 Garden Drive'");

    expect(
      (
        await app.post(claimPath('occupation-contract-agreement'), {
          tenancyAgreementAvailable: 'no',
          'tenancyAgreementAvailable.noTenancyAgreementReason': 'Lost in a flood',
        })
      ).location
    ).toMatch(new RegExp(`^${claimPath('written-terms-served')}`));
    expect(storedClaim().tenancy).toEqual({
      occupationContractType: 'STANDARD_CONTRACT',
      tenancyStartDate: '2022-09-27',
      tenancyAgreementAvailable: 'NO',
      noTenancyAgreementReason: 'Lost in a flood',
    });
  });

  it('shows the occupation contract answers, not the tenancy ones, on the summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      eligibility: WALES_ELIGIBILITY,
      tenancy: {
        occupationContractType: 'OTHER',
        otherOccupationContractDetails: 'Supported standard contract',
        tenancyStartDate: '2022-09-27',
        tenancyAgreementAvailable: 'NO',
        noTenancyAgreementReason: 'Lost in a flood',
      },
    });

    const summary = text((await app.get(claimPath('tenancy-cya'))).text);
    expect(summary).toMatch(
      /What type of occupation contract or licence is in place, or was in place\? Other\s*Supported standard contract/
    );
    expect(summary).toContain('When did the occupation contract or licence begin? 27 September 2022');
    expect(summary).toMatch(
      /Can you upload a copy of the occupation contract or licence agreement\? No\s*Lost in a flood/
    );
    expect(summary).not.toContain('What type of tenancy or licence is in place');
  });
});

describe('the Wales private landlord questions and where a claim cannot continue', () => {
  const WALES_CLAIM = {
    ...ANSWERED_CLAIM,
    eligibility: { ...ANSWERED_CLAIM.eligibility, legislativeCountry: 'Wales' },
    tenancy: { occupationContractType: 'STANDARD_CONTRACT' },
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const heading = (document: Document) => document.querySelector('h1')?.textContent?.trim();
  const toStep = (name: string) => new RegExp(`^${claimPath(name)}`);

  it('stops a claim whose written terms were not served, with Back to the question', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);

    const stopped = await app.post(claimPath('written-terms-served'), { writtenTermsServed: 'no' });
    expect(stopped.location).toBe(
      `${claimPath('cannot-continue')}?reason=WRITTEN_TERMS_NOT_SERVED&from=written-terms-served`
    );
    const cannotContinue = await page(stopped.location);
    expect(heading(cannotContinue)).toBe('You cannot continue with this claim');
    expect(text(cannotContinue.body.innerHTML)).toContain('You must have served the written terms');
    expect(cannotContinue.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      claimPath('written-terms-served')
    );

    expect((await app.post(claimPath('written-terms-served'), { writtenTermsServed: 'yes' })).location).toMatch(
      toStep('written-terms-method')
    );
  });

  it('sends Back to the question, not the summary, when the stopping answer came through a Change link', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);

    const cannotContinue = await page(
      `${claimPath('cannot-continue')}?reason=WRITTEN_TERMS_NOT_SERVED&from=written-terms-served&returnTo=tenancy-cya`
    );
    expect(cannotContinue.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `${claimPath('written-terms-served')}?returnTo=tenancy-cya`
    );
  });

  it('counts a line break as one character, as the character count does, and keeps it as one', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);

    // 15 + 1 + 484 = 500 characters as the claimant sees them, but 501 as the browser sends them (CRLF).
    const reason = `Lost in a flood\r\n${'r'.repeat(484)}`;
    const saved = await app.post(claimPath('occupation-contract-agreement'), {
      tenancyAgreementAvailable: 'no',
      'tenancyAgreementAvailable.noTenancyAgreementReason': reason,
    });
    expect(saved.status).toBe(303);
    expect(storedClaim().tenancy?.noTenancyAgreementReason).toBe(`Lost in a flood\n${'r'.repeat(484)}`);
  });

  it('gives the Wales error when the reason for not serving notice is left empty', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);

    const empty = text((await app.post(claimPath('notice-served'), { noticeServed: 'no' })).text);
    expect(empty).toContain(
      'Explain why you are a landlord under a tenancy or licence which is not an occupation contract'
    );
    expect(empty).not.toContain('Explain why you have not served notice');
  });

  it('does not give the English form 3A as an example of a Wales notice', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    const wales = text((await app.get(claimPath('notice-served'))).text);
    expect(wales).toContain('A notice is a formal communication informing the defendant');
    expect(wales).not.toContain('form 3A');

    givenClaim(ANSWERED_CLAIM);
    expect(text((await app.get(claimPath('notice-served'))).text)).toContain('like form 3A');
  });

  it('gives a written terms example for the written terms file name', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { writtenTermsServed: 'YES', writtenTermsAvailable: 'YES' } });
    const upload = text((await app.get(claimPath('upload-written-terms'))).text);
    expect(upload).toContain("For example, 'written terms - 15 Garden Drive'");
    expect(upload).not.toContain('Receipt of payment');
  });

  it('lists the grounds on check your answers in the order the grounds page shows them', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES_CLAIM,
      grounds: {
        // pcs-api returns the chosen grounds in any order.
        walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160', 'ANTISOCIAL_BEHAVIOUR_S157', 'RENT_ARREARS_S157'],
        walesEstateManagementGrounds: ['BUILDING_WORKS'],
        walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
        otherGrounds: ['OTHER'],
        otherGroundsDetails: 'Subletting',
      },
    });

    const summary = text((await app.get(claimPath('tenancy-cya'))).text);
    const order = [
      'Rent arrears (breach of contract) (section 157)',
      'Antisocial behaviour (breach of contract) (section 157)',
      'Estate management grounds (section 160)',
      'Building works (ground A)',
      'Others',
      'Subletting',
      'Notice given under a landlord’s break clause (section 199)',
    ].map(label => summary.indexOf(label));
    expect(order.every(index => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('asks how the written terms were served, then for a copy', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { ...WALES_CLAIM.tenancy, writtenTermsServed: 'YES' } });

    const method = await page(claimPath('written-terms-method'));
    expect(heading(method) ?? text(method.querySelector('legend')?.innerHTML ?? '')).toContain(
      'How did you serve the written terms of the occupation contract?'
    );
    expect(
      (
        await app.post(claimPath('written-terms-method'), {
          methods: ['FIRST_CLASS_POST'],
          'methods.postedDate-day': '20',
          'methods.postedDate-month': '9',
          'methods.postedDate-year': '2022',
        })
      ).location
    ).toMatch(toStep('written-terms-available'));
    expect(storedClaim().tenancy.writtenTermsService).toMatchObject({
      methods: ['FIRST_CLASS_POST'],
      postedDate: '2022-09-20',
    });
    expect((await app.post(claimPath('written-terms-available'), { writtenTermsAvailable: 'yes' })).location).toMatch(
      toStep('upload-written-terms')
    );
  });

  it('stops a landlord neither licensed by Rent Smart Wales nor using a licensed agent', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);

    expect((await app.post(claimPath('rent-smart-wales'), { rentSmartWalesLicensed: 'yes' })).status).toBe(400);
    expect((await app.post(claimPath('rent-smart-wales'), { rentSmartWalesLicensed: 'no' })).location).toMatch(
      toStep('licensed-agent')
    );
    expect(
      (
        await app.post(claimPath('licensed-agent'), {
          licensedAgentAppointed: 'yes',
          'licensedAgentAppointed.licensedAgentName': 'Lettings Ltd',
          'licensedAgentAppointed.licensedAgentRegistrationNumber': 'LR1',
        })
      ).location
    ).toMatch(toStep('wales-grounds'));
    expect((await app.post(claimPath('licensed-agent'), { licensedAgentAppointed: 'no' })).location).toBe(
      `${claimPath('cannot-continue')}?reason=NOT_LICENSED_BY_RENT_SMART_WALES&from=licensed-agent`
    );
  });

  it('stops a section 178 claim whose document was not served, but not a claim on other grounds', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, grounds: { walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] } });
    const notServed = {
      energyPerformanceServed: 'no',
      'energyPerformanceServed.noEnergyPerformanceServedReason': 'Not issued',
    };
    expect((await app.post(claimPath('epc-served'), notServed)).location).toMatch(toStep('gas-safety-available'));

    givenClaim({ ...WALES_CLAIM, grounds: { walesMandatoryGrounds: ['LANDLORD_NOTICE_PERIODIC_S178'] } });
    expect((await app.post(claimPath('epc-served'), notServed)).location).toBe(
      `${claimPath('cannot-continue')}?reason=MANDATORY_DOCUMENT_MISSING&from=epc-served`
    );
    expect(text((await app.get(claimPath('check-your-answers'))).text)).not.toContain('Submit');
  });

  it('asks about the deposit and an HMO licence', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);

    expect(heading(await page(claimPath('deposit-received')))).toBe(
      'Did you receive a deposit from the contract holders?'
    );
    expect((await app.post(claimPath('deposit-received'), { depositReceived: 'yes' })).location).toMatch(
      toStep('deposit-protected')
    );
    expect(text((await app.post(claimPath('deposit-protected'), { depositProtected: 'no' })).text)).toContain(
      'Explain why the deposit was not protected'
    );
    expect((await app.post(claimPath('hmo'), { houseInMultipleOccupation: 'no' })).location).toMatch(
      toStep('mandatory-documents')
    );
    expect((await app.post(claimPath('hmo'), { houseInMultipleOccupation: 'yes' })).location).toMatch(
      toStep('hmo-licence-available')
    );
  });

  it('asks a Wales claim to type the notice served, and why there is no notice in Wales terms', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, notice: { noticeServed: 'YES' } });

    expect(text((await app.get(claimPath('wales-notice-type'))).text)).toContain('For example, Form RHW20');
    expect((await app.post(claimPath('wales-notice-type'), { walesNoticeType: 'Form RHW20' })).location).toMatch(
      toStep('notice-method')
    );
    expect(storedClaim().notice.walesNoticeType).toBe('Form RHW20');
    expect(text((await app.get(claimPath('notice-served'))).text)).toContain(
      'I am a landlord under a tenancy or licence which is not an occupation contract because:'
    );
  });
});

describe('the mandatory documents and grounds for a property in Wales', () => {
  const WALES_CLAIM = {
    ...ANSWERED_CLAIM,
    eligibility: { ...ANSWERED_CLAIM.eligibility, legislativeCountry: 'Wales' },
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const heading = (document: Document) => document.querySelector('h1')?.textContent?.trim();
  const toStep = (name: string) => new RegExp(`^${claimPath(name)}`);

  it('explains the mandatory documents, then asks about each in turn', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { occupationContractType: 'STANDARD_CONTRACT' } });

    const interstitial = await page(claimPath('mandatory-documents'));
    expect(heading(interstitial)).toBe('Mandatory documents');
    const body = text(interstitial.body.innerHTML);
    expect(body).toContain(
      'Under Welsh law, you must have provided a contract holder with certain documents and served them on the contract holder.'
    );
    expect(body).toContain('energy performance certificate');
    expect(body).toContain('current gas safety report');
    expect(body).toContain('current Electrical Installation Condition Report (EICR)');
    expect(body).toContain('If you cannot upload a copy of a document, or did not serve it, you must explain why.');
    expect((await app.post(claimPath('mandatory-documents'), {})).location).toMatch(toStep('epc-available'));

    const epc = await page(claimPath('epc-available'));
    expect(heading(epc)).toBe('Can you upload a copy of the energy performance certificate?');
    expect(text(epc.body.innerHTML)).toContain(
      'Explain why you cannot upload a copy of the energy performance certificate.'
    );
    expect((await page(claimPath('gas-safety-available'))).querySelector('h1')?.textContent?.trim()).toBe(
      'Can you upload a copy of the current gas safety report?'
    );
    expect(heading(await page(claimPath('eicr-available')))).toBe(
      'Can you upload a copy of the Electrical Installation Condition Report (EICR)?'
    );
  });

  it('uploads each document that can be uploaded and explains why for each that cannot', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { occupationContractType: 'STANDARD_CONTRACT' } });

    expect((await app.post(claimPath('epc-available'), {})).status).toBe(400);
    expect((await app.post(claimPath('epc-available'), { hasEnergyPerformanceCertificate: 'yes' })).location).toMatch(
      toStep('upload-epc')
    );
    const upload = await page(claimPath('upload-epc'));
    expect(heading(upload)).toBe('Upload energy performance certificate');
    expect(text(upload.body.innerHTML)).toContain('Upload a copy of the energy performance certificate.');
    expect(text(upload.body.innerHTML)).toContain(
      "Give your document a name that explains what it is. For example, 'Receipt of payment from Jane Smith'"
    );

    const noReason = await app.post(claimPath('gas-safety-available'), { hasGasSafetyReport: 'no' });
    expect(text(noReason.text)).toContain('Explain why you cannot upload a copy of the current gas safety report');
    expect(
      (
        await app.post(claimPath('gas-safety-available'), {
          hasGasSafetyReport: 'no',
          'hasGasSafetyReport.noGasSafetyReportReason': 'No gas at the property',
        })
      ).location
    ).toMatch(toStep('gas-safety-served'));
    expect(
      (await app.post(claimPath('eicr-available'), { hasElectricalInstallationConditionReport: 'yes' })).location
    ).toMatch(toStep('upload-eicr'));
    expect(heading(await page(claimPath('upload-eicr')))).toBe(
      'Upload Electrical Installation Condition Report (EICR)'
    );
    expect(storedClaim().tenancy).toMatchObject({
      hasEnergyPerformanceCertificate: 'YES',
      hasGasSafetyReport: 'NO',
      noGasSafetyReportReason: 'No gas at the property',
      hasElectricalInstallationConditionReport: 'YES',
    });
    expect(storedClaim().tenancy.energyPerformanceDocuments).toBeUndefined();
  });

  it('shows the required documents on their own summary, apart from the tenancy', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES_CLAIM,
      tenancy: {
        occupationContractType: 'STANDARD_CONTRACT',
        tenancyStartDate: '2022-09-27',
        tenancyAgreementAvailable: 'NO',
        noTenancyAgreementReason: 'Lost',
        hasEnergyPerformanceCertificate: 'NO',
        noEnergyPerformanceCertificateReason: 'Not issued',
        hasGasSafetyReport: 'YES',
        gasSafetyReportDocuments: STATEMENT_DOCUMENTS.map(({ value }) => ({ value: value.document })),
      },
      grounds: { hasRentArrearsGrounds: 'NO', walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] },
    });

    const documents = text((await app.get(claimPath('wales-documents-cya'))).text);
    expect(documents).toMatch(/Can you upload a copy of the energy performance certificate\? No\s*Not issued/);
    expect(documents).toContain('Can you upload a copy of the current gas safety report? Yes');
    const summary = text((await app.get(claimPath('tenancy-cya'))).text);
    expect(summary).not.toContain('energy performance certificate');
    expect(summary).toContain('Notice given under a landlord’s break clause (section 199)');
  });

  it('asks about the documents, not the notice, in how each Wales document was served', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...WALES_CLAIM,
      tenancy: {
        occupationContractType: 'STANDARD_CONTRACT',
        writtenTermsServed: 'YES',
        writtenTermsService: { methods: ['EMAIL'], emailedTo: 'holder@example.com', emailedDate: '2022-09-20' },
        energyPerformanceServed: 'YES',
        energyPerformanceService: { methods: ['PERMITTED_PLACE'], deliveredDate: '2022-09-21' },
        gasSafetyReportServed: 'YES',
        gasSafetyReportService: {
          methods: ['PERSONALLY_HANDED'],
          handedToName: 'The contract holder',
          handedDate: '2022-09-22',
        },
      },
    });

    const tenancy = text((await app.get(claimPath('tenancy-cya'))).text);
    expect(tenancy).toContain('What email address was the document sent to? holder@example.com');
    const documents = text((await app.get(claimPath('wales-documents-cya'))).text);
    expect(documents).toContain('When was the document delivered?');
    expect(documents).toContain('Who was the document left with? The contract holder');
    expect(documents).toContain('When was the document handed over?');
    expect(`${tenancy} ${documents}`).not.toMatch(/the notice/);
  });

  it('goes on from the uploaded files to which documents were uploaded, in Wales only', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    expect((await app.post(claimPath('upload-other-documents'), { action: 'continue' })).location).toBe(
      claimPath('uploaded-documents')
    );
  });

  it('returns to the task list from the last upload documents page, for a Wales claim as for an England one', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    const saved = await app.post(claimPath('uploaded-documents'), { uploadedDocumentChecklist: ['EPC'] });
    expect(saved.location).toBe(claimPath('task-list'));
  });

  it('lists the Wales grounds, discretionary first, in place of the England ones', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { occupationContractType: 'STANDARD_CONTRACT' } });

    const grounds = await page(claimPath('wales-grounds'));
    expect(heading(grounds)).toBe('What are your grounds for possession?');
    const legends = [...grounds.querySelectorAll('legend')].map(legend => legend.textContent?.trim());
    expect(legends).toEqual(['Discretionary grounds', 'Estate management grounds', 'Mandatory grounds']);
    const labels = [...grounds.querySelectorAll('.govuk-checkboxes__label')].map(label => label.textContent?.trim());
    expect(labels).toEqual([
      'Rent arrears (breach of contract) (section 157)',
      'Antisocial behaviour (breach of contract) (section 157)',
      'Other breach of contract (section 157)',
      'Estate management grounds (section 160)',
      'Building works (ground A)',
      'Redevelopment schemes (ground B)',
      'Charities (ground C)',
      'Dwelling suitable for disabled people (ground D)',
      'Housing associations and housing trusts: people difficult to house (ground E)',
      'Groups of dwellings for people with special needs (ground F)',
      'Reserve successors (ground G)',
      'Joint contract-holders (ground H)',
      'Other estate management reasons (ground I)',
      'Others',
      'Failure to give up possession on date specified in contract-holder’s notice (section 170)',
      'Landlord’s notice given in relation to periodic standard contract (section 173/178)',
      'Contract-holder under a periodic standard contract seriously in arrears with rent (section 181)',
      'Landlord’s notice in connection with end of fixed term given (section 186)',
      'Contract-holder under a fixed term standard contract seriously in arrears with rent (section 187)',
      'Failure to give up possession on date specified in contract-holder’s break clause notice (section 191)',
      'Notice given under a landlord’s break clause (section 199)',
      'Notice given in relation to end of converted fixed term standard contract (paragraph 25B(2) of Schedule 12)',
    ]);
    const shown = text(grounds.body.innerHTML);
    expect(shown).toContain(
      'You may have already given the defendants notice of your intention to begin possession proceedings.'
    );
    expect(shown).toContain('More information about possession grounds (opens in new tab).');
    expect(shown).toContain('Discretionary grounds Select all that apply');
  });

  it('asks a property in Wales for its grounds on one page, not the England questions', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { occupationContractType: 'STANDARD_CONTRACT' } });

    expect(
      (await app.post(claimPath('eicr-available'), { hasElectricalInstallationConditionReport: 'yes' })).location
    ).toMatch(toStep('upload-eicr'));
    const empty = await app.post(claimPath('wales-grounds'), {});
    expect(text(empty.text)).toContain('Select at least one ground for possession');
    const missing = await app.post(claimPath('wales-grounds'), { walesDiscretionaryGrounds: ['OTHER'] });
    expect(text(missing.text)).toContain('Give details of your other grounds for possession');
  });

  it('leads a Wales rent arrears ground into the rent arrears task, and asks a reason for the others', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, tenancy: { occupationContractType: 'STANDARD_CONTRACT' } });

    const saved = await app.post(claimPath('wales-grounds'), {
      walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
      'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['BUILDING_WORKS'],
      walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181', 'LANDLORD_BREAK_CLAUSE_S199'],
    });
    expect(saved.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(storedClaim().grounds).toMatchObject({
      hasRentArrearsGrounds: 'YES',
      walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
      walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181', 'LANDLORD_BREAK_CLAUSE_S199'],
    });

    const reason = await page(`${claimPath('ground-reason')}?ground=BUILDING_WORKS`);
    expect(heading(reason)).toBe('Why are you making a claim for possession under Building works (ground A)?');
    expect(
      (
        await app.post(`${claimPath('ground-reason')}?ground=BUILDING_WORKS`, {
          groundReason: 'Building works',
        })
      ).location
    ).toBe(`${claimPath('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`);
    expect(
      (
        await app.post(`${claimPath('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`, {
          groundReason: 'Break clause used',
        })
      ).location
    ).toMatch(toStep('tenancy-cya'));
    expect(storedClaim().grounds.walesGroundReasons).toEqual([
      expect.objectContaining({ value: { ground: 'BUILDING_WORKS', reason: 'Building works' } }),
      expect.objectContaining({ value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break clause used' } }),
    ]);
    expect(storedClaim().grounds.groundReasons).toBeUndefined();
  });

  it('shows the rent arrears task for a Wales rent arrears ground, and not for the other grounds', async () => {
    app = await bootMakeAClaim();
    const tasks = async () => text((await app.get(claimPath('task-list'))).text);
    givenClaim({
      ...WALES_CLAIM,
      grounds: { hasRentArrearsGrounds: 'YES', walesMandatoryGrounds: ['SERIOUS_ARREARS_FIXED_TERM_S187'] },
    });
    expect(await tasks()).toContain('Proof of rent arrears');
    givenClaim({
      ...WALES_CLAIM,
      grounds: { hasRentArrearsGrounds: 'NO', walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] },
    });
    expect(await tasks()).not.toContain('Proof of rent arrears');
  });
});

describe('answering questions', () => {
  it('saves each answer to the draft and follows the branches the claimant chose', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ANSWERED_CLAIM.eligibility });

    expect(
      (await app.post(claimPath('individual-or-organisation'), { individualOrOrganisation: 'ORGANISATION' })).location
    ).toBe(`${claimPath('organisation-name')}?nav=1`);
    expect(storedClaim().claimant).toEqual({ individualOrOrganisation: 'ORGANISATION' });

    await app.post(claimPath('claimant-email'), { useAccountEmail: 'yes' });
    expect(storedClaim().claimant.emailAddress).toBe('pl-0001@example.test');

    expect((await app.post(claimPath('claimant-phone'), { contactByPhone: 'no' })).location).toBe(
      `${claimPath('claimant-text-message')}?nav=1`
    );
    expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
      `${claimPath('additional-claimant-type')}?index=0`
    );
    expect((await app.post(claimPath('claimant-cya'), {})).location).toBe(claimPath('task-list'));
  });

  describe('the text message number', () => {
    const post = (body: Record<string, string>) => app.post(claimPath('claimant-text-message'), body);

    it('asks as the respond to claim journey does', async () => {
      app = await bootMakeAClaim();
      givenClaim({ claimant: { contactByPhone: 'YES', phoneNumber: '07700900982' } });
      const document = new JSDOM((await app.get(claimPath('claimant-text-message'))).text).window.document;
      expect(document.title).toMatch(/^Contact by text message –/);
      expect(document.querySelector('h1')?.textContent?.trim()).toBe('Contact by text message');
      expect(document.querySelector('main .govuk-grid-column-two-thirds p.govuk-body')?.textContent?.trim()).toBe(
        'We might also send updates about your case by text message.'
      );
      const shown = text(document.body.innerHTML);
      expect(shown).toContain('Are you happy to be contacted by text message?');
      expect(shown).toContain('UK mobile number');
      expect(shown).not.toContain('if different');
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

    it('needs no number for No', async () => {
      app = await bootMakeAClaim();
      givenClaim({ claimant: { contactByPhone: 'NO' } });
      expect((await post({ contactByText: 'no' })).status).toBe(303);
      expect(storedClaim().claimant).toEqual({ contactByPhone: 'NO', contactByText: 'NO' });
    });
  });

  it('refuses an individual’s name longer together than pcs-api can keep', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ANSWERED_CLAIM.eligibility });
    const saves = ccd.draftSaves.length;
    const page = await app.post(claimPath('claimant-name'), { firstName: 'A'.repeat(30), lastName: 'B'.repeat(30) });
    expect(text(page.text)).toContain('Your first and last name together must be 60 characters or fewer');
    expect(ccd.draftSaves).toHaveLength(saves);
    expect(
      (await app.post(claimPath('claimant-name'), { firstName: 'A'.repeat(29), lastName: 'B'.repeat(30) })).status
    ).toBe(303);
  });

  it('shows the errors for a page left unanswered and saves nothing', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ANSWERED_CLAIM.eligibility });
    const saves = ccd.draftSaves.length;
    const page = await app.post(claimPath('rent-amount'), { rentAmount: 'lots' });
    expect(text(page.text)).toContain('Enter the rent as an amount of money');
    expect(ccd.draftSaves).toHaveLength(saves);
  });

  it('offers the rent arrears grounds and Others in each group of the grounds page', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, grounds: { hasRentArrearsGrounds: 'NO' } });
    const document = new JSDOM((await app.get(claimPath('other-grounds'))).text).window.document;
    const labelsIn = (group: string) =>
      [...document.querySelectorAll(`input[name="${group}"] + label`)].map(label => label.textContent?.trim());
    expect(labelsIn('mandatoryGrounds').slice(-2)).toEqual(['Rent arrears (Ground 8)', 'Others']);
    expect(labelsIn('discretionaryGrounds')).toEqual(
      expect.arrayContaining(['Any rent arrears (Ground 10)', 'Persistent arrears (Ground 11)', 'Others'])
    );
    expect(labelsIn('discretionaryGrounds').at(-1)).toBe('Others');
    expect(document.querySelectorAll('textarea[name$="otherGroundsDetails"]')).toHaveLength(2);
  });

  describe('when the claimant has rent arrears grounds and other grounds', () => {
    const withOtherGrounds = {
      ...COMPLETE_CLAIM,
      grounds: { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' },
    };

    it('leaves the tenancy section in progress when only rent arrears grounds are ticked on the other grounds page', async () => {
      app = await bootMakeAClaim();
      givenClaim(withOtherGrounds);

      const saved = await app.post(claimPath('other-grounds'), {
        mandatoryGrounds: ['GROUND_8'],
        discretionaryGrounds: ['GROUND_10'],
      });

      expect(saved.status).toBe(303);
      expect(saved.location).toBe(`${claimPath('tenancy-cya')}?nav=1`);
      expect(storedClaim().grounds).toMatchObject({
        rentArrearsGrounds: ['GROUND_8', 'GROUND_10'],
        hasOtherGrounds: 'YES',
      });
      expect(storedClaim().grounds.otherGrounds ?? []).toEqual([]);
      await app.post(claimPath('tenancy-cya'), { action: 'continue' });
      const tasks = text((await app.get(claimPath('task-list'))).text);
      expect(tasks).toContain('About the tenancy and your grounds for possession In progress');
      expect(tasks).toContain('Check your answers and submit Not available yet');
    });
  });

  it('shows Others ticked only in the group the claimant ticked it in', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      grounds: { hasRentArrearsGrounds: 'NO', hasOtherGrounds: 'YES' },
    });
    const ticked = async () => {
      const document = new JSDOM((await app.get(claimPath('other-grounds'))).text).window.document;
      return ['mandatoryGrounds', 'discretionaryGrounds'].map(
        group => document.querySelector<HTMLInputElement>(`input[name="${group}"][value="OTHER"]`)?.checked
      );
    };

    await app.post(claimPath('other-grounds'), {
      discretionaryGrounds: ['OTHER'],
      'discretionaryGrounds.otherGroundsDetails': 'Nuisance',
    });
    expect(await ticked()).toEqual([false, true]);

    await app.post(claimPath('other-grounds'), {
      mandatoryGrounds: ['OTHER'],
      'mandatoryGrounds.otherGroundsDetails': 'Nuisance',
    });
    expect(await ticked()).toEqual([true, false]);
    expect(storedClaim().grounds.otherGrounds).toEqual(['OTHER']);
  });

  it('asks about a later defendant’s name without the hint', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const first = text((await app.get(claimPath('defendant-name'))).text);
    expect(first).toContain('Do you know the defendant’s name?');
    expect(first).toContain('If you do not know their name');
    const next = text((await app.get(`${claimPath('defendant-name')}?index=1`)).text);
    expect(next).toContain('Do you know the next defendant’s name?');
    expect(next).not.toContain('If you do not know their name');
    expect(new JSDOM((await app.get(`${claimPath('defendant-name')}?index=1`)).text).window.document.title).toContain(
      'Do you know the next defendant’s name? –'
    );
  });

  it('adds defendants one after another', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const added = await app.post(claimPath('additional-defendants'), { additionalDefendants: 'yes' });
    expect(added.location).toBe(`${claimPath('defendant-name')}?index=1`);
    expect((await app.post(`${claimPath('defendant-name')}?index=1`, { nameKnown: 'no' })).location).toBe(
      `${claimPath('defendant-address')}?index=1`
    );
    await app.post(`${claimPath('defendant-address')}?index=1`, {
      sameAsProperty: 'no',
      'defendant-addressLine1': '2 Other Road',
      'defendant-town': 'Luton',
      'defendant-postcode': 'LU2 2BB',
    });
    expect(storedClaim().defendants).toHaveLength(2);
    expect(storedClaim().defendants[1].value).toEqual({
      nameKnown: 'NO',
      addressSameAsProperty: 'NO',
      addressKnown: 'YES',
      address: { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' },
    });
    expect(text((await app.get(claimPath('defendant-cya'))).text)).toContain(
      'Do you know the next defendant’s name? No'
    );
  });

  it('leaves the defendants in progress until the claimant says there are no more to add and confirms them', async () => {
    app = await bootMakeAClaim();
    givenClaim({ eligibility: ANSWERED_CLAIM.eligibility });
    await app.post(claimPath('defendant-name'), { nameKnown: 'no' });
    await app.post(claimPath('defendant-address'), { sameAsProperty: 'yes', action: 'saveForLater' });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants In progress');

    await app.post(claimPath('additional-defendants'), { additionalDefendants: 'no' });
    expect(storedClaim().defendantsConfirmed).toBe('YES');
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants In progress');
    await app.post(claimPath('defendant-cya'), {});
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants Done');

    await app.post(claimPath('additional-defendants'), { additionalDefendants: 'yes' });
    await app.post(`${claimPath('defendant-name')}?index=1`, { nameKnown: 'no' });
    expect(storedClaim().defendantsConfirmed).toBe('NO');
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants In progress');
  });

  it('keeps the defendants done when the claimant comes back in a new session', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants Done');
    const form = new JSDOM((await app.get(claimPath('additional-defendants'))).text).window.document;
    expect(form.querySelector<HTMLInputElement>('input[name="additionalDefendants"][value="no"]')?.checked).toBe(true);
  });

  it('leaves the defendants in progress while another defendant’s address is unanswered', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      defendants: [...ANSWERED_CLAIM.defendants, { value: { nameKnown: 'NO' } }],
      additionalDefendants: 'YES',
    });
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants In progress');
  });
});

describe('proof of rent arrears', () => {
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const fieldNames = (document: Document) =>
    [...document.querySelectorAll('input:not([type="hidden"]), textarea')].map(field => field.getAttribute('name'));

  it('asks the rent questions in order, with Other asking how they pay rent and no free text', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: {} });
    expect((await app.post(claimPath('rent-arrears'), {})).location).toBe(`${claimPath('rent-amount')}?nav=1`);
    const rent = text((await app.get(claimPath('rent-amount'))).text);
    expect(rent).toContain('How much is the current rent?');
    expect(rent).toContain('This is the amount that was agreed to be paid to you by the defendant');
    expect((await app.post(claimPath('rent-amount'), { rentAmount: '1000' })).location).toBe(
      `${claimPath('rent-frequency')}?nav=1`
    );

    const frequency = await page(claimPath('rent-frequency'));
    expect(frequency.querySelector('h1, legend')?.textContent?.trim()).toBe('How often should rent be paid?');
    expect([...frequency.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Weekly',
      'Monthly',
      'Other',
    ]);
    expect(fieldNames(frequency)).toEqual(['rentFrequency', 'rentFrequency', 'rentFrequency']);
    expect((await app.post(claimPath('rent-frequency'), { rentFrequency: 'FORTNIGHTLY' })).status).toBe(400);
    expect(text((await app.post(claimPath('rent-frequency'), {})).text)).toContain(
      'Select how often the rent should be paid'
    );

    expect((await app.post(claimPath('rent-frequency'), { rentFrequency: 'OTHER' })).location).toBe(
      `${claimPath('rent-payment-pattern')}?nav=1`
    );
    const pattern = text((await app.get(claimPath('rent-payment-pattern'))).text);
    expect(pattern).toContain('How do they pay their rent?');
    expect(pattern).toContain('They pay rent at fixed intervals');
    expect(pattern).toContain('For example, every three weeks or every three months');
    expect(pattern).toContain('We have an informal arrangement where they pay at different intervals');
    expect(text((await app.post(claimPath('rent-payment-pattern'), {})).text)).toContain(
      'Select how they pay their rent'
    );
    expect((await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'INFORMAL' })).location).toBe(
      `${claimPath('current-arrears')}?nav=1`
    );
    expect(storedClaim().rentArrears).toMatchObject({ rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' });
    expect(storedClaim().rentArrears.otherFrequencyDetails).toBeUndefined();

    const today = text((await app.get(claimPath('current-arrears'))).text);
    expect(today).toContain('How much are the rent arrears on today’s date?');
    expect(today).toContain('Enter the total amount owed to you by the defendants');
    expect((await app.post(claimPath('current-arrears'), { currentArrears: '3600' })).location).toBe(
      `${claimPath('money-judgment')}?nav=1`
    );
    expect((await app.post(claimPath('money-judgment'), { moneyJudgmentWanted: 'yes' })).location).toBe(
      `${claimPath('recovery-steps')}?nav=1`
    );
    expect((await app.post(claimPath('recovery-steps'), { recoverySteps: 'Sent two letters' })).location).toBe(
      `${claimPath('rent-summary')}?nav=1`
    );
  });

  it('clears how they pay rent, and the way chosen to prove the arrears, when the frequency changes back', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' },
    });
    await app.post(claimPath('rent-frequency'), { rentFrequency: 'WEEKLY' });
    expect(storedClaim().rentArrears.rentPaymentPattern).toBeUndefined();
    expect(storedClaim().rentArrears.proofType).toBeUndefined();
  });

  it.each([
    ['MONTHLY', {}, ['£1,000.00', 'Monthly']],
    ['WEEKLY', {}, ['£1,000.00', 'Weekly']],
    ['OTHER', { rentPaymentPattern: 'FIXED_INTERVALS' }, ['Other', 'They pay rent at fixed intervals']],
    [
      'OTHER',
      { rentPaymentPattern: 'INFORMAL' },
      ['Other', 'We have an informal arrangement where they pay at different intervals'],
    ],
  ] as const)('checks the rent answers on the Rent arrears summary for %s %j', async (rentFrequency, extra, values) => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentFrequency, ...extra } });
    const summary = await page(claimPath('rent-summary'));
    expect(summary.querySelector('h1')?.textContent?.trim()).toBe('Check your answers');
    expect(summary.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Rent arrears summary');
    const keys = [...summary.querySelectorAll('.govuk-summary-list__key')].map(key => key.textContent?.trim());
    expect(keys).toEqual([
      'How much is the current rent?',
      'How often should rent be paid?',
      ...('rentPaymentPattern' in extra ? ['How do they pay their rent?'] : []),
      'How much are the rent arrears on today’s date?',
      'Do you want the court to make a money judgment for the outstanding rent arrears?',
      'What steps have you already taken to recover any arrears?',
    ]);
    expect(text(summary.body.innerHTML)).toContain(
      'What steps have you already taken to recover any arrears? Sent two letters'
    );
    expect(text(summary.body.innerHTML)).toContain(values[0]);
    expect(text(summary.body.innerHTML)).toContain(values[1]);
    const links = [...summary.querySelectorAll('.govuk-summary-list__actions a')].map(link =>
      link.getAttribute('href')
    );
    expect(links).toHaveLength(keys.length);
    expect(links.every(link => link?.endsWith('returnTo=rent-summary'))).toBe(true);
  });

  it('returns to the Rent arrears summary after changing an answer on it', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await app.post(`${claimPath('rent-amount')}?returnTo=rent-summary`, { rentAmount: '1200' })).location).toBe(
      claimPath('rent-summary')
    );
    expect(
      (await app.post(`${claimPath('rent-frequency')}?returnTo=rent-summary`, { rentFrequency: 'OTHER' })).location
    ).toBe(`${claimPath('rent-payment-pattern')}?returnTo=rent-summary`);
  });

  it('offers Upload a rent statement or Create a rent statement, and Upload asks for the statement', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await app.post(claimPath('rent-summary'), {})).location).toBe(`${claimPath('arrears-proof')}?nav=1`);
    const document = await page(claimPath('arrears-proof'));
    const proof = text(document.body.innerHTML);
    expect(document.querySelector('h1')?.textContent?.trim()).toBe('Upload or create a rent statement');
    expect(proof).toContain('You must provide 2 rent statements to prove how rent arrears have built up over time:');
    expect(proof).toContain(
      'upload the first rent statement today showing the arrears from when the issues started to where you stand today'
    );
    expect(proof).toContain(
      'you’ll need to provide the second statement 2 days before the hearing to show how the arrears have changed'
    );
    expect(proof).toContain(
      'You’ll need to provide both statements in the same way. For example, if you upload the first statement today, the second statement will also have to be uploaded.'
    );
    expect(proof).toContain('Guidelines for uploading a rent statement');
    expect(proof).toContain(
      'It must cover the period from the first date the defendant failed to pay their rent in full and on time, up to today.'
    );
    expect(proof).toContain(
      'If the arrears started more than 2 years ago, you only need to provide a rent statement covering the last 2 years.'
    );
    expect(proof).toContain('How do you want to provide proof of rent arrears?');
    expect(proof).toContain('Upload a rent statement that follows the guidelines above');
    expect(proof).toContain('Create a rent statement');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'UPLOAD_STATEMENT' })).location).toBe(
      `${claimPath('upload-rent-statement')}?nav=1`
    );
    expect(storedClaim().rentArrears.proofType).toBe('UPLOAD_STATEMENT');
    const upload = text((await app.get(claimPath('upload-rent-statement'))).text);
    expect(upload).toContain('You must upload a document that follows the guidelines given on the previous page.');
    expect(upload).not.toContain('Guidelines for uploading a rent statement');
  });

  it.each(['INFORMAL'])(
    'skips the upload or create page for an informal arrangement (%s), and shows the guidelines on the upload page',
    async rentPaymentPattern => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED_CLAIM,
        rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentFrequency: 'OTHER', rentPaymentPattern },
      });
      expect((await app.post(claimPath('rent-summary'), {})).location).toBe(
        `${claimPath('upload-rent-statement')}?nav=1`
      );
      const document = await page(claimPath('upload-rent-statement'));
      expect(document.querySelector('.govuk-back-link')?.getAttribute('href')).toContain(claimPath('rent-summary'));
      const upload = text(document.body.innerHTML);
      expect(upload).toContain(
        'Upload a document to provide proof of how rent arrears have built up over time. This document must follow the guidelines below.'
      );
      expect(upload).toContain('Guidelines for uploading a rent statement');
      expect(upload).toContain('Your rent statement must show:');
      expect(upload).toContain('A bank statement will not be accepted.');
      expect(upload).toContain('Before you upload your files');
      expect(storedClaim().rentArrears.proofType).toBeUndefined();
    }
  );

  it('offers rent paid at fixed intervals the upload or create page, and asks how often rent is due to create', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentAmount: '300000',
        rentFrequency: 'OTHER',
        rentPaymentPattern: 'FIXED_INTERVALS',
      },
    });
    fixToday('2026-08-31');
    expect((await app.post(claimPath('rent-summary'), {})).location).toBe(`${claimPath('arrears-proof')}?nav=1`);
    const proof = text((await app.get(claimPath('arrears-proof'))).text);
    expect(proof).toContain('Create a rent statement');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).toBe(
      `${claimPath('rent-interval')}?nav=1`
    );

    const interval = await page(claimPath('rent-interval'));
    expect(interval.querySelector('h1')?.textContent?.trim()).toBe('How often should the defendant pay rent?');
    expect(text(interval.body.innerHTML)).toContain('Rent is due every');
    expect(fieldNames(interval)).toContain('rentIntervalCount');
    expect(
      [...interval.querySelectorAll('select[name="rentIntervalUnit"] option')].map(option => option.textContent?.trim())
    ).toEqual(['Choose interval', 'Days', 'Weeks', 'Months', 'Years']);

    const empty = text((await app.post(claimPath('rent-interval'), {})).text);
    expect(empty).toContain('Enter how often rent is due');
    expect(empty).toContain('Select whether rent is due every number of days, weeks, months or years');
    for (const rentIntervalCount of ['0', '1.5', 'abc', '1000']) {
      expect(
        text((await app.post(claimPath('rent-interval'), { rentIntervalCount, rentIntervalUnit: 'MONTHS' })).text)
      ).toContain('Enter how often rent is due as a whole number from 1 to 999');
    }
    expect(
      (await app.post(claimPath('rent-interval'), { rentIntervalCount: '3', rentIntervalUnit: 'MONTHS' })).location
    ).toBe(`${claimPath('statement-period')}?nav=1`);
    expect(storedClaim().rentArrears).toMatchObject({ rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' });

    await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '3',
      'statementStart-year': '2026',
    });
    expect(
      storedClaim().rentArrears.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue)
    ).toEqual(['2026-03-01', '2026-06-01']);
    const statement = text((await page(claimPath('rent-statement'))).body.innerHTML);
    expect(statement).toContain('Period 2 Add payment');
    expect(statement).toContain('The defendant owes £6,000.00 in rent arrears for 1 March 2026 to 31 August 2026.');

    const cya = text((await app.get(claimPath('arrears-cya'))).text);
    expect(cya).toContain('How often should the defendant pay rent? Rent is due every 3 months');
    expect(cya).toContain('What date should your rent statement start? 1 March 2026');
  });

  it('offers only Upload for rent paid at some other frequency', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentFrequency: 'OTHER' } });
    const proof = text((await app.get(claimPath('arrears-proof'))).text);
    expect(proof).toContain('Upload a rent statement that follows the guidelines');
    expect(proof).not.toContain('Create a rent statement');
  });

  it('asks for the arrears today as an amount of money', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY' } });

    const today = await page(claimPath('current-arrears'));
    expect(today.title).toMatch(/^How much are the rent arrears on today’s date\? – /);
    expect(text(today.body.innerHTML)).toContain('£');
    const todayEmpty = await app.post(claimPath('current-arrears'), {});
    expect(text(todayEmpty.text)).toContain('Enter the rent arrears today');
    expect(new JSDOM(todayEmpty.text).window.document.title).toMatch(/^Error: /);
    expect(text((await app.post(claimPath('current-arrears'), { currentArrears: '1.234' })).text)).toContain(
      'Enter the arrears as an amount of money, like 3000 or 3000.50'
    );
    expect(storedClaim().rentArrears.currentArrears).toBeUndefined();
  });

  it('asks for the arrears at the time notice was served as an amount of money', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { rentAmount: '100000', rentFrequency: 'MONTHLY' } });

    const notice = await page(claimPath('arrears-at-notice'));
    expect(notice.title).toMatch(/^What were the rent arrears at the time notice was served\? – /);
    expect(notice.querySelector('h1')?.textContent?.trim()).toBe(
      'What were the rent arrears at the time notice was served?'
    );
    expect(text(notice.body.innerHTML)).toContain('£');
    expect(notice.querySelector('.govuk-hint')).toBeNull();
    expect(text((await app.post(claimPath('arrears-at-notice'), {})).text)).toContain(
      'Enter the rent arrears at the time notice was served'
    );
    expect(text((await app.post(claimPath('arrears-at-notice'), { arrearsAtNoticeDate: '12abc' })).text)).toContain(
      'Enter the arrears as an amount of money, like 3000 or 3000.50'
    );
    expect(storedClaim().rentArrears.arrearsAtNoticeDate).toBeUndefined();
    expect((await app.post(claimPath('arrears-at-notice'), { arrearsAtNoticeDate: '3600' })).location).toBe(
      `${claimPath('notice-available')}?nav=1`
    );
    expect(storedClaim().rentArrears.arrearsAtNoticeDate).toBe('360000');
  });

  it('shows the arrears at the time notice was served on the notice summary, not the rent arrears summary', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const notice = await page(claimPath('notice-cya'));
    const keys = [...notice.querySelectorAll('.govuk-summary-list__key')].map(key => key.textContent?.trim());
    expect(keys).toContain('What were the rent arrears at the time notice was served?');
    expect(keys.indexOf('What were the rent arrears at the time notice was served?')).toBeLessThan(
      keys.indexOf('Can you upload a copy of the notice you served?')
    );

    givenClaim({
      ...ANSWERED_CLAIM,
      notice: { noticeServed: 'NO', noNoticeReason: 'Not needed' },
      rentArrears: { ...ANSWERED_CLAIM.rentArrears, arrearsAtNoticeDate: undefined },
    });
    const notServed = [...(await page(claimPath('notice-cya'))).querySelectorAll('.govuk-summary-list__key')].map(key =>
      key.textContent?.trim()
    );
    expect(notServed).not.toContain('What were the rent arrears at the time notice was served?');
  });

  it('drops the arrears at the time notice was served when notice was not served or no rent arrears ground is claimed', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    await app.post(claimPath('notice-served'), { noticeServed: 'no', 'noticeServed.noNoticeReason': 'Not needed' });
    expect(storedClaim().notice.noticeServed).toBe('NO');
    expect(storedClaim().rentArrears.arrearsAtNoticeDate).toBeUndefined();

    givenClaim({ ...ANSWERED_CLAIM, grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1A'] } });
    await app.post(claimPath('notice-served'), { noticeServed: 'yes' });
    expect(storedClaim().rentArrears?.arrearsAtNoticeDate).toBeUndefined();
  });

  it('warns after No to notice served, then goes on to the notice summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, notice: undefined });
    expect(
      (await app.post(claimPath('notice-served'), { noticeServed: 'no', 'noticeServed.noNoticeReason': 'Not needed' }))
        .location
    ).toBe(`${claimPath('notice-warning')}?nav=1`);

    const warning = await page(claimPath('notice-warning'));
    expect(warning.title).toMatch(/^You should serve notice to the defendants – /);
    expect(warning.querySelector('h1')?.textContent?.trim()).toBe('You should serve notice to the defendants');
    expect(warning.querySelector('.govuk-warning-text__text')?.textContent?.replace(/\s+/g, ' ')).toContain(
      'You can continue to make your possession claim, but a judge might not grant a possession order if notice has not been served correctly.'
    );
    const body = text(warning.body.innerHTML);
    expect(body).toContain(
      'Before you make a possession claim, you should give the defendants notice of your intention to begin possession proceedings and wait for the notice period to expire. Each ground for possession has a specific notice period.'
    );
    expect(body).toContain('Further information on the notice periods for each ground can be found at:');
    const guidance =
      'www.gov.uk/government/publications/understanding-the-possession-action-process-guidance-for-landlords-and-tenants';
    const link = [...warning.querySelectorAll('a.govuk-link')].find(anchor => anchor.textContent?.trim() === guidance);
    expect(link?.getAttribute('href')).toBe(`https://${guidance}`);
    expect(warning.querySelector('button[name="action"]')?.textContent?.trim()).toBe('Continue');
    expect(body).not.toContain('Save for later');
    expect((await app.post(claimPath('notice-warning'), {})).location).toBe(`${claimPath('notice-cya')}?nav=1`);
  });

  it('warns after a Change from check your answers turns notice served to No', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const changed = await app.post(`${claimPath('notice-served')}?returnTo=notice-cya`, {
      noticeServed: 'no',
      'noticeServed.noNoticeReason': 'Changed my mind',
    });
    expect(changed.location).toBe(`${claimPath('notice-warning')}?returnTo=notice-cya`);
  });

  it('does not warn a claim for a property in Wales, which says why it is not under an occupation contract instead', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      eligibility: { ...ANSWERED_CLAIM.eligibility, legislativeCountry: 'Wales' },
      notice: undefined,
    });
    expect(
      (await app.post(claimPath('notice-served'), { noticeServed: 'no', 'noticeServed.noNoticeReason': 'Not needed' }))
        .location
    ).toBe(`${claimPath('notice-cya')}?nav=1`);
  });

  describe('the notice task on the task list', () => {
    const taskList = async () => text((await app.get(claimPath('task-list'))).text);

    it('is Done once the warning is passed, as the warning has nothing to answer', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ANSWERED_CLAIM, notice: { noticeServed: 'NO', noNoticeReason: 'Not needed' } });
      expect(await taskList()).toContain('About the notice you served Done');
    });

    it('stops being Done when the grounds change to include rent arrears, until the arrears are answered', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED_CLAIM,
        grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1A'] },
        rentArrears: undefined,
      });
      expect(await taskList()).toContain('About the notice you served Done');

      await app.post(claimPath('rent-arrears-claim'), { hasRentArrearsGrounds: 'yes' });
      expect(await taskList()).toContain('About the notice you served In progress');

      await app.post(claimPath('arrears-at-notice'), { arrearsAtNoticeDate: '3600' });
      expect(await taskList()).toContain('About the notice you served In progress');

      await app.post(claimPath('notice-cya'), {});
      expect(await taskList()).toContain('About the notice you served Done');
    });

    it('is not Done while a way notice was served has no date', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...ANSWERED_CLAIM, notice: { ...ANSWERED_CLAIM.notice, handedDate: undefined } });
      expect(await taskList()).toContain('About the notice you served In progress');
    });
  });

  it('asks how to prove the arrears before going on, and refuses Create for an informal arrangement', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect(text((await app.post(claimPath('arrears-proof'), {})).text)).toContain(
      'Select how you want to provide proof of rent arrears'
    );
    expect(storedClaim().rentArrears.proofType).toBeUndefined();

    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' },
    });
    expect(text((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).text)).toContain(
      'Select how you want to provide proof of rent arrears'
    );
    expect(storedClaim().rentArrears.proofType).toBeUndefined();
  });

  it('asks for a rent statement on Save and continue when none is uploaded', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, proofType: 'UPLOAD_STATEMENT' } });
    expect(text((await app.post(claimPath('upload-rent-statement'), {})).text)).toContain('Upload a rent statement');

    givenClaim(COMPLETE_CLAIM);
    expect((await app.post(claimPath('upload-rent-statement'), {})).location).toBe(`${claimPath('arrears-cya')}?nav=1`);
  });

  it.each([
    ['current-arrears', { rentFrequency: 'WEEKLY' }, 'rent-frequency'],
    ['current-arrears', { rentFrequency: 'MONTHLY' }, 'rent-frequency'],
    ['current-arrears', { rentFrequency: 'OTHER', rentPaymentPattern: 'FIXED_INTERVALS' }, 'rent-payment-pattern'],
    ['arrears-at-notice', {}, 'notice-method'],
    ['rent-summary', {}, 'recovery-steps'],
    ['arrears-proof', {}, 'rent-summary'],
    ['upload-rent-statement', { proofType: 'UPLOAD_STATEMENT' }, 'arrears-proof'],
    [
      'arrears-cya',
      { proofType: 'UPLOAD_STATEMENT', rentStatementDocuments: STATEMENT_DOCUMENTS },
      'upload-rent-statement',
    ],
  ] as const)('goes back from %s (%j) to %s', async (step, extra, back) => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, ...extra } });
    const href = (await page(claimPath(step))).querySelector('.govuk-back-link')?.getAttribute('href') ?? '';
    expect(href.split('?')[0]).toBe(claimPath(back));
  });

  it('asks whether the claimant wants a money judgment, and requires an answer', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, moneyJudgmentWanted: undefined } });
    const judgment = await page(claimPath('money-judgment'));
    expect(judgment.title).toMatch(/^Do you want a money judgment for the outstanding rent arrears\? – /);
    expect(judgment.querySelector('h1, legend')?.textContent?.trim()).toBe(
      'Do you want the court to make a money judgment for the outstanding rent arrears?'
    );
    expect(text(judgment.body.innerHTML)).toContain(
      'A money judgment is a court order for the defendants to pay you back the money you’re owed. It can be enforced in the same way as any county court judgment.'
    );
    expect([...judgment.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Yes',
      'No',
    ]);
    expect(judgment.querySelectorAll('input[name="moneyJudgmentWanted"]:checked')).toHaveLength(0);
    expect(text((await app.post(claimPath('money-judgment'), {})).text)).toContain(
      'Select whether you want a money judgment'
    );

    await app.post(claimPath('money-judgment'), { moneyJudgmentWanted: 'yes' });
    expect(
      (await page(claimPath('money-judgment'))).querySelector('input[name="moneyJudgmentWanted"]:checked')
    ).toHaveProperty('value', 'yes');
  });

  it('asks for the steps taken to recover the arrears, up to 500 characters', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, recoverySteps: undefined } });
    const steps = await page(claimPath('recovery-steps'));
    expect(steps.title).toMatch(/^What steps have you already taken to recover any arrears\? – /);
    expect(steps.querySelector('h1')?.textContent?.trim()).toBe(
      'What steps have you already taken to recover any arrears?'
    );
    expect(text(steps.body.innerHTML)).toContain(
      'Enter details of any action you’ve taken to get payment or come to an agreement to clear the arrears. If there have been previous court proceedings, include the case numbers.'
    );
    expect(steps.querySelector('[data-maxlength]')?.getAttribute('data-maxlength')).toBe('500');

    const empty = new JSDOM((await app.post(claimPath('recovery-steps'), { recoverySteps: '' })).text).window.document;
    expect(empty.title).toMatch(/^Error: What steps have you already taken to recover any arrears\? – /);
    expect(empty.querySelector('.govuk-error-summary')?.textContent).toContain(
      'Enter the steps you’ve taken to recover the arrears'
    );
    expect(storedClaim().rentArrears.recoverySteps).toBeUndefined();
    expect(text((await app.post(claimPath('recovery-steps'), { recoverySteps: 'a'.repeat(501) })).text)).toContain(
      'Must be 500 characters or less'
    );
    expect(text((await app.post(claimPath('recovery-steps'), { recoverySteps: 'Sent letters 😀' })).text)).toContain(
      'The steps you’ve taken to recover the arrears must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
    );

    await app.post(claimPath('recovery-steps'), { recoverySteps: 'Sent two letters and offered a payment plan' });
    expect((await page(claimPath('recovery-steps'))).querySelector('textarea')?.textContent?.trim()).toBe(
      'Sent two letters and offered a payment plan'
    );
  });

  it('shows Not answered on the Rent arrears summary for a question not yet answered', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, moneyJudgmentWanted: undefined } });
    expect(text((await app.get(claimPath('rent-summary'))).text)).toContain(
      'Do you want the court to make a money judgment for the outstanding rent arrears? Not answered'
    );
  });

  it('returns to the task list from the Proof of rent arrears check page, with the task done', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(claimPath('task-list'));
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
  });

  it('creates a statement from the due day and start date, then takes payments period by period', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    fixToday();
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).toBe(
      `${claimPath('rent-due-day')}?nav=1`
    );
    const dueDay = text((await app.get(claimPath('rent-due-day'))).text);
    expect(dueDay).toContain('Which date of the month is rent due?');
    expect(dueDay).toContain('For example, if rent is due on the 28th of each month, enter ‘28’');
    expect((await app.post(claimPath('rent-due-day'), { rentDueDay: '1' })).location).toBe(
      `${claimPath('statement-period')}?nav=1`
    );
    const periodDocument = await page(claimPath('statement-period'));
    const periodPage = text(periodDocument.body.innerHTML);
    expect(periodPage).toContain('What date should your rent statement start?');
    expect(periodPage).toContain(
      'The start date should be the first date the defendant failed to pay their rent in full and on time.'
    );
    expect(periodPage).toContain('If the arrears started more than 2 years ago, enter today’s date 2 years ago.');
    expect(periodPage).toContain('For example, 27 9 2022');
    expect(fieldNames(periodDocument)).toEqual(['statementStart-day', 'statementStart-month', 'statementStart-year']);
    expect(
      (
        await app.post(claimPath('statement-period'), {
          'statementStart-day': '1',
          'statementStart-month': '6',
          'statementStart-year': '2026',
        })
      ).location
    ).toBe(`${claimPath('rent-statement')}?nav=1`);
    expect(
      storedClaim().rentArrears.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue)
    ).toEqual(['2026-06-01', '2026-07-01', '2026-08-01']);

    const empty = await page(claimPath('rent-statement'));
    const body = text(empty.body.innerHTML);
    expect(body).toContain('A rent statement has been created based on the information you have provided.');
    expect(body).toContain(
      'If a payment has been made for a period, you can add the details of this by selecting ‘Add a payment’ in the relevant row.'
    );
    expect(body).toContain(
      'If the statement is correct and no payments have been made for any of the periods, you can select ‘Save and continue’.'
    );
    expect(empty.querySelector('table')).toBeNull();
    expect([...empty.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())).toEqual([
      'Period 1',
      'Period 2',
      'Period 3',
    ]);
    expect(
      [...empty.querySelectorAll('.govuk-summary-card__actions a')].map(link => link.getAttribute('href'))
    ).toEqual([
      `${claimPath('rent-statement-payment')}?period=2026-06-01`,
      `${claimPath('rent-statement-payment')}?period=2026-07-01`,
      `${claimPath('rent-statement-payment')}?period=2026-08-01`,
    ]);
    expect(
      [...empty.querySelectorAll('.govuk-summary-list__actions a')].map(link => link.getAttribute('href'))
    ).toEqual([
      `${claimPath('rent-statement-due')}?period=2026-06-01`,
      `${claimPath('rent-statement-due')}?period=2026-07-01`,
      `${claimPath('rent-statement-due')}?period=2026-08-01`,
    ]);
    expect(text(empty.querySelector('.govuk-inset-text')?.innerHTML ?? '')).toContain(
      'What has been calculated The defendant owes £3,000.00 in rent arrears for 1 June 2026 to 31 August 2026.'
    );

    const addPath = `${claimPath('rent-statement-payment')}?period=2026-06-01`;
    const addDocument = await page(addPath);
    const add = text(addDocument.body.innerHTML);
    expect(add).toContain('Add a payment in this period (1 June 2026 to 30 June 2026)');
    expect(fieldNames(addDocument)).toEqual([
      'amountPaid',
      'datePaid-day',
      'datePaid-month',
      'datePaid-year',
      'addAnotherPayment',
      'addAnotherPayment',
    ]);
    expect(add).toContain('Do you want to add another payment in this period?');
    const another = await app.post(addPath, {
      'datePaid-day': '5',
      'datePaid-month': '6',
      'datePaid-year': '2026',
      amountPaid: '50',
      addAnotherPayment: 'yes',
    });
    expect(another.location).toBe(addPath);
    const fresh = new JSDOM((await app.get(addPath)).text).window.document;
    expect(fresh.querySelector<HTMLInputElement>('input[name="amountPaid"]')?.value ?? '').toBe('');
    const done = await app.post(addPath, {
      'datePaid-day': '15',
      'datePaid-month': '6',
      'datePaid-year': '2026',
      amountPaid: '200',
      addAnotherPayment: 'no',
    });
    expect(done.location).toBe(claimPath('rent-statement'));

    const statement = await page(claimPath('rent-statement'));
    const cards = [...statement.querySelectorAll('.govuk-summary-card')];
    const june = text(cards[0].innerHTML);
    expect(june).toContain('Due this period £1,000.001 June 2026');
    expect(june).toContain('Payment 1 £50.005 June 2026');
    expect(june).toContain('Payment 2 £200.0015 June 2026');
    expect(june).toContain('Arrears this period £750.00');
    expect(text(cards[2].innerHTML)).toContain('Arrears this period £1,000.00');
    expect(
      [...cards[0].querySelectorAll('.govuk-summary-list__row')].map(row =>
        [...row.querySelectorAll('.govuk-summary-list__actions a')].map(link => link.textContent?.trim().split(' ')[0])
      )
    ).toEqual([['Change'], ['Remove', 'Change'], ['Remove', 'Change'], []]);
    expect(text(statement.querySelector('.govuk-inset-text')?.innerHTML ?? '')).toContain(
      'The defendant owes £2,750.00'
    );
    expect(statement.querySelector('form .govuk-button')?.textContent?.trim()).toBe('Save and continue');

    const change = await page(
      cards[0].querySelectorAll('.govuk-summary-list__actions a')[2].getAttribute('href') ?? ''
    );
    expect(change.querySelector('h1')?.textContent).toContain(
      'Change a payment received in this period (1 June 2026 to 30 June 2026)'
    );
    expect(fieldNames(change)).toEqual(['amountPaid', 'datePaid-day', 'datePaid-month', 'datePaid-year']);
    expect(text(change.body.innerHTML)).not.toContain('Do you want to remove this payment');
    expect(text(change.body.innerHTML)).not.toContain('Do you want to add another payment in this period?');
  });

  it('asks which day of the week weekly rent is due, and lays the periods out on it', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentAmount: '15000', rentFrequency: 'WEEKLY' },
    });
    fixToday('2026-06-30');
    expect((await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' })).location).toBe(
      `${claimPath('rent-due-weekday')}?nav=1`
    );
    const weekday = await page(claimPath('rent-due-weekday'));
    expect(weekday.querySelector('h1, legend')?.textContent?.trim()).toBe('Which day of the week is rent due?');
    expect([...weekday.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
    expect(text((await app.post(claimPath('rent-due-weekday'), {})).text)).toContain(
      'Select the day of the week rent is due'
    );
    expect((await app.post(claimPath('rent-due-weekday'), { rentDueWeekday: 'MONDAY' })).location).toBe(
      `${claimPath('statement-period')}?nav=1`
    );
    expect(storedClaim().rentArrears.rentDueWeekday).toBe('MONDAY');
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '3',
      'statementStart-month': '6',
      'statementStart-year': '2026',
    });
    expect(
      storedClaim().rentArrears.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue)
    ).toEqual(['2026-06-08', '2026-06-15', '2026-06-22', '2026-06-29']);
    const statement = text((await page(claimPath('rent-statement'))).body.innerHTML);
    expect(statement).toContain('Period 4 Add payment');
    expect(statement).toContain('The defendant owes £600.00 in rent arrears for 3 June 2026 to 30 June 2026.');
  });

  describe('changing how often rent is paid, from a summary page (HDPI-10524)', () => {
    const MONTHLY_STATEMENT = {
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    };
    const dueDates = (): string[] =>
      storedClaim().rentArrears.rentHistoryTable.map((row: { value: { dateDue: string } }) => row.value.dateDue);
    const dayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

    it.each(['rent-summary', 'arrears-cya'] as const)(
      'asks the day of the week after Weekly, then lays the statement out on it, from %s',
      async returnTo => {
        app = await bootMakeAClaim();
        givenClaim(MONTHLY_STATEMENT);
        fixToday();
        const back = `returnTo=${returnTo}`;
        expect((await app.post(`${claimPath('rent-frequency')}?${back}`, { rentFrequency: 'WEEKLY' })).location).toBe(
          `${claimPath('rent-due-weekday')}?${back}`
        );
        expect(
          (await app.post(`${claimPath('rent-due-weekday')}?${back}`, { rentDueWeekday: 'THURSDAY' })).location
        ).toBe(claimPath(returnTo));
        expect(storedClaim().rentArrears.rentDueWeekday).toBe('THURSDAY');
        expect(dueDates().length).toBeGreaterThan(4);
        expect(dueDates().every((date: string) => dayOf(date) === 4)).toBe(true);
        expect(text((await app.get(claimPath('arrears-cya'))).text)).toContain(
          'Which day of the week is rent due? Thursday'
        );
        expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(
          claimPath('task-list')
        );
        expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
      }
    );

    it.each(['rent-summary', 'arrears-cya'] as const)(
      'asks the date of the month after Monthly, then lays the statement out on it, from %s',
      async returnTo => {
        app = await bootMakeAClaim();
        givenClaim({
          ...MONTHLY_STATEMENT,
          rentArrears: {
            ...MONTHLY_STATEMENT.rentArrears,
            rentFrequency: 'WEEKLY',
            rentDueDay: undefined,
            rentDueWeekday: 'MONDAY',
            rentHistoryTable: [
              { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
              { value: { periodStart: '2026-06-08', dateDue: '2026-06-08', amountDue: '100000' } },
            ],
          },
        });
        fixToday();
        const back = `returnTo=${returnTo}`;
        expect((await app.post(`${claimPath('rent-frequency')}?${back}`, { rentFrequency: 'MONTHLY' })).location).toBe(
          `${claimPath('rent-due-day')}?${back}`
        );
        expect((await app.post(`${claimPath('rent-due-day')}?${back}`, { rentDueDay: '15' })).location).toBe(
          claimPath(returnTo)
        );
        expect(storedClaim().rentArrears.rentDueDay).toBe(15);
        expect(dueDates().every((date: string) => date.endsWith('-15'))).toBe(true);
        expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(
          claimPath('task-list')
        );
        expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
      }
    );

    it.each(['rent-summary', 'arrears-cya'] as const)(
      'asks how they pay, whether to create a statement, then the interval after Other, from %s',
      async returnTo => {
        app = await bootMakeAClaim();
        givenClaim(MONTHLY_STATEMENT);
        fixToday();
        const back = `returnTo=${returnTo}`;
        expect((await app.post(`${claimPath('rent-frequency')}?${back}`, { rentFrequency: 'OTHER' })).location).toBe(
          `${claimPath('rent-payment-pattern')}?${back}`
        );
        expect(
          (await app.post(`${claimPath('rent-payment-pattern')}?${back}`, { rentPaymentPattern: 'FIXED_INTERVALS' }))
            .location
        ).toBe(`${claimPath('arrears-proof')}?${back}`);
        expect((await app.post(`${claimPath('arrears-proof')}?${back}`, { proofType: 'TABLE' })).location).toBe(
          `${claimPath('rent-interval')}?${back}`
        );
        expect(
          (
            await app.post(`${claimPath('rent-interval')}?${back}`, {
              rentIntervalCount: '2',
              rentIntervalUnit: 'WEEKS',
            })
          ).location
        ).toBe(claimPath(returnTo));
        expect(storedClaim().rentArrears.rentIntervalCount).toBe(2);
        expect(dueDates().length).toBeGreaterThan(3);
        expect((await app.post(claimPath('arrears-cya'), { action: 'continue' })).location).toBe(
          claimPath('task-list')
        );
        expect(text((await app.get(claimPath('task-list'))).text)).toContain('Proof of rent arrears Done');
      }
    );

    it('asks the interval again when the payment pattern alone is changed to fixed intervals', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...MONTHLY_STATEMENT,
        rentArrears: {
          ...MONTHLY_STATEMENT.rentArrears,
          rentFrequency: 'OTHER',
          rentPaymentPattern: 'INFORMAL',
          proofType: undefined,
          rentDueDay: undefined,
          rentHistoryTable: undefined,
        },
      });
      fixToday();
      expect(
        (
          await app.post(`${claimPath('rent-payment-pattern')}?returnTo=rent-summary`, {
            rentPaymentPattern: 'FIXED_INTERVALS',
          })
        ).location
      ).toBe(`${claimPath('arrears-proof')}?returnTo=rent-summary`);
    });

    it('goes straight back to the summary when the answer already asks no new question', async () => {
      app = await bootMakeAClaim();
      givenClaim(MONTHLY_STATEMENT);
      fixToday();
      expect(
        (await app.post(`${claimPath('rent-frequency')}?returnTo=rent-summary`, { rentFrequency: 'MONTHLY' })).location
      ).toBe(claimPath('rent-summary'));
    });
  });

  it('changes the amount and date of the rent due in a period', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    });
    fixToday();
    const duePath = `${claimPath('rent-statement-due')}?period=2026-07-01`;
    const document = await page(duePath);
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(
      'Change the date or amount of rent due (1 July 2026 to 31 July 2026)'
    );
    expect(document.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(claimPath('rent-statement'));
    expect(fieldNames(document)).toEqual(['amountDue', 'dateDue-day', 'dateDue-month', 'dateDue-year']);
    expect(document.querySelector<HTMLInputElement>('input[name="amountDue"]')?.value).toBe('1000.00');
    expect(document.querySelector<HTMLInputElement>('input[name="dateDue-day"]')?.value).toBe('1');
    expect(text(document.body.innerHTML)).toContain('Amount due');
    expect(text(document.body.innerHTML)).toContain('Date due');

    const date = (day: string, month: string, year: string) => ({
      'dateDue-day': day,
      'dateDue-month': month,
      'dateDue-year': year,
    });
    expect(text((await app.post(duePath, { amountDue: '0', ...date('3', '7', '2026') })).text)).toContain(
      'Enter the amount of rent due as an amount of money more than 0'
    );
    expect(text((await app.post(duePath, { amountDue: '1500', ...date('3', '8', '2026') })).text)).toContain(
      'The date rent was due must be the same as or before 31 July 2026, the last day of this period'
    );
    expect(text((await app.post(duePath, { amountDue: '1500', ...date('30', '6', '2026') })).text)).toContain(
      'The date rent was due must be the same as or after 1 July 2026, the first day of this period'
    );
    expect(text((await app.post(duePath, { amountDue: '1500', ...date('31', '2', '2026') })).text)).toContain(
      'The date the rent was due must be a real date'
    );
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountDue).toBe('100000');

    expect((await app.post(duePath, { amountDue: '1500', ...date('3', '7', '2026') })).location).toBe(
      claimPath('rent-statement')
    );
    expect(storedClaim().rentArrears.rentHistoryTable[0].value).toEqual({
      periodStart: '2026-07-01',
      dateDue: '2026-07-03',
      amountDue: '150000',
    });
    expect((await app.get(`${claimPath('rent-statement-due')}?period=1999-01-01`)).location).toBe(
      `${claimPath('rent-statement')}?problem=periodNotFound`
    );
  });

  it('returns to the Rent statement check your answers page after changing a period or a payment on it', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-06',
              amountPaid: '5000',
            },
          },
        ],
      },
    });
    fixToday();
    const due = {
      amountDue: '1500',
      'dateDue-day': '3',
      'dateDue-month': '7',
      'dateDue-year': '2026',
    };
    expect(
      (await app.post(`${claimPath('rent-statement-due')}?period=2026-07-01&returnTo=arrears-cya`, due)).location
    ).toBe(claimPath('arrears-cya'));
    const paid = {
      amountPaid: '60',
      'datePaid-day': '7',
      'datePaid-month': '7',
      'datePaid-year': '2026',
    };
    expect((await app.post(`${claimPath('rent-statement-payment')}?row=0&returnTo=arrears-cya`, paid)).location).toBe(
      claimPath('arrears-cya')
    );
    expect(storedClaim().rentArrears.rentHistoryTable[0].value).toMatchObject({
      dateDue: '2026-07-03',
      amountPaid: '6000',
    });
  });

  it('confirms removing a payment on a page of its own, once only', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-06',
              amountPaid: '5000',
            },
          },
        ],
      },
    });
    fixToday();
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const confirm = await page(removePath);
    expect(confirm.querySelector('h1')?.textContent?.trim()).toBe('Are you sure you want to remove this payment?');
    expect(confirm.querySelector('form .govuk-button')?.textContent?.trim()).toBe('Yes, remove it');
    const goBack = [...confirm.querySelectorAll('a.govuk-link')].find(link => link.textContent?.trim() === 'Go back');
    expect(goBack?.getAttribute('href')).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountPaid).toBe('5000');

    expect(await removalFor(removePath)).toMatchObject({
      removePeriod: '2026-07-01',
      removeDatePaid: '2026-07-06',
      removeAmountPaid: '5000',
    });
    expect((await app.post(removePath, await removalFor(removePath))).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountPaid).toBeUndefined();
    expect(storedClaim().confirmedSections ?? []).not.toContain('arrears-cya');
    expect((await app.get(removePath)).location).toBe(claimPath('rent-statement'));
  });

  it('shows the created rent statement on the Rent statement check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        moneyJudgmentWanted: 'NO',
        recoverySteps: 'Sent two letters',
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-06',
              amountPaid: '5000',
            },
          },
          { value: { periodStart: '2026-07-01', datePaid: '2026-07-15', amountPaid: '5000' } },
          { value: { periodStart: '2026-08-01', dateDue: '2026-08-01', amountDue: '100000' } },
        ],
      },
    });
    fixToday();
    const document = await page(claimPath('arrears-cya'));
    expect(document.querySelectorAll('.govuk-summary-card')).toHaveLength(1);
    expect(document.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Rent statement');
    expect([...document.querySelectorAll('.govuk-summary-list__key')].map(key => key.textContent?.trim())).toEqual([
      'Upload or create a rent statement',
      'Which date of the month is rent due?',
      'What date should your rent statement start?',
      'Due period 1',
      'Payment 1',
      'Payment 2',
      'Arrears this period',
      'Due period 2',
      'Arrears this period',
      'Total arrears on statement',
    ]);
    const body = text(document.body.innerHTML);
    expect(body).toContain('Upload or create a rent statement Create');
    expect(body).toContain('Which date of the month is rent due? 1st');
    expect(body).toContain('What date should your rent statement start? 1 July 2026');
    expect(body).toContain('Due period 1 £1,000.001 July 2026');
    expect(body).toContain('Total arrears on statement £1,900.00');
    const hrefs = [...document.querySelectorAll('.govuk-summary-list__actions a')].map(link =>
      link.getAttribute('href')
    );
    expect(hrefs).toContain(`${claimPath('rent-statement-due')}?period=2026-07-01&returnTo=arrears-cya`);
    expect(hrefs).toContain(
      `${claimPath('rent-statement-payment')}?row=1&paid=2026-07-15&amount=5000&returnTo=arrears-cya`
    );
    expect(hrefs).toContain(`${claimPath('arrears-proof')}?returnTo=arrears-cya`);
  });

  it('shows the weekly due weekday on the Rent statement check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentFrequency: 'WEEKLY',
        rentDueWeekday: 'MONDAY',
        proofType: 'TABLE',
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '15000' } }],
      },
    });
    fixToday();
    const body = text((await app.get(claimPath('arrears-cya'))).text);
    expect(body).toContain('Which day of the week is rent due? Monday');
    expect(body).not.toContain('Which date of the month is rent due?');
  });

  it('shows the uploaded files on the Proof of rent arrears check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE_CLAIM,
      rentArrears: {
        ...COMPLETE_CLAIM.rentArrears,
        rentStatementDocuments: [{ value: { document_filename: 'rent_statement.pdf' } }],
      },
    });
    const document = await page(claimPath('arrears-cya'));
    expect(document.querySelector('.govuk-summary-card__title')?.textContent?.trim()).toBe('Proof of rent arrears');
    const body = text(document.body.innerHTML);
    expect(body).toContain('Upload or create a rent statement Upload');
    expect(body).toContain('Upload files rent_statement.pdf');
    expect(body).not.toContain('money judgment');
    expect(body).not.toContain('What steps have you already taken to recover any arrears?');
  });

  it('asks whether to add another payment, and keeps a payment inside its period', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } },
          { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
        ],
      },
    });
    const addPath = `${claimPath('rent-statement-payment')}?period=2026-06-01`;
    const unanswered = text(
      (
        await app.post(addPath, {
          'datePaid-day': '5',
          'datePaid-month': '6',
          'datePaid-year': '2026',
          amountPaid: '50',
        })
      ).text
    );
    expect(unanswered).toContain('Select whether you want to add another payment in this period');
    const late = text(
      (
        await app.post(addPath, {
          'datePaid-day': '2',
          'datePaid-month': '7',
          'datePaid-year': '2026',
          amountPaid: '50',
          addAnotherPayment: 'no',
        })
      ).text
    );
    expect(late).toContain('The date the payment was made must be the same as or before 30 June 2026');
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountPaid).toBeUndefined();
  });
});

describe('submitting the claim', () => {
  it('submits the whole claim with the statement of truth, then takes the claim fee by card', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    const cya = text((await app.get(claimPath('check-your-answers'))).text);
    expect(cya).toContain('What is your name? Billy Wright');
    expect(cya).toContain('How much is the current rent? £1,000.00');

    const notAgreed = await app.post(claimPath('check-your-answers'), { statementOfTruth: 'belief' });
    expect(text(notAgreed.text)).toContain('Confirm both parts of the statement of truth');
    expect(text(notAgreed.text)).toContain('Enter your full name');

    const submitted = await app.post(claimPath('check-your-answers'), {
      statementOfTruth: ['contempt', 'belief'],
      statementOfTruthFullName: 'Billy Wright',
      statementOfTruthPosition: '',
    });
    expect(submitted.location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee`);
    expect(ccd.draftSaves.at(-1)).toMatchObject({
      event_data: {
        citizenPossessionClaim: {
          submission: { statementOfTruthAgreed: 'YES', statementOfTruthFullName: 'Billy Wright' },
          claimant: { firstName: 'Billy' },
        },
      },
    });
    expect(ccd.submissions[0]).toMatchObject({
      event: { id: 'citizenMakePossessionClaim' },
      data: { citizenPossessionClaim: { draftVersion: storedClaim().draftVersion } },
    });

    const pay = text((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).text);
    expect(pay).toContain('Claim fee £404.00');
    expect(pay).not.toContain('Help with fees');
    const start = await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`);
    expect(start.location).toBe('https://card.payments.test/pay/1');
    expect(ccd.cardPayments).toEqual([
      expect.objectContaining({
        reference: '2026-1777027600017',
        amount: 404,
        returnUrl: 'https://pcs.test/payment/return',
      }),
    ]);

    const confirmation = text((await app.get(`/case/${CASE_REFERENCE}/claim-submitted?status=success`)).text);
    expect(confirmation).toContain('Your payment was successful');
    expect(confirmation).toContain('1777-0276-0001-7761');
    expect(confirmation).toContain('Payment summary Payment for Claim fee Total amount £404.00');
    expect(confirmation).toContain('What happens next');
    expect(confirmation).toContain('Close and return to case overview');
  });

  it('does not tell the claimant to make a general application from the case overview', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('check-your-answers'), {
      statementOfTruth: ['contempt', 'belief'],
      statementOfTruthFullName: 'Billy Wright',
      statementOfTruthPosition: '',
    });

    const confirmation = text((await app.get(`/case/${CASE_REFERENCE}/claim-submitted?status=success`)).text);

    expect(confirmation).not.toContain('Ask the court to make an order');
    expect(confirmation).not.toContain('on your case overview');
  });

  it('titles the claim submitted page by what the claimant has paid', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('check-your-answers'), {
      statementOfTruth: ['contempt', 'belief'],
      statementOfTruthFullName: 'Billy Wright',
      statementOfTruthPosition: '',
    });
    const titleOf = async (query: string) =>
      new JSDOM((await app.get(`/case/${CASE_REFERENCE}/claim-submitted${query}`)).text).window.document
        .querySelector('.govuk-panel__title')
        ?.textContent?.trim();
    expect(await titleOf('')).toBe('Claim submitted');
    expect(await titleOf('?status=success')).toBe('Your payment was successful');
    expect(await titleOf('?status=pending')).toBe('Your payment is being processed');
  });

  it('shows one check your answers card for each task list section, in order', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    const document = new JSDOM((await app.get(claimPath('check-your-answers'))).text).window.document;
    expect(
      [...document.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())
    ).toEqual([
      'The property',
      'Help with fees',
      'About you and your contact preferences',
      'About the defendants',
      'About the tenancy and your grounds for possession',
      'About the notice you served',
      'Rent arrears summary',
      'Proof of rent arrears',
      'Circumstances',
      'Upload documents',
      'Other information',
      'Your support',
      'Language used',
    ]);
    expect(text(document.body.innerHTML)).toContain('Is there more than one adult in possession of the property? No');
  });

  describe('the equality card on the final check your answers page', () => {
    const FLAGS = { 'release-1.3-enabled': true, 'cui-pcq-enabled': true };
    const equalityCard = async (otherInformation?: Record<string, unknown>) => {
      givenClaim({
        ...COMPLETE_CLAIM,
        otherInformation: { ...COMPLETE_CLAIM.otherInformation, ...otherInformation },
      });
      const document = new JSDOM((await app.get(claimPath('check-your-answers'))).text).window.document;
      const card = [...document.querySelectorAll('.govuk-summary-card')].find(
        element =>
          element.querySelector('.govuk-summary-card__title')?.textContent?.trim() ===
          'Equality and diversity questions'
      );
      return card
        ? {
            text: text(card.innerHTML),
            change: card.querySelector('.govuk-summary-list__actions a')?.getAttribute('href'),
          }
        : undefined;
    };

    it('is left out when PCQ is down and no choice was recorded', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqStatus = 'DOWN';
      expect(await equalityCard()).toBeUndefined();
    });

    it('is left out when PCQ is off and no choice was recorded', async () => {
      app = await bootMakeAClaim();
      expect(await equalityCard()).toBeUndefined();
    });

    it('shows a recorded Skip without Change when PCQ is down', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqStatus = 'DOWN';
      const card = await equalityCard({ equalityQuestionsChoice: 'SKIP' });
      expect(card?.text).toContain('Not provided');
      expect(card?.change).toBeUndefined();
    });

    it('shows a recorded Skip with Change when PCQ is up, after one health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqHealthChecks = 0;
      const card = await equalityCard({ equalityQuestionsChoice: 'SKIP' });
      expect(card?.text).toContain('Not provided');
      expect(card?.change).toBe(`${claimPath('equality-and-diversity')}?returnTo=check-your-answers`);
      expect(ccd.pcqHealthChecks).toBe(1);
    });

    it('shows no choice with Change when PCQ is up', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      expect((await equalityCard())?.change).toBeDefined();
    });

    it('shows a handed-off claimant as provided, without Change and without a health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqHealthChecks = 0;
      const card = await equalityCard({ equalityQuestionsChoice: 'CONTINUE', pcqId: 'reserved' });
      expect(card?.text).toContain('Provided');
      expect(card?.change).toBeUndefined();
      expect(ccd.pcqHealthChecks).toBe(0);
    });
  });

  it('shows the additional claimants and the Wales tenancy answers on the final check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE_CLAIM,
      eligibility: { ...COMPLETE_CLAIM.eligibility, legislativeCountry: 'Wales' },
      claimant: { ...COMPLETE_CLAIM.claimant, multipleClaimants: 'YES' },
      additionalClaimants: [
        {
          id: 'one',
          value: {
            individualOrOrganisation: 'INDIVIDUAL',
            firstName: 'Jo',
            lastName: 'Smith',
            address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
            emailAddress: 'jo@example.test',
            contactByPhone: 'NO',
            contactByText: 'NO',
          },
        },
      ],
      additionalClaimantsConfirmed: 'YES',
      tenancy: {
        occupationContractType: 'STANDARD_CONTRACT',
        tenancyStartDate: '2022-09-27',
        tenancyAgreementAvailable: 'NO',
        noTenancyAgreementReason: 'Lost',
        hasEnergyPerformanceCertificate: 'NO',
        noEnergyPerformanceCertificateReason: 'Not issued',
        hasGasSafetyReport: 'NO',
        noGasSafetyReportReason: 'No gas supply',
        hasElectricalInstallationConditionReport: 'NO',
        noElectricalInstallationConditionReason: 'Not inspected',
        ...WALES_LANDLORD_ANSWERS,
      },
      notice: { ...COMPLETE_CLAIM.notice, noticeType: undefined, walesNoticeType: 'Form RHW20' },
      otherInformation: { ...COMPLETE_CLAIM.otherInformation, uploadedDocumentChecklist: ['NOTICE_SERVED'] },
      grounds: { hasRentArrearsGrounds: 'YES', walesDiscretionaryGrounds: ['RENT_ARREARS_S157'] },
      confirmedSections: [...ALL_SECTION_CYAS, 'wales-documents-cya'],
    });
    const document = new JSDOM((await app.get(claimPath('check-your-answers'))).text).window.document;
    expect(
      [...document.querySelectorAll('.govuk-summary-card__title')].map(title => title.textContent?.trim())
    ).toEqual([
      'The property',
      'Help with fees',
      'About you and your contact preferences',
      'Additional claimant 1',
      'About the defendants',
      'About the tenancy and your grounds for possession',
      'About the notice you served',
      'Rent arrears summary',
      'Proof of rent arrears',
      'Circumstances',
      'Deposit, licence and mandatory documents',
      'Upload documents',
      'Other information',
      'Your support',
      'Language used',
    ]);
    const body = text(document.body.innerHTML);
    expect(body).toContain('What is their name? Jo Smith');
    expect(body).toContain('Type of notice served Form RHW20');
    expect(body).toMatch(/Registered and licensed with Rent Smart Wales Yes\s*RN1/);
    expect(body).toMatch(/Can you upload a copy of the energy performance certificate\? No\s*Not issued/);
    expect(body).toContain('Can you upload a copy of the current gas safety report? No');
    expect(body).not.toContain('Do you have grounds for possession?');
  });
});

describe('review fixes', () => {
  const SUBMITTABLE = COMPLETE_CLAIM;
  const SIGNED = {
    statementOfTruth: ['contempt', 'belief'],
    statementOfTruthFullName: 'Billy Wright',
    statementOfTruthPosition: '',
  };

  it('refuses a save from a page loaded before another tab saved, by the version the page showed', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const page = new JSDOM((await app.get(claimPath('rent-amount'))).text).window.document;
    const shown = page.querySelector<HTMLInputElement>('input[name="draftVersion"]')?.value;
    expect(shown).toBe('1');
    await app.post(claimPath('language-used'), { languageUsed: 'WELSH', draftVersion: '1' });
    const stale = await app.post(claimPath('rent-amount'), { rentAmount: '1200', draftVersion: shown as string });
    expect(stale.location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    expect(storedClaim().rentArrears.rentAmount).toBe('100000');
  });

  it('keeps the rent statement start date as it was when a save from an out-of-date page is refused', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          { value: { periodStart: '2026-09-01', dateDue: '2026-09-01', amountDue: '100000' } },
          { value: { periodStart: '2026-10-01', dateDue: '2026-10-01', amountDue: '100000' } },
        ],
      },
    });
    await app.post(claimPath('language-used'), { languageUsed: 'WELSH', draftVersion: '1' });
    const stale = await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '8',
      'statementStart-year': '2026',
      draftVersion: '1',
    });
    expect(stale.location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    const start = new JSDOM((await app.get(claimPath('statement-period'))).text).window.document;
    expect(start.querySelector<HTMLInputElement>('input[name="statementStart-month"]')?.value).toBe('9');
    expect(text((await app.get(claimPath('rent-statement'))).text)).toContain(
      'for 1 September 2026 to 7 December 2026'
    );
  });

  it('takes a double-clicked page as one save, not a change made elsewhere', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const [first, second] = await Promise.all([
      app.post(claimPath('rent-amount'), { rentAmount: '1200', draftVersion: '1' }),
      app.post(claimPath('rent-amount'), { rentAmount: '1200', draftVersion: '1' }),
    ]);
    expect([first.location, second.location]).toEqual([
      `${claimPath('rent-frequency')}?nav=1`,
      `${claimPath('rent-frequency')}?nav=1`,
    ]);
    expect(storedClaim().rentArrears.rentAmount).toBe('120000');
  });

  it('asks for a different email address up front when the account one is too long to keep', async () => {
    app = await bootMakeAClaim({ email: `pl-${'x'.repeat(250)}@example.test` });
    givenClaim(ANSWERED_CLAIM);
    const page = new JSDOM((await app.get(claimPath('claimant-email'))).text).window.document;
    expect(page.body.textContent).toContain('The email address on your account is too long for us to use');
    expect(
      [...page.querySelectorAll('input[name="useAccountEmail"]')].map(input => (input as HTMLInputElement).value)
    ).toEqual(['no']);
    await app.post(claimPath('claimant-email'), {
      useAccountEmail: 'no',
      'useAccountEmail.emailAddress': 'short@example.test',
    });
    expect(storedClaim().claimant).toMatchObject({ contactByEmail: 'NO', emailAddress: 'short@example.test' });
  });

  describe('the check your answers rows', () => {
    const rowsOf = async (path: string): Promise<Map<string, string>> => {
      const document = new JSDOM((await app.get(path)).text).window.document;
      return new Map(
        [...document.querySelectorAll('.govuk-summary-list__row')].map(row => [
          row.querySelector('.govuk-summary-list__key')?.textContent?.trim() ?? '',
          row.querySelector('.govuk-summary-list__value')?.innerHTML.replace(/<br>/g, ' | ').trim() ?? '',
        ])
      );
    };

    it('asks the email question as the claimant saw it, and has no row for adding another claimant', async () => {
      app = await bootMakeAClaim({ email: 'billy.wright@email.com' });
      givenClaim({
        ...ANSWERED_CLAIM,
        claimant: { ...ANSWERED_CLAIM.claimant, contactByEmail: 'YES', emailAddress: 'billy.wright@email.com' },
      });
      const rows = await rowsOf(claimPath('claimant-cya'));
      expect(rows.get('Do you want to receive email updates to billy.wright@email.com?')).toBe('Yes');
      expect([...rows.keys()].some(label => label.includes('add another claimant'))).toBe(false);
      expect([...rows.keys()].some(label => label.startsWith('Email address for updates'))).toBe(false);
    });

    it('shows another email address under No, and the plain question when the account email is too long', async () => {
      app = await bootMakeAClaim({ email: 'billy.wright@email.com' });
      givenClaim({
        ...ANSWERED_CLAIM,
        claimant: { ...ANSWERED_CLAIM.claimant, contactByEmail: 'NO', emailAddress: 'updates@example.com' },
      });
      expect(
        (await rowsOf(claimPath('claimant-cya'))).get('Do you want to receive email updates to billy.wright@email.com?')
      ).toBe('No | updates@example.com');

      app = await bootMakeAClaim({ email: `pl-${'x'.repeat(250)}@example.test` });
      givenClaim({
        ...ANSWERED_CLAIM,
        claimant: { ...ANSWERED_CLAIM.claimant, contactByEmail: 'NO', emailAddress: 'updates@example.com' },
      });
      expect(
        (await rowsOf(claimPath('claimant-cya'))).get('What email address do you want updates to be sent to?')
      ).toBe('updates@example.com');
    });

    it('lists the uploaded agreement under its question on the tenancy summary, and on a row of its own at the end', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...COMPLETE_CLAIM,
        tenancy: {
          ...COMPLETE_CLAIM.tenancy,
          tenancyAgreementAvailable: 'YES',
          noTenancyAgreementReason: undefined,
          tenancyAgreementDocuments: [
            { id: 'd1', value: { document_filename: 'agreement.pdf', document_url: 'u', document_binary_url: 'b' } },
          ],
        },
      });
      const tenancy = await rowsOf(claimPath('tenancy-cya'));
      expect(tenancy.get('Can you upload a copy of the tenancy or licence agreement?')).toBe('Yes | agreement.pdf');
      expect(tenancy.has('Upload tenancy or licence agreement')).toBe(false);

      const final = await rowsOf(claimPath('check-your-answers'));
      expect(final.get('Can you upload a copy of the tenancy or licence agreement?')).toBe('Yes');
      expect(final.get('Upload tenancy or licence agreement')).toBe('agreement.pdf');
    });

    it('labels the posted date and the uploaded notice as the design does', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...ANSWERED_CLAIM,
        notice: {
          ...ANSWERED_CLAIM.notice,
          noticeMethods: ['FIRST_CLASS_POST'],
          postedDate: '2026-05-12',
          noticeAvailable: 'YES',
          noticeDocuments: [
            { id: 'n1', value: { document_filename: 'notice.pdf', document_url: 'u', document_binary_url: 'b' } },
          ],
        },
      });
      const rows = await rowsOf(claimPath('notice-cya'));
      expect(rows.get('When was the document posted?')).toBe('12 May 2026');
      expect(rows.get('Upload notice of service')).toBe('notice.pdf');
    });

    it('words the Remove link of a later defendant as the defendant’s number and name', async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...COMPLETE_CLAIM,
        defendants: [
          ...COMPLETE_CLAIM.defendants,
          { value: { nameKnown: 'YES', firstName: 'Jo', lastName: 'Bloggs', addressSameAsProperty: 'YES' } },
        ],
      });
      const document = new JSDOM((await app.get(claimPath('defendant-cya'))).text).window.document;
      const remove = [...document.querySelectorAll('a')].filter(link => link.textContent?.trim().startsWith('Remove'));
      expect(remove).toHaveLength(1);
      expect(remove[0].querySelector('.govuk-visually-hidden')?.textContent?.trim()).toContain(
        'Defendant 2 name Jo Bloggs'
      );
    });
  });

  it('asks for an address with the finder label, hint and manual link the design shows', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    await app.post('/make-a-claim/claimant-type', { claimantType: 'PRIVATE_LANDLORD' });
    await app.post('/make-a-claim/trespass', { isTrespass: 'no' });
    for (const path of [claimPath('claimant-address'), '/make-a-claim/property-address']) {
      const body = text((await app.get(path)).text);
      expect(body).toContain('Enter address details Enter a UK postcode');
      expect(body).toContain('Enter address manually');
    }
    const defendant = text((await app.get(`${claimPath('defendant-address')}?index=0`)).text);
    expect(defendant).toContain('What is their address for service? Enter a UK postcode');
    expect(defendant).toContain('Enter an address manually');
  });

  it("sends the claimant back to the section's check your answers page when the claim changed elsewhere", async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    ccd.changeDraftBeforeNextSave = true;
    const saved = await app.post(claimPath('rent-amount'), { rentAmount: '1200' });
    expect(saved.location).toBe(`${claimPath('arrears-cya')}?submitError=DRAFT_CHANGED`);
    const page = text((await app.get(saved.location as string)).text);
    expect(page).toContain('Your claim was changed in another tab or window. Check your answers below, then continue');
    expect(page).not.toContain('submit your claim again');
  });

  it('shows each answer pcs-api refused at submit, linked to the page that asks it', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    ccd.refuseSubmit = ['REQUIRED:claimant.address', 'REQUIRED:grounds.groundReasons.GROUND_14'];
    const refused = await app.post(claimPath('check-your-answers'), SIGNED);
    expect(refused.location).toBe(
      `${claimPath('check-your-answers')}?submitError=${encodeURIComponent('REQUIRED:claimant.address,REQUIRED:grounds.groundReasons.GROUND_14')}`
    );
    const page = new JSDOM((await app.get(refused.location as string)).text).window.document;
    const links = [...page.querySelectorAll('.govuk-error-summary a')].map(link => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);
    expect(links).toEqual([
      [
        'Answer the question on ‘What is your postal address?’',
        `${claimPath('claimant-address')}?returnTo=check-your-answers`,
      ],
      [
        'Answer the question on ‘Why are you making a claim on this ground?’',
        `${claimPath('ground-reason')}?ground=GROUND_14&returnTo=check-your-answers`,
      ],
    ]);
  });

  it('keeps the statement of truth on Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    await app.post(claimPath('check-your-answers'), { ...SIGNED, action: 'saveForLater' });
    expect(storedClaim().submission).toMatchObject({
      statementOfTruthAgreed: 'YES',
      statementOfTruthFullName: 'Billy Wright',
    });
    expect(ccd.submissions).toEqual([]);
  });

  it('keeps a saved answer when Save for later is pressed with an unreadable one', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    await app.post(claimPath('rent-amount'), { rentAmount: 'lots', action: 'saveForLater' });
    expect(storedClaim().rentArrears.rentAmount).toBe('100000');
  });

  it('shows the property without a way to change it', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    const page = new JSDOM((await app.get(claimPath('check-your-answers'))).text).window.document;
    const property = page.querySelector('#summary-property');
    expect(property?.textContent).toContain('15 Garden Drive');
    expect(property?.textContent).toContain('You cannot change the property');
    expect(property?.querySelector('a')).toBeNull();
  });

  it('removes a defendant after asking, from a Remove link on the defendants summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      defendants: [
        ...ANSWERED_CLAIM.defendants,
        {
          value: {
            nameKnown: 'YES',
            firstName: 'Jo',
            lastName: 'Bloggs',
            addressSameAsProperty: 'YES',
            addressKnown: 'YES',
          },
        },
      ],
    });
    const summary = new JSDOM((await app.get(claimPath('defendant-cya'))).text).window.document;
    const remove = [...summary.querySelectorAll('a')].find(link => link.textContent?.startsWith('Remove'));
    expect(remove?.getAttribute('href')).toBe(`${claimPath('remove-defendant')}?index=1&returnTo=defendant-cya`);
    expect(text((await app.get(`${claimPath('remove-defendant')}?index=1`)).text)).toContain(
      'Are you sure you want to remove Jo Bloggs from the claim?'
    );
    expect((await app.post(`${claimPath('remove-defendant')}?index=1`, { confirmRemove: 'yes' })).location).toBe(
      claimPath('defendant-cya')
    );
    expect(storedClaim().defendants).toHaveLength(1);
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants In progress');
    await app.post(claimPath('defendant-cya'), {});
    expect(text((await app.get(claimPath('task-list'))).text)).toContain('About the defendants Done');
  });

  it('stores no rent statement date on Save for later that the page would refuse', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
    const rows = [
      { value: { periodStart: '2026-10-01', dateDue: '2026-10-01', amountDue: '100000' } },
      { value: { periodStart: '2026-11-01', dateDue: '2026-11-01', amountDue: '100000' } },
      { value: { periodStart: '2026-12-01', dateDue: '2026-12-01', amountDue: '100000' } },
    ];
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentDueDay: 1, proofType: 'TABLE', rentHistoryTable: rows },
    });
    const later = { action: 'saveForLater' };
    const date = (name: string, day: string, month: string, year: string) => ({
      [`${name}-day`]: day,
      [`${name}-month`]: month,
      [`${name}-year`]: year,
    });
    const addTo = (period: string) => `${claimPath('rent-statement-payment')}?period=${period}`;

    for (const [period, paid] of [
      ['2026-12-01', date('datePaid', '1', '1', '2030')],
      ['2026-10-01', date('datePaid', '1', '1', '1899')],
      ['2026-11-01', date('datePaid', '5', '10', '2026')],
      ['2026-11-01', date('datePaid', '1', '12', '2026')],
    ] as const) {
      await app.post(addTo(period), { amountPaid: '60', ...paid, ...later });
    }
    await app.post(`${claimPath('rent-statement-due')}?period=2026-11-01`, {
      amountDue: '1500',
      ...date('dateDue', '25', '12', '2026'),
      ...later,
    });
    await app.post(`${claimPath('rent-statement-due')}?period=2026-11-01`, {
      amountDue: '0',
      ...date('dateDue', '1', '11', '2026'),
      ...later,
    });
    expect(storedClaim().rentArrears.rentHistoryTable).toEqual(rows);

    await app.post(claimPath('statement-period'), { ...date('statementStart', '1', '1', '2030'), ...later });
    const start = await page(claimPath('statement-period'));
    expect(start.querySelector<HTMLInputElement>('input[name="statementStart-year"]')?.value).not.toBe('2030');

    await app.post(addTo('2026-11-01'), { amountPaid: '60', ...date('datePaid', '15', '11', '2026'), ...later });
    expect(storedClaim().rentArrears.rentHistoryTable[1].value).toMatchObject({
      datePaid: '2026-11-15',
      amountPaid: '6000',
    });
  });

  it('keeps a created statement and its payments when monthly rent changes to rent paid at fixed intervals', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          { value: { periodStart: '2026-11-01', dateDue: '2026-11-01', amountDue: '100000' } },
          {
            value: {
              periodStart: '2026-12-01',
              dateDue: '2026-12-01',
              amountDue: '100000',
              datePaid: '2026-12-02',
              amountPaid: '30000',
            },
          },
        ],
      },
    });
    const payments = () =>
      storedClaim()
        .rentArrears.rentHistoryTable?.filter((row: { value: { amountPaid?: string } }) => row.value.amountPaid)
        .map((row: { value: { datePaid: string; amountPaid: string } }) => [row.value.datePaid, row.value.amountPaid]);

    await app.post(claimPath('rent-frequency'), { rentFrequency: 'OTHER' });
    expect(payments()).toEqual([['2026-12-02', '30000']]);

    await app.post(claimPath('rent-payment-pattern'), { rentPaymentPattern: 'FIXED_INTERVALS' });
    expect(storedClaim().rentArrears.proofType).toBeUndefined();
    expect(payments()).toEqual([['2026-12-02', '30000']]);

    await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' });
    await app.post(claimPath('rent-interval'), { rentIntervalCount: '1', rentIntervalUnit: 'MONTHS' });
    expect(payments()).toEqual([['2026-12-02', '30000']]);
    expect(text((await app.get(claimPath('rent-statement'))).text)).toContain('Payment 1 £300.002 December 2026');
  });

  it('removes and changes the payment a link was shown for, from a statement page left open while rows moved', async () => {
    app = await bootMakeAClaim();
    fixToday('2026-12-07');
    const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
    const payment = (datePaid: string, amountPaid: string) => ({
      value: { periodStart: '2026-12-01', datePaid, amountPaid },
    });
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-12-01',
              dateDue: '2026-12-01',
              amountDue: '100000',
              datePaid: '2026-12-02',
              amountPaid: '20000',
            },
          },
          payment('2026-12-03', '5000'),
          payment('2026-12-04', '6000'),
          payment('2026-12-05', '7000'),
        ],
      },
    });
    const openPage = await page(claimPath('rent-statement'));
    const linksTo = (stepName: string) =>
      [...openPage.querySelectorAll(`a[href*="${stepName}?"]`)].map(link => link.getAttribute('href') as string);
    const [, removeFifty, removeSixty] = linksTo('rent-statement-remove-payment');
    const changeSeventy = linksTo('rent-statement-payment').at(-1) as string;
    const paid = () =>
      storedClaim()
        .rentArrears.rentHistoryTable.map((row: { value: { amountPaid?: string } }) => row.value.amountPaid)
        .filter(Boolean);

    await app.post(removeFifty, await removalFor(removeFifty));
    expect(paid()).toEqual(['20000', '6000', '7000']);

    // The £60 payment's link, from the page left open, now names a row holding the £70 one.
    await app.post(removeSixty, await removalFor(removeSixty));
    expect(paid()).toEqual(['20000', '7000']);

    expect((await app.get(removeFifty)).location).toBe(claimPath('rent-statement'));
    const change = await page(changeSeventy);
    expect(change.querySelector<HTMLInputElement>('input[name="amountPaid"]')?.value).toBe('70.00');
  });

  it('removes a rent statement payment after asking, withdrawing the rent arrears summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        rentDueDay: 1,
        proofType: 'TABLE',
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid: '5000',
            },
          },
        ],
      },
    });
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountPaid).toBe('5000');
    expect(storedClaim().confirmedSections).toContain('arrears-cya');
    expect((await app.post(removePath, removal)).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountPaid).toBeUndefined();
    expect(storedClaim().confirmedSections).not.toContain('arrears-cya');
    expect(storedClaim().confirmedSections).toContain('defendant-cya');
  });

  it('asks for a reason for each ground chosen, one page each, and shows them on the summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, grounds: { hasRentArrearsGrounds: 'NO' } });
    expect(
      (await app.post(claimPath('other-grounds'), { mandatoryGrounds: 'GROUND_1A', discretionaryGrounds: 'GROUND_14' }))
        .location
    ).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(text((await app.get(claimPath('ground-reason'))).text)).toContain(
      'Why are you making a claim for possession under ground 1A (sale of dwelling house)?'
    );
    expect((await app.post(claimPath('ground-reason'), { groundReason: 'Selling' })).location).toBe(
      `${claimPath('ground-reason')}?ground=GROUND_14`
    );
    expect((await app.post(`${claimPath('ground-reason')}?ground=GROUND_14`, { groundReason: 'Noise' })).location).toBe(
      `${claimPath('tenancy-cya')}?nav=1`
    );
    expect(storedClaim().grounds.groundReasons).toEqual([
      { id: expect.any(String), value: { ground: 'GROUND_1A', reason: 'Selling' } },
      { id: expect.any(String), value: { ground: 'GROUND_14', reason: 'Noise' } },
    ]);
    expect(text((await app.get(claimPath('tenancy-cya'))).text)).toContain(
      'Why are you making a claim for possession under Antisocial behaviour (Ground 14)? Noise'
    );
  });

  it('sends a second click on Submit to the claim fee rather than an error', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    expect((await app.post(claimPath('check-your-answers'), SIGNED)).location).toBe(
      `/case/${CASE_REFERENCE}/pay-claim-fee`
    );
    expect((await app.post(claimPath('check-your-answers'), SIGNED)).location).toBe(
      `/case/${CASE_REFERENCE}/pay-claim-fee`
    );
    expect(ccd.submissions).toHaveLength(1);
  });

  it('shows a draft claim’s task list, not the submitted confirmation', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    expect((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).location).toBe(claimPath('task-list'));
  });

  it('accepts today on every date that has to be today or in the past', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      rentArrears: {
        ...ANSWERED_CLAIM.rentArrears,
        proofType: 'TABLE',
        rentHistoryTable: [{ value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000' } }],
      },
    });
    const [year, month, day] = todayInLondon().split('-');
    const today = { day, month, year };
    const parts = (name: string) => ({
      [`${name}-day`]: today.day,
      [`${name}-month`]: today.month,
      [`${name}-year`]: today.year,
    });
    const pages: [string, Record<string, string | string[]>][] = [
      ['tenancy-start-date', parts('tenancyStartDate')],
      ['rent-statement-payment?period=2026-06-01', { ...parts('datePaid'), amountPaid: '10', addAnotherPayment: 'no' }],
    ];
    for (const [page, body] of pages) {
      expect([page, (await app.post(claimPath(page), body)).status]).toEqual([page, 303]);
    }
  });

  it('asks the general application question without promising guidance after submission', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const page = new JSDOM((await app.get(claimPath('general-application'))).text).window.document;
    expect(page.querySelector('#generalApplicationIntent-hint')).toBeNull();
    expect(page.body.textContent).not.toContain('We’ll tell you how to make a general application');
  });

  describe('back from GOV.UK Pay', () => {
    const FEE = { submission: { serviceRequestReference: 'SR-1', feeAmount: '40400' } };
    const SUBMITTED = 'PENDING_CASE_ISSUED';

    it('shows the claim submitted once the card payment went through, and never offers the fee again', async () => {
      app = await bootMakeAClaim();
      givenClaim(FEE, SUBMITTED);
      await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`);
      const back = await app.get('/payment/return/internal-1/confirmation');
      expect(back.location).toBe(`/case/${CASE_REFERENCE}/claim-submitted?status=success`);
      const page = text((await app.get(back.location as string)).text);
      expect(page).toContain('Your payment was successful');
      expect(page).toContain('1777-0276-0001-7761');
      expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
        `/case/${CASE_REFERENCE}/claim-submitted`
      );
    });

    it('links the claim submitted page to the claimant dashboard, which links to the claim form', async () => {
      app = await bootMakeAClaim();
      givenClaim(FEE, 'CASE_ISSUED');
      const page = new JSDOM((await app.get(`/case/${CASE_REFERENCE}/claim-submitted?status=success`)).text).window
        .document;
      const link = [...page.querySelectorAll('a.govuk-link')].find(a => a.textContent === 'View your claim form');
      expect(link?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/claimant-dashboard`);
      expect(text(page.body.innerHTML)).toContain(
        'Your claim form will be ready in a few minutes. You can view it with the documents you uploaded.'
      );
      const close = [...page.querySelectorAll('a.govuk-button')].find(
        a => a.textContent?.trim() === 'Close and return to case overview'
      );
      expect(close?.getAttribute('href')).toBe(`/case/${CASE_REFERENCE}/claimant-dashboard`);
    });

    it.each([
      `/case/${CASE_REFERENCE}/pay-claim-fee`,
      `/case/${CASE_REFERENCE}/pay-claim-fee/start`,
      `/case/${CASE_REFERENCE}/claim-submitted?status=success`,
    ])('does not show %s to a user who did not make the claim', async path => {
      app = await bootMakeAClaim();
      givenClaim(FEE, 'CASE_ISSUED');
      ccd.storedCaseIsTheirs = false;

      expect((await app.get(path)).status).toBe(404);
    });

    it('does not loop a user who did not make the claim between a failing journey page and the pay page', async () => {
      app = await bootMakeAClaim();
      givenClaim(SUBMITTABLE, 'CASE_ISSUED');
      ccd.storedCaseIsTheirs = false;

      const submitted = await app.post(claimPath('check-your-answers'), SIGNED);
      expect(submitted.location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee`);
      expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).status).toBe(404);
    });

    it('says the payment is being processed while GOV.UK Pay has not finished it', async () => {
      app = await bootMakeAClaim();
      givenClaim(FEE, SUBMITTED);
      ccd.cardPaymentStatus = 'Initiated';
      await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`);
      const back = await app.get('/payment/return/internal-1/confirmation');
      expect(back.location).toBe(`/case/${CASE_REFERENCE}/claim-submitted?status=pending`);
      expect(text((await app.get(back.location as string)).text)).toContain('Your payment is being processed');
      expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).status).toBe(200);
    });

    it('offers the payment again after a declined card', async () => {
      app = await bootMakeAClaim();
      givenClaim(FEE, SUBMITTED);
      ccd.cardPaymentStatus = 'Failed';
      await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`);
      const back = await app.get('/payment/return/internal-1/confirmation');
      expect(back.location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee?payment=failed`);
      const page = text((await app.get(back.location as string)).text);
      expect(page).toContain('Your payment was not successful');
      expect(page).toContain('Pay your claim fee');
    });
  });

  it('never starts a second payment for a claim already paid', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      { submission: { serviceRequestReference: 'SR-1', feeAmount: '40400', paymentStatus: 'PAID' } },
      'CASE_ISSUED'
    );
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect(ccd.cardPayments).toEqual([]);
  });
});

describe('build observation fixes', () => {
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const backLink = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
  const TABLE_CLAIM = {
    ...ANSWERED_CLAIM,
    rentArrears: {
      ...ANSWERED_CLAIM.rentArrears,
      rentDueDay: 1,
      proofType: 'TABLE',
      rentHistoryTable: [
        {
          value: {
            periodStart: '2026-06-01',
            dateDue: '2026-06-01',
            amountDue: '100000',
            datePaid: '2026-06-05',
            amountPaid: '5000',
          },
        },
        { value: { periodStart: '2026-06-01', datePaid: '2026-06-15', amountPaid: '20000' } },
        { value: { periodStart: '2026-07-01', dateDue: '2026-07-01', amountDue: '100000' } },
      ],
    },
  };
  const changePaymentPath = (row: number) => `${claimPath('rent-statement-payment')}?row=${row}`;
  const PAYMENT = { 'datePaid-day': '7', 'datePaid-month': '6', 'datePaid-year': '2026', amountPaid: '70' };

  it('prefixes the page title with "Error: " only when the page shows errors', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await page(claimPath('tenancy-start-date'))).title).toMatch(/^When did the tenancy or licence begin\?/);
    const refused = await app.post(claimPath('tenancy-start-date'), {});
    expect(new JSDOM(refused.text).window.document.title).toMatch(/^Error: When did the tenancy or licence begin\?/);
  });

  it('returns to the summary a Change link came from, unless the change asks a new question', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const summary = await page(claimPath('claimant-cya'));
    const change = [...summary.querySelectorAll('.govuk-summary-list a')].map(link => link.getAttribute('href'));
    expect(change).toContain(`${claimPath('claimant-name')}?returnTo=claimant-cya`);

    const changed = await app.post(`${claimPath('claimant-name')}?returnTo=claimant-cya`, {
      firstName: 'Bill',
      lastName: 'Wright',
    });
    expect(changed.location).toBe(claimPath('claimant-cya'));

    const opened = await app.post(`${claimPath('tenancy-agreement')}?returnTo=tenancy-cya`, {
      tenancyAgreementAvailable: 'yes',
    });
    expect(opened.location).toBe(`${claimPath('upload-tenancy-agreement')}?returnTo=tenancy-cya`);
  });

  it("returns to the defendants summary after changing a later defendant, but asks a new one's address", async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      defendants: [
        ...ANSWERED_CLAIM.defendants,
        { value: { nameKnown: 'NO', addressKnown: 'YES', addressSameAsProperty: 'YES' } },
      ],
    });
    const changed = await app.post(`${claimPath('defendant-name')}?index=1&returnTo=defendant-cya`, {
      nameKnown: 'no',
    });
    expect(changed.location).toBe(claimPath('defendant-cya'));
    const added = await app.post(`${claimPath('defendant-name')}?index=2&returnTo=defendant-cya`, { nameKnown: 'no' });
    expect(added.location).toBe(`${claimPath('defendant-address')}?index=2&returnTo=defendant-cya`);
  });

  it('ignores a returnTo that is not one of the journey summaries', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const changed = await app.post(`${claimPath('claimant-name')}?returnTo=https://example.com`, {
      firstName: 'Bill',
      lastName: 'Wright',
    });
    expect(changed.location).toBe(`${claimPath('claimant-address')}?nav=1`);
  });

  it('sends check your answers to the first unanswered question while sections are unfinished', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await app.get(claimPath('check-your-answers'))).location).toBe(claimPath('arrears-proof'));
    givenClaim(COMPLETE_CLAIM);
    expect((await app.get(claimPath('check-your-answers'))).status).toBe(200);
  });

  it('shows the statement of truth again after Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE_CLAIM,
      submission: {
        statementOfTruthAgreed: 'YES',
        statementOfTruthFullName: 'Billy Wright',
        statementOfTruthPosition: 'Director',
      },
    });
    const document = await page(claimPath('check-your-answers'));
    expect(
      [...document.querySelectorAll<HTMLInputElement>('input[name="statementOfTruth"]')].map(box => box.checked)
    ).toEqual([true, true]);
    expect(document.querySelector<HTMLInputElement>('input[name="statementOfTruthFullName"]')?.value).toBe(
      'Billy Wright'
    );
    expect(document.querySelector<HTMLInputElement>('input[name="statementOfTruthPosition"]')?.value).toBe('Director');
  });

  it('answers a blank optional answer on Save and continue, and leaves it as it was on Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, circumstances: {} });
    await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: '', action: 'saveForLater' });
    expect(storedClaim().circumstances.defendantCircumstancesAnswered).toBeUndefined();
    await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: '' });
    expect(storedClaim().circumstances.defendantCircumstances).toBe('');
    expect(storedClaim().circumstances.defendantCircumstancesAnswered).toBe('YES');
    await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: '', action: 'saveForLater' });
    expect(storedClaim().circumstances.defendantCircumstancesAnswered).toBe('YES');

    await app.post(claimPath('upload-other-documents'), { action: 'saveForLater' });
    expect(storedClaim().otherInformation.otherDocuments).toEqual([]);
    givenClaim({
      ...ANSWERED_CLAIM,
      otherInformation: { ...ANSWERED_CLAIM.otherInformation, otherDocuments: undefined },
    });
    await app.post(claimPath('upload-other-documents'), { action: 'saveForLater' });
    expect(storedClaim().otherInformation.otherDocuments).toBeUndefined();
  });

  it('names a field briefly in the emoji error', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const refused = await app.post(claimPath('defendant-circumstances'), { defendantCircumstances: 'Fine 😀' });
    expect(text(refused.text)).toContain(
      'The defendants’ circumstances must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
    );
  });

  it('checks the format of the email address the notice was sent to, and names each method in its date errors', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    const refused = text(
      (
        await app.post(claimPath('notice-method'), {
          noticeMethods: ['FIRST_CLASS_POST', 'EMAIL'],
          'noticeMethods.emailedTo': 'not-an-email',
        })
      ).text
    );
    expect(refused).toContain('Enter an email address in the correct format, like name@example.com');
    expect(refused).toContain('Enter the date the notice was posted');
    expect(refused).toContain('Enter the date the email was sent');
  });

  it('keeps the defendant on the Back links of a later defendant, and lists defendants under the H1', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect(backLink(await page(`${claimPath('defendant-name')}?index=1`))).toBe(claimPath('additional-defendants'));
    expect(backLink(await page(`${claimPath('defendant-address')}?index=1`))).toBe(
      `${claimPath('defendant-name')}?index=1`
    );
    const additional = await page(claimPath('additional-defendants'));
    const headings = [...additional.querySelectorAll('h1, h2')].map(heading => heading.textContent?.trim());
    expect(headings.indexOf('Do you need to add another defendant?')).toBeLessThan(
      headings.indexOf('Defendants you’ve added')
    );
  });

  it('opens the manual address when it holds a saved address', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect(
      (await page(claimPath('claimant-address'))).querySelector('#claimant-enterManuallyDetails')?.hasAttribute('open')
    ).toBe(true);
  });

  it('sends a stale remove link or an unchosen ground back to a page that can be shown', async () => {
    app = await bootMakeAClaim();
    givenClaim(ANSWERED_CLAIM);
    expect((await app.get(`${claimPath('remove-defendant')}?id=gone`)).location).toBe(claimPath('defendant-cya'));
    expect((await app.get(`${claimPath('ground-reason')}?ground=GROUND_1`)).location).toBe(claimPath('other-grounds'));
  });

  it('refuses a proof of arrears option it does not offer', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ANSWERED_CLAIM, rentArrears: { ...ANSWERED_CLAIM.rentArrears, rentFrequency: 'OTHER' } });
    const refused = await app.post(claimPath('arrears-proof'), { proofType: 'TABLE' });
    expect(text(refused.text)).toContain('Select how you want to provide proof of rent arrears');
    expect(text((await app.post(claimPath('arrears-proof'), { proofType: 'LEDGER' })).text)).toContain(
      'Select how you want to provide proof of rent arrears'
    );
  });

  it('goes back to the rent statement from the add and change payment pages', async () => {
    app = await bootMakeAClaim();
    givenClaim(TABLE_CLAIM);
    expect(backLink(await page(`${claimPath('rent-statement-payment')}?period=2026-06-01`))).toBe(
      claimPath('rent-statement')
    );
    expect(backLink(await page(changePaymentPath(0)))).toBe(claimPath('rent-statement'));
  });

  it('changes a payment from its change page, which asks nothing about removing it', async () => {
    app = await bootMakeAClaim({ email: 'pl-0006@example.test' });
    givenClaim(TABLE_CLAIM);
    expect((await app.post(changePaymentPath(0), PAYMENT)).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentArrears.rentHistoryTable[0].value).toMatchObject({
      datePaid: '2026-06-07',
      amountPaid: '7000',
    });
    const add = await page(`${claimPath('rent-statement-payment')}?period=2026-07-01`);
    expect(add.querySelector('h1')?.textContent).toContain('Add a payment');
    expect(add.querySelector('input[name="removePayment"]')).toBeNull();
  });

  it('removes the payment a Remove link names, moving the next payment of its period up, and sends a stale link back', async () => {
    app = await bootMakeAClaim({ email: 'pl-0004@example.test' });
    givenClaim(TABLE_CLAIM);
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    const removed = await app.post(removePath, removal);
    expect(removed.location).toBe(claimPath('rent-statement'));
    const rows = storedClaim().rentArrears.rentHistoryTable;
    expect(rows).toHaveLength(2);
    expect(storedClaim().confirmedSections).not.toContain('arrears-cya');
    expect(rows[0].value).toMatchObject({ dateDue: '2026-06-01', datePaid: '2026-06-15', amountPaid: '20000' });
    expect((await app.get(`${claimPath('rent-statement-remove-payment')}?row=2`)).location).toBe(
      claimPath('rent-statement')
    );
  });

  it('removes a payment once, however many times the same confirmation is posted', async () => {
    app = await bootMakeAClaim({ email: 'pl-0011@example.test' });
    givenClaim(TABLE_CLAIM);
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    await app.post(removePath, removal);
    const remaining = storedClaim().rentArrears.rentHistoryTable;
    expect(remaining).toHaveLength(2);
    const repeated = await app.post(removePath, removal);
    expect(repeated.location).toBeDefined();
    expect(storedClaim().rentArrears.rentHistoryTable).toEqual(remaining);
  });

  it('removes nothing when the payment posted is not the one on that row', async () => {
    app = await bootMakeAClaim({ email: 'pl-0012@example.test' });
    givenClaim(TABLE_CLAIM);
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    const removal = await removalFor(removePath);
    const before = storedClaim().rentArrears.rentHistoryTable;
    for (const mismatch of [
      { ...removal, removeAmountPaid: '9999' },
      { ...removal, removeDatePaid: '2026-06-06' },
      { ...removal, removePeriod: '2026-07-01' },
      {},
    ]) {
      expect((await app.post(removePath, mismatch)).location).toBe(claimPath('rent-statement'));
      expect(storedClaim().rentArrears.rentHistoryTable).toEqual(before);
    }
  });

  it('sends a payment page for a period not in the statement back to the statement with an error', async () => {
    app = await bootMakeAClaim({ email: 'pl-0005@example.test' });
    givenClaim(TABLE_CLAIM);
    const missing = await app.get(`${claimPath('rent-statement-payment')}?period=2024-01-01`);
    expect(missing.location).toBe(`${claimPath('rent-statement')}?problem=periodNotFound`);
    expect((await app.get(`${claimPath('rent-statement-payment')}?row=9`)).location).toBe(missing.location);
    const shown = await page(missing.location as string);
    expect(shown.title).toMatch(/^Error: Rent statement/);
    expect(shown.querySelector('.govuk-error-summary')?.textContent).toContain(
      'That rent period is not in the statement'
    );
  });

  it('refuses a payment made before its rent was due', async () => {
    app = await bootMakeAClaim({ email: 'pl-0006@example.test' });
    givenClaim(TABLE_CLAIM);
    const refused = await app.post(`${claimPath('rent-statement-payment')}?period=2026-07-01`, {
      'datePaid-day': '30',
      'datePaid-month': '6',
      'datePaid-year': '2026',
      amountPaid: '10',
    });
    expect(text(refused.text)).toContain(
      'The date the payment was made must be the same as or after 1 July 2026, the date this rent was due'
    );
    expect(text(refused.text)).toContain('Add a payment in this period (1 July 2026 to 31 July 2026)');
  });

  it('refuses a start date in the future or one that gives more than 260 rent periods', async () => {
    app = await bootMakeAClaim({ email: 'pl-0007@example.test' });
    givenClaim({ ...TABLE_CLAIM, rentArrears: { ...TABLE_CLAIM.rentArrears, rentFrequency: 'WEEKLY' } });
    fixToday();
    const future = await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '1',
      'statementStart-year': '2027',
    });
    expect(text(future.text)).toContain('The date must be today or in the past');
    const tooLong = await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '1',
      'statementStart-year': '2020',
    });
    expect(text(tooLong.text)).toContain(
      'The statement would cover more than 260 rent periods. Choose a later start date'
    );

    const before = storedClaim().rentArrears.rentHistoryTable;
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '1',
      'statementStart-month': '1',
      'statementStart-year': '2020',
      action: 'saveForLater',
    });
    expect(storedClaim().rentArrears.rentHistoryTable).toEqual(before);
    const kept = await page(claimPath('statement-period'));
    expect(
      ['day', 'month', 'year'].map(part =>
        kept.querySelector(`input[name="statementStart-${part}"]`)?.getAttribute('value')
      )
    ).toEqual(['1', '1', '2020']);
  });

  it('refuses a start date with no rent due yet, and Save for later keeps nothing from it', async () => {
    app = await bootMakeAClaim({ email: 'pl-0013@example.test' });
    givenClaim(TABLE_CLAIM);
    fixToday();
    const noRentDue = { 'statementStart-day': '2', 'statementStart-month': '8', 'statementStart-year': '2026' };
    const refused = await app.post(claimPath('statement-period'), noRentDue);
    expect(text(refused.text)).toContain(
      'The statement must include at least one date the rent was due. Choose an earlier start date'
    );
    const before = storedClaim().rentArrears.rentHistoryTable;
    await app.post(claimPath('statement-period'), { ...noRentDue, action: 'saveForLater' });
    expect(storedClaim().rentArrears.rentHistoryTable).toEqual(before);
    expect(text((await app.get(claimPath('rent-statement'))).text)).toContain('for 1 June 2026 to 31 August 2026');

    const dueToday = await app.post(claimPath('statement-period'), { ...noRentDue, 'statementStart-day': '1' });
    expect(dueToday.location).toBe(`${claimPath('rent-statement')}?nav=1`);
  });

  it('does not let the claimant continue from a statement that shows nothing owed', async () => {
    app = await bootMakeAClaim({ email: 'pl-0015@example.test' });
    const paidInFull = (amountPaid: string) => ({
      ...TABLE_CLAIM,
      rentArrears: {
        ...TABLE_CLAIM.rentArrears,
        rentHistoryTable: [
          {
            value: {
              periodStart: '2026-06-01',
              dateDue: '2026-06-01',
              amountDue: '100000',
              datePaid: '2026-06-05',
              amountPaid,
            },
          },
          {
            value: {
              periodStart: '2026-07-01',
              dateDue: '2026-07-01',
              amountDue: '100000',
              datePaid: '2026-07-05',
              amountPaid,
            },
          },
        ],
      },
    });
    for (const amountPaid of ['100000', '120000']) {
      givenClaim(paidInFull(amountPaid));
      const refused = await app.post(claimPath('rent-statement'), {});
      expect(refused.location).toBe(`${claimPath('rent-statement')}?problem=nothingOwed`);
      const shown = await page(refused.location as string);
      expect(shown.title).toMatch(/^Error: Rent statement/);
      expect(shown.querySelector('.govuk-error-summary')?.textContent).toContain(
        'The statement shows no rent owed. Check the rent due and the payments in each period'
      );
      expect((await app.post(claimPath('rent-statement'), { action: 'saveForLater' })).location).not.toContain(
        'nothingOwed'
      );
    }
    givenClaim(TABLE_CLAIM);
    expect((await app.post(claimPath('rent-statement'), {})).location).not.toContain('nothingOwed');
  });

  it('keeps a period’s changed rent due when the same start date is saved again', async () => {
    app = await bootMakeAClaim({ email: 'pl-0014@example.test' });
    givenClaim(TABLE_CLAIM);
    fixToday();
    const start = { 'statementStart-day': '1', 'statementStart-month': '6', 'statementStart-year': '2026' };
    await app.post(claimPath('statement-period'), start);
    await app.post(`${claimPath('rent-statement-due')}?period=2026-07-01`, {
      amountDue: '1500',
      'dateDue-day': '1',
      'dateDue-month': '7',
      'dateDue-year': '2026',
    });
    const july = () =>
      storedClaim().rentArrears.rentHistoryTable.find(
        (row: { value: { dateDue?: string } }) => row.value.dateDue === '2026-07-01'
      )?.value.amountDue;
    expect(july()).toBe('150000');
    await app.post(claimPath('statement-period'), start);
    expect(july()).toBe('150000');
    await app.post(claimPath('statement-period'), { ...start, 'statementStart-month': '5' });
    expect(july()).toBe('100000');
  });

  it('explains a declined card apart from other failed payments', async () => {
    app = await bootMakeAClaim();
    givenClaim({ submission: { serviceRequestReference: 'SR-1', feeAmount: '40400' } }, 'PENDING_CASE_ISSUED');
    ccd.cardPaymentStatus = 'Declined';
    await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`);
    const back = await app.get('/payment/return/internal-1/confirmation');
    expect(back.location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee?payment=declined`);
    const declined = await page(back.location as string);
    expect(declined.body.textContent).toContain(
      'Your card was declined. You have not been charged. Try again or use a different card.'
    );
    expect(declined.title).toMatch(/^Error: /);
  });

  it('sends pcs-api eligibility refusals at submit to the page that explains them', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    ccd.refuseSubmit = ['CLAIM_AGAINST_TRESPASSERS_NOT_ELIGIBLE'];
    expect(
      (
        await app.post(claimPath('check-your-answers'), {
          statementOfTruth: ['contempt', 'belief'],
          statementOfTruthFullName: 'Billy Wright',
        })
      ).location
    ).toBe('/make-a-claim/trespass-ineligible');
  });

  it('refuses a change to how often or on which day rent is due that gives the statement more than 260 periods', async () => {
    app = await bootMakeAClaim({ email: 'pl-0008@example.test' });
    givenClaim({ ...TABLE_CLAIM, rentArrears: { ...TABLE_CLAIM.rentArrears, rentDueDay: 15 } });
    fixToday();
    await app.post(claimPath('statement-period'), {
      'statementStart-day': '20',
      'statementStart-month': '12',
      'statementStart-year': '2004',
    });
    const laidOut = storedClaim().rentArrears.rentHistoryTable;
    expect(laidOut.filter((row: { value: { amountDue?: string } }) => row.value.amountDue)).toHaveLength(260);
    const tooMany = 'The rent statement would then cover more than 260 rent periods';
    expect(text((await app.post(claimPath('rent-frequency'), { rentFrequency: 'WEEKLY' })).text)).toContain(tooMany);
    expect(text((await app.post(claimPath('rent-due-day'), { rentDueDay: '25' })).text)).toContain(tooMany);
    expect(storedClaim().rentArrears).toMatchObject({ rentFrequency: 'MONTHLY', rentDueDay: 15 });
    expect(storedClaim().rentArrears.rentHistoryTable).toEqual(laidOut);
  });

  it('takes a payment made before the first rent was due on the first period', async () => {
    app = await bootMakeAClaim({ email: 'pl-0009@example.test' });
    givenClaim(TABLE_CLAIM);
    const saved = await app.post(`${claimPath('rent-statement-payment')}?row=0`, {
      'datePaid-day': '20',
      'datePaid-month': '5',
      'datePaid-year': '2026',
      amountPaid: '50',
    });
    expect(saved.location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentArrears.rentHistoryTable[0].value).toMatchObject({ datePaid: '2026-05-20' });
  });

  it('removes a payment that has no date', async () => {
    app = await bootMakeAClaim({ email: 'pl-0010@example.test' });
    givenClaim({
      ...TABLE_CLAIM,
      rentArrears: {
        ...TABLE_CLAIM.rentArrears,
        rentHistoryTable: [
          { value: { periodStart: '2026-06-01', dateDue: '2026-06-01', amountDue: '100000', amountPaid: '5000' } },
        ],
      },
    });
    const removePath = `${claimPath('rent-statement-remove-payment')}?row=0`;
    expect((await app.post(removePath, await removalFor(removePath))).location).toBe(claimPath('rent-statement'));
    expect(storedClaim().rentArrears.rentHistoryTable[0].value.amountPaid).toBeUndefined();
  });

  it('asks the reason for a ground added from a summary, not one already given', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      grounds: {
        hasRentArrearsGrounds: 'NO',
        otherGrounds: ['GROUND_1A'],
        groundReasons: [{ value: { ground: 'GROUND_1A', reason: 'Selling' } }],
      },
    });
    const changed = await app.post(`${claimPath('other-grounds')}?returnTo=tenancy-cya`, {
      mandatoryGrounds: 'GROUND_1A',
      discretionaryGrounds: 'GROUND_14',
    });
    expect(changed.location).toBe(`${claimPath('ground-reason')}?ground=GROUND_14&returnTo=tenancy-cya`);
  });

  it('shows no payment problem for a payment query it does not know', async () => {
    app = await bootMakeAClaim();
    givenClaim({ submission: { serviceRequestReference: 'SR-1', feeAmount: '40400' } }, 'PENDING_CASE_ISSUED');
    const shown = await page(`/case/${CASE_REFERENCE}/pay-claim-fee?payment=constructor`);
    expect(shown.title).not.toMatch(/^Error: /);
    expect(shown.querySelector('.govuk-error-summary')).toBeNull();
  });
});

describe('confirming each section on its check your answers page', () => {
  const taskList = async () => text((await app.get(claimPath('task-list'))).text);
  const unconfirmed = (...cyas: string[]) => ({
    ...COMPLETE_CLAIM,
    confirmedSections: ALL_SECTION_CYAS.filter(cya => !cyas.includes(cya)),
  });

  it('shows a section with every question answered as in progress until its summary is confirmed', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...COMPLETE_CLAIM, confirmedSections: [] });
    const page = await taskList();
    expect(page).toContain('About you and your contact preferences In progress');
    expect(page).toContain('About the defendants In progress');
    expect(page).toContain('About the tenancy and your grounds for possession In progress');
    expect(page).toContain('About the notice you served In progress');
    expect(page).toContain('Proof of rent arrears In progress');
    expect(page).toContain('Circumstances In progress');
    expect(page).toContain('Upload documents Done');
    expect(page).toContain('Check your answers and submit Not available yet');
  });

  it('shows the section as done once the claimant continues from its summary, confirming it once', async () => {
    app = await bootMakeAClaim();
    givenClaim(unconfirmed('claimant-cya'));
    expect((await app.post(claimPath('claimant-cya'), {})).location).toBe(claimPath('task-list'));
    expect(storedClaim().confirmedSections).toEqual(expect.arrayContaining(ALL_SECTION_CYAS));
    expect(await taskList()).toContain('About you and your contact preferences Done');
    expect(await taskList()).toContain('Check your answers and submit In progress');

    const saves = ccd.draftSaves.length;
    await app.post(claimPath('claimant-cya'), {});
    expect(ccd.draftSaves).toHaveLength(saves);
    expect(storedClaim().confirmedSections.filter((cya: string) => cya === 'claimant-cya')).toHaveLength(1);
  });

  it('confirms the tenancy and the notice as separate tasks, each on its own summary', async () => {
    app = await bootMakeAClaim();
    givenClaim(unconfirmed('tenancy-cya', 'notice-cya'));
    await app.post(claimPath('tenancy-cya'), {});
    expect(await taskList()).toContain('About the tenancy and your grounds for possession Done');
    expect(await taskList()).toContain('About the notice you served In progress');
    await app.post(claimPath('notice-cya'), {});
    expect(await taskList()).toContain('About the notice you served Done');
  });

  it('keeps the Circumstances task Done when Save for later is pressed on a blank answered page', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    expect(await taskList()).toContain('Circumstances Done');
    await app.post(claimPath('claimant-circumstances'), { claimantCircumstances: '', action: 'saveForLater' });
    expect(await taskList()).toContain('Circumstances Done');
  });

  it('shows a blank answered circumstances page, and one never answered, as Not answered, with the blank one still answered', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...COMPLETE_CLAIM,
      circumstances: { defendantCircumstances: '', defendantCircumstancesAnswered: 'YES' },
    });
    const summary = text((await app.get(claimPath('situation-cya'))).text);
    expect(summary).toMatch(/defendants’ circumstances \(optional\) Not answered/);
    expect(summary).toMatch(/your circumstances \(optional\) Not answered/);
  });

  it('does not confirm a summary on Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim(unconfirmed('situation-cya'));
    await app.post(claimPath('situation-cya'), { action: 'saveForLater' });
    expect(storedClaim().confirmedSections).not.toContain('situation-cya');
    expect(await taskList()).toContain('Circumstances In progress');
  });

  it('asks for the summary again after an answer changes, returning to it from a Change link', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    const changed = await app.post(`${claimPath('claimant-name')}?returnTo=claimant-cya`, {
      firstName: 'Bill',
      lastName: 'Wright',
    });
    expect(changed.location).toBe(claimPath('claimant-cya'));
    expect(storedClaim().confirmedSections).not.toContain('claimant-cya');
    expect(await taskList()).toContain('About you and your contact preferences In progress');

    await app.post(claimPath('claimant-cya'), {});
    expect(await taskList()).toContain('About you and your contact preferences Done');
  });

  it('keeps the summary confirmed when a page is saved without a change', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('tenancy-type'), { tenancyType: 'ASSURED', action: 'saveForLater' });
    await app.post(claimPath('tenancy-type'), { tenancyType: 'ASSURED' });
    expect(storedClaim().confirmedSections).toEqual(ALL_SECTION_CYAS);
  });

  it('withdraws only the confirmation of the summary that shows the changed answer', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('tenancy-type'), { tenancyType: 'EXCLUDED', action: 'saveForLater' });
    expect(storedClaim().confirmedSections).not.toContain('tenancy-cya');
    expect(storedClaim().confirmedSections).toContain('notice-cya');
    expect(storedClaim().confirmedSections).toContain('claimant-cya');
  });

  it('ignores confirmations sent in the form', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...COMPLETE_CLAIM, confirmedSections: [] });
    await app.post(claimPath('claimant-name'), {
      firstName: 'Billy',
      lastName: 'Wright',
      confirmedSections: ALL_SECTION_CYAS,
    });
    expect(storedClaim().confirmedSections).toBeUndefined();
    await app.post(claimPath('claimant-cya'), { confirmedSections: ALL_SECTION_CYAS });
    expect(storedClaim().confirmedSections).toEqual(['claimant-cya']);
  });

  it('sends check your answers to an unconfirmed summary, which returns there once confirmed', async () => {
    app = await bootMakeAClaim();
    givenClaim(unconfirmed('notice-cya'));
    expect((await app.get(claimPath('check-your-answers'))).location).toBe(
      `${claimPath('notice-cya')}?returnTo=check-your-answers`
    );
    expect((await app.post(`${claimPath('notice-cya')}?returnTo=check-your-answers`, {})).location).toBe(
      claimPath('check-your-answers')
    );
    expect((await app.get(claimPath('check-your-answers'))).status).toBe(200);
  });

  it('sends a change made from check your answers through the section summary before returning', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    const changed = await app.post(`${claimPath('claimant-name')}?returnTo=check-your-answers`, {
      firstName: 'Bill',
      lastName: 'Wright',
    });
    expect(changed.location).toBe(claimPath('check-your-answers'));
    expect((await app.get(claimPath('check-your-answers'))).location).toBe(
      `${claimPath('claimant-cya')}?returnTo=check-your-answers`
    );
  });
});

describe('telling pcs-api a save was a Save for later', () => {
  const STARTED = { eligibility: ANSWERED_CLAIM.eligibility };
  const NAMED = { ...STARTED, claimant: ANSWERED_CLAIM.claimant };
  const lastSave = () => ccd.draftSaves[ccd.draftSaves.length - 1];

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

  it('tells pcs-api a Save for later from check your answers was one, but not a submit', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('check-your-answers'), { action: 'saveForLater' });
    expect(lastSave().event_data.citizenPossessionClaim.saveForLater).toBe('YES');
    expect(ccd.submissions).toEqual([]);

    await app.post(claimPath('check-your-answers'), {
      statementOfTruth: ['contempt', 'belief'],
      statementOfTruthFullName: 'Billy Wright',
    });
    expect(lastSave().event_data.citizenPossessionClaim).not.toHaveProperty('saveForLater');
    expect(ccd.submissions[0].data.citizenPossessionClaim).not.toHaveProperty('saveForLater');
  });
});

describe('the About you and defendants pages', () => {
  const STARTED = { eligibility: ANSWERED_CLAIM.eligibility };
  const ABOUT_YOU = { ...STARTED, claimant: ANSWERED_CLAIM.claimant };
  const SAM = {
    nameKnown: 'YES',
    firstName: 'Sam',
    lastName: 'Smith',
    addressKnown: 'YES',
    addressSameAsProperty: 'YES',
  };
  const ALEX = { ...SAM, firstName: 'Alex', lastName: 'Jones' };
  const UNKNOWN = {
    nameKnown: 'NO',
    addressKnown: 'YES',
    addressSameAsProperty: 'NO',
    address: { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' },
  };
  const withDefendants = (...values: Record<string, unknown>[]) => ({
    ...STARTED,
    defendants: values.map((value, index) => ({ id: `defendant-${index + 1}`, value })),
  });
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const backLink = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
  const toggle = (document: Document) => document.querySelector('a.language')?.getAttribute('href');
  const status = async (task: string) =>
    text((await app.get(claimPath('task-list'))).text).match(new RegExp(`${task} (Available|In progress|Done)`))?.[1];
  const aboutYouStatus = () => status('About you and your contact preferences');
  const defendantsStatus = () => status('About the defendants');

  it('turns spellcheck off for the organisation’s name', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...STARTED, claimant: { individualOrOrganisation: 'ORGANISATION' } });
    const document = await page(claimPath('organisation-name'));
    expect(document.querySelector('input[name="organisationName"]')?.getAttribute('spellcheck')).toBe('false');
  });

  it('keeps About you in progress when only the first line of the address is saved', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ABOUT_YOU, confirmedSections: ['claimant-cya'] });
    expect(await aboutYouStatus()).toBe('Done');
    await app.post(claimPath('claimant-address'), {
      'claimant-addressLine1': '1 Claimant Road',
      'claimant-town': '',
      'claimant-postcode': '',
      action: 'saveForLater',
    });
    expect(storedClaim().claimant.address).toEqual({ AddressLine1: '1 Claimant Road' });
    await app.post(claimPath('claimant-cya'), {});
    expect(await aboutYouStatus()).toBe('In progress');
  });

  it('keeps About you in progress, even once its summary is continued from, while Yes has no phone number', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...ABOUT_YOU, confirmedSections: ['claimant-cya'] });
    expect(await aboutYouStatus()).toBe('Done');
    await app.post(claimPath('claimant-phone'), {
      contactByPhone: 'yes',
      'contactByPhone.phoneNumber': '',
      action: 'saveForLater',
    });
    expect(storedClaim().claimant).toMatchObject({ contactByPhone: 'YES' });
    expect(storedClaim().claimant.phoneNumber).toBeUndefined();
    await app.post(claimPath('claimant-cya'), {});
    expect(await aboutYouStatus()).toBe('In progress');
  });

  it('lists what the defendants pages ask for in the design’s words', async () => {
    app = await bootMakeAClaim();
    givenClaim(STARTED);
    const document = await page(claimPath('defendant-details'));
    expect([...document.querySelectorAll('main ul.govuk-list--bullet li')].map(li => li.textContent?.trim())).toEqual([
      'their name',
      'their address for service (the address where they should receive post to)',
    ]);
  });

  it('shows the address for service hint as two paragraphs', async () => {
    app = await bootMakeAClaim();
    givenClaim(withDefendants(SAM));
    const document = await page(claimPath('defendant-address'));
    const hint = document.getElementById(
      document.querySelector('fieldset')?.getAttribute('aria-describedby')?.split(' ')[0] ?? ''
    );
    expect([...(hint?.querySelectorAll('p.govuk-body') ?? [])].map(paragraph => paragraph.textContent?.trim())).toEqual(
      [
        'An address for service is where someone will receive court documents about the claim by post.',
        'If you’re not sure where a defendant is living, you should provide their last known address.',
      ]
    );
  });

  it('keeps a later defendant when the claimant switches language, and when the answer is refused', async () => {
    app = await bootMakeAClaim();
    givenClaim(withDefendants(SAM, { nameKnown: 'NO' }));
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

  it('stays on the same defendant to remove when the claimant switches language, and when the answer is refused', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...withDefendants(SAM, ALEX), defendantsConfirmed: 'YES', confirmedSections: ['defendant-cya'] });
    const removePath = `${claimPath('remove-defendant')}?id=defendant-2`;
    expect(toggle(await page(removePath))).toBe('?id=defendant-2&lang=cy');
    const refused = new JSDOM((await app.post(removePath, {})).text).window.document;
    expect(toggle(refused)).toBe('?id=defendant-2&lang=cy');
  });

  it('goes back from the add another defendant question to the last defendant’s address for service', async () => {
    app = await bootMakeAClaim();
    givenClaim(withDefendants(SAM, UNKNOWN));
    expect(backLink(await page(claimPath('additional-defendants')))).toBe(`${claimPath('defendant-address')}?index=1`);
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

  it.each([
    ['Done', { AddressLine1: '2 Other Road', PostTown: 'Luton', PostCode: 'LU2 2BB' }],
    ['In progress', { AddressLine1: '2 Other Road' }],
  ])('shows the defendants %s with a confirmed address for service of %j', async (expected, address) => {
    app = await bootMakeAClaim();
    givenClaim({
      ...withDefendants({ nameKnown: 'NO', addressKnown: 'YES', addressSameAsProperty: 'NO', address }),
      defendantsConfirmed: 'YES',
      confirmedSections: ['defendant-cya'],
    });
    expect(await defendantsStatus()).toBe(expected);
  });

  it.each([
    [
      'a later defendant said to be known but with no name saved',
      [SAM, { ...ALEX, firstName: undefined, lastName: undefined }],
    ],
    ['the first defendant said to be known but with no name saved', [{ ...SAM, lastName: undefined }]],
  ])('keeps the defendants in progress with %s', async (_case, defendants) => {
    app = await bootMakeAClaim();
    givenClaim({ ...withDefendants(...defendants), defendantsConfirmed: 'YES', confirmedSections: ['defendant-cya'] });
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
      addressSameAsProperty: 'NO',
      address: { AddressLine1: '2 Other Road' },
    });
    await app.post(claimPath('defendant-cya'), {});
    expect(await defendantsStatus()).toBe('In progress');
  });

  it('shows the claimant’s No to adding another defendant, however many were added', async () => {
    app = await bootMakeAClaim();
    givenClaim(withDefendants(SAM, ALEX));
    await app.post(claimPath('additional-defendants'), { additionalDefendants: 'no' });
    const rows = [...(await page(claimPath('defendant-cya'))).querySelectorAll('.govuk-summary-list__row')];
    const last = rows.at(-1);
    expect(last?.querySelector('.govuk-summary-list__key')?.textContent?.trim()).toBe(
      'Do you need to add another defendant?'
    );
    expect(last?.querySelector('.govuk-summary-list__value')?.textContent?.trim()).toBe('No');
  });

  describe('other claimants', () => {
    const JO = {
      individualOrOrganisation: 'INDIVIDUAL',
      firstName: 'Jo',
      lastName: 'Smith',
      address: { AddressLine1: '1 Low Road', PostTown: 'Leeds', PostCode: 'LS1 1AA' },
      emailAddress: 'jo@example.test',
      contactByPhone: 'NO',
      contactByText: 'NO',
    };
    const ASKED = { ...ABOUT_YOU, claimant: { ...ABOUT_YOU.claimant, multipleClaimants: 'YES' } };
    const WITH_JO = { ...ASKED, additionalClaimants: [{ id: 'one', value: JO }] };
    const at = (step: string, index = 0) => `${claimPath(step)}?index=${index}`;
    const checked = async () =>
      (await page(claimPath('multiple-claimants'))).querySelector<HTMLInputElement>(
        'input[name="multipleClaimants"]:checked'
      )?.value;

    it('is Done once the additional claimants are answered, there are no more, and the summary is continued from', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      await app.post(claimPath('claimant-cya'), {});
      expect(await aboutYouStatus()).toBe('In progress');
      expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'no' })).location).toBe(
        `${claimPath('claimant-cya')}?nav=1`
      );
      expect(storedClaim().additionalClaimantsConfirmed).toBe('YES');
      await app.post(claimPath('claimant-cya'), {});
      expect(await aboutYouStatus()).toBe('Done');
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
      expect(await aboutYouStatus()).toBe('In progress');
    });

    it('shows a No to more claimants back, and asks again once another claimant is added', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...WITH_JO, additionalClaimantsConfirmed: 'YES' });
      expect(await checked()).toBe('no');
      expect((await app.post(claimPath('multiple-claimants'), { multipleClaimants: 'yes' })).location).toBe(
        at('additional-claimant-type', 1)
      );
      expect(storedClaim().additionalClaimantsConfirmed).toBe('NO');
      expect(await checked()).toBeUndefined();
    });

    it("goes back from the claimants question to the lead claimant's text message page the first time it is asked", async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      expect(backLink(await page(claimPath('multiple-claimants')))?.split('?')[0]).toBe(
        claimPath('claimant-text-message')
      );
    });

    it("goes back from the claimants question asked again to the last additional claimant's text message page", async () => {
      app = await bootMakeAClaim();
      givenClaim({
        ...WITH_JO,
        additionalClaimants: [...WITH_JO.additionalClaimants, { id: 'two', value: { ...JO, firstName: 'Al' } }],
      });
      expect(backLink(await page(claimPath('multiple-claimants')))).toBe(at('additional-claimant-text-message', 1));
      expect(backLink(await page(`${claimPath('multiple-claimants')}?returnTo=claimant-cya`))).toBe(
        claimPath('claimant-cya')
      );
    });

    it('goes back to the summary from an additional claimant page opened from a Change link, still naming the claimant', async () => {
      app = await bootMakeAClaim();
      givenClaim(WITH_JO);
      expect(backLink(await page(at('additional-claimant-address')))).toBe(at('additional-claimant-name'));
      const document = await page(`${at('additional-claimant-address')}&returnTo=claimant-cya`);
      expect(backLink(document)).toBe(claimPath('claimant-cya'));
      expect(document.querySelector<HTMLInputElement>('input[name="additionalClaimant-addressLine1"]')?.value).toBe(
        '1 Low Road'
      );
    });
  });

  describe('the Back link of a page opened from a Change link', () => {
    it('goes to the summary the Change link came from, not the page before', async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      expect(backLink(await page(claimPath('claimant-name')))).not.toBe(claimPath('claimant-cya'));
      expect(backLink(await page(`${claimPath('claimant-name')}?returnTo=claimant-cya`))).toBe(
        claimPath('claimant-cya')
      );
    });

    it('goes to the final check your answers page when the change came from it', async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      expect(backLink(await page(`${claimPath('claimant-name')}?returnTo=check-your-answers`))).toBe(
        claimPath('check-your-answers')
      );
      expect(backLink(await page(`${claimPath('claimant-cya')}?returnTo=check-your-answers`))).toBe(
        claimPath('check-your-answers')
      );
    });

    it('goes to the defendants summary from a later defendant’s address', async () => {
      app = await bootMakeAClaim();
      givenClaim({ ...withDefendants(SAM, ALEX), defendantsConfirmed: 'YES' });
      expect(backLink(await page(`${claimPath('defendant-address')}?index=1`))).toBe(
        `${claimPath('defendant-name')}?index=1`
      );
      expect(backLink(await page(`${claimPath('defendant-address')}?index=1&returnTo=defendant-cya`))).toBe(
        claimPath('defendant-cya')
      );
    });

    it('goes to the summary from a page the change opened', async () => {
      app = await bootMakeAClaim();
      givenClaim(ABOUT_YOU);
      const opened = await app.post(`${claimPath('individual-or-organisation')}?returnTo=claimant-cya`, {
        individualOrOrganisation: 'ORGANISATION',
      });
      expect(backLink(await page(opened.location!))).toBe(claimPath('claimant-cya'));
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
      expect(backLink(document)).toBe(claimPath('claimant-cya'));
      expect(toggle(document)).toBe('?returnTo=claimant-cya&lang=cy');
      // An empty action posts back to the page's own address, query and all.
      expect(document.querySelector('form')?.getAttribute('action')).toBe('');
    });
  });
});

describe('Help with Fees for the claim fee', () => {
  const SIGNED = {
    statementOfTruth: ['contempt', 'belief'],
    statementOfTruthFullName: 'Billy Wright',
    statementOfTruthPosition: '',
  };
  const WITH_REFERENCE = {
    ...COMPLETE_CLAIM,
    helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
  };
  const card = (html: string) =>
    [...new JSDOM(html).window.document.querySelectorAll('.govuk-summary-card')].find(
      candidate => candidate.querySelector('.govuk-summary-card__title')?.textContent?.trim() === 'Help with fees'
    );

  it('shows the answer of a claimant who needs no help on the final check your answers page', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);

    const rows = text(card((await app.get(claimPath('check-your-answers'))).text)?.outerHTML ?? '');

    expect(rows).toContain('Do you need help paying the claim fee? I do not need help paying the fee');
    expect(rows).not.toContain('Help with Fees reference number');
    expect(rows).not.toContain('Have you already applied');
  });

  it('shows whether the claimant applied and the reference, each with a Change link back to check your answers', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);

    const html = (await app.get(claimPath('check-your-answers'))).text;
    const rows = text(card(html)?.outerHTML ?? '');

    expect(rows).toContain('Do you need help paying the claim fee? I need help paying the fee');
    expect(rows).toContain('Have you already applied for help with fees? Yes');
    expect(rows).toContain('Help with Fees reference number HWF-A1B-23C');
    const hrefs = [...(card(html)?.querySelectorAll('a') ?? [])].map(link => link.getAttribute('href'));
    expect(hrefs).toEqual([
      `${claimPath('do-you-need-help-paying-the-fee')}?returnTo=check-your-answers`,
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`,
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`,
    ]);
  });

  it('returns to check your answers after the reference is changed', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);

    const changed = await app.post(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`,
      {
        alreadyAppliedForHwf: 'yes',
        'alreadyAppliedForHwf.hwfReference': 'HWF-Z9Y-87X',
      }
    );

    expect(changed.location).toBe(claimPath('check-your-answers'));
    expect(storedClaim().helpWithFees.hwfReference).toBe('HWF-Z9Y-87X');
  });

  it('asks whether the claimant applied when a change to Yes needs it, then returns to check your answers', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);

    const changed = await app.post(`${claimPath('do-you-need-help-paying-the-fee')}?returnTo=check-your-answers`, {
      helpWithFeesNeeded: 'yes',
    });

    expect(changed.location).toBe(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`
    );
  });

  it('shows the page that says to apply when a change to not having applied needs it', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);

    const changed = await app.post(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`,
      { alreadyAppliedForHwf: 'no' }
    );

    expect(changed.location).toBe(
      `${claimPath('you-need-to-apply-for-help-with-your-claim-fee')}?returnTo=check-your-answers`
    );
  });

  it('takes no fee when a reference was given: the claim is submitted, not sent to pay', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);

    const submitted = await app.post(claimPath('check-your-answers'), SIGNED);

    expect(submitted.location).toBe(`/case/${CASE_REFERENCE}/claim-submitted`);
    expect(ccd.draftSaves.at(-1)).toMatchObject({
      event_data: {
        citizenPossessionClaim: {
          helpWithFees: { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
        },
      },
    });
    expect(ccd.submissions).toHaveLength(1);
    expect(ccd.cardPayments).toEqual([]);
  });

  it('shows the claim submitted page, with no payment taken or shown', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);
    await app.post(claimPath('check-your-answers'), SIGNED);

    const page = text((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).text);

    expect(page).toContain('Claim submitted');
    expect(page).toContain('1777-0276-0001-7761');
    expect(page).not.toContain('Payment summary');
    expect(page).not.toContain('Your payment was successful');
  });

  it('does not send the claimant to pay, from the pay page, the card payment or a second click on Submit', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);
    await app.post(claimPath('check-your-answers'), SIGNED);

    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect((await app.post(claimPath('check-your-answers'), SIGNED)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect(ccd.submissions).toHaveLength(1);
    expect(ccd.cardPayments).toEqual([]);
  });

  it('still sends a claimant who needs no help on to pay the claim fee', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);

    expect((await app.post(claimPath('check-your-answers'), SIGNED)).location).toBe(
      `/case/${CASE_REFERENCE}/pay-claim-fee`
    );
  });

  it('asks a claim started before Help with Fees was asked first for the answer, then returns to check your answers', async () => {
    app = await bootMakeAClaim();
    const { helpWithFees: _helpWithFees, ...startedBefore } = COMPLETE_CLAIM;
    givenClaim(startedBefore);

    expect((await app.get(claimPath('check-your-answers'))).location).toBe(
      `${claimPath('do-you-need-help-paying-the-fee')}?returnTo=check-your-answers`
    );
    const answered = await app.post(`${claimPath('do-you-need-help-paying-the-fee')}?returnTo=check-your-answers`, {
      helpWithFeesNeeded: 'no',
    });

    expect(answered.location).toBe(claimPath('check-your-answers'));
    expect(storedClaim().helpWithFees).toEqual({ needHwf: 'NO' });
    expect((await app.get(claimPath('check-your-answers'))).status).toBe(200);
  });

  it('refuses a reference not in the Help with Fees format when it is changed', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);

    const page = await app.post(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`,
      { alreadyAppliedForHwf: 'yes', 'alreadyAppliedForHwf.hwfReference': '12345' }
    );

    expect(page.status).toBe(400);
    expect(text(page.text)).toContain(
      'Enter your Help with Fees reference number in the correct format, for example HWF-A1B-23C'
    );
    expect(storedClaim().helpWithFees.hwfReference).toBe('HWF-A1B-23C');
  });

  it('links a reference pcs-api refuses as not in the Help with Fees format to the page that asks it', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);
    ccd.refuseSubmit = ['INVALID_FORMAT:helpWithFees.hwfReference'];

    const refused = await app.post(claimPath('check-your-answers'), SIGNED);
    const page = new JSDOM((await app.get(refused.location as string)).text).window.document;
    const link = page.querySelector<HTMLAnchorElement>('.govuk-error-summary__list a');

    expect(link?.textContent).toBe(
      'Your answer on ‘Have you already applied for help with fees?’ is not in the correct format. Check it and try again'
    );
    expect(link?.getAttribute('href')).toBe(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`
    );
  });

  it('refuses to submit a claim from a claimant who needs help but has not applied, and says which answer to change', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...COMPLETE_CLAIM, helpWithFees: { needHwf: 'YES', appliedForHwf: 'NO' } });

    expect((await app.get(claimPath('check-your-answers'))).location).toBe(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`
    );
    ccd.refuseSubmit = ['MUST_APPLY_FOR_HELP_WITH_FEES'];
    givenClaim(WITH_REFERENCE);
    const refused = await app.post(claimPath('check-your-answers'), SIGNED);
    expect(refused.location).toBe(`${claimPath('check-your-answers')}?submitError=MUST_APPLY_FOR_HELP_WITH_FEES`);

    const page = new JSDOM((await app.get(refused.location as string)).text).window.document;
    const link = page.querySelector<HTMLAnchorElement>('.govuk-error-summary__list a');
    expect(link?.textContent).toBe('You need to apply for Help with Fees before you can submit your claim');
    expect(link?.getAttribute('href')).toBe(
      `${claimPath('have-you-already-applied-for-help-with-fees')}?returnTo=check-your-answers`
    );
  });

  it('is not offered to pay on the claimant dashboard of a claim whose fee Help with Fees covers', async () => {
    app = await bootMakeAClaim();
    givenClaim(WITH_REFERENCE);
    await app.post(claimPath('check-your-answers'), SIGNED);

    const page = new JSDOM((await app.get(`/case/${CASE_REFERENCE}/claimant-dashboard`)).text).window.document;
    const links = [...page.querySelectorAll('a')].map(link => link.textContent?.trim());

    expect(links).not.toContain('Pay the claim fee');
    expect(links).toContain('View the claim');
  });

  it('is offered to pay on the claimant dashboard of a claim submitted without it', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('check-your-answers'), SIGNED);

    const page = new JSDOM((await app.get(`/case/${CASE_REFERENCE}/claimant-dashboard`)).text).window.document;

    expect([...page.querySelectorAll('a')].map(link => link.textContent?.trim())).toContain('Pay the claim fee');
  });
});
