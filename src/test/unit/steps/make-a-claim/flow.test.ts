import type { Request } from 'express';

import { getNextStep, getPreviousStep, isStepVisible } from '../../../../main/modules/steps/flow';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { flowConfig } from '../../../../main/steps/make-a-claim/flow.config';
import { startFlowConfig } from '../../../../main/steps/make-a-claim/start/flow.config';

function requestFor(claim: CitizenPossessionClaim): Request {
  const req = {} as Request;
  req.res = {
    locals: {
      validatedCase: new CcdCaseModel({ id: '1777027600017761', data: { citizenPossessionClaim: claim } }),
    },
  } as unknown as Request['res'];
  return req;
}

const next = (claim: CitizenPossessionClaim, step: string) =>
  getNextStep(requestFor({ grounds: { hasRentArrearsGrounds: 'YES' }, ...claim }), step, flowConfig, {});

const visible = (claim: CitizenPossessionClaim, step: string) => isStepVisible(flowConfig, step, requestFor(claim));
const previous = (claim: CitizenPossessionClaim, step: string) =>
  getPreviousStep(requestFor({ grounds: { hasRentArrearsGrounds: 'YES' }, ...claim }), step, flowConfig, {});

describe('before the claim exists', () => {
  const nextFrom = (step: string, answers: Record<string, unknown>) =>
    getNextStep({} as Request, step, startFlowConfig, {}, answers);

  it.each([
    ['claimant-type', { claimantType: 'PRIVATE_LANDLORD' }, 'who-is-claiming'],
    ['claimant-type', { claimantType: 'SOCIAL_LANDLORD' }, 'not-private-landlord'],
    ['claimant-type', { claimantType: 'MORTGAGE_LENDER' }, 'not-private-landlord'],
    ['claimant-type', { claimantType: 'COMMUNITY_LANDLORD' }, 'not-private-landlord'],
    ['trespass', { isTrespass: 'yes' }, 'trespass-ineligible'],
    ['trespass', { isTrespass: 'no' }, 'property-address'],
    ['property-address', {}, 'claimant-type'],
    ['who-is-claiming', { whoIsClaiming: 'MYSELF' }, 'do-you-need-help-paying-the-fee'],
    ['do-you-need-help-paying-the-fee', { helpWithFeesNeeded: 'no' }, 'check-your-answers'],
    ['do-you-need-help-paying-the-fee', { helpWithFeesNeeded: 'yes' }, 'have-you-already-applied-for-help-with-fees'],
    ['have-you-already-applied-for-help-with-fees', { alreadyAppliedForHwf: 'yes' }, 'check-your-answers'],
    [
      'have-you-already-applied-for-help-with-fees',
      { alreadyAppliedForHwf: 'no' },
      'you-need-to-apply-for-help-with-your-claim-fee',
    ],
    ['who-is-claiming', { whoIsClaiming: 'SOLICITOR' }, 'solicitor-ineligible'],
    ['who-is-claiming', { whoIsClaiming: 'LITIGATION_FRIEND' }, 'litigation-friend-ineligible'],
    ['who-is-claiming', { whoIsClaiming: 'AGENT' }, 'agent-ineligible'],
    ['property-country', { legislativeCountry: 'Wales' }, 'claimant-type'],
    ['property-country', { legislativeCountry: 'England' }, 'claimant-type'],
    ['start', {}, 'trespass'],
  ])('goes from %s with %j to %s', async (step, answers, expected) => {
    await expect(nextFrom(step, answers)).resolves.toBe(expected);
  });
});

describe('the claim journey', () => {
  it.each([
    ['individual-or-organisation', { claimant: { individualOrOrganisation: 'INDIVIDUAL' } }, 'claimant-name'],
    ['individual-or-organisation', { claimant: { individualOrOrganisation: 'ORGANISATION' } }, 'organisation-name'],
    ['claimant-name', { claimant: { individualOrOrganisation: 'INDIVIDUAL' } }, 'claimant-address'],
    ['claimant-phone', { claimant: { contactByPhone: 'YES' } }, 'claimant-text-message'],
    ['claimant-phone', { claimant: { contactByPhone: 'NO' } }, 'claimant-text-message'],
    ['multiple-claimants', {}, 'claimant-cya'],
    ['tenancy-agreement', { tenancy: { tenancyAgreementAvailable: 'YES' } }, 'upload-tenancy-agreement'],
    ['tenancy-agreement', { tenancy: { tenancyAgreementAvailable: 'NO' } }, 'rent-arrears-claim'],
    ['tenancy-details', {}, 'tenancy-type'],
    ['tenancy-details', { eligibility: { legislativeCountry: 'Wales' } }, 'occupation-contract-type'],
    ['occupation-contract-type', { eligibility: { legislativeCountry: 'Wales' } }, 'occupation-contract-start-date'],
    [
      'occupation-contract-start-date',
      { eligibility: { legislativeCountry: 'Wales' } },
      'occupation-contract-agreement',
    ],
    [
      'occupation-contract-agreement',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { tenancyAgreementAvailable: 'YES' } },
      'upload-occupation-contract',
    ],
    [
      'occupation-contract-agreement',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { tenancyAgreementAvailable: 'NO' } },
      'written-terms-served',
    ],
    ['upload-occupation-contract', { eligibility: { legislativeCountry: 'Wales' } }, 'written-terms-served'],
    [
      'written-terms-served',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { writtenTermsServed: 'YES' } },
      'written-terms-method',
    ],
    [
      'written-terms-method',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { writtenTermsServed: 'YES' } },
      'written-terms-available',
    ],
    [
      'written-terms-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        tenancy: { writtenTermsServed: 'YES', writtenTermsAvailable: 'YES' },
      },
      'upload-written-terms',
    ],
    [
      'written-terms-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        tenancy: { writtenTermsServed: 'YES', writtenTermsAvailable: 'NO' },
      },
      'rent-smart-wales',
    ],
    [
      'upload-written-terms',
      {
        eligibility: { legislativeCountry: 'Wales' },
        tenancy: { writtenTermsServed: 'YES', writtenTermsAvailable: 'YES' },
      },
      'rent-smart-wales',
    ],
    [
      'rent-smart-wales',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { rentSmartWalesLicensed: 'YES' } },
      'wales-grounds',
    ],
    [
      'rent-smart-wales',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { rentSmartWalesLicensed: 'NO' } },
      'licensed-agent',
    ],
    [
      'licensed-agent',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { rentSmartWalesLicensed: 'NO' } },
      'wales-grounds',
    ],
    [
      'deposit-received',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { depositReceived: 'YES' } },
      'deposit-protected',
    ],
    ['deposit-received', { eligibility: { legislativeCountry: 'Wales' }, tenancy: { depositReceived: 'NO' } }, 'hmo'],
    ['deposit-protected', { eligibility: { legislativeCountry: 'Wales' }, tenancy: { depositReceived: 'YES' } }, 'hmo'],
    [
      'hmo',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { houseInMultipleOccupation: 'YES' } },
      'hmo-licence-available',
    ],
    [
      'hmo',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { houseInMultipleOccupation: 'NO' } },
      'mandatory-documents',
    ],
    [
      'hmo-licence-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        tenancy: { houseInMultipleOccupation: 'YES', hmoLicenceAvailable: 'YES' },
      },
      'upload-hmo-licence',
    ],
    [
      'hmo-licence-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        tenancy: { houseInMultipleOccupation: 'YES', hmoLicenceAvailable: 'NO' },
      },
      'mandatory-documents',
    ],
    [
      'upload-hmo-licence',
      {
        eligibility: { legislativeCountry: 'Wales' },
        tenancy: { houseInMultipleOccupation: 'YES', hmoLicenceAvailable: 'YES' },
      },
      'mandatory-documents',
    ],
    ['mandatory-documents', { eligibility: { legislativeCountry: 'Wales' } }, 'epc-available'],
    [
      'epc-available',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasEnergyPerformanceCertificate: 'YES' } },
      'upload-epc',
    ],
    [
      'epc-available',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasEnergyPerformanceCertificate: 'NO' } },
      'epc-served',
    ],
    [
      'upload-epc',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasEnergyPerformanceCertificate: 'YES' } },
      'epc-served',
    ],
    [
      'epc-served',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { energyPerformanceServed: 'YES' } },
      'epc-method',
    ],
    [
      'epc-served',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { energyPerformanceServed: 'NO' } },
      'gas-safety-available',
    ],
    [
      'epc-method',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { energyPerformanceServed: 'YES' } },
      'gas-safety-available',
    ],
    [
      'gas-safety-available',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasGasSafetyReport: 'YES' } },
      'upload-gas-safety',
    ],
    [
      'gas-safety-available',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasGasSafetyReport: 'NO' } },
      'gas-safety-served',
    ],
    [
      'upload-gas-safety',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasGasSafetyReport: 'YES' } },
      'gas-safety-served',
    ],
    [
      'gas-safety-served',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { gasSafetyReportServed: 'YES' } },
      'gas-safety-method',
    ],
    [
      'gas-safety-method',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { gasSafetyReportServed: 'YES' } },
      'eicr-available',
    ],
    [
      'eicr-available',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasElectricalInstallationConditionReport: 'YES' } },
      'upload-eicr',
    ],
    [
      'eicr-available',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasElectricalInstallationConditionReport: 'NO' } },
      'eicr-served',
    ],
    [
      'upload-eicr',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { hasElectricalInstallationConditionReport: 'YES' } },
      'eicr-served',
    ],
    [
      'eicr-served',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { electricalInstallationServed: 'YES' } },
      'eicr-method',
    ],
    [
      'eicr-served',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { electricalInstallationServed: 'NO' } },
      'wales-documents-cya',
    ],
    [
      'eicr-method',
      { eligibility: { legislativeCountry: 'Wales' }, tenancy: { electricalInstallationServed: 'YES' } },
      'wales-documents-cya',
    ],
    [
      'wales-grounds',
      {
        eligibility: { legislativeCountry: 'Wales' },
        grounds: { walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'] },
      },
      'ground-reason',
    ],
    [
      'wales-grounds',
      {
        eligibility: { legislativeCountry: 'Wales' },
        grounds: { walesDiscretionaryGrounds: ['RENT_ARREARS_S157'], hasRentArrearsGrounds: 'YES' },
      },
      'tenancy-cya',
    ],
    [
      'wales-grounds',
      { eligibility: { legislativeCountry: 'Wales' }, grounds: { otherGrounds: ['OTHER'] } },
      'tenancy-cya',
    ],
    [
      'notice-cya',
      {
        eligibility: { legislativeCountry: 'Wales' },
        grounds: { walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'], hasRentArrearsGrounds: 'YES' },
      },
      'rent-arrears',
    ],
    ['tenancy-start-date', {}, 'tenancy-agreement'],
    ['rent-arrears-claim', { grounds: { hasRentArrearsGrounds: 'YES' } }, 'rent-arrears-grounds'],
    ['rent-arrears-claim', { grounds: { hasRentArrearsGrounds: 'NO' } }, 'other-grounds'],
    ['rent-arrears-grounds', { grounds: { hasRentArrearsGrounds: 'YES' } }, 'other-grounds-claim'],
    ['other-grounds-claim', { grounds: { hasRentArrearsGrounds: 'YES', hasOtherGrounds: 'YES' } }, 'other-grounds'],
    ['other-grounds-claim', { grounds: { hasRentArrearsGrounds: 'YES', hasOtherGrounds: 'NO' } }, 'tenancy-cya'],
    ['other-grounds', { grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1A'] } }, 'ground-reason'],
    ['other-grounds', { grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['OTHER'] } }, 'tenancy-cya'],
    ['notice-served', { notice: { noticeServed: 'YES' } }, 'notice-type'],
    ['notice-served', { notice: { noticeServed: 'NO' } }, 'notice-warning'],
    ['notice-served', { eligibility: { legislativeCountry: 'Wales' }, notice: { noticeServed: 'NO' } }, 'notice-cya'],
    ['notice-warning', { notice: { noticeServed: 'NO' } }, 'notice-cya'],
    [
      'notice-method',
      { grounds: { hasRentArrearsGrounds: 'YES' }, notice: { noticeServed: 'YES' } },
      'arrears-at-notice',
    ],
    [
      'notice-method',
      { grounds: { hasRentArrearsGrounds: 'NO' }, notice: { noticeServed: 'YES' } },
      'notice-available',
    ],
    [
      'arrears-at-notice',
      { grounds: { hasRentArrearsGrounds: 'YES' }, notice: { noticeServed: 'YES' } },
      'notice-available',
    ],
    ['notice-available', { notice: { noticeServed: 'YES', noticeAvailable: 'YES' } }, 'upload-notice'],
    ['notice-available', { notice: { noticeServed: 'YES', noticeAvailable: 'NO' } }, 'notice-cya'],
    ['notice-cya', { grounds: { hasRentArrearsGrounds: 'YES' } }, 'rent-arrears'],
    ['notice-cya', { grounds: { hasRentArrearsGrounds: 'NO' } }, 'circumstances'],
    ['rent-arrears', {}, 'rent-amount'],
    ['rent-amount', {}, 'rent-frequency'],
    ['rent-frequency', { rentArrears: { rentFrequency: 'OTHER' } }, 'rent-payment-pattern'],
    ['rent-frequency', { rentArrears: { rentFrequency: 'MONTHLY' } }, 'current-arrears'],
    ['rent-payment-pattern', { rentArrears: { rentFrequency: 'OTHER' } }, 'current-arrears'],
    ['current-arrears', { notice: { noticeServed: 'YES' } }, 'money-judgment'],
    ['current-arrears', { notice: { noticeServed: 'NO' } }, 'money-judgment'],
    ['money-judgment', {}, 'recovery-steps'],
    ['recovery-steps', {}, 'rent-summary'],
    ['rent-summary', { rentArrears: { rentFrequency: 'MONTHLY' } }, 'arrears-proof'],
    [
      'arrears-proof',
      { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'UPLOAD_STATEMENT' } },
      'upload-rent-statement',
    ],
    [
      'upload-rent-statement',
      { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'UPLOAD_STATEMENT' } },
      'arrears-cya',
    ],
    ['claimant-circumstances', {}, 'situation-cya'],
    ['language-used', {}, 'check-your-answers'],
  ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
    await expect(next(claim, step)).resolves.toBe(expected);
  });

  it('asks the rent due day for monthly rent and the due weekday for weekly rent after Create a rent statement', async () => {
    const monthly: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'TABLE' } };
    await expect(next(monthly, 'arrears-proof')).resolves.toBe('rent-due-day');
    await expect(next(monthly, 'rent-due-day')).resolves.toBe('statement-period');
    const weekly: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'WEEKLY', proofType: 'TABLE' } };
    await expect(next(weekly, 'arrears-proof')).resolves.toBe('rent-due-weekday');
    await expect(next(weekly, 'rent-due-weekday')).resolves.toBe('statement-period');
  });

  it('creates a rent statement from the start date, then shows it', async () => {
    const table: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'WEEKLY', proofType: 'TABLE' } };
    await expect(next(table, 'statement-period')).resolves.toBe('rent-statement');
    await expect(next(table, 'rent-statement')).resolves.toBe('arrears-cya');
  });

  it('asks for an upload, not a created statement, for Upload a rent statement', async () => {
    const upload: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'UPLOAD_STATEMENT' } };
    await expect(next(upload, 'arrears-proof')).resolves.toBe('upload-rent-statement');
    await expect(next(upload, 'upload-rent-statement')).resolves.toBe('arrears-cya');
  });

  it('skips the upload or create page for an informal arrangement, which goes straight to the upload', async () => {
    const informal: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' },
    };
    await expect(next(informal, 'rent-summary')).resolves.toBe('upload-rent-statement');
    await expect(next(informal, 'upload-rent-statement')).resolves.toBe('arrears-cya');
  });

  it('offers rent paid at fixed intervals the upload or create page, and asks the interval to create one', async () => {
    const fixed: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'FIXED_INTERVALS' },
    };
    await expect(next(fixed, 'rent-summary')).resolves.toBe('arrears-proof');
    const create: CitizenPossessionClaim = {
      rentArrears: { ...fixed.rentArrears, proofType: 'TABLE', rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' },
    };
    await expect(next(create, 'arrears-proof')).resolves.toBe('rent-interval');
    await expect(next(create, 'rent-interval')).resolves.toBe('statement-period');
    const upload: CitizenPossessionClaim = { rentArrears: { ...fixed.rentArrears, proofType: 'UPLOAD_STATEMENT' } };
    await expect(next(upload, 'arrears-proof')).resolves.toBe('upload-rent-statement');
  });

  describe('on an Other tenancy or occupation contract', () => {
    const other = (grounds: CitizenPossessionClaim['grounds'] = {}): CitizenPossessionClaim => ({
      tenancy: { tenancyType: 'OTHER', otherTenancyTypeDetails: 'Company let', tenancyAgreementAvailable: 'NO' },
      grounds,
    });
    const walesOther = (grounds: CitizenPossessionClaim['grounds'] = {}): CitizenPossessionClaim => ({
      eligibility: { legislativeCountry: 'Wales' },
      tenancy: { occupationContractType: 'OTHER', otherOccupationContractDetails: 'Licence' },
      grounds,
    });

    it.each([
      ['tenancy-agreement', other(), 'other-tenancy-grounds'],
      ['upload-tenancy-agreement', other(), 'other-tenancy-grounds'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'tenancy-cya'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['ANTI_SOCIAL'] }), 'ground-reason'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['RENT_ARREARS', 'ABSOLUTE_GROUNDS'] }), 'ground-reason'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['OTHER'] }), 'ground-reason'],
      ['ground-reason', other({ otherTenancyGrounds: ['OTHER'] }), 'tenancy-cya'],
      ['notice-cya', other({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'rent-arrears'],
      ['notice-cya', other({ otherTenancyGrounds: ['BREACH_OF_THE_TENANCY'] }), 'circumstances'],
      ['rent-smart-wales', walesOther(), 'other-tenancy-grounds'],
      ['licensed-agent', walesOther(), 'other-tenancy-grounds'],
      ['other-tenancy-grounds', walesOther({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'tenancy-cya'],
      ['other-tenancy-grounds', walesOther({ otherTenancyGrounds: ['OTHER'] }), 'ground-reason'],
      ['notice-cya', walesOther({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'rent-arrears'],
    ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
      await expect(next(claim, step)).resolves.toBe(expected);
    });

    it('goes back from the reasons page to the grounds page, and from the grounds to the agreement pages', async () => {
      await expect(previous(other({ otherTenancyGrounds: ['OTHER'] }), 'ground-reason')).resolves.toBe(
        'other-tenancy-grounds'
      );
      await expect(previous(other(), 'other-tenancy-grounds')).resolves.toBe('tenancy-agreement');
      await expect(previous(other({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'tenancy-cya')).resolves.toBe(
        'other-tenancy-grounds'
      );
    });
  });

  describe('on a secure or standard contract in Wales', () => {
    const wales = (grounds: CitizenPossessionClaim['grounds']): CitizenPossessionClaim => ({
      eligibility: { legislativeCountry: 'Wales' },
      tenancy: { occupationContractType: 'SECURE_CONTRACT' },
      grounds,
    });

    it.each([
      [
        'wales-grounds',
        wales({
          walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'],
          walesEstateManagementGrounds: ['CHARITIES'],
        }),
        'ground-reason',
      ],
      ['wales-grounds', wales({ walesDiscretionaryGrounds: ['RENT_ARREARS_S157'] }), 'tenancy-cya'],
    ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
      await expect(next(claim, step)).resolves.toBe(expected);
    });
  });

  describe('on a regulated tenancy', () => {
    const regulated = (grounds: CitizenPossessionClaim['grounds'] = {}): CitizenPossessionClaim => ({
      tenancy: { tenancyType: 'REGULATED', tenancyAgreementAvailable: 'NO' },
      grounds,
    });

    it.each([
      ['tenancy-agreement', regulated(), 'regulated-grounds'],
      ['upload-tenancy-agreement', regulated(), 'regulated-grounds'],
      ['regulated-grounds', regulated({ regulatedGrounds: ['REGULATED_GROUND_1'] }), 'rent-arrears-claim'],
      [
        'regulated-grounds',
        regulated({ regulatedGrounds: ['REGULATED_GROUND_1', 'REGULATED_GROUND_13'] }),
        'rent-arrears-claim',
      ],
      ['regulated-grounds', regulated({ regulatedGrounds: ['REGULATED_GROUND_13'] }), 'ground-reason'],
      ['regulated-grounds', regulated({ otherGrounds: ['OTHER'] }), 'tenancy-cya'],
      [
        'rent-arrears-claim',
        regulated({ regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'YES' }),
        'ground-reason',
      ],
      [
        'rent-arrears-claim',
        regulated({ regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'NO' }),
        'ground-reason',
      ],
      [
        'notice-cya',
        regulated({ regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'YES' }),
        'rent-arrears',
      ],
      [
        'notice-cya',
        regulated({ regulatedGrounds: ['REGULATED_GROUND_1'], hasRentArrearsGrounds: 'NO' }),
        'circumstances',
      ],
      [
        'notice-cya',
        regulated({ regulatedGrounds: ['REGULATED_GROUND_13'], hasRentArrearsGrounds: 'YES' }),
        'circumstances',
      ],
    ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
      await expect(next(claim, step)).resolves.toBe(expected);
    });

    it('goes back from the grounds to the agreement pages, and from the owed rent question to the grounds', async () => {
      await expect(previous(regulated(), 'regulated-grounds')).resolves.toBe('tenancy-agreement');
      await expect(
        previous(
          { ...regulated(), tenancy: { tenancyType: 'REGULATED', tenancyAgreementAvailable: 'YES' } },
          'regulated-grounds'
        )
      ).resolves.toBe('upload-tenancy-agreement');
      await expect(
        previous(regulated({ regulatedGrounds: ['REGULATED_GROUND_1'] }), 'rent-arrears-claim')
      ).resolves.toBe('regulated-grounds');
    });
  });

  it('goes back through the new question order', async () => {
    const other: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' },
      notice: { noticeServed: 'YES' },
    };
    await expect(previous(other, 'upload-rent-statement')).resolves.toBe('rent-summary');
    await expect(previous(other, 'rent-summary')).resolves.toBe('recovery-steps');
    await expect(previous(other, 'recovery-steps')).resolves.toBe('money-judgment');
    await expect(previous(other, 'money-judgment')).resolves.toBe('current-arrears');
    await expect(previous(other, 'current-arrears')).resolves.toBe('rent-payment-pattern');
    await expect(previous(other, 'rent-payment-pattern')).resolves.toBe('rent-frequency');
  });
});

describe('the notice questions', () => {
  it('ask for the date the notice was served only under each method', async () => {
    await expect(next({ notice: { noticeServed: 'YES' } }, 'notice-type')).resolves.toBe('notice-method');
  });
});

describe('the notice section', () => {
  const served = { notice: { noticeServed: 'YES' as const } };
  const rentArrears = { ...served, grounds: { hasRentArrearsGrounds: 'YES' as const } };

  it('warn that notice should be served after No, in England only', async () => {
    expect(visible({ notice: { noticeServed: 'NO' } }, 'notice-warning')).toBe(true);
    expect(visible(served, 'notice-warning')).toBe(false);
    expect(
      visible({ eligibility: { legislativeCountry: 'Wales' }, notice: { noticeServed: 'NO' } }, 'notice-warning')
    ).toBe(false);
  });

  it('ask the arrears at the time notice was served only when notice was served for a rent arrears ground', async () => {
    expect(visible(rentArrears, 'arrears-at-notice')).toBe(true);
    expect(visible(served, 'arrears-at-notice')).toBe(false);
    expect(
      visible({ grounds: { hasRentArrearsGrounds: 'YES' }, notice: { noticeServed: 'NO' } }, 'arrears-at-notice')
    ).toBe(false);
  });

  it('ask the arrears after how notice was served and before whether a copy can be uploaded', async () => {
    await expect(previous(rentArrears, 'notice-available')).resolves.toBe('arrears-at-notice');
    await expect(previous(rentArrears, 'arrears-at-notice')).resolves.toBe('notice-method');
  });
});

describe('the upload documents and check your answers and submit sections', () => {
  const wales = { eligibility: { legislativeCountry: 'Wales' as const } };

  it('asks the Wales checklist after the upload files page for a property in Wales only', async () => {
    await expect(next(wales, 'upload-other-documents')).resolves.toBe('uploaded-documents');
    expect(visible({}, 'uploaded-documents')).toBe(false);
    await expect(previous(wales, 'uploaded-documents')).resolves.toBe('upload-other-documents');
  });

  it('goes from the final questions to the other reasons, then the general application', async () => {
    await expect(next({}, 'other-information')).resolves.toBe('other-reasons');
    await expect(next({}, 'other-reasons')).resolves.toBe('general-application');
    await expect(previous({}, 'general-application')).resolves.toBe('other-reasons');
    await expect(previous({}, 'other-reasons')).resolves.toBe('other-information');
  });

  it('has Back from the first page of each section go to the task list', async () => {
    await expect(previous({}, 'upload-other-documents')).resolves.toBe('task-list');
    await expect(previous({}, 'other-information')).resolves.toBe('task-list');
  });
});
