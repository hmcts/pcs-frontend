/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';
import { groundsOf, withGrounds } from './makeAClaimHarness';

/**
 * A claim for a property in Wales: the occupation contract (HDPI-10224), the mandatory documents and where a claim
 * cannot continue (HDPI-10294), and the grounds for possession (HDPI-10295).
 */
const ELIGIBILITY = { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' };

/** The answers before the tenancy section, as a claimant who has done those tasks has them. */
const ANSWERED_CLAIM = {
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
  additionalDefendants: 'NO',
  defendantsConfirmed: 'YES',
};

const STATEMENT_DOCUMENTS = [{ value: { document: { document_filename: 'statement.pdf' } } }];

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
    expect(storedClaim().occupationLicenceDetailsWales).toEqual({ occupationLicenceTypeWales: 'STANDARD_CONTRACT' });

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
    expect(storedClaim().occupationLicenceDetailsWales.licenceStartDate).toBe('2022-09-27');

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
    expect(storedClaim().occupationLicenceDetailsWales).toEqual({
      occupationLicenceTypeWales: 'STANDARD_CONTRACT',
      licenceStartDate: '2022-09-27',
      hasCopyOfLicence: 'NO',
      reasonsForNoLicenceDocuments: 'Lost in a flood',
    });
  });

  it('shows the occupation contract answers, not the tenancy ones, on the summary', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ANSWERED_CLAIM,
      eligibility: WALES_ELIGIBILITY,
      occupationLicenceDetailsWales: {
        occupationLicenceTypeWales: 'OTHER',
        otherLicenceTypeDetails: 'Supported standard contract',
        licenceStartDate: '2022-09-27',
        hasCopyOfLicence: 'NO',
        reasonsForNoLicenceDocuments: 'Lost in a flood',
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
    occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' },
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
    givenClaim({ ...WALES_CLAIM, welshCompliance: { writtenTermsServed: 'YES', writtenTermsAvailable: 'YES' } });
    const upload = text((await app.get(claimPath('upload-written-terms'))).text);
    expect(upload).toContain("For example, 'written terms - 15 Garden Drive'");
    expect(upload).not.toContain('Receipt of payment');
  });

  it('lists the grounds on check your answers in the order the grounds page shows them', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...WALES_CLAIM },
        {
          // pcs-api returns the chosen grounds in any order.
          walesDiscretionaryGrounds: [
            'ESTATE_MANAGEMENT_GROUNDS_S160',
            'ANTISOCIAL_BEHAVIOUR_S157',
            'RENT_ARREARS_S157',
          ],
          walesEstateManagementGrounds: ['BUILDING_WORKS'],
          walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
          otherGrounds: ['OTHER'],
          otherGroundsDetails: 'Subletting',
        }
      )
    );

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
    givenClaim({ ...WALES_CLAIM, welshCompliance: { ...WALES_CLAIM.welshCompliance, writtenTermsServed: 'YES' } });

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
    expect(storedClaim().welshCompliance.writtenTermsService).toMatchObject({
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
    givenClaim(withGrounds({ ...WALES_CLAIM }, { walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] }));
    const notServed = {
      energyPerformanceServed: 'no',
      'energyPerformanceServed.noEnergyPerformanceServedReason': 'Not issued',
    };
    expect((await app.post(claimPath('epc-served'), notServed)).location).toMatch(toStep('gas-safety-available'));

    givenClaim(withGrounds({ ...WALES_CLAIM }, { walesMandatoryGrounds: ['LANDLORD_NOTICE_PERIODIC_S178'] }));
    expect((await app.post(claimPath('epc-served'), notServed)).location).toBe(
      `${claimPath('cannot-continue')}?reason=MANDATORY_DOCUMENT_MISSING&from=epc-served`
    );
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
    givenClaim({ ...WALES_CLAIM, walesNoticeServed: 'Yes' });

    expect(text((await app.get(claimPath('wales-notice-type'))).text)).toContain('For example, Form RHW20');
    expect((await app.post(claimPath('wales-notice-type'), { walesNoticeType: 'Form RHW20' })).location).toMatch(
      toStep('notice-method')
    );
    expect(storedClaim().walesTypeOfNoticeServed).toBe('Form RHW20');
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
    givenClaim({ ...WALES_CLAIM, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' } });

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
    givenClaim({ ...WALES_CLAIM, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' } });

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
    expect(storedClaim()).toMatchObject({
      walesDocs_HasEnergyPerformanceCertificate: 'YES',
      walesDocs_HasGasSafetyReport: 'NO',
      walesDocs_NoGasReportReason: 'No gas at the property',
      walesDocs_HasElectricalInstallationConditionReport: 'YES',
    });
    expect(storedClaim().walesDocs_EnergyPerformance).toBeUndefined();
  });

  it('shows the required documents on their own summary, apart from the tenancy', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        {
          ...WALES_CLAIM,
          occupationLicenceDetailsWales: {
            occupationLicenceTypeWales: 'STANDARD_CONTRACT',
            licenceStartDate: '2022-09-27',
            hasCopyOfLicence: 'NO',
            reasonsForNoLicenceDocuments: 'Lost',
          },
          walesDocs_HasEnergyPerformanceCertificate: 'NO',
          walesDocs_NoEpcReason: 'Not issued',
          walesDocs_HasGasSafetyReport: 'YES',
          walesDocs_GasSafetyReport: STATEMENT_DOCUMENTS.map(({ value }) => ({ value: value.document })),
        },
        { hasRentArrearsGrounds: 'NO', walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] }
      )
    );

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
      occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' },
      welshCompliance: {
        writtenTermsServed: 'YES',
        writtenTermsService: { methods: ['EMAIL'], emailedTo: 'holder@example.com', emailedDate: '2022-09-20' },
        energyPerformanceServed: 'YES',
        energyPerformanceService: { methods: ['DELIVERED_PERMITTED_PLACE'], deliveredDate: '2022-09-21' },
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

  it('asks which documents were uploaded, keeping only the documents it lists', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    const checklist = await page(claimPath('uploaded-documents'));
    expect(checklist.querySelectorAll('input[name="uploadedDocumentChecklist"]')).toHaveLength(7);
    await app.post(claimPath('uploaded-documents'), {
      uploadedDocumentChecklist: ['NOTICE_SERVED', 'DEPOSIT_SCHEME', 'NOT_A_DOCUMENT'],
    });
    expect(storedClaim().documentsYouveUploaded).toEqual(['NOTICE_SERVED', 'DEPOSIT_SCHEME']);
  });

  it('lists the Wales grounds, discretionary first, in place of the England ones', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' } });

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
    givenClaim({ ...WALES_CLAIM, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' } });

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
    givenClaim({ ...WALES_CLAIM, occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT' } });

    const saved = await app.post(claimPath('wales-grounds'), {
      walesDiscretionaryGrounds: ['RENT_ARREARS_S157', 'ESTATE_MANAGEMENT_GROUNDS_S160'],
      'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['BUILDING_WORKS'],
      walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181', 'LANDLORD_BREAK_CLAUSE_S199'],
    });
    expect(saved.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(groundsOf(storedClaim())).toMatchObject({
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
    ).toBe(`${claimPath('ground-reason')}?ground=SERIOUS_ARREARS_PERIODIC_S181`);
    expect(
      (
        await app.post(`${claimPath('ground-reason')}?ground=SERIOUS_ARREARS_PERIODIC_S181`, {
          groundReason: 'Seriously in arrears',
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
    expect(groundsOf(storedClaim()).walesGroundReasons).toEqual([
      expect.objectContaining({ value: { ground: 'BUILDING_WORKS', reason: 'Building works' } }),
      expect.objectContaining({ value: { ground: 'SERIOUS_ARREARS_PERIODIC_S181', reason: 'Seriously in arrears' } }),
      expect.objectContaining({ value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break clause used' } }),
    ]);
    expect(groundsOf(storedClaim()).groundReasons).toBeUndefined();
  });

  it('shows the rent arrears task for a Wales rent arrears ground, and not for the other grounds', async () => {
    app = await bootMakeAClaim();
    const tasks = async () => text((await app.get(claimPath('task-list'))).text);
    givenClaim(
      withGrounds(
        { ...WALES_CLAIM },
        { hasRentArrearsGrounds: 'YES', walesMandatoryGrounds: ['SERIOUS_ARREARS_FIXED_TERM_S187'] }
      )
    );
    expect(await tasks()).toContain('Proof of rent arrears');
    givenClaim(
      withGrounds(
        { ...WALES_CLAIM },
        { hasRentArrearsGrounds: 'NO', walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'] }
      )
    );
    expect(await tasks()).not.toContain('Proof of rent arrears');
  });
});

describe('grounds for possession on an Other occupation contract in Wales', () => {
  const OTHER = {
    eligibility: ELIGIBILITY,
    tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
    tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
    tenancy_TenancyLicenceDate: '2018-01-15',
    tenancy_HasCopyOfTenancyLicence: 'NO',
  };
  const WALES_OTHER = {
    eligibility: { ...ELIGIBILITY, legislativeCountry: 'Wales' },
    occupationLicenceDetailsWales: {
      occupationLicenceTypeWales: 'OTHER',
      otherLicenceTypeDetails: 'Licence to occupy',
      licenceStartDate: '2018-01-15',
      hasCopyOfLicence: 'NO',
    },
    walesDocs_HasElectricalInstallationConditionReport: 'NO',
  };

  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const labelsIn = (document: Document) =>
    [...document.querySelectorAll('.govuk-checkboxes__label')].map(label => label.textContent?.trim());

  it.each([
    ['England', OTHER],
    ['Wales', WALES_OTHER],
  ])('shows the five grounds and no assured or Welsh grounds in %s (AC36, AC37, AC26)', async (_country, claim) => {
    app = await bootMakeAClaim();
    givenClaim(claim);
    const grounds = await page(claimPath('other-tenancy-grounds'));
    expect(grounds.title).toMatch(/^What are your grounds for possession\?/);
    expect(grounds.querySelector('h1')?.textContent?.trim()).toBe('What are your grounds for possession?');
    expect(text(grounds.body.innerHTML)).toContain('Select all that apply');
    expect(labelsIn(grounds)).toEqual([
      'Rent arrears',
      'Antisocial behaviour',
      'Breach of the tenancy',
      'Absolute grounds',
      'Other',
    ]);
    expect(grounds.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(0);
    expect(grounds.querySelectorAll('textarea')).toHaveLength(0);
    expect(text(grounds.body.innerHTML)).not.toContain('Mandatory grounds');
    expect(buttons(grounds.body.innerHTML)).toContain('Save and continue');
    expect(text((await app.post(claimPath('other-tenancy-grounds'), {})).text)).toContain(
      'Select at least one ground for possession'
    );
  });

  it('goes to the Welsh short list after Rent Smart Wales on an Other contract', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_OTHER);
    const answered = await app.post(claimPath('rent-smart-wales'), {
      rentSmartWalesLicensed: 'yes',
      'rentSmartWalesLicensed.landlordRegistrationNumber': 'RN1',
    });
    expect(answered.location).toMatch(new RegExp(`^${claimPath('other-tenancy-grounds')}`));
  });

  it.each([
    ['RENT_ARREARS', true],
    ['ANTI_SOCIAL', false],
    ['BREACH_OF_THE_TENANCY', false],
    ['ABSOLUTE_GROUNDS', false],
    ['OTHER', false],
  ])('shows Proof of rent arrears for %s only with Rent arrears (AC39, AC28): %s', async (ground, shown) => {
    app = await bootMakeAClaim();
    givenClaim(WALES_OTHER);
    await app.post(claimPath('other-tenancy-grounds'), { otherTenancyGrounds: [ground] });
    const tasks = text((await app.get(claimPath('task-list'))).text);
    expect(tasks.includes('Proof of rent arrears')).toBe(shown);
  });

  it('shows the saved grounds and reasons again (AC45, AC35)', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...WALES_OTHER },
        {
          otherTenancyGrounds: ['BREACH_OF_THE_TENANCY', 'OTHER'],
          otherTenancyGroundReasons: [
            { id: 'a', value: { ground: 'BREACH_OF_THE_TENANCY', reason: 'Pets kept against the agreement' } },
            { id: 'b', value: { ground: 'OTHER', reason: 'Unlicensed occupier' } },
          ],
        }
      )
    );
    const grounds = await page(claimPath('other-tenancy-grounds'));
    expect(
      [...grounds.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['BREACH_OF_THE_TENANCY', 'OTHER']);
    const breach = await page(`${claimPath('ground-reason')}?ground=BREACH_OF_THE_TENANCY`);
    expect((breach.querySelector('textarea[name="groundReason"]') as HTMLTextAreaElement)?.value).toBe(
      'Pets kept against the agreement'
    );
    const other = await page(`${claimPath('ground-reason')}?ground=OTHER`);
    expect((other.querySelector('textarea[name="groundReason"]') as HTMLTextAreaElement)?.value).toBe(
      'Unlicensed occupier'
    );
  });
});

describe('grounds for possession on a secure or standard contract in Wales', () => {
  const WALES = {
    eligibility: { ...ELIGIBILITY, legislativeCountry: 'Wales' },
    occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'STANDARD_CONTRACT', licenceStartDate: '2018-01-15' },
  };
  const SECURE = {
    ...WALES,
    occupationLicenceDetailsWales: {
      ...WALES.occupationLicenceDetailsWales,
      occupationLicenceTypeWales: 'SECURE_CONTRACT',
    },
  };
  const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
  const labelsIn = (fieldset: Element | null | undefined) =>
    [
      ...(fieldset?.querySelectorAll(
        ':scope > .govuk-checkboxes > .govuk-checkboxes__item > .govuk-checkboxes__label'
      ) ?? []),
    ].map(label => label.textContent?.trim());

  it('offers only four mandatory grounds on a secure contract (AC04, AC22)', async () => {
    app = await bootMakeAClaim();
    givenClaim(SECURE);
    const grounds = await page(claimPath('wales-grounds'));
    const mandatory = [...grounds.querySelectorAll('fieldset')].find(
      fieldset => fieldset.querySelector('legend')?.textContent?.trim() === 'Mandatory grounds'
    );
    expect(labelsIn(mandatory)).toEqual([
      'Failure to give up possession on date specified in contract-holder’s notice (section 170)',
      'Landlord’s notice in connection with end of fixed term given (section 186)',
      'Failure to give up possession on date specified in contract-holder’s break clause notice (section 191)',
      'Notice given under a landlord’s break clause (section 199)',
    ]);
    const body = text(grounds.body.innerHTML);
    expect(body).not.toContain('(section 173/178)');
    expect(body).not.toContain('(section 181)');
    expect(body).not.toContain('(section 187)');
    expect(body).not.toContain('paragraph 25B(2) of Schedule 12');
  });

  it('refuses a mandatory ground a secure contract does not offer, from a page left open before the contract changed', async () => {
    app = await bootMakeAClaim();
    givenClaim(SECURE);
    const refused = await app.post(claimPath('wales-grounds'), {
      walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'],
    });
    expect(refused.location).toBeUndefined();
    expect(text(refused.text)).toContain('Select at least one ground for possession');
    expect(groundsOf(storedClaim())?.walesMandatoryGrounds).toBeUndefined();
  });

  it.each([
    ['a standard contract', WALES],
    ['a secure contract', SECURE],
  ])('reveals the estate management grounds under section 160 on %s, and needs one (AC23)', async (_type, claim) => {
    app = await bootMakeAClaim();
    givenClaim(claim);
    const grounds = await page(claimPath('wales-grounds'));
    const estate = [...grounds.querySelectorAll('fieldset')].find(
      fieldset => fieldset.querySelector('legend')?.textContent?.trim() === 'Estate management grounds'
    );
    expect(estate?.closest('.govuk-checkboxes__conditional')?.id).toBe(
      grounds.querySelector('input[value="ESTATE_MANAGEMENT_GROUNDS_S160"]')?.getAttribute('data-aria-controls')
    );
    expect(labelsIn(estate)).toEqual([
      'Building works (ground A)',
      'Redevelopment schemes (ground B)',
      'Charities (ground C)',
      'Dwelling suitable for disabled people (ground D)',
      'Housing associations and housing trusts: people difficult to house (ground E)',
      'Groups of dwellings for people with special needs (ground F)',
      'Reserve successors (ground G)',
      'Joint contract-holders (ground H)',
      'Other estate management reasons (ground I)',
    ]);
    expect(estate?.querySelectorAll('input:checked')).toHaveLength(0);
    expect(
      text(
        (await app.post(claimPath('wales-grounds'), { walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'] }))
          .text
      )
    ).toContain('Select at least one estate management ground');
  });

  it('asks a reason for each estate management ground in place of section 160, then shows them (AC24, AC25, AC12)', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES);
    const saved = await app.post(claimPath('wales-grounds'), {
      walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
      'walesDiscretionaryGrounds.walesEstateManagementGrounds': ['RESERVE_SUCCESSORS', 'BUILDING_WORKS'],
      walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
    });
    expect(saved.location).toBe(`${claimPath('ground-reason')}?nav=1`);
    expect(groundsOf(storedClaim()).walesEstateManagementGrounds).toEqual(['RESERVE_SUCCESSORS', 'BUILDING_WORKS']);
    const first = await page(claimPath('ground-reason'));
    expect(first.querySelector('h1')?.textContent?.trim()).toBe(
      'Why are you making a claim for possession under Building works (ground A)?'
    );
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=BUILDING_WORKS`, { groundReason: 'Works' })).location
    ).toBe(`${claimPath('ground-reason')}?ground=RESERVE_SUCCESSORS`);
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=RESERVE_SUCCESSORS`, { groundReason: 'Successor' }))
        .location
    ).toBe(`${claimPath('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`);
    expect(
      (await app.post(`${claimPath('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`, { groundReason: 'Break' }))
        .location
    ).toMatch(new RegExp(`^${claimPath('tenancy-cya')}`));
    expect((await app.get(`${claimPath('ground-reason')}?ground=ESTATE_MANAGEMENT_GROUNDS_S160`)).location).toBe(
      `${claimPath('ground-reason')}?ground=BUILDING_WORKS`
    );

    const summary = await page(claimPath('tenancy-cya'));
    const rows = [...summary.querySelectorAll('.govuk-summary-list__row')].map(row => ({
      key: row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
      value: [...(row.querySelector('.govuk-summary-list__value')?.childNodes ?? [])]
        .map(node => node.textContent?.trim())
        .filter(Boolean),
    }));
    expect(rows.find(row => row.key === 'What are your grounds for possession?')?.value).toEqual([
      'Estate management grounds (section 160)',
      'Building works (ground A)',
      'Reserve successors (ground G)',
      'Notice given under a landlord’s break clause (section 199)',
    ]);
    expect(rows.map(row => row.key).filter(key => key?.startsWith('Why are you making'))).toEqual([
      'Why are you making a claim for possession under Building works (ground A)?',
      'Why are you making a claim for possession under Reserve successors (ground G)?',
      'Why are you making a claim for possession under Notice given under a landlord’s break clause (section 199)?',
    ]);
  });

  it('shows the saved estate management grounds again (AC17)', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...WALES },
        {
          walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
          walesEstateManagementGrounds: ['BUILDING_WORKS'],
        }
      )
    );
    const grounds = await page(claimPath('wales-grounds'));
    expect(
      [...grounds.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.getAttribute('value'))
    ).toEqual(['ESTATE_MANAGEMENT_GROUNDS_S160', 'BUILDING_WORKS']);
  });

  it('deletes the estate management grounds and their reasons when section 160 is unticked (AC31)', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...WALES },
        {
          walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
          walesEstateManagementGrounds: ['BUILDING_WORKS'],
          walesGroundReasons: [{ id: 'a', value: { ground: 'BUILDING_WORKS', reason: 'Works' } }],
        }
      )
    );
    await app.post(claimPath('wales-grounds'), { walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'] });
    expect(groundsOf(storedClaim()).walesEstateManagementGrounds ?? []).toEqual([]);
    expect(groundsOf(storedClaim()).walesGroundReasons).toBeUndefined();
  });

  it('deletes the grounds a secure contract does not offer on changing from a standard contract (AC34)', async () => {
    app = await bootMakeAClaim();
    givenClaim(
      withGrounds(
        { ...WALES, rentDetails_CurrentRent: '100000' },
        {
          hasRentArrearsGrounds: 'YES',
          walesMandatoryGrounds: [
            'LANDLORD_NOTICE_PERIODIC_S178',
            'SERIOUS_ARREARS_PERIODIC_S181',
            'LANDLORD_BREAK_CLAUSE_S199',
          ],
          walesGroundReasons: [
            { id: 'a', value: { ground: 'LANDLORD_NOTICE_PERIODIC_S178', reason: 'Notice' } },
            { id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
          ],
        }
      )
    );
    await app.post(claimPath('occupation-contract-type'), { occupationContractType: 'SECURE_CONTRACT' });
    expect(groundsOf(storedClaim())).toEqual({
      hasRentArrearsGrounds: 'NO',
      walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
      walesGroundReasons: [
        { id: 'LANDLORD_BREAK_CLAUSE_S199', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
      ],
    });
    expect(storedClaim().rentDetails_CurrentRent).toBeUndefined();

    await app.post(claimPath('occupation-contract-type'), {
      occupationContractType: 'OTHER',
      'occupationContractType.otherOccupationContractDetails': 'Licence',
    });
    expect(groundsOf(storedClaim()) ?? {}).toEqual({});
  });
});
