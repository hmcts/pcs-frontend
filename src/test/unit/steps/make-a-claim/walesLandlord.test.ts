import type { Request } from 'express';

import { CallbackRejectedError } from '../../../../main/HttpError';
import type {
  CitizenGrounds,
  CitizenPossessionClaim,
} from '../../../../main/services/citizenPossessionClaim.interface';
import { withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import { claimMappings } from '../../../../main/steps/make-a-claim/claimMapping';
import { prefixValidator } from '../../../../main/steps/make-a-claim/formValues';
import { submitRefusalOutcome } from '../../../../main/steps/make-a-claim/submitErrors';
import {
  cannotContinueUrl,
  firstBlockUrl,
  redirectWhenBlocked,
  walesBlocksOf,
} from '../../../../main/steps/make-a-claim/walesBlocks';

const CASE = '1777027600017761';
const WALES = { eligibility: { legislativeCountry: 'Wales' } } as const;
const S178 = { walesMandatoryGrounds: ['LANDLORD_NOTICE_PERIODIC_S178'] } as CitizenGrounds;

function requestFor(claim: CitizenPossessionClaim = {}): Request {
  return {
    query: {},
    res: { locals: { validatedCase: { id: CASE, data: { citizenPossessionClaim: claim } } } },
  } as unknown as Request;
}

function roundTrip(step: string, body: Record<string, unknown>, claim: CitizenPossessionClaim = {}) {
  const mapping = claimMappings[step];
  const saved = structuredClone(claim);
  mapping.fromForm!(saved, body, requestFor(saved));
  return {
    saved,
    form: mapping.toForm?.(saved, requestFor(saved)),
    answered: mapping.isAnswered?.(saved, requestFor(saved)),
  };
}

describe('walesBlocksOf', () => {
  it('has no blocks in England, whatever the answers', () => {
    expect(
      walesBlocksOf({
        eligibility: { legislativeCountry: 'England' },
        welshCompliance: { writtenTermsServed: 'NO', rentSmartWalesLicensed: 'NO', licensedAgentAppointed: 'NO' },
      })
    ).toEqual([]);
  });

  it('blocks written terms not served', () => {
    expect(walesBlocksOf({ ...WALES, welshCompliance: { writtenTermsServed: 'NO' } })).toEqual([
      'WRITTEN_TERMS_NOT_SERVED',
    ]);
  });

  it('blocks only when neither licensed nor using a licensed agent', () => {
    expect(walesBlocksOf({ ...WALES, welshCompliance: { rentSmartWalesLicensed: 'NO' } })).toEqual([]);
    expect(
      walesBlocksOf({ ...WALES, welshCompliance: { rentSmartWalesLicensed: 'NO', licensedAgentAppointed: 'YES' } })
    ).toEqual([]);
    expect(
      walesBlocksOf({ ...WALES, welshCompliance: { rentSmartWalesLicensed: 'NO', licensedAgentAppointed: 'NO' } })
    ).toEqual(['NOT_LICENSED_BY_RENT_SMART_WALES']);
  });

  it.each<[string, CitizenPossessionClaim]>([
    ['hasEnergyPerformanceCertificate', { walesDocs_HasEnergyPerformanceCertificate: 'NO' }],
    ['energyPerformanceServed', { welshCompliance: { energyPerformanceServed: 'NO' } }],
    ['hasGasSafetyReport', { walesDocs_HasGasSafetyReport: 'NO' }],
    ['gasSafetyReportServed', { welshCompliance: { gasSafetyReportServed: 'NO' } }],
    ['hasElectricalInstallationConditionReport', { walesDocs_HasElectricalInstallationConditionReport: 'NO' }],
    ['electricalInstallationServed', { welshCompliance: { electricalInstallationServed: 'NO' } }],
  ])('blocks %s No on a section 178 claim only', (_answer, answers) => {
    expect(walesBlocksOf({ ...WALES, ...answers })).toEqual([]);
    expect(walesBlocksOf(withGrounds({ ...WALES, ...answers }, S178))).toEqual(['MANDATORY_DOCUMENT_MISSING']);
  });
});

describe('redirectWhenBlocked', () => {
  it('sends a page whose answer stops the claim to cannot continue, with Back to that page', async () => {
    const req = requestFor({ ...WALES, welshCompliance: { writtenTermsServed: 'NO' } });
    await expect(redirectWhenBlocked('written-terms-served', 'WRITTEN_TERMS_NOT_SERVED')(req)).resolves.toBe(
      `/case/${CASE}/make-a-claim/cannot-continue?reason=WRITTEN_TERMS_NOT_SERVED&from=written-terms-served`
    );
  });

  it('lets the claimant carry on when the page did not cause the block', async () => {
    const req = requestFor({ ...WALES, welshCompliance: { writtenTermsServed: 'NO' } });
    await expect(redirectWhenBlocked('hmo', 'MANDATORY_DOCUMENT_MISSING')(req)).resolves.toBeUndefined();
  });

  it('stops a claimant who ticks section 178 after saying a document is missing', async () => {
    const req = requestFor(withGrounds({ ...WALES, walesDocs_HasGasSafetyReport: 'NO' }, S178));
    await expect(redirectWhenBlocked('wales-grounds', 'MANDATORY_DOCUMENT_MISSING')(req)).resolves.toBe(
      cannotContinueUrl(req, 'MANDATORY_DOCUMENT_MISSING', 'wales-grounds')
    );
  });

  it('sends Back to the document answered No, not to a document page kept at Yes', async () => {
    const req = requestFor(
      withGrounds(
        { ...WALES, walesDocs_HasGasSafetyReport: 'NO', welshCompliance: { energyPerformanceServed: 'YES' } },
        S178
      )
    );
    await expect(redirectWhenBlocked('epc-served', 'MANDATORY_DOCUMENT_MISSING')(req)).resolves.toBe(
      `/case/${CASE}/make-a-claim/cannot-continue?reason=MANDATORY_DOCUMENT_MISSING&from=gas-safety-available`
    );
  });

  it('keeps Back on a document page whose own answer is No', async () => {
    const req = requestFor(
      withGrounds(
        { ...WALES, walesDocs_HasGasSafetyReport: 'NO', welshCompliance: { electricalInstallationServed: 'NO' } },
        S178
      )
    );
    await expect(redirectWhenBlocked('eicr-served', 'MANDATORY_DOCUMENT_MISSING')(req)).resolves.toBe(
      `/case/${CASE}/make-a-claim/cannot-continue?reason=MANDATORY_DOCUMENT_MISSING&from=eicr-served`
    );
  });
});

describe('cannotContinueUrl with no page given, as from check your answers or submit', () => {
  it.each([
    [{ writtenTermsServed: 'NO' }, undefined, 'WRITTEN_TERMS_NOT_SERVED', 'written-terms-served'],
    [
      { rentSmartWalesLicensed: 'NO', licensedAgentAppointed: 'NO' },
      undefined,
      'NOT_LICENSED_BY_RENT_SMART_WALES',
      'licensed-agent',
    ],
    [{ energyPerformanceServed: 'NO' }, S178, 'MANDATORY_DOCUMENT_MISSING', 'epc-served'],
  ] as const)('sends Back to the answer that stopped the claim (%j)', (tenancy, grounds, block, from) => {
    const req = requestFor(withGrounds({ ...WALES, welshCompliance: { ...tenancy } }, grounds ?? {}));
    expect(firstBlockUrl(req)).toBe(`/case/${CASE}/make-a-claim/cannot-continue?reason=${block}&from=${from}`);
    expect(cannotContinueUrl(req, block)).toBe(firstBlockUrl(req));
  });

  it('goes to the task list when the claim no longer has that block', () => {
    expect(cannotContinueUrl(requestFor(WALES), 'WRITTEN_TERMS_NOT_SERVED')).toBe(
      `/case/${CASE}/make-a-claim/cannot-continue?reason=WRITTEN_TERMS_NOT_SERVED`
    );
  });
});

describe('submitRefusalOutcome for a Wales claim', () => {
  it('sends a blocked claim to cannot continue', () => {
    expect(submitRefusalOutcome(new CallbackRejectedError(['BLOCKED:NOT_LICENSED_BY_RENT_SMART_WALES'], 422))).toEqual({
      blocked: 'NOT_LICENSED_BY_RENT_SMART_WALES',
    });
  });

  it('ignores a block it does not know', () => {
    expect(submitRefusalOutcome(new CallbackRejectedError(['BLOCKED:SOMETHING_ELSE'], 422))).toEqual({
      codes: ['failed'],
    });
  });
});

describe('Wales landlord mappings', () => {
  it('saves how a document was served, keeping only the chosen ways', () => {
    const { saved, form, answered } = roundTrip(
      'epc-method',
      {
        methods: ['EMAIL'],
        'methods.emailedTo': 'holder@example.test',
        'methods.emailedDate-day': '3',
        'methods.emailedDate-month': '2',
        'methods.emailedDate-year': '2026',
        'methods.postedDate-day': '1',
        'methods.postedDate-month': '1',
        'methods.postedDate-year': '2026',
      },
      { ...WALES, welshCompliance: { energyPerformanceServed: 'YES' } }
    );
    expect(saved.welshCompliance?.energyPerformanceService).toEqual(
      expect.objectContaining({
        methods: ['EMAIL'],
        emailedTo: 'holder@example.test',
        emailedDate: '2026-02-03',
        postedDate: undefined,
      })
    );
    expect(form).toMatchObject({ methods: ['EMAIL'], 'methods.emailedTo': 'holder@example.test' });
    expect(answered).toBe(true);
  });

  it('stores a permitted place under the case data’s name for it, and shows it as the page’s', () => {
    const { saved, form, answered } = roundTrip(
      'written-terms-method',
      {
        methods: ['PERMITTED_PLACE'],
        'methods.deliveredDate-day': '4',
        'methods.deliveredDate-month': '2',
        'methods.deliveredDate-year': '2026',
      },
      { ...WALES, welshCompliance: { writtenTermsServed: 'YES' } }
    );
    expect(saved.welshCompliance?.writtenTermsService).toMatchObject({
      methods: ['DELIVERED_PERMITTED_PLACE'],
      deliveredDate: '2026-02-04',
    });
    expect(form).toMatchObject({ methods: ['PERMITTED_PLACE'] });
    expect(answered).toBe(true);
  });

  describe('a how-served page counts as answered only when each way ticked has its date and details', () => {
    it.each(['written-terms-method', 'epc-method', 'gas-safety-method', 'eicr-method'])('%s', step => {
      const tenancy = (service: Record<string, unknown>) => ({
        welshCompliance: {
          writtenTermsService: service,
          energyPerformanceService: service,
          gasSafetyReportService: service,
          electricalInstallationService: service,
        },
      });
      const isAnswered = (service: Record<string, unknown>) =>
        claimMappings[step].isAnswered!({ ...WALES, ...tenancy(service) } as CitizenPossessionClaim, requestFor());
      expect(isAnswered({ methods: [] })).toBe(false);
      expect(isAnswered({ methods: ['EMAIL'], emailedDate: '2026-02-03' })).toBe(false);
      expect(isAnswered({ methods: ['EMAIL'], emailedTo: 'holder@example.test' })).toBe(false);
      expect(
        isAnswered({
          methods: ['EMAIL', 'FIRST_CLASS_POST'],
          emailedTo: 'holder@example.test',
          emailedDate: '2026-02-03',
        })
      ).toBe(false);
      expect(
        isAnswered({
          methods: ['EMAIL', 'FIRST_CLASS_POST'],
          emailedTo: 'holder@example.test',
          emailedDate: '2026-02-03',
          postedDate: '2026-02-01',
        })
      ).toBe(true);
    });
  });

  it.each([
    ['rent-smart-wales', { rentSmartWalesLicensed: 'YES' }, false],
    ['rent-smart-wales', { rentSmartWalesLicensed: 'YES', landlordRegistrationNumber: 'RN1' }, true],
    ['rent-smart-wales', { rentSmartWalesLicensed: 'NO' }, true],
    ['licensed-agent', { licensedAgentAppointed: 'YES', licensedAgentName: 'Agent' }, false],
    [
      'licensed-agent',
      { licensedAgentAppointed: 'YES', licensedAgentName: 'Agent', licensedAgentRegistrationNumber: 'LR1' },
      true,
    ],
    ['licensed-agent', { licensedAgentAppointed: 'NO' }, true],
    ['deposit-protected', { depositProtected: 'YES' }, false],
    ['deposit-protected', { depositProtected: 'YES', depositSchemeNumber: 'DPS-1' }, true],
    ['deposit-protected', { depositProtected: 'NO' }, false],
    ['deposit-protected', { depositProtected: 'NO', depositNotProtectedReason: 'Returned' }, true],
    ['written-terms-available', { writtenTermsAvailable: 'NO' }, false],
    ['written-terms-available', { writtenTermsAvailable: 'NO', noWrittenTermsReason: 'Lost' }, true],
    ['epc-served', { energyPerformanceServed: 'NO' }, false],
    ['epc-served', { energyPerformanceServed: 'NO', noEnergyPerformanceServedReason: 'Not given' }, true],
  ] as const)('counts %s with %j as answered: %s', (step, tenancy, answered) => {
    const claim = { ...WALES, welshCompliance: tenancy } as CitizenPossessionClaim;
    expect(claimMappings[step].isAnswered!(claim, requestFor(claim))).toBe(answered);
  });

  it.each([
    [{ occupationLicenceTypeWales: 'OTHER' }, false],
    [{ occupationLicenceTypeWales: 'OTHER', otherLicenceTypeDetails: 'A licence' }, true],
    [{ occupationLicenceTypeWales: 'SECURE_CONTRACT' }, true],
  ] as const)('counts occupation-contract-type with %j as answered: %s', (occupationLicenceDetailsWales, answered) => {
    const claim = { ...WALES, occupationLicenceDetailsWales } as CitizenPossessionClaim;
    expect(claimMappings['occupation-contract-type'].isAnswered!(claim, requestFor(claim))).toBe(answered);
  });

  it.each([
    [{ walesMandatoryGrounds: ['FAILURE_TO_GIVE_UP_POSSESSION_S170'] }, true],
    [{ otherGrounds: ['OTHER'] }, false],
    [{ otherGrounds: ['OTHER'], otherGroundsDetails: 'Something else' }, true],
    [{ walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'] }, false],
    [
      { walesDiscretionaryGrounds: ['ESTATE_MANAGEMENT_GROUNDS_S160'], walesEstateManagementGrounds: ['CHARITIES'] },
      true,
    ],
    [{}, false],
  ] as const)('counts the Wales grounds %j as answered: %s', (grounds, answered) => {
    const claim = withGrounds({ ...WALES }, grounds as CitizenGrounds);
    expect(claimMappings['wales-grounds'].isAnswered!(claim, requestFor(claim))).toBe(answered);
  });

  it('keeps the registration number only when licensed, and clears the agent', () => {
    const { saved } = roundTrip(
      'rent-smart-wales',
      { rentSmartWalesLicensed: 'yes', 'rentSmartWalesLicensed.landlordRegistrationNumber': ' RSW123 ' },
      { welshCompliance: { licensedAgentAppointed: 'NO' } }
    );
    expect(saved.welshCompliance).toEqual(
      expect.objectContaining({
        rentSmartWalesLicensed: 'YES',
        landlordRegistrationNumber: 'RSW123',
        licensedAgentAppointed: undefined,
      })
    );
  });

  it('keeps the scheme number when the deposit was protected, or the reason when not', () => {
    const body = {
      'depositProtected.depositSchemeNumber': 'DPS-1',
      'depositProtected.depositNotProtectedReason': 'It was returned',
    };
    expect(roundTrip('deposit-protected', { ...body, depositProtected: 'yes' }).saved.welshCompliance).toEqual(
      expect.objectContaining({ depositSchemeNumber: 'DPS-1', depositNotProtectedReason: undefined })
    );
    expect(roundTrip('deposit-protected', { ...body, depositProtected: 'no' }).saved.welshCompliance).toEqual(
      expect.objectContaining({ depositSchemeNumber: undefined, depositNotProtectedReason: 'It was returned' })
    );
  });

  it('saves the Wales notice type as typed', () => {
    const { saved, answered } = roundTrip('wales-notice-type', { walesNoticeType: ' Form RHW20 ' });
    expect(saved.walesTypeOfNoticeServed).toBe('Form RHW20');
    expect(answered).toBe(true);
  });

  it('counts an empty documents checklist as answered, keeping only known documents', () => {
    expect(roundTrip('uploaded-documents', {}).answered).toBe(true);
    expect(
      roundTrip('uploaded-documents', { uploadedDocumentChecklist: ['NOTICE_SERVED', 'NOT_A_DOCUMENT'] }).saved
        .documentsYouveUploaded
    ).toEqual(['NOTICE_SERVED']);
  });
});

describe('prefixValidator', () => {
  const landlord = prefixValidator('RN', 'errors.format');
  const agent = prefixValidator('LR', 'errors.format');

  it.each(['RN12345', 'rn12345', '  Rn12345  ', 'RN'])('accepts %j as a landlord registration number', value => {
    expect(landlord(value)).toBe(true);
  });

  it.each(['LR12345', 'R N1', '12345RN', 'RSW-1'])('refuses %j as a landlord registration number', value => {
    expect(landlord(value)).toBe('errors.format');
  });

  it.each(['LR12345', 'lr12345', ' lR12345 '])('accepts %j as an agent licence number', value => {
    expect(agent(value)).toBe(true);
  });

  it.each(['RN12345', 'L R1', 'AG1'])('refuses %j as an agent licence number', value => {
    expect(agent(value)).toBe('errors.format');
  });

  it('passes a blank or missing value on to the required check', () => {
    expect(landlord('')).toBe(true);
    expect(landlord('   ')).toBe(true);
    expect(landlord(undefined)).toBe(true);
  });
});
