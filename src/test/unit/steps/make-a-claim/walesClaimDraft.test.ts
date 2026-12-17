import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { groundsOf, withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import { normaliseClaim } from '../../../../main/steps/make-a-claim/claimDraft';

const DOCUMENT = { document_url: 'u', document_binary_url: 'b', document_filename: 'f.pdf' };

/** The answers a save drops for a property in Wales (HDPI-10224, HDPI-10294 and HDPI-10295). */
describe('normaliseClaim for a property in Wales', () => {
  it('drops the details of an occupation contract that is not Other', () => {
    expect(
      normaliseClaim({
        occupationLicenceDetailsWales: {
          occupationLicenceTypeWales: 'SECURE_CONTRACT',
          otherLicenceTypeDetails: 'Old',
        },
      }).occupationLicenceDetailsWales
    ).toEqual({ occupationLicenceTypeWales: 'SECURE_CONTRACT' });
  });

  it('drops the Wales grounds on an Other tenancy, and the rent arrears without the rent arrears ground', () => {
    expect(
      groundsOf(
        normaliseClaim(
          withGrounds(
            {
              tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
              tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
            },
            { walesDiscretionaryGrounds: ['RENT_ARREARS_S157'], otherTenancyGrounds: ['ANTI_SOCIAL'] }
          )
        )
      )
    ).toEqual({ otherTenancyGrounds: ['ANTI_SOCIAL'] });
    expect(
      normaliseClaim(
        withGrounds(
          {
            eligibility: { legislativeCountry: 'Wales' },
            occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'OTHER' },
            rentDetails_CurrentRent: '1',
          },
          { otherTenancyGrounds: ['OTHER'] }
        ) as CitizenPossessionClaim
      ).rentDetails_CurrentRent
    ).toBeUndefined();
  });

  describe('on a secure or standard contract in Wales', () => {
    const wales = (occupationContractType: 'STANDARD_CONTRACT' | 'SECURE_CONTRACT') => ({
      eligibility: { legislativeCountry: 'Wales' as const },
      occupationLicenceDetailsWales: { occupationLicenceTypeWales: occupationContractType },
    });

    it('drops the standard contract grounds and their reasons on a secure contract, and the rent arrears with them', () => {
      expect(
        normaliseClaim(
          withGrounds(
            { ...wales('SECURE_CONTRACT'), rentDetails_CurrentRent: '100000' },
            {
              hasRentArrearsGrounds: 'YES',
              walesMandatoryGrounds: [
                'SERIOUS_ARREARS_PERIODIC_S181',
                'LANDLORD_NOTICE_PERIODIC_S178',
                'LANDLORD_BREAK_CLAUSE_S199',
              ],
              walesGroundReasons: [
                { id: 'a', value: { ground: 'LANDLORD_NOTICE_PERIODIC_S178', reason: 'Notice' } },
                { id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } },
              ],
            }
          )
        )
      ).toEqual(
        withGrounds(
          { ...wales('SECURE_CONTRACT') },
          {
            hasRentArrearsGrounds: 'NO',
            walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
            walesGroundReasons: [{ id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } }],
          }
        )
      );
    });

    it('keeps every ground on a standard contract, and the estate management grounds only with section 160', () => {
      const grounds = {
        walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160' as const],
        walesEstateManagementGrounds: ['CHARITIES' as const],
        walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181' as const],
        walesGroundReasons: [{ id: 'CHARITIES', value: { ground: 'CHARITIES', reason: 'Charity' } }],
      };
      expect(groundsOf(normaliseClaim(withGrounds({ ...wales('STANDARD_CONTRACT') }, grounds)))).toEqual({
        ...grounds,
        hasRentArrearsGrounds: 'YES',
      });
      expect(
        groundsOf(
          normaliseClaim(
            withGrounds(
              { ...wales('STANDARD_CONTRACT') },
              { ...grounds, walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'] }
            )
          )
        )
      ).toEqual({
        walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'],
        walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'],
        hasRentArrearsGrounds: 'YES',
      });
    });
  });

  it('drops the documents or the reason of a required document question for a property in Wales', () => {
    expect(
      normaliseClaim({
        walesDocs_HasEnergyPerformanceCertificate: 'NO',
        walesDocs_NoEpcReason: 'Lost',
        walesDocs_EnergyPerformance: [{ id: 'a', value: DOCUMENT }],
        walesDocs_HasGasSafetyReport: 'YES',
        walesDocs_NoGasReportReason: 'Stale',
        walesDocs_GasSafetyReport: [{ id: 'b', value: DOCUMENT }],
      })
    ).toEqual({
      walesDocs_HasEnergyPerformanceCertificate: 'NO',
      walesDocs_NoEpcReason: 'Lost',
      walesDocs_HasGasSafetyReport: 'YES',
      walesDocs_GasSafetyReport: [{ id: 'b', value: DOCUMENT }],
    });
  });

  it('drops the Wales landlord answers that a later answer hides', () => {
    expect(
      normaliseClaim({
        welshCompliance: {
          writtenTermsServed: 'NO',
          writtenTermsService: { methods: ['EMAIL'], emailedTo: 'a@b.test' },
          writtenTermsAvailable: 'YES',
          writtenTermsDocuments: [{ id: 'a', value: DOCUMENT }],
          rentSmartWalesLicensed: 'YES',
          landlordRegistrationNumber: 'RSW1',
          licensedAgentAppointed: 'YES',
          licensedAgentName: 'Agent',
          licensedAgentRegistrationNumber: 'AG1',
          depositReceived: 'NO',
          depositProtected: 'YES',
          depositSchemeNumber: 'DPS1',
          houseInMultipleOccupation: 'NO',
          hmoLicenceAvailable: 'YES',
          hmoLicenceDocuments: [{ id: 'b', value: DOCUMENT }],
          energyPerformanceServed: 'NO',
          noEnergyPerformanceServedReason: 'Not yet',
          energyPerformanceService: { methods: ['EMAIL'] },
          gasSafetyReportServed: 'YES',
          noGasSafetyReportServedReason: 'Stale',
        },
      }).welshCompliance
    ).toEqual({
      writtenTermsServed: 'NO',
      rentSmartWalesLicensed: 'YES',
      landlordRegistrationNumber: 'RSW1',
      depositReceived: 'NO',
      houseInMultipleOccupation: 'NO',
      energyPerformanceServed: 'NO',
      noEnergyPerformanceServedReason: 'Not yet',
      gasSafetyReportServed: 'YES',
    });
  });

  it('keeps the licensed agent, deposit and HMO answers that still apply', () => {
    const tenancy = {
      rentSmartWalesLicensed: 'NO',
      licensedAgentAppointed: 'YES',
      licensedAgentName: 'Agent',
      licensedAgentRegistrationNumber: 'AG1',
      depositReceived: 'YES',
      depositProtected: 'NO',
      depositNotProtectedReason: 'Returned',
      houseInMultipleOccupation: 'YES',
      hmoLicenceAvailable: 'NO',
      noHmoLicenceReason: 'Lost',
    } as const;
    expect(normaliseClaim({ welshCompliance: tenancy }).welshCompliance).toEqual(tenancy);
  });
});
