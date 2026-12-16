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
import { payReturnPath, withGrounds } from './makeAClaimHarness';

const ALL_SECTION_CYAS = ['claimant-cya', 'defendant-cya', 'tenancy-cya', 'notice-cya', 'arrears-cya', 'situation-cya'];

/** Every question answered but the proof of rent arrears, and every section summary continued from. */
const ANSWERED_CLAIM = withGrounds(
  {
    confirmedSections: ALL_SECTION_CYAS,
    eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
    claimant: {
      clientClaimantType: 'INDIVIDUAL',
      firstName: 'Billy',
      lastName: 'Wright',
      address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
      emailAddress: 'pl-0001@example.test',
      contactByPhone: 'YES',
      phoneNumber: '07700900982',
      contactByText: 'NO',
    },
    hasAdditionalClaimants: 'NO',
    defendants: [
      {
        value: {
          nameKnown: 'YES',
          firstName: 'Brian',
          lastName: 'Springford',
          addressKnown: 'YES',
          addressSameAsPossession: 'YES',
        },
      },
    ],
    helpWithFees: { needHwf: 'NO' },
    additionalDefendants: 'NO',
    defendantsConfirmed: 'YES',
    tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
    tenancy_TenancyLicenceDate: '2018-01-15',
    tenancy_HasCopyOfTenancyLicence: 'NO',
    tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost in a flood',
    noticeServed: 'Yes',
    notice_NoticeType: 'NOTICE_SEEKING_POSSESSION',
    notice_ServiceMethods: ['PERSONALLY_HANDED'],
    notice_PersonName: 'Brad Dolan',
    notice_HandedOverDate: '2026-06-09',
    notice_PrivateLandlordAbleToUploadDocument: 'NO',
    notice_UnableToUploadReason: 'Lost',
    rentDetails_CurrentRent: '100000',
    rentDetails_Frequency: 'MONTHLY',
    rentArrears_ArrearsAtNoticeDate: '300000',
    rentArrears_Total: '300000',
    rentArrears_TotalDate: '2026-11-06',
    arrearsJudgmentWanted: 'NO',
    rentArrears_RecoveryAttemptDetails: 'Sent two letters',
    defendantCircumstancesInfo: '',
    claimantCircumstances: { claimantCircumstancesDetails: '' },
    defendantCircumstancesAnswered: 'YES',
    claimantCircumstancesAnswered: 'YES',
    otherDocuments: [],
    applicationWithClaim: 'NO',
    languageUsed: 'ENGLISH',
    additionalReasonsForPossession: { hasReasons: 'NO' },
  },
  { hasRentArrearsGrounds: 'YES', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'NO' }
);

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
  rentArrears_ProofType: 'UPLOAD_STATEMENT',
  rentArrears_StatementDocuments: STATEMENT_DOCUMENTS,
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

let app: TestApp;
afterEach(() => app?.close());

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
          statementOfTruth: { agreementClaimant: ['BELIEVE_TRUE'], fullNameParty: 'Billy Wright' },
          claimant: { firstName: 'Billy' },
        },
      },
    });
    expect(ccd.submissions[0]).toMatchObject({
      event: { id: 'citizenMakePossessionClaim' },
      data: { citizenPossessionClaim: { draftVersion: storedClaim().draftVersion } },
    });

    const payHtml = (await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).text;
    const pay = text(payHtml);
    expect(pay).toContain('Claim fee £404.00');
    expect(pay).not.toContain('Help with fees');
    const form = new JSDOM(payHtml).window.document.querySelector('main form');
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.getAttribute('action')).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee/start`);
    expect(form?.querySelector('input[name="_csrf"]')).not.toBeNull();
    expect(form?.querySelector('button')?.getAttribute('data-prevent-double-click')).toBe('true');
    const start = await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
    expect(start.location).toBe('https://card.payments.test/pay/1');
    expect(ccd.cardPayments).toEqual([
      expect.objectContaining({
        reference: '2026-1777027600017',
        amount: 404,
        returnUrl: expect.stringMatching(/^https:\/\/pcs\.test\/payment\/return\/claim-fee\/[0-9a-f-]{36}$/),
      }),
    ]);

    const back = await app.get(payReturnPath());
    expect(back.location).toBe(`/case/${CASE_REFERENCE}/claim-submitted?status=success`);
    const confirmation = text((await app.get(back.location as string)).text);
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
    for (const query of ['', '?status=success', '?status=pending']) {
      expect((await app.get(`/case/${CASE_REFERENCE}/claim-submitted${query}`)).location).toBe(
        `/case/${CASE_REFERENCE}/pay-claim-fee`
      );
    }

    ccd.cardPaymentStatus = 'Initiated';
    await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
    await app.get(payReturnPath());
    expect(await titleOf('')).toBe('Your payment is being processed');
    ccd.cardPaymentStatus = 'Success';
    expect(await titleOf('?status=pending')).toBe('Your payment was successful');
  });

  it('starts no payment when the pay start address is opened rather than the button pressed', async () => {
    app = await bootMakeAClaim();
    givenClaim(COMPLETE_CLAIM);
    await app.post(claimPath('check-your-answers'), {
      statementOfTruth: ['contempt', 'belief'],
      statementOfTruthFullName: 'Billy Wright',
      statementOfTruthPosition: '',
    });
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee/start`)).location).toBe(
      `/case/${CASE_REFERENCE}/pay-claim-fee`
    );
    expect(ccd.cardPayments).toEqual([]);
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
    const equalityCard = async (equality?: Record<string, unknown>) => {
      givenClaim({ ...COMPLETE_CLAIM, ...equality });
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

    it('offers a claimant who skipped the questions again, after one health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqHealthChecks = 0;
      const card = await equalityCard({ equalityQuestionsChoice: 'SKIP' });
      expect(card?.text).toContain('Not provided');
      expect(card?.change).toBe(`${claimPath('equality-and-diversity')}?returnTo=check-your-answers`);
      expect(ccd.pcqHealthChecks).toBe(1);
    });

    it('offers a claimant who left PCQ part way the questions again, after one health check', async () => {
      app = await bootMakeAClaim({ flags: FLAGS });
      ccd.pcqHealthChecks = 0;
      const card = await equalityCard({ pcqId: 'reserved' });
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
    givenClaim(
      withGrounds(
        {
          ...COMPLETE_CLAIM,
          eligibility: { ...COMPLETE_CLAIM.eligibility, legislativeCountry: 'Wales' },
          claimant: { ...COMPLETE_CLAIM.claimant },
          hasAdditionalClaimants: 'YES',
          additionalClaimants: [
            {
              id: 'one',
              value: {
                claimantType: 'INDIVIDUAL',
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
          occupationLicenceDetailsWales: {
            occupationLicenceTypeWales: 'STANDARD_CONTRACT',
            licenceStartDate: '2022-09-27',
            hasCopyOfLicence: 'NO',
            reasonsForNoLicenceDocuments: 'Lost',
          },
          walesDocs_HasEnergyPerformanceCertificate: 'NO',
          walesDocs_NoEpcReason: 'Not issued',
          walesDocs_HasGasSafetyReport: 'NO',
          walesDocs_NoGasReportReason: 'No gas supply',
          walesDocs_HasElectricalInstallationConditionReport: 'NO',
          walesDocs_NoEicrReason: 'Not inspected',
          welshCompliance: { ...WALES_LANDLORD_ANSWERS },
          noticeServed: undefined,
          walesNoticeServed: 'Yes',
          notice_NoticeType: undefined,
          walesTypeOfNoticeServed: 'Form RHW20',
          documentsYouveUploaded: ['NOTICE_SERVED'],
          confirmedSections: [...ALL_SECTION_CYAS, 'wales-documents-cya'],
        },
        { hasRentArrearsGrounds: 'YES', walesDiscretionaryGrounds: ['RENT_ARREARS_S157'] }
      )
    );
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

describe('the final check your answers page, submit and pay', () => {
  const SUBMITTABLE = COMPLETE_CLAIM;
  const SIGNED = {
    statementOfTruth: ['contempt', 'belief'],
    statementOfTruthFullName: 'Billy Wright',
    statementOfTruthPosition: '',
  };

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
        tenancy_HasCopyOfTenancyLicence: 'YES',
        tenancy_ReasonsForNoTenancyLicenceDocuments: undefined,
        tenancy_TenancyLicenceDocuments: [
          { id: 'd1', value: { document_filename: 'agreement.pdf', document_url: 'u', document_binary_url: 'b' } },
        ],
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
        notice_ServiceMethods: ['FIRST_CLASS_POST'],
        notice_PostedDate: '2026-05-12',
        notice_PrivateLandlordAbleToUploadDocument: 'YES',
        notice_Documents: [
          { id: 'n1', value: { document_filename: 'notice.pdf', document_url: 'u', document_binary_url: 'b' } },
        ],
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
          { value: { nameKnown: 'YES', firstName: 'Jo', lastName: 'Bloggs', addressSameAsPossession: 'YES' } },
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

  it('shows each answer pcs-api refused at submit, linked to the page that asks it', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    ccd.refuseSubmit = ['REQUIRED:claimant.address', 'REQUIRED:plAssuredReasons_Ground14'];
    const refused = await app.post(claimPath('check-your-answers'), SIGNED);
    expect(refused.location).toBe(
      `${claimPath('check-your-answers')}?submitError=${encodeURIComponent('REQUIRED:claimant.address,REQUIRED:plAssuredReasons_Ground14')}`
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

  it('shows a date pcs-api refused as not in the past with the message of the page that asks it', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    ccd.refuseSubmit = ['NOT_IN_PAST:notice_PostedDate', 'NOT_IN_PAST:tenancy_TenancyLicenceDate'];
    const refused = await app.post(claimPath('check-your-answers'), SIGNED);
    const page = new JSDOM((await app.get(refused.location as string)).text).window.document;
    const links = [...page.querySelectorAll('.govuk-error-summary a')].map(link => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);
    expect(links).toEqual([
      [
        'The date the notice was posted must be today or in the past',
        `${claimPath('notice-method')}?returnTo=check-your-answers`,
      ],
      [
        'The date the tenancy or licence began must be today or in the past',
        `${claimPath('tenancy-start-date')}?returnTo=check-your-answers`,
      ],
    ]);
  });

  it('keeps the statement of truth on Save for later', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    await app.post(claimPath('check-your-answers'), { ...SIGNED, action: 'saveForLater' });
    expect(storedClaim().statementOfTruth).toMatchObject({
      agreementClaimant: ['BELIEVE_TRUE'],
      fullNameParty: 'Billy Wright',
    });
    expect(ccd.submissions).toEqual([]);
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

  describe('back from GOV.UK Pay', () => {
    const FEE = { serviceRequestReference: 'SR-1', feeAmount: '40400' };
    const SUBMITTED = 'PENDING_CASE_ISSUED';

    it('shows the claim submitted once the card payment went through, and never offers the fee again', async () => {
      app = await bootMakeAClaim();
      givenClaim({}, SUBMITTED, FEE);
      await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
      const back = await app.get(payReturnPath());
      expect(back.location).toBe(`/case/${CASE_REFERENCE}/claim-submitted?status=success`);
      const page = text((await app.get(back.location as string)).text);
      expect(page).toContain('Your payment was successful');
      expect(page).toContain('1777-0276-0001-7761');
      expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
        `/case/${CASE_REFERENCE}/claim-submitted`
      );
    });

    it.each([`/case/${CASE_REFERENCE}/pay-claim-fee`, `/case/${CASE_REFERENCE}/claim-submitted?status=success`])(
      'does not show %s to a user who did not make the claim',
      async path => {
        app = await bootMakeAClaim();
        givenClaim({}, 'CASE_ISSUED', FEE);
        ccd.storedCaseIsTheirs = false;

        expect((await app.get(path)).status).toBe(404);
      }
    );

    it('starts no payment for a user who did not make the claim', async () => {
      app = await bootMakeAClaim();
      givenClaim({}, 'CASE_ISSUED', FEE);
      ccd.storedCaseIsTheirs = false;

      expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).status).toBe(404);
      expect(ccd.cardPayments).toEqual([]);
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
      givenClaim({}, SUBMITTED, FEE);
      ccd.cardPaymentStatus = 'Initiated';
      await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
      const back = await app.get(payReturnPath());
      expect(back.location).toBe(`/case/${CASE_REFERENCE}/claim-submitted?status=pending`);
      expect(text((await app.get(back.location as string)).text)).toContain('Your payment is being processed');
      expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
        `/case/${CASE_REFERENCE}/claim-submitted`
      );
      expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).location).toBe(
        `/case/${CASE_REFERENCE}/claim-submitted`
      );
      expect(ccd.cardPayments).toHaveLength(1);
    });

    describe('with a payment started and not come back from', () => {
      const OPEN_FOR_MS = 90 * 60 * 1000;
      const startedAt = Date.parse('2026-12-16T10:00:00Z');
      let now: jest.SpyInstance<number, []>;
      beforeEach(() => {
        now = jest.spyOn(Date, 'now').mockReturnValue(startedAt);
      });
      afterEach(() => now.mockRestore());

      it('treats it as being processed, and starts no other, for as long as GOV.UK Pay keeps it open', async () => {
        app = await bootMakeAClaim();
        givenClaim({}, SUBMITTED, FEE);
        await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
        expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
          `/case/${CASE_REFERENCE}/claim-submitted`
        );
        expect(text((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).text)).toContain(
          'Your payment is being processed'
        );
        expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).location).toBe(
          `/case/${CASE_REFERENCE}/claim-submitted`
        );
        expect(ccd.cardPayments).toHaveLength(1);

        now.mockReturnValue(startedAt + OPEN_FOR_MS);
        expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).status).toBe(200);
        expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).location).toBe(
          'https://card.payments.test/pay/1'
        );
        expect(ccd.cardPayments).toHaveLength(2);
      });

      it.each([
        ['the earlier one first', [0, 1]],
        ['the later one first', [1, 0]],
      ])('matches each of two payments in flight to its own return, %s', async (_order, returns) => {
        app = await bootMakeAClaim();
        givenClaim({}, SUBMITTED, FEE);
        await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
        now.mockReturnValue(startedAt + OPEN_FOR_MS);
        await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
        expect(ccd.cardPayments).toHaveLength(2);
        // The earlier payment, RC-1111, was cancelled; the later one, RC-1112, went through.
        ccd.cardPaymentStatuses = { 'internal-earlier': 'Cancelled' };
        const internalReferences = ['internal-earlier', 'internal-1'];
        for (const index of returns) {
          await app.get(payReturnPath(internalReferences[index], index));
        }
        const submitted = text((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).text);
        expect(submitted).toContain('Your payment was successful');
        expect(submitted).toContain('Your payment reference number is RC-1112');
        expect(submitted).not.toContain('RC-1111');
        expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
          `/case/${CASE_REFERENCE}/claim-submitted`
        );
      });
    });

    it('treats a payment whose status cannot be read as being processed, and starts no other', async () => {
      app = await bootMakeAClaim();
      givenClaim({}, SUBMITTED, FEE);
      await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
      ccd.cardPaymentStatusFails = true;
      await app.get(payReturnPath());
      expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
        `/case/${CASE_REFERENCE}/claim-submitted`
      );
      expect(text((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).text)).toContain(
        'Your payment is being processed'
      );
      expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).location).toBe(
        `/case/${CASE_REFERENCE}/claim-submitted`
      );
      expect(ccd.cardPayments).toHaveLength(1);
    });

    it('shows the payment reference as text, not markup', async () => {
      app = await bootMakeAClaim();
      givenClaim({}, SUBMITTED, FEE);
      ccd.cardPaymentReference = '<b>RC-1</b>';
      await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
      await app.get(payReturnPath());
      const page = new JSDOM((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).text).window.document;
      const reference = [...page.querySelectorAll('p.govuk-body')].find(p =>
        p.textContent?.includes('payment reference')
      );
      expect(reference?.querySelector('strong')?.textContent).toBe('<b>RC-1</b>');
      expect(reference?.querySelector('b')).toBeNull();
    });

    it.each(['Failed', 'Error', 'Cancelled'])(
      'offers the payment again after a payment that came back %s',
      async status => {
        app = await bootMakeAClaim();
        givenClaim({}, SUBMITTED, FEE);
        ccd.cardPaymentStatus = status;
        await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
        await app.get(payReturnPath());
        expect((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).location).toBe(
          `/case/${CASE_REFERENCE}/pay-claim-fee?payment=failed`
        );
        const pay = await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee?payment=failed`);
        expect(pay.status).toBe(200);
        expect(text(pay.text)).toContain('Your payment was not successful. You have not been charged. Try again.');
      }
    );

    it('offers the payment again after a declined card', async () => {
      app = await bootMakeAClaim();
      givenClaim({}, SUBMITTED, FEE);
      ccd.cardPaymentStatus = 'Failed';
      await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
      const back = await app.get(payReturnPath());
      expect(back.location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee?payment=failed`);
      const page = text((await app.get(back.location as string)).text);
      expect(page).toContain('Your payment was not successful');
      expect(page).toContain('Pay your claim fee');
    });
  });

  it('does not take a claim pcs-api asked to be paid for as paid when it does not say what the fee is', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE);
    ccd.submitWithoutFee = true;
    expect((await app.post(claimPath('check-your-answers'), SIGNED)).location).toBe(
      `/case/${CASE_REFERENCE}/pay-claim-fee`
    );
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).status).toBe(503);
    expect((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).location).toBe(
      `/case/${CASE_REFERENCE}/pay-claim-fee`
    );
    expect(ccd.cardPayments).toEqual([]);
  });

  it('shows the error page, not the claim fee, when a journey page fails for another reason', async () => {
    app = await bootMakeAClaim();
    givenClaim(SUBMITTABLE, 'PENDING_CASE_ISSUED');
    ccd.eventStartFails = 500;
    const response = await app.get(claimPath('task-list'));
    expect(response.location).toBeUndefined();
    expect(response.status).toBe(500);
  });

  it('owes nothing on a claim with a Help with Fees reference, even when the case also shows a fee', async () => {
    app = await bootMakeAClaim();
    givenClaim({}, 'CASE_ISSUED', {
      serviceRequestReference: 'SR-1',
      feeAmount: '40400',
      helpWithFeesReference: 'HWF-A1B-23C',
    });
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect((await app.get(`/case/${CASE_REFERENCE}/claim-submitted`)).status).toBe(200);
    expect(ccd.cardPayments).toEqual([]);
  });

  it('never starts a second payment for a claim already paid', async () => {
    app = await bootMakeAClaim();
    givenClaim({}, 'CASE_ISSUED', { serviceRequestReference: 'SR-1', feeAmount: '40400', paymentStatus: 'PAID' });
    expect((await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`)).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).location).toBe(
      `/case/${CASE_REFERENCE}/claim-submitted`
    );
    expect(ccd.cardPayments).toEqual([]);
  });
});

describe('build observation fixes', () => {
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;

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
      statementOfTruth: {
        agreementClaimant: ['BELIEVE_TRUE'],
        fullNameParty: 'Billy Wright',
        positionParty: 'Director',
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

  it('explains a declined card apart from other failed payments', async () => {
    app = await bootMakeAClaim();
    givenClaim({}, 'PENDING_CASE_ISSUED', { serviceRequestReference: 'SR-1', feeAmount: '40400' });
    ccd.cardPaymentStatus = 'Declined';
    await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {});
    const back = await app.get(payReturnPath());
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

  it('shows no payment problem for a payment query it does not know', async () => {
    app = await bootMakeAClaim();
    givenClaim({}, 'PENDING_CASE_ISSUED', { serviceRequestReference: 'SR-1', feeAmount: '40400' });
    const shown = await page(`/case/${CASE_REFERENCE}/pay-claim-fee?payment=constructor`);
    expect(shown.title).not.toMatch(/^Error: /);
    expect(shown.querySelector('.govuk-error-summary')).toBeNull();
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

  it.each([
    ['on the way through the claim', ''],
    ['from check your answers', '?returnTo=check-your-answers'],
  ])(
    'owes the fee after a change to not needing help %s, dropping the application and the reference',
    async (_from, returnTo) => {
      app = await bootMakeAClaim();
      givenClaim(WITH_REFERENCE);

      await app.post(`${claimPath('do-you-need-help-paying-the-fee')}${returnTo}`, { helpWithFeesNeeded: 'no' });
      expect(storedClaim().helpWithFees).toEqual({ needHwf: 'NO' });

      const submitted = await app.post(claimPath('check-your-answers'), SIGNED);
      expect(submitted.location).toBe(`/case/${CASE_REFERENCE}/pay-claim-fee`);
      expect(ccd.draftSaves.at(-1)).toMatchObject({
        event_data: { citizenPossessionClaim: { helpWithFees: { needHwf: 'NO' } } },
      });
      expect(ccd.draftSaves.at(-1)?.event_data).not.toHaveProperty('citizenPossessionClaim.helpWithFees.hwfReference');
      const pay = await app.get(`/case/${CASE_REFERENCE}/pay-claim-fee`);
      expect(pay.status).toBe(200);
      expect(text(pay.text)).toContain('£404.00');
    }
  );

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
    expect((await app.post(`/case/${CASE_REFERENCE}/pay-claim-fee/start`, {})).location).toBe(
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
});
