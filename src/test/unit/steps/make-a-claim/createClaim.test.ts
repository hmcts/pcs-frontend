import type { Request } from 'express';

import { CallbackRejectedError, HTTPError } from '../../../../main/HttpError';
import { ccdCaseService } from '../../../../main/services/ccdCaseService';
import {
  NEED_HELP_WITH_FEES_URL,
  PROPERTY_COUNTRY_URL,
  PROPERTY_INELIGIBLE_URL,
  PROPERTY_NO_COURT_URL,
  createClaimFromStartAnswers,
  refusedClaimRedirect,
} from '../../../../main/steps/make-a-claim/start/createClaim';
import { HAVE_YOU_APPLIED_URL } from '../../../../main/steps/make-a-claim/start/flow.config';

jest.mock('../../../../main/services/ccdCaseService', () => ({ ccdCaseService: { createPossessionClaim: jest.fn() } }));

const create = ccdCaseService.createPossessionClaim as jest.Mock;

function request(answers: Record<string, Record<string, unknown>>): Request {
  return {
    session: { user: { accessToken: 'token' }, formData: { makeAClaim: { default: answers } } },
    params: {},
    res: { locals: { step: { name: 'who-is-claiming', journey: 'makeAClaim' } } },
  } as unknown as Request;
}

const ELIGIBLE = {
  'claimant-type': { claimantType: 'PRIVATE_LANDLORD' },
  trespass: { isTrespass: 'no' },
  'property-address': {
    'property-addressLine1': '15 Garden Drive',
    'property-town': 'Luton',
    'property-postcode': 'lu1 1ab',
  },
  'who-is-claiming': { whoIsClaiming: 'MYSELF' },
  'do-you-need-help-paying-the-fee': { helpWithFeesNeeded: 'no' },
};

const ELIGIBILITY = { claimantType: 'PRIVATE_LANDLORD', isTrespass: 'NO', whoIsClaiming: 'MYSELF' };

describe('refusedClaimRedirect', () => {
  it.each([
    ['PROPERTY_NOT_IN_ENGLAND_OR_WALES', PROPERTY_INELIGIBLE_URL],
    ['LEGISLATIVE_COUNTRY_REQUIRED', PROPERTY_COUNTRY_URL],
    ['POSTCODE_NOT_ASSIGNED_TO_COURT', PROPERTY_NO_COURT_URL],
  ])('sends %s to %s', (reason, url) => {
    expect(refusedClaimRedirect(new CallbackRejectedError([reason], 422))).toBe(url);
  });

  it('finds the reason among several', () => {
    expect(refusedClaimRedirect(new CallbackRejectedError(['X', 'PROPERTY_NOT_IN_ENGLAND_OR_WALES'], 422))).toBe(
      PROPERTY_INELIGIBLE_URL
    );
  });

  it.each([
    ['the flag-off refusal', new CallbackRejectedError(['This service is not available'], 422)],
    ['an eligibility refusal', new CallbackRejectedError(['CLAIMANT_TYPE_NOT_ELIGIBLE'], 422)],
    ['a failure', new HTTPError('CCD down', 502)],
    ['anything else', new Error('PROPERTY_NOT_IN_ENGLAND')],
  ])('has nowhere to send %s', (_case, error) => {
    expect(refusedClaimRedirect(error)).toBeUndefined();
  });
});

describe('createClaimFromStartAnswers', () => {
  beforeEach(() => create.mockReset());

  it('creates the claim with the property and eligibility answers inside the claim', async () => {
    create.mockResolvedValue({ id: 1777027600017761, data: {} });

    await expect(createClaimFromStartAnswers(request(ELIGIBLE))).resolves.toBe(
      '/case/1777027600017761/make-a-claim/eligible'
    );
    expect(create).toHaveBeenCalledWith('token', {
      citizenPossessionClaim: {
        propertyAddress: { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' },
        eligibility: ELIGIBILITY,
        helpWithFees: { needHwf: 'NO' },
      },
    });
  });

  it('creates the claim with the Help with Fees reference, in the format Help with Fees issues it', async () => {
    create.mockResolvedValue({ id: 1777027600017761, data: {} });

    await createClaimFromStartAnswers(
      request({
        ...ELIGIBLE,
        'do-you-need-help-paying-the-fee': { helpWithFeesNeeded: 'yes' },
        'have-you-already-applied-for-help-with-fees': {
          alreadyAppliedForHwf: 'yes',
          'alreadyAppliedForHwf.hwfReference': ' hwf a1b23c ',
        },
      })
    );

    expect(create.mock.calls[0][1].citizenPossessionClaim.helpWithFees).toEqual({
      needHwf: 'YES',
      appliedForHwf: 'YES',
      hwfReference: 'HWF-A1B-23C',
    });
  });

  it.each([
    ['not answered whether they need help', {}, NEED_HELP_WITH_FEES_URL],
    [
      'needing help without saying whether they have applied',
      { 'do-you-need-help-paying-the-fee': { helpWithFeesNeeded: 'yes' } },
      HAVE_YOU_APPLIED_URL,
    ],
    [
      'needing help and not having applied',
      {
        'do-you-need-help-paying-the-fee': { helpWithFeesNeeded: 'yes' },
        'have-you-already-applied-for-help-with-fees': { alreadyAppliedForHwf: 'no' },
      },
      HAVE_YOU_APPLIED_URL,
    ],
    [
      'giving a reference not in the Help with Fees format',
      {
        'do-you-need-help-paying-the-fee': { helpWithFeesNeeded: 'yes' },
        'have-you-already-applied-for-help-with-fees': {
          alreadyAppliedForHwf: 'yes',
          'alreadyAppliedForHwf.hwfReference': '12345',
        },
      },
      HAVE_YOU_APPLIED_URL,
    ],
  ])('asks the Help with Fees question again of a claimant %s', async (_case, helpWithFees, url) => {
    const { 'do-you-need-help-paying-the-fee': _need, ...eligible } = ELIGIBLE;

    await expect(createClaimFromStartAnswers(request({ ...eligible, ...helpWithFees }))).resolves.toBe(url);
    expect(create).not.toHaveBeenCalled();
  });

  it('says the property is in England when the claimant has said so for a cross-border postcode', async () => {
    create.mockResolvedValue({ id: 1777027600017761, data: {} });
    await createClaimFromStartAnswers(request({ ...ELIGIBLE, 'property-country': { legislativeCountry: 'England' } }));
    expect(create.mock.calls[0][1].citizenPossessionClaim.eligibility).toEqual({
      ...ELIGIBILITY,
      legislativeCountry: 'England',
    });
  });

  it.each([
    ['PROPERTY_NOT_IN_ENGLAND_OR_WALES', PROPERTY_INELIGIBLE_URL],
    ['POSTCODE_NOT_ASSIGNED_TO_COURT', PROPERTY_NO_COURT_URL],
  ])('maps the %s refusal to %s', async (reason, url) => {
    create.mockRejectedValue(new CallbackRejectedError([reason], 422));
    await expect(createClaimFromStartAnswers(request(ELIGIBLE))).resolves.toBe(url);
  });

  it('says the property is in Wales when the claimant has said so for a cross-border postcode', async () => {
    create.mockResolvedValue({ id: 1777027600017761, data: {} });
    await createClaimFromStartAnswers(
      request({
        ...ELIGIBLE,
        'property-country': { legislativeCountry: 'Wales' },
      })
    );
    expect(create.mock.calls[0][1].citizenPossessionClaim.eligibility).toEqual({
      ...ELIGIBILITY,
      legislativeCountry: 'Wales',
    });
  });

  it('creates the claim for a private landlord with a property in Wales', async () => {
    create.mockResolvedValue({ id: 1777027600017761, data: {} });
    const answers = {
      ...ELIGIBLE,
      'property-eligibility': { legislativeCountry: 'Wales' },
    };
    await expect(createClaimFromStartAnswers(request(answers))).resolves.toBe(
      '/case/1777027600017761/make-a-claim/eligible'
    );
    expect(create.mock.calls[0][1].citizenPossessionClaim.eligibility).toEqual(ELIGIBILITY);
  });

  it('lets any other failure through', async () => {
    create.mockRejectedValue(new HTTPError('CCD down', 502));
    await expect(createClaimFromStartAnswers(request(ELIGIBLE))).rejects.toThrow('CCD down');
  });

  it('creates no claim from the country answer once the claimant says a solicitor is claiming', async () => {
    const answers = {
      ...ELIGIBLE,
      'who-is-claiming': { whoIsClaiming: 'SOLICITOR' },
      'property-country': { legislativeCountry: 'England' },
    };
    await expect(createClaimFromStartAnswers(request(answers))).resolves.toBe('/make-a-claim');
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['not a private landlord', { ...ELIGIBLE, 'claimant-type': { claimantType: 'MORTGAGE_LENDER' } }],
    ['claiming against trespassers', { ...ELIGIBLE, trespass: { isTrespass: 'yes' } }],
    ['without a property', { ...ELIGIBLE, 'property-address': {} }],
    ['without saying they are claiming for themselves', { ...ELIGIBLE, 'who-is-claiming': {} }],
  ])('starts again a claimant %s', async (_case, answers) => {
    await expect(createClaimFromStartAnswers(request(answers))).resolves.toBe('/make-a-claim');
    expect(create).not.toHaveBeenCalled();
  });
});
