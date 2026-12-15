import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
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
      normaliseClaim({
        tenancyLicenceDetails: {
          PrivateLandlordTypeOfTenancyLicence: 'OTHER',
          DetailsOfOtherTypeOfTenancyLicence: 'Company let',
        },
        grounds: { walesDiscretionaryGrounds: ['RENT_ARREARS_S157'], otherTenancyGrounds: ['ANTI_SOCIAL'] },
      }).grounds
    ).toEqual({ otherTenancyGrounds: ['ANTI_SOCIAL'] });
    expect(
      normaliseClaim({
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'OTHER' },
        grounds: { otherTenancyGrounds: ['OTHER'] },
        rentArrears: { rentAmount: '1' },
      } as CitizenPossessionClaim).rentArrears
    ).toBeUndefined();
  });

  describe('on a secure or standard contract in Wales', () => {
    const wales = (occupationContractType: 'STANDARD_CONTRACT' | 'SECURE_CONTRACT') => ({
      eligibility: { legislativeCountry: 'Wales' as const },
      occupationLicenceDetailsWales: { occupationLicenceTypeWales: occupationContractType },
    });

    it('drops the standard contract grounds and their reasons on a secure contract, and the rent arrears with them', () => {
      expect(
        normaliseClaim({
          ...wales('SECURE_CONTRACT'),
          grounds: {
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
          },
          rentArrears: { rentAmount: '100000' },
        })
      ).toEqual({
        ...wales('SECURE_CONTRACT'),
        grounds: {
          hasRentArrearsGrounds: 'NO',
          walesMandatoryGrounds: ['LANDLORD_BREAK_CLAUSE_S199'],
          walesGroundReasons: [{ id: 'b', value: { ground: 'LANDLORD_BREAK_CLAUSE_S199', reason: 'Break' } }],
        },
      });
    });

    it('keeps every ground on a standard contract, and the estate management grounds only with section 160', () => {
      const grounds = {
        walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160' as const],
        walesEstateManagementGrounds: ['CHARITIES' as const],
        walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181' as const],
        walesGroundReasons: [
          { id: 'a', value: { ground: 'CHARITIES', reason: 'Charity' } },
          { id: 'b', value: { ground: 'ESTATE_MANAGEMENT_GROUNDS_S160', reason: 'Not asked any more' } },
        ],
      };
      expect(normaliseClaim({ ...wales('STANDARD_CONTRACT'), grounds }).grounds).toEqual({
        ...grounds,
        hasRentArrearsGrounds: 'YES',
        walesGroundReasons: [{ id: 'a', value: { ground: 'CHARITIES', reason: 'Charity' } }],
      });
      expect(
        normaliseClaim({
          ...wales('STANDARD_CONTRACT'),
          grounds: { ...grounds, walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'] },
        }).grounds
      ).toEqual({
        walesDiscretionaryGrounds: ['OTHER_BREACH_OF_CONTRACT_S157'],
        walesMandatoryGrounds: ['SERIOUS_ARREARS_PERIODIC_S181'],
        walesGroundReasons: [],
        hasRentArrearsGrounds: 'YES',
      });
    });
  });

  it('drops the documents or the reason of a required document question for a property in Wales', () => {
    expect(
      normaliseClaim({
        tenancy: {
          hasEnergyPerformanceCertificate: 'NO',
          noEnergyPerformanceCertificateReason: 'Lost',
          energyPerformanceDocuments: [{ id: 'a', value: DOCUMENT }],
          hasGasSafetyReport: 'YES',
          noGasSafetyReportReason: 'Stale',
          gasSafetyReportDocuments: [{ id: 'b', value: DOCUMENT }],
        },
      })
    ).toEqual({
      tenancy: {
        hasEnergyPerformanceCertificate: 'NO',
        noEnergyPerformanceCertificateReason: 'Lost',
        hasGasSafetyReport: 'YES',
        gasSafetyReportDocuments: [{ id: 'b', value: DOCUMENT }],
      },
    });
  });

  it('drops the Wales landlord answers that a later answer hides', () => {
    expect(
      normaliseClaim({
        tenancy: {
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
      }).tenancy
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
    expect(normaliseClaim({ tenancy }).tenancy).toEqual(tenancy);
  });
});
