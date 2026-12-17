import type { Request } from 'express';

import { getNextStep, getPreviousStep } from '../../../../main/modules/steps/flow';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import {
  type CitizenGrounds,
  type CitizenPossessionClaim,
  groundsOf,
  withGrounds,
} from '../../../../main/services/citizenPossessionClaim.interface';
import { flowConfig } from '../../../../main/steps/make-a-claim/flow.config';

function requestFor(claim: CitizenPossessionClaim): Request {
  const req = {} as Request;
  req.res = {
    locals: {
      validatedCase: new CcdCaseModel({ id: '1777027600017761', data: { citizenPossessionClaim: claim } }),
    },
  } as unknown as Request['res'];
  return req;
}

/** The claim, with rent owed when it has no grounds of its own. */
const withDefaultGrounds = (claim: CitizenPossessionClaim) =>
  Object.keys(groundsOf(claim)).length ? claim : withGrounds(claim, { hasRentArrearsGrounds: 'YES' });

const next = (claim: CitizenPossessionClaim, step: string) =>
  getNextStep(requestFor(withDefaultGrounds(claim)), step, flowConfig, {});

const previous = (claim: CitizenPossessionClaim, step: string) =>
  getPreviousStep(requestFor(withDefaultGrounds(claim)), step, flowConfig, {});
/** The pages asked for a property in Wales (HDPI-10224, HDPI-10294 and HDPI-10295). */
describe('the claim journey for a property in Wales', () => {
  it.each([
    ['tenancy-details', { eligibility: { legislativeCountry: 'Wales' } }, 'occupation-contract-type'],
    ['occupation-contract-type', { eligibility: { legislativeCountry: 'Wales' } }, 'occupation-contract-start-date'],
    [
      'occupation-contract-start-date',
      { eligibility: { legislativeCountry: 'Wales' } },
      'occupation-contract-agreement',
    ],
    [
      'occupation-contract-agreement',
      { eligibility: { legislativeCountry: 'Wales' }, occupationLicenceDetailsWales: { hasCopyOfLicence: 'YES' } },
      'upload-occupation-contract',
    ],
    [
      'occupation-contract-agreement',
      { eligibility: { legislativeCountry: 'Wales' }, occupationLicenceDetailsWales: { hasCopyOfLicence: 'NO' } },
      'written-terms-served',
    ],
    ['upload-occupation-contract', { eligibility: { legislativeCountry: 'Wales' } }, 'written-terms-served'],
    [
      'written-terms-served',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { writtenTermsServed: 'YES' } },
      'written-terms-method',
    ],
    [
      'written-terms-method',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { writtenTermsServed: 'YES' } },
      'written-terms-available',
    ],
    [
      'written-terms-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        welshCompliance: { writtenTermsServed: 'YES', writtenTermsAvailable: 'YES' },
      },
      'upload-written-terms',
    ],
    [
      'written-terms-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        welshCompliance: { writtenTermsServed: 'YES', writtenTermsAvailable: 'NO' },
      },
      'rent-smart-wales',
    ],
    [
      'upload-written-terms',
      {
        eligibility: { legislativeCountry: 'Wales' },
        welshCompliance: { writtenTermsServed: 'YES', writtenTermsAvailable: 'YES' },
      },
      'rent-smart-wales',
    ],
    [
      'rent-smart-wales',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { rentSmartWalesLicensed: 'YES' } },
      'wales-grounds',
    ],
    [
      'rent-smart-wales',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { rentSmartWalesLicensed: 'NO' } },
      'licensed-agent',
    ],
    [
      'licensed-agent',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { rentSmartWalesLicensed: 'NO' } },
      'wales-grounds',
    ],
    [
      'deposit-received',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { depositReceived: 'YES' } },
      'deposit-protected',
    ],
    [
      'deposit-received',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { depositReceived: 'NO' } },
      'hmo',
    ],
    [
      'deposit-protected',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { depositReceived: 'YES' } },
      'hmo',
    ],
    [
      'hmo',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { houseInMultipleOccupation: 'YES' } },
      'hmo-licence-available',
    ],
    [
      'hmo',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { houseInMultipleOccupation: 'NO' } },
      'mandatory-documents',
    ],
    [
      'hmo-licence-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        welshCompliance: { houseInMultipleOccupation: 'YES', hmoLicenceAvailable: 'YES' },
      },
      'upload-hmo-licence',
    ],
    [
      'hmo-licence-available',
      {
        eligibility: { legislativeCountry: 'Wales' },
        welshCompliance: { houseInMultipleOccupation: 'YES', hmoLicenceAvailable: 'NO' },
      },
      'mandatory-documents',
    ],
    [
      'upload-hmo-licence',
      {
        eligibility: { legislativeCountry: 'Wales' },
        welshCompliance: { houseInMultipleOccupation: 'YES', hmoLicenceAvailable: 'YES' },
      },
      'mandatory-documents',
    ],
    ['mandatory-documents', { eligibility: { legislativeCountry: 'Wales' } }, 'epc-available'],
    [
      'epc-available',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasEnergyPerformanceCertificate: 'YES' },
      'upload-epc',
    ],
    [
      'epc-available',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasEnergyPerformanceCertificate: 'NO' },
      'epc-served',
    ],
    [
      'upload-epc',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasEnergyPerformanceCertificate: 'YES' },
      'epc-served',
    ],
    [
      'epc-served',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { energyPerformanceServed: 'YES' } },
      'epc-method',
    ],
    [
      'epc-served',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { energyPerformanceServed: 'NO' } },
      'gas-safety-available',
    ],
    [
      'epc-method',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { energyPerformanceServed: 'YES' } },
      'gas-safety-available',
    ],
    [
      'gas-safety-available',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasGasSafetyReport: 'YES' },
      'upload-gas-safety',
    ],
    [
      'gas-safety-available',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasGasSafetyReport: 'NO' },
      'gas-safety-served',
    ],
    [
      'upload-gas-safety',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasGasSafetyReport: 'YES' },
      'gas-safety-served',
    ],
    [
      'gas-safety-served',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { gasSafetyReportServed: 'YES' } },
      'gas-safety-method',
    ],
    [
      'gas-safety-method',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { gasSafetyReportServed: 'YES' } },
      'eicr-available',
    ],
    [
      'eicr-available',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasElectricalInstallationConditionReport: 'YES' },
      'upload-eicr',
    ],
    [
      'eicr-available',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasElectricalInstallationConditionReport: 'NO' },
      'eicr-served',
    ],
    [
      'upload-eicr',
      { eligibility: { legislativeCountry: 'Wales' }, walesDocs_HasElectricalInstallationConditionReport: 'YES' },
      'eicr-served',
    ],
    [
      'eicr-served',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { electricalInstallationServed: 'YES' } },
      'eicr-method',
    ],
    [
      'eicr-served',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { electricalInstallationServed: 'NO' } },
      'wales-documents-cya',
    ],
    [
      'eicr-method',
      { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { electricalInstallationServed: 'YES' } },
      'wales-documents-cya',
    ],
    [
      'wales-grounds',
      withGrounds(
        { eligibility: { legislativeCountry: 'Wales' } },
        { walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'] }
      ),
      'ground-reason',
    ],
    [
      'wales-grounds',
      withGrounds(
        { eligibility: { legislativeCountry: 'Wales' } },
        { walesDiscretionaryGrounds: ['RENT_ARREARS_S157'], hasRentArrearsGrounds: 'YES' }
      ),
      'tenancy-cya',
    ],
    [
      'wales-grounds',
      withGrounds({ eligibility: { legislativeCountry: 'Wales' } }, { otherGrounds: ['OTHER'] }),
      'tenancy-cya',
    ],
    [
      'notice-cya',
      withGrounds(
        { eligibility: { legislativeCountry: 'Wales' } },
        { walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'], hasRentArrearsGrounds: 'YES' }
      ),
      'rent-arrears',
    ],
  ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
    await expect(next(claim, step)).resolves.toBe(expected);
  });

  describe('on an Other occupation contract', () => {
    const walesOther = (grounds: CitizenGrounds = {}): CitizenPossessionClaim =>
      withGrounds(
        {
          eligibility: { legislativeCountry: 'Wales' },
          occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'OTHER', otherLicenceTypeDetails: 'Licence' },
        },
        grounds
      );

    it.each([
      ['rent-smart-wales', walesOther(), 'other-tenancy-grounds'],
      ['licensed-agent', walesOther(), 'other-tenancy-grounds'],
      ['other-tenancy-grounds', walesOther({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'tenancy-cya'],
      ['other-tenancy-grounds', walesOther({ otherTenancyGrounds: ['OTHER'] }), 'ground-reason'],
      ['notice-cya', walesOther({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'rent-arrears'],
    ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
      await expect(next(claim, step)).resolves.toBe(expected);
    });
  });

  describe('on a secure or standard contract', () => {
    const wales = (grounds: CitizenGrounds): CitizenPossessionClaim =>
      withGrounds(
        {
          eligibility: { legislativeCountry: 'Wales' },
          occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'SECURE_CONTRACT' },
        },
        grounds
      );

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

    it('goes back from the grounds page to the licence questions', async () => {
      await expect(
        previous(
          { eligibility: { legislativeCountry: 'Wales' }, welshCompliance: { rentSmartWalesLicensed: 'YES' } },
          'wales-grounds'
        )
      ).resolves.toBe('rent-smart-wales');
    });
  });
});
