import type { Request } from 'express';

import { CallbackRejectedError } from '../../../../main/HttpError';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import { ccdCaseService } from '../../../../main/services/ccdCaseService';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import {
  answeredClaim,
  answersChanged,
  normaliseClaim,
  restoreUnreadable,
  saveClaimDraft,
  submitClaim,
} from '../../../../main/steps/make-a-claim/claimDraft';
import { UNREADABLE } from '../../../../main/steps/make-a-claim/formValues';

jest.mock('../../../../main/services/ccdCaseService', () => ({
  ccdCaseService: {
    updateDraft: jest.fn(),
    startCaseEvent: jest.fn(),
    submitCaseEvent: jest.fn(),
    getCaseByIdForEvent: jest.fn(),
  },
}));

const service = ccdCaseService as jest.Mocked<typeof ccdCaseService>;
const CASE = '1777027600017761';

function request(): Request {
  const req = { session: { user: { accessToken: 'token' } } } as unknown as Request;
  req.res = {
    locals: {
      validatedCase: new CcdCaseModel({
        id: CASE,
        data: { propertyAddress: { AddressLine1: '1' }, citizenPossessionClaim: {} },
      }),
    },
  } as unknown as Request['res'];
  return req;
}

const DOCUMENT = { document_url: 'u', document_binary_url: 'b', document_filename: 'f.pdf' };

describe('normaliseClaim', () => {
  it.each([
    [{ needHwf: 'NO', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' }, { needHwf: 'NO' }],
    [
      { needHwf: 'YES', appliedForHwf: 'NO', hwfReference: 'HWF-A1B-23C' },
      { needHwf: 'YES', appliedForHwf: 'NO' },
    ],
    [
      { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
      { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
    ],
  ] as const)('keeps only the Help with Fees answers that still apply to %j', (helpWithFees, kept) => {
    expect(normaliseClaim({ helpWithFees: { ...helpWithFees } }).helpWithFees).toEqual(kept);
  });

  describe('the other information', () => {
    it('drops the other reasons details once the claimant says there are none', () => {
      expect(
        normaliseClaim({ otherInformation: { hasOtherReasons: 'NO', otherReasonsDetail: 'The tenant sublet' } })
      ).toEqual({ otherInformation: { hasOtherReasons: 'NO' } });
    });

    it('keeps the other reasons details when there are other reasons', () => {
      const claim = { otherInformation: { hasOtherReasons: 'YES' as const, otherReasonsDetail: 'The tenant sublet' } };
      expect(normaliseClaim(claim)).toEqual(claim);
    });

    it('keeps the files, the general application answer and the Wales checklist', () => {
      const claim = {
        otherInformation: {
          otherDocuments: [],
          generalApplicationIntent: 'YES' as const,
          uploadedDocumentChecklist: ['DEPOSIT_SCHEME' as const],
        },
      };
      expect(normaliseClaim(claim)).toEqual(claim);
    });
  });

  it('drops the details of an occupation contract that is not Other', () => {
    expect(
      normaliseClaim({ tenancy: { occupationContractType: 'SECURE_CONTRACT', otherOccupationContractDetails: 'Old' } })
        .tenancy
    ).toEqual({ occupationContractType: 'SECURE_CONTRACT' });
  });

  it('drops answers the claimant can no longer reach', () => {
    expect(
      normaliseClaim({
        claimant: {
          individualOrOrganisation: 'ORGANISATION',
          firstName: 'A',
          organisationName: 'Lets Ltd',
          contactByPhone: 'NO',
          phoneNumber: '1',
        },
        grounds: {
          hasRentArrearsGrounds: 'NO',
          rentArrearsGrounds: ['GROUND_8'],
          hasOtherGrounds: 'NO',
          otherGrounds: ['GROUND_1'],
        },
        notice: { noticeServed: 'NO', noticeType: 'OTHER', noNoticeReason: 'Abandoned' },
        rentArrears: { rentAmount: '1' },
      })
    ).toEqual({
      claimant: { individualOrOrganisation: 'ORGANISATION', organisationName: 'Lets Ltd', contactByPhone: 'NO' },
      grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1'] },
      notice: { noticeServed: 'NO', noNoticeReason: 'Abandoned' },
    });
  });

  it('keeps the arrears at the time notice was served only when notice was served for a rent arrears ground', () => {
    const claim = (noticeServed: 'YES' | 'NO', hasRentArrearsGrounds: 'YES' | 'NO'): CitizenPossessionClaim => ({
      grounds: { hasRentArrearsGrounds, rentArrearsGrounds: ['GROUND_8'] },
      notice: { noticeServed },
      rentArrears: { rentAmount: '1', arrearsAtNoticeDate: '300000' },
    });

    expect(normaliseClaim(claim('YES', 'YES')).rentArrears?.arrearsAtNoticeDate).toBe('300000');
    expect(normaliseClaim(claim('NO', 'YES')).rentArrears?.arrearsAtNoticeDate).toBeUndefined();
    expect(normaliseClaim(claim('YES', 'NO')).rentArrears?.arrearsAtNoticeDate).toBeUndefined();
  });

  describe('on an Other tenancy or occupation contract', () => {
    const OTHER = { tenancy: { tenancyType: 'OTHER' as const, otherTenancyTypeDetails: 'Company let' } };

    it('keeps the short list grounds and their reasons, and drops the assured and Wales grounds', () => {
      expect(
        normaliseClaim({
          ...OTHER,
          grounds: {
            hasRentArrearsGrounds: 'YES',
            rentArrearsGrounds: ['GROUND_8'],
            otherGrounds: ['OTHER'],
            otherGroundsDetails: 'Subletting',
            walesDiscretionaryGrounds: ['RENT_ARREARS_S157'],
            otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
            otherTenancyGroundReasons: [
              { id: 'a', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } },
              { id: 'b', value: { ground: 'ABSOLUTE_GROUNDS', reason: 'Unticked' } },
            ],
          },
          rentArrears: { rentAmount: '100000' },
        })
      ).toEqual({
        ...OTHER,
        grounds: {
          otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
          otherTenancyGroundReasons: [{ id: 'a', value: { ground: 'ANTI_SOCIAL', reason: 'Noise' } }],
        },
        rentArrears: { rentAmount: '100000' },
      });
    });

    it('drops the rent arrears answers without the rent arrears ground, in England or Wales', () => {
      for (const claim of [
        OTHER,
        {
          eligibility: { legislativeCountry: 'Wales' as const },
          tenancy: { occupationContractType: 'OTHER' as const },
        },
      ]) {
        expect(
          normaliseClaim({ ...claim, grounds: { otherTenancyGrounds: ['OTHER'] }, rentArrears: { rentAmount: '1' } })
            .rentArrears
        ).toBeUndefined();
      }
    });

    it('drops the short list grounds on any other tenancy', () => {
      expect(
        normaliseClaim({
          tenancy: { tenancyType: 'ASSURED' },
          grounds: { otherGrounds: ['GROUND_6'], otherTenancyGrounds: ['OTHER'] },
        }).grounds
      ).toEqual({ otherGrounds: ['GROUND_6'] });
    });
  });

  describe('on a secure or standard contract in Wales', () => {
    const wales = (occupationContractType: 'STANDARD_CONTRACT' | 'SECURE_CONTRACT') => ({
      eligibility: { legislativeCountry: 'Wales' as const },
      tenancy: { occupationContractType },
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

  describe('on a regulated tenancy', () => {
    const REGULATED = { tenancy: { tenancyType: 'REGULATED' as const } };

    it('keeps the regulated grounds, Others and the owed rent answer with Ground 1, and drops the assured grounds', () => {
      expect(
        normaliseClaim({
          ...REGULATED,
          grounds: {
            hasRentArrearsGrounds: 'YES',
            rentArrearsGrounds: ['GROUND_8'],
            hasOtherGrounds: 'YES',
            otherGrounds: ['GROUND_6', 'OTHER'],
            otherGroundsDetails: 'Subletting',
            groundReasons: [{ id: 'a', value: { ground: 'GROUND_6', reason: 'Stale' } }],
            regulatedGrounds: ['REGULATED_GROUND_1', 'REGULATED_GROUND_13'],
            regulatedGroundReasons: [{ id: 'b', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday let' } }],
          },
          rentArrears: { rentAmount: '100000' },
        })
      ).toEqual({
        ...REGULATED,
        grounds: {
          hasRentArrearsGrounds: 'YES',
          otherGrounds: ['OTHER'],
          otherGroundsDetails: 'Subletting',
          regulatedGrounds: ['REGULATED_GROUND_1', 'REGULATED_GROUND_13'],
          regulatedGroundReasons: [{ id: 'b', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday let' } }],
        },
        rentArrears: { rentAmount: '100000' },
      });
    });

    it('drops the owed rent answer and the rent arrears answers without Ground 1', () => {
      expect(
        normaliseClaim({
          ...REGULATED,
          grounds: { hasRentArrearsGrounds: 'YES', regulatedGrounds: ['REGULATED_GROUND_13'] },
          rentArrears: { rentAmount: '100000' },
        })
      ).toEqual({ ...REGULATED, grounds: { regulatedGrounds: ['REGULATED_GROUND_13'] } });
    });

    it('drops the rent arrears answers when no rent is owed under Ground 1', () => {
      expect(
        normaliseClaim({
          ...REGULATED,
          grounds: { hasRentArrearsGrounds: 'NO', regulatedGrounds: ['REGULATED_GROUND_1'] },
          rentArrears: { rentAmount: '100000' },
        })
      ).toEqual({ ...REGULATED, grounds: { hasRentArrearsGrounds: 'NO', regulatedGrounds: ['REGULATED_GROUND_1'] } });
    });

    it('drops the regulated grounds on any other tenancy', () => {
      expect(
        normaliseClaim({
          tenancy: { tenancyType: 'ASSURED' },
          grounds: {
            otherGrounds: ['GROUND_6'],
            regulatedGrounds: ['REGULATED_GROUND_13'],
            regulatedGroundReasons: [{ id: 'b', value: { ground: 'REGULATED_GROUND_13', reason: 'Holiday let' } }],
          },
        }).grounds
      ).toEqual({ otherGrounds: ['GROUND_6'] });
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

  it('keeps the text message answers of a claimant who does not want calls', () => {
    expect(
      normaliseClaim({ claimant: { contactByPhone: 'NO', contactByText: 'YES', textMessageNumber: '07700900111' } })
    ).toEqual({ claimant: { contactByPhone: 'NO', contactByText: 'YES', textMessageNumber: '07700900111' } });
  });

  it('drops details that went with answers since changed', () => {
    expect(
      normaliseClaim({
        defendants: [
          { value: { nameKnown: 'NO', firstName: 'A', addressSameAsProperty: 'YES', address: { AddressLine1: '1' } } },
        ],
        notice: { noticeServed: 'YES', noticeMethods: ['EMAIL'], emailedTo: 'a@b.test', postedDate: '2026-01-01' },
        grounds: { otherGrounds: ['GROUND_1'], otherGroundsDetails: 'x' },
        claimant: { contactByPhone: 'YES', contactByText: 'NO', textMessageNumber: '07700900000' },
      })
    ).toEqual({
      defendants: [{ value: { nameKnown: 'NO', addressSameAsProperty: 'YES' } }],
      additionalDefendants: 'NO',
      notice: { noticeServed: 'YES', noticeMethods: ['EMAIL'], emailedTo: 'a@b.test' },
      grounds: { otherGrounds: ['GROUND_1'] },
      claimant: { contactByPhone: 'YES', contactByText: 'NO' },
    });
  });

  it.each([
    ['UPLOAD_STATEMENT', 'rentStatementDocuments'],
    ['TABLE', 'rentHistoryTable'],
  ] as const)('keeps only the rent history %s proves the arrears with', (proofType, kept) => {
    const rentArrears = normaliseClaim({
      rentArrears: {
        proofType,
        rentFrequency: 'MONTHLY',
        rentStatementDocuments: [],
        rentHistoryTable: [],
      },
    }).rentArrears as Record<string, unknown>;
    expect(Object.keys(rentArrears).filter(key => key.startsWith('rent') && key !== 'rentFrequency')).toEqual([kept]);
  });

  it('keeps a rent statement table for rent paid at another frequency until how they pay is answered', () => {
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', proofType: 'TABLE', rentHistoryTable: [{ value: {} }] } })
        .rentArrears
    ).toEqual({ rentFrequency: 'OTHER', proofType: 'TABLE', rentHistoryTable: [{ value: {} }] });
  });

  it('keeps a rent statement table for rent paid at fixed intervals, but not for an informal arrangement', () => {
    const table = { proofType: 'TABLE' as const, rentHistoryTable: [{ value: {} }] };
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'FIXED_INTERVALS', ...table } })
        .rentArrears
    ).toMatchObject({ proofType: 'TABLE', rentHistoryTable: [{ value: {} }] });
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL', ...table } }).rentArrears
    ).toEqual({ rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL', proofType: 'UPLOAD_STATEMENT' });
  });

  it('keeps the rent interval only for rent paid at fixed intervals that is created', () => {
    const interval = { rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' as const };
    const fixed = { rentFrequency: 'OTHER' as const, rentPaymentPattern: 'FIXED_INTERVALS' as const, ...interval };
    expect(normaliseClaim({ rentArrears: { ...fixed, proofType: 'TABLE' } }).rentArrears).toMatchObject(interval);
    const uploaded = normaliseClaim({ rentArrears: { ...fixed, proofType: 'UPLOAD_STATEMENT' } }).rentArrears;
    expect(uploaded).not.toHaveProperty('rentIntervalCount');
    expect(uploaded).not.toHaveProperty('rentIntervalUnit');
    const monthly = normaliseClaim({
      rentArrears: { ...fixed, rentFrequency: 'MONTHLY', proofType: 'TABLE' },
    }).rentArrears;
    expect(monthly).not.toHaveProperty('rentIntervalCount');
  });

  it('never writes the other frequency details that are no longer asked', () => {
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', otherFrequencyDetails: 'Every 3 weeks' } }).rentArrears
    ).not.toHaveProperty('otherFrequencyDetails');
  });

  it('keeps how they pay rent only for rent paid at another frequency', () => {
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' } }).rentArrears
    ).toHaveProperty('rentPaymentPattern', 'INFORMAL');
    expect(
      normaliseClaim({ rentArrears: { rentFrequency: 'WEEKLY', rentPaymentPattern: 'INFORMAL' } }).rentArrears
    ).not.toHaveProperty('rentPaymentPattern');
  });

  it('keeps the due day only for monthly rent and the due weekday only for weekly rent that is created', () => {
    const created = { proofType: 'TABLE' as const, rentDueDay: 5, rentDueWeekday: 'FRIDAY' as const };
    expect(normaliseClaim({ rentArrears: { ...created, rentFrequency: 'MONTHLY' } }).rentArrears).toEqual({
      ...created,
      rentFrequency: 'MONTHLY',
      rentDueWeekday: undefined,
    });
    expect(normaliseClaim({ rentArrears: { ...created, rentFrequency: 'WEEKLY' } }).rentArrears).toEqual({
      ...created,
      rentFrequency: 'WEEKLY',
      rentDueDay: undefined,
    });
    const uploaded = normaliseClaim({
      rentArrears: { ...created, proofType: 'UPLOAD_STATEMENT', rentFrequency: 'WEEKLY' },
    }).rentArrears;
    expect(uploaded).not.toHaveProperty('rentDueWeekday');
    expect(uploaded).not.toHaveProperty('rentDueDay');
  });

  it('drops grounds the claimant said no to', () => {
    expect(
      normaliseClaim({
        grounds: { hasRentArrearsGrounds: 'NO', rentArrearsGrounds: ['GROUND_8'], otherGrounds: ['GROUND_1'] },
      })
    ).toEqual({ grounds: { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1'] } });
  });

  it('says there are additional defendants exactly when there is more than one', () => {
    expect(normaliseClaim({ defendants: [{ value: {} }] }).additionalDefendants).toBe('NO');
    expect(
      normaliseClaim({ defendants: [{ value: {} }, { value: {} }], additionalDefendants: 'NO' }).additionalDefendants
    ).toBe('YES');
    expect(normaliseClaim({}).additionalDefendants).toBeUndefined();
  });

  it("drops each additional claimant's answers the claimant turned away from", () => {
    const { additionalClaimants } = normaliseClaim({
      claimant: { multipleClaimants: 'YES' },
      additionalClaimants: [
        {
          value: {
            individualOrOrganisation: 'ORGANISATION',
            firstName: 'Jo',
            organisationName: 'Acme Ltd',
            contactByPhone: 'NO',
            phoneNumber: '0123',
            contactByText: 'NO',
            textMessageNumber: '0456',
          },
        },
      ],
    });
    expect(additionalClaimants).toEqual([
      {
        value: {
          individualOrOrganisation: 'ORGANISATION',
          organisationName: 'Acme Ltd',
          contactByPhone: 'NO',
          contactByText: 'NO',
        },
      },
    ]);
  });

  it('drops the additional claimants, and whether there are more, when no one else is claiming', () => {
    const normalised = normaliseClaim({
      claimant: { multipleClaimants: 'NO' },
      additionalClaimants: [{ value: {} }],
      additionalClaimantsConfirmed: 'YES',
    });
    expect(normalised.additionalClaimants).toBeUndefined();
    expect(normalised.additionalClaimantsConfirmed).toBeUndefined();
    expect(
      normaliseClaim({ claimant: { multipleClaimants: 'YES' }, additionalClaimantsConfirmed: 'YES' })
        .additionalClaimantsConfirmed
    ).toBe('YES');
  });

  it('keeps only the grounds that apply to the kind of tenancy', () => {
    const excluded = {
      eligibility: { legislativeCountry: 'England' as const },
      tenancy: { tenancyType: 'EXCLUDED' as const },
    };
    expect(
      normaliseClaim({
        ...excluded,
        grounds: {
          hasRentArrearsGrounds: 'YES',
          rentArrearsGrounds: ['GROUND_8'],
          hasExcludedGrounds: 'NO',
          excludedGrounds: ['OTHER'],
        },
        rentArrears: { rentAmount: '100' },
      })
    ).toEqual({ ...excluded, grounds: { hasExcludedGrounds: 'NO' } });
    expect(
      normaliseClaim({
        ...excluded,
        grounds: { hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'], excludedOtherGroundDetails: 'x' },
        rentArrears: { rentAmount: '100' },
      })
    ).toEqual({
      ...excluded,
      grounds: { hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'] },
      rentArrears: { rentAmount: '100' },
    });
    expect(
      normaliseClaim({
        tenancy: { tenancyType: 'ASSURED' },
        grounds: {
          hasRentArrearsGrounds: 'YES',
          hasExcludedGrounds: 'YES',
          excludedGrounds: ['OTHER'],
          excludedReason: 'x',
        },
      }).grounds
    ).toEqual({ hasRentArrearsGrounds: 'YES' });
  });

  it('keeps the rent due day only for monthly rent', () => {
    expect(normaliseClaim({ rentArrears: { rentFrequency: 'WEEKLY', rentDueDay: 1 } }).rentArrears).toEqual({
      rentFrequency: 'WEEKLY',
    });
  });
});

describe('restoreUnreadable', () => {
  it('puts back a saved answer the page could not read, and takes every answer it could', () => {
    expect(
      restoreUnreadable(
        { rentArrears: { rentAmount: '100000', currentArrears: '5000' }, claimant: { firstName: 'Billy' } },
        { rentArrears: { rentAmount: UNREADABLE, currentArrears: '6000' }, claimant: { firstName: 'Bill' } }
      )
    ).toEqual({ rentArrears: { rentAmount: '100000', currentArrears: '6000' }, claimant: { firstName: 'Bill' } });
  });

  it('leaves an answer the claimant cleared cleared', () => {
    expect(
      restoreUnreadable({ rentArrears: { recoverySteps: 'Letters' } }, { rentArrears: { recoverySteps: undefined } })
    ).toEqual({ rentArrears: { recoverySteps: undefined } });
  });

  it('drops an unreadable answer that had nothing saved', () => {
    expect(restoreUnreadable({}, { notice: { postedDate: UNREADABLE } })).toEqual({
      notice: { postedDate: undefined },
    });
  });

  it('restores field by field inside the edited collection item, matched by id, by ground, or else by position', () => {
    const saved = {
      defendants: [
        { id: 'a', value: { firstName: 'Ann' } },
        { id: 'b', value: { firstName: 'Bob', lastName: 'Smith' } },
      ],
      rentArrears: { rentHistoryTable: [{ value: { datePaid: '2026-06-05', amountPaid: '100' } }] },
      grounds: { groundReasons: [{ value: { ground: 'GROUND_2', reason: 'Mortgage' } }] },
    };
    const updated = {
      defendants: [
        { id: 'b', value: { firstName: 'Robert', lastName: UNREADABLE } },
        { id: 'a', value: { firstName: 'Ann' } },
      ],
      rentArrears: { rentHistoryTable: [{ value: { datePaid: UNREADABLE, amountPaid: '200' } }] },
      grounds: {
        groundReasons: [{ value: { ground: 'GROUND_1' } }, { value: { ground: 'GROUND_2', reason: UNREADABLE } }],
      },
    };
    expect(restoreUnreadable(saved, updated)).toEqual({
      defendants: [
        { id: 'b', value: { firstName: 'Robert', lastName: 'Smith' } },
        { id: 'a', value: { firstName: 'Ann' } },
      ],
      rentArrears: { rentHistoryTable: [{ value: { datePaid: '2026-06-05', amountPaid: '200' } }] },
      grounds: {
        groundReasons: [{ value: { ground: 'GROUND_1' } }, { value: { ground: 'GROUND_2', reason: 'Mortgage' } }],
      },
    });
  });

  it('takes a changed list of choices whole', () => {
    expect(restoreUnreadable({ grounds: { otherGrounds: ['GROUND_1'] } }, { grounds: { otherGrounds: [] } })).toEqual({
      grounds: { otherGrounds: [] },
    });
  });
});

describe('answeredClaim', () => {
  const answered = (body: Record<string, unknown>, apply: (claim: CitizenPossessionClaim) => void) => {
    const req = request();
    req.body = body;
    req.res!.locals.validatedCase = new CcdCaseModel({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 4, rentArrears: { rentAmount: '100000' } } },
    });
    return answeredClaim(req, apply);
  };

  it('keeps the saved amount when the one given cannot be read', () => {
    expect(
      answered({ action: 'saveForLater' }, claim => (claim.rentArrears = { rentAmount: UNREADABLE })).rentArrears
    ).toEqual({
      rentAmount: '100000',
    });
  });

  it('takes the version the page was showing over the one the request loaded', () => {
    expect(answered({ draftVersion: '3' }, () => undefined).draftVersion).toBe(3);
    expect(answered({}, () => undefined).draftVersion).toBe(4);
  });
});

describe('saveClaimDraft', () => {
  it('saves the whole claim through the draft page and keeps the request’s case up to date', async () => {
    service.updateDraft.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { claimant: { firstName: 'Billy' } } },
    });
    const req = request();

    await saveClaimDraft(req, { claimant: { firstName: 'Billy' } });

    expect(service.updateDraft).toHaveBeenCalledWith(
      { id: 'citizenMakePossessionClaim', pageId: 'citizenMakePossessionClaimDraftSavePage' },
      'token',
      CASE,
      { citizenPossessionClaim: { claimant: { firstName: 'Billy' } } }
    );
    expect(req.res?.locals.validatedCase?.data).toEqual({
      propertyAddress: { AddressLine1: '1' },
      citizenPossessionClaim: { claimant: { firstName: 'Billy' } },
    });
  });

  it('tells pcs-api a save made with Save for later was one, without keeping it on the claim', async () => {
    service.updateDraft.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { claimant: { firstName: 'Billy' }, draftVersion: 2 } },
    });
    const req = request();
    req.body = { action: 'saveForLater' };

    await saveClaimDraft(req, { claimant: { firstName: 'Billy' } });

    expect(service.updateDraft).toHaveBeenCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { claimant: { firstName: 'Billy' }, saveForLater: 'YES' },
    });
    expect(req.res?.locals.validatedCase?.data?.citizenPossessionClaim).toEqual({
      claimant: { firstName: 'Billy' },
      draftVersion: 2,
    });
  });

  it('does not say a Save and continue was a Save for later, even from a claim that says so', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: {} } });
    const req = request();
    req.body = { action: 'continue' };

    await saveClaimDraft(req, { claimant: { firstName: 'Billy' }, saveForLater: 'YES' });

    expect(service.updateDraft).toHaveBeenCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { claimant: { firstName: 'Billy' } },
    });
  });

  it('takes a repeat of a Save for later that already went through as done', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, claimant: { firstName: 'Billy' } } },
    });
    const req = request();
    req.body = { action: 'saveForLater' };

    await expect(saveClaimDraft(req, { draftVersion: 4, claimant: { firstName: 'Billy' } })).resolves.toBeUndefined();
  });

  it('takes a repeat of a save that already went through as done', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: {
        citizenPossessionClaim: {
          draftVersion: 5,
          defendants: [{ id: 'kept', value: { nameKnown: 'NO' } }],
          additionalDefendants: 'NO',
        },
      },
    });
    const req = request();
    await saveClaimDraft(req, { draftVersion: 4, defendants: [{ id: 'another', value: { nameKnown: 'NO' } }] });
    expect(req.res?.locals.validatedCase?.data?.citizenPossessionClaim?.draftVersion).toBe(5);
  });

  it('takes the repeat as done when pcs-api returns the chosen grounds and methods in another order', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: {
        citizenPossessionClaim: {
          draftVersion: 5,
          grounds: { otherGrounds: ['GROUND_14', 'GROUND_1A'] },
          notice: { noticeServed: 'YES', noticeMethods: ['EMAIL', 'FIRST_CLASS_POST'] },
        },
      },
    });
    await expect(
      saveClaimDraft(request(), {
        draftVersion: 4,
        grounds: { otherGrounds: ['GROUND_1A', 'GROUND_14'] },
        notice: { noticeServed: 'YES', noticeMethods: ['FIRST_CLASS_POST', 'EMAIL'] },
      })
    ).resolves.toBeUndefined();
  });

  it('refuses a save after another tab saved different answers', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, claimant: { firstName: 'Other tab' } } },
    });
    await expect(
      saveClaimDraft(request(), { draftVersion: 4, claimant: { firstName: 'This tab' } })
    ).rejects.toMatchObject({
      reasons: ['DRAFT_CHANGED'],
    });
  });

  it('refuses a save whose answers the claim saved by another tab drops, though what is left matches (HDPI-10424)', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    const companyClaim = { claimant: { individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme' } } as const;
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, ...companyClaim } },
    });
    await expect(
      saveClaimDraft(request(), {
        draftVersion: 4,
        claimant: { ...companyClaim.claimant, firstName: 'Joanna', lastName: 'Smith' },
      })
    ).rejects.toMatchObject({ reasons: ['DRAFT_CHANGED'] });
  });

  it('normalises the claim once', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    await saveClaimDraft(request(), { claimant: { individualOrOrganisation: 'ORGANISATION', firstName: 'A' } });
    expect(service.updateDraft).toHaveBeenLastCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { claimant: { individualOrOrganisation: 'ORGANISATION' } },
    });
  });

  it('refuses to save without a case', async () => {
    const req = request();
    delete req.res!.locals.validatedCase;
    await expect(saveClaimDraft(req, {})).rejects.toThrow('Cannot save the claim');
  });

  it('keeps the saved confirmations rather than the claim’s own', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    const req = request();
    req.res!.locals.validatedCase!.data.citizenPossessionClaim = { confirmedSections: ['claimant-cya'] };
    await saveClaimDraft(req, { confirmedSections: ['claimant-cya', 'defendant-cya'] });
    expect(service.updateDraft).toHaveBeenLastCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { confirmedSections: ['claimant-cya'] },
    });
  });

  it('saves the confirmations it is given once each, and none when there are none', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    await saveClaimDraft(request(), {}, ['notice-cya', 'notice-cya']);
    expect(service.updateDraft.mock.lastCall?.[3]).toEqual({
      citizenPossessionClaim: { confirmedSections: ['notice-cya'] },
    });
    await saveClaimDraft(request(), { confirmedSections: ['notice-cya'] }, []);
    expect(service.updateDraft.mock.lastCall?.[3].citizenPossessionClaim).not.toHaveProperty(
      'confirmedSections',
      expect.anything()
    );
  });
});

describe('answersChanged', () => {
  it('ignores confirmations, draft versions, collection ids and the order of choices', () => {
    expect(
      answersChanged(
        { draftVersion: 1, confirmedSections: ['claimant-cya'], defendants: [{ id: 'a', value: { nameKnown: 'NO' } }] },
        { draftVersion: 2, defendants: [{ id: 'b', value: { nameKnown: 'NO' } }] }
      )
    ).toBe(false);
    expect(
      answersChanged(
        { notice: { noticeServed: 'YES', noticeMethods: ['EMAIL', 'FIRST_CLASS_POST'] } },
        { notice: { noticeServed: 'YES', noticeMethods: ['FIRST_CLASS_POST', 'EMAIL'] } }
      )
    ).toBe(false);
  });

  it('compares the answers as they would be saved', () => {
    expect(
      answersChanged(
        { claimant: { individualOrOrganisation: 'INDIVIDUAL', firstName: 'A' } },
        { claimant: { individualOrOrganisation: 'INDIVIDUAL', firstName: 'A', organisationName: 'Gone Ltd' } }
      )
    ).toBe(false);
    expect(answersChanged({ claimant: { firstName: 'A' } }, { claimant: { firstName: 'B' } })).toBe(true);
  });
});

describe('submitClaim', () => {
  beforeEach(() => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: { draftVersion: 8 } } });
    service.startCaseEvent.mockResolvedValue({ id: CASE, data: {}, eventToken: 'event-token' });
  });

  it('saves the last answers as the draft, then submits the event, which submits the saved draft', async () => {
    service.submitCaseEvent.mockResolvedValue({
      id: CASE,
      data: {},
      after_submit_callback_response: {
        confirmation_body: JSON.stringify({ serviceRequestReference: 'SR-1', feeAmount: '40400' }),
      },
    });

    await expect(
      submitClaim(request(), { draftVersion: 7, submission: { statementOfTruthAgreed: 'YES' } })
    ).resolves.toEqual({
      serviceRequestReference: 'SR-1',
      feeAmount: '40400',
    });
    expect(service.updateDraft).toHaveBeenCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { draftVersion: 7, submission: { statementOfTruthAgreed: 'YES' } },
    });
    expect(service.updateDraft.mock.invocationCallOrder[0]).toBeLessThan(
      service.submitCaseEvent.mock.invocationCallOrder[0]
    );
    expect(service.submitCaseEvent).toHaveBeenCalledWith('token', CASE, 'citizenMakePossessionClaim', 'event-token', {
      citizenPossessionClaim: { draftVersion: 8 },
    });
  });

  it('passes on a refusal because the draft changed elsewhere', async () => {
    service.submitCaseEvent.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    await expect(submitClaim(request(), {})).rejects.toMatchObject({ reasons: ['DRAFT_CHANGED'] });
  });

  it('reads the fee from the claim when the confirmation has none', async () => {
    service.submitCaseEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { submission: { serviceRequestReference: 'SR-2', feeAmount: '40400' } } },
      after_submit_callback_response: { confirmation_body: 'not json' },
    });
    await expect(submitClaim(request(), {})).resolves.toEqual({ serviceRequestReference: 'SR-2', feeAmount: '40400' });
  });

  it('gives no fee when Help with Fees covers it, even if the claim shows an earlier fee', async () => {
    service.submitCaseEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { submission: { serviceRequestReference: 'SR-2', feeAmount: '40400' } } },
      after_submit_callback_response: { confirmation_body: JSON.stringify({ paymentRequired: false }) },
    });
    await expect(submitClaim(request(), {})).resolves.toBeUndefined();
  });

  it('gives no fee when pcs-api asks for none', async () => {
    service.submitCaseEvent.mockResolvedValue({ id: CASE, data: {} });
    await expect(submitClaim(request(), {})).resolves.toBeUndefined();
  });

  it('refuses to submit without a signed-in user', async () => {
    const req = request();
    delete (req.session as { user?: unknown }).user;
    await expect(submitClaim(req, {})).rejects.toThrow('Cannot submit the claim');
  });
});
