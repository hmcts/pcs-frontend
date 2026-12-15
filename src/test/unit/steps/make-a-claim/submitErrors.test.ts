import type { Request } from 'express';

import { CallbackRejectedError, HTTPError } from '../../../../main/HttpError';
import { withReturnTo } from '../../../../main/steps/make-a-claim/returnTo';
import {
  draftChangedUrl,
  isDraftChanged,
  submitErrorCodes,
  submitErrorItems,
  submitRefusalOutcome,
} from '../../../../main/steps/make-a-claim/submitErrors';

jest.mock('@modules/steps', () => ({
  getTranslationFunction: () => (key: string, options?: { page?: string }) =>
    options?.page ? `${key}(${options.page})` : key,
}));

const CASE = '1777027600017761';
const claimPage = (step: string) => `/case/${CASE}/make-a-claim/${step}`;

function request(): Request {
  return { res: { locals: { validatedCase: { id: CASE } } } } as unknown as Request;
}

const refused = (...reasons: string[]) => new CallbackRejectedError(reasons, 422);

describe('submitRefusalOutcome', () => {
  it.each([
    ['CLAIMANT_TYPE_NOT_ELIGIBLE', '/make-a-claim/not-private-landlord'],
    ['CLAIM_AGAINST_TRESPASSERS_NOT_ELIGIBLE', '/make-a-claim/trespass-ineligible'],
    ['WHO_IS_CLAIMING_NOT_ELIGIBLE', '/make-a-claim/who-is-claiming'],
  ])('sends %s to %s', (code, redirect) => {
    expect(submitRefusalOutcome(refused(code))).toEqual({ redirect });
  });

  it('sends a property outside England and Wales to the property ineligible page', () => {
    expect(submitRefusalOutcome(refused('PROPERTY_NOT_IN_ENGLAND_OR_WALES'))).toEqual({
      redirect: '/make-a-claim/property-ineligible',
    });
  });

  it('keeps the answer and message refusals for the page to explain', () => {
    expect(
      submitRefusalOutcome(
        refused(
          'REQUIRED:defendants[1].correspondenceAddress',
          'TOO_LONG:claimant.organisationName',
          'DRAFT_NOT_FOUND',
          'OTHER'
        )
      )
    ).toEqual({
      codes: ['REQUIRED:defendants[1].correspondenceAddress', 'TOO_LONG:claimant.organisationName', 'DRAFT_NOT_FOUND'],
    });
  });

  it.each(['OTHER_GROUND_NOT_ALLOWED', 'MULTIPLE_CLAIMANTS_NOT_ELIGIBLE'])(
    'treats %s, which pcs-api no longer sends, as an unexplained refusal',
    code => {
      expect(submitRefusalOutcome(refused(code))).toEqual({ codes: ['failed'] });
      expect(submitErrorCodes(code)).toEqual([]);
    }
  );

  it.each([
    ['an unexplained refusal', refused('This service is not available')],
    ['a failure', new HTTPError('CCD down', 502)],
  ])('falls back to a general failure for %s', (_case, error) => {
    expect(submitRefusalOutcome(error)).toEqual({ codes: ['failed'] });
  });
});

describe('submitErrorItems', () => {
  const items = (...codes: string[]) => submitErrorItems(request(), codes);

  it.each([
    ['REQUIRED:grounds', claimPage('regulated-grounds')],
    ['REQUIRED:grounds.regulatedGrounds', claimPage('regulated-grounds')],
    ['TOO_LONG:grounds.otherGroundsDetails', claimPage('regulated-grounds')],
    ['REQUIRED:grounds.hasRentArrearsGrounds', claimPage('rent-arrears-claim')],
    [
      'REQUIRED:grounds.regulatedGroundReasons.REGULATED_GROUND_13',
      `${claimPage('ground-reason')}?ground=REGULATED_GROUND_13`,
    ],
  ])('links %s on a claim on a regulated tenancy to %s', (code, page) => {
    const regulated = {
      res: {
        locals: {
          validatedCase: {
            id: CASE,
            data: {
              citizenPossessionClaim: {
                tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY',
              },
            },
          },
        },
      },
    } as unknown as Request;
    expect(submitErrorItems(regulated, [code])[0].href).toBe(withReturnTo(page, 'check-your-answers'));
  });

  const claimFor = (citizenPossessionClaim: object) =>
    ({ res: { locals: { validatedCase: { id: CASE, data: { citizenPossessionClaim } } } } }) as unknown as Request;

  it.each([
    [
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
      'REQUIRED:grounds.otherTenancyGrounds',
      claimPage('other-tenancy-grounds'),
    ],
    [
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
      'REQUIRED:grounds.otherTenancyGroundReasons.ANTI_SOCIAL',
      `${claimPage('ground-reason')}?ground=ANTI_SOCIAL`,
    ],
    [
      {
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'OTHER' },
      },
      'TOO_LONG:grounds.otherTenancyGroundReasons.OTHER',
      `${claimPage('ground-reason')}?ground=OTHER`,
    ],
    [
      {
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'OTHER' },
      },
      'TOO_LONG:occupationLicenceDetailsWales.reasonsForNoLicenceDocuments',
      claimPage('occupation-contract-agreement'),
    ],
    [
      {
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'SECURE_CONTRACT' },
      },
      'REQUIRED:grounds.walesEstateManagementGrounds',
      claimPage('wales-grounds'),
    ],
    [
      {
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'SECURE_CONTRACT' },
      },
      'REQUIRED:grounds.walesGroundReasons.BUILDING_WORKS',
      `${claimPage('ground-reason')}?ground=BUILDING_WORKS`,
    ],
  ])('links on a claim with %j the refusal %s to %s', (claim, code, page) => {
    expect(submitErrorItems(claimFor(claim), [code])[0].href).toBe(withReturnTo(page, 'check-your-answers'));
  });

  it.each([
    ['REQUIRED:occupationLicenceDetailsWales.occupationLicenceTypeWales', 'occupation-contract-type'],
    ['REQUIRED:occupationLicenceDetailsWales.otherLicenceTypeDetails', 'occupation-contract-type'],
    ['TOO_LONG:occupationLicenceDetailsWales.reasonsForNoLicenceDocuments', 'occupation-contract-agreement'],
    ['REQUIRED:occupationLicenceDetailsWales.licenceDocuments', 'upload-occupation-contract'],
  ])('links %s on a claim for a property in Wales to the %s page', (code, step) => {
    const wales = {
      res: {
        locals: {
          validatedCase: {
            id: CASE,
            data: { citizenPossessionClaim: { eligibility: { legislativeCountry: 'Wales' } } },
          },
        },
      },
    } as unknown as Request;
    expect(submitErrorItems(wales, [code])[0].href).toBe(withReturnTo(claimPage(step), 'check-your-answers'));
  });

  it.each([
    ['REQUIRED:claimant.address', claimPage('claimant-address')],
    ['REQUIRED:claimant.clientClaimantType', claimPage('individual-or-organisation')],
    ['REQUIRED:hasAdditionalClaimants', claimPage('multiple-claimants')],
    ['REQUIRED:additionalClaimants[1].claimantType', `${claimPage('additional-claimant-type')}?index=1`],
    ['REQUIRED:tenancy_PrivateLandlordTypeOfTenancyLicence', claimPage('tenancy-type')],
    ['TOO_LONG:tenancy_ReasonsForNoTenancyLicenceDocuments', claimPage('tenancy-agreement')],
    ['REQUIRED:claimant.firstName', claimPage('claimant-name')],
    ['REQUIRED:claimant.phoneNumber', claimPage('claimant-phone')],
    ['REQUIRED:claimant.textMessageNumber', claimPage('claimant-text-message')],
    ['REQUIRED:claimant.emailAddress', claimPage('claimant-email')],
    ['TOO_LONG:noticeNotServedReason', claimPage('notice-served')],
    ['TOO_LONG:claimant.name', claimPage('claimant-name')],
    ['INVALID_FORMAT:tenancy.landlordRegistrationNumber', claimPage('rent-smart-wales')],
    ['INVALID_FORMAT:tenancy.licensedAgentRegistrationNumber', claimPage('licensed-agent')],
    ['REQUIRED:defendants[1].nameKnown', `${claimPage('defendant-name')}?index=1`],
    ['REQUIRED:defendants[0].addressKnown', claimPage('defendant-address')],
    ['REQUIRED:defendants[2].addressSameAsPossession', `${claimPage('defendant-address')}?index=2`],
    ['REQUIRED:notice_NoticeType', claimPage('notice-type')],
    ['REQUIRED:notice_ServiceMethods', claimPage('notice-method')],
    ['REQUIRED:notice_PostedDate', claimPage('notice-method')],
    ['REQUIRED:notice_OtherDate', claimPage('notice-method')],
    ['REQUIRED:statementOfTruth.fullNameParty', '#statementOfTruthFullName'],
    ['TOO_LONG:claimant.address.AddressLine1', claimPage('claimant-address')],
    ['TOO_LONG:defendants[1].correspondenceAddress.PostCode', `${claimPage('defendant-address')}?index=1`],
    ['REQUIRED:rentArrears.rentFrequency', claimPage('rent-frequency')],
    ['REQUIRED:rentArrears.rentPaymentPattern', claimPage('rent-payment-pattern')],
    ['REQUIRED:rentArrears.rentDueWeekday', claimPage('rent-due-weekday')],
    ['REQUIRED:rentArrears.rentDueDay', claimPage('rent-due-day')],
    ['REQUIRED:rentArrears.rentIntervalCount', claimPage('rent-interval')],
    ['REQUIRED:rentArrears.rentIntervalUnit', claimPage('rent-interval')],
    ['TOO_LONG:rentArrears.recoverySteps', claimPage('recovery-steps')],
    ['REQUIRED:notice_OtherNoticeTypeDetails', claimPage('notice-type')],
    ['REQUIRED:grounds.rentArrearsGrounds', claimPage('rent-arrears-grounds')],
    ['REQUIRED:grounds.otherGrounds', claimPage('other-grounds')],
    ['TOO_LONG:claimant.organisationName', claimPage('organisation-name')],
    ['TOO_LONG:claimant.emailAddress', claimPage('claimant-email')],
    ['REQUIRED:defendants', claimPage('defendant-name')],
    ['REQUIRED:defendants[0].lastName', claimPage('defendant-name')],
    ['REQUIRED:defendants[2].firstName', `${claimPage('defendant-name')}?index=2`],
    ['REQUIRED:defendants[1].correspondenceAddress', `${claimPage('defendant-address')}?index=1`],
    ['REQUIRED:tenancy_DetailsOfOtherTypeOfTenancyLicence', claimPage('tenancy-type')],
    ['REQUIRED:grounds', claimPage('rent-arrears-claim')],
    ['TOO_LONG:grounds.groundReasons.reason', claimPage('ground-reason')],
    ['REQUIRED:grounds.groundReasons.GROUND_14ZA', `${claimPage('ground-reason')}?ground=GROUND_14ZA`],
    ['REQUIRED:grounds.otherGroundsDetails', claimPage('other-grounds')],
    ['REQUIRED:grounds.walesMandatoryGrounds', claimPage('wales-grounds')],
    [
      'REQUIRED:grounds.walesGroundReasons.LANDLORD_BREAK_CLAUSE_S199',
      `${claimPage('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`,
    ],
    ['REQUIRED:tenancy.hasEnergyPerformanceCertificate', claimPage('epc-available')],
    ['REQUIRED:tenancy.noGasSafetyReportReason', claimPage('gas-safety-available')],
    ['REQUIRED:tenancy.electricalInstallationDocuments', claimPage('upload-eicr')],
    ['REQUIRED:rentArrears.currentArrears', claimPage('current-arrears')],
    ['TOO_LONG:notice_OtherNoticeTypeDetails', claimPage('notice-type')],
    ['TOO_LONG:notice_EmailAddress', claimPage('notice-method')],
    ['REQUIRED:languageUsed', claimPage('language-used')],
    ['REQUIRED:statementOfTruth.agreementClaimant', '#statementOfTruth'],
    ['TOO_LONG:statementOfTruth.fullNameParty', '#statementOfTruthFullName'],
    ['REQUIRED:rentArrears.rentAmount', claimPage('rent-amount')],
    ['TOO_LONG:rentArrears.arrearsAtNoticeDate', claimPage('arrears-at-notice')],
    ['REQUIRED:rentArrears.rentHistoryTable', claimPage('rent-statement')],
    ['REQUIRED:rentArrears.rentHistoryTable[2].dateDue', claimPage('rent-statement')],
    ['REQUIRED:rentArrears.rentHistoryTable[2].amountPaid', `${claimPage('rent-statement-payment')}?row=2`],
    ['REQUIRED:tenancy_TenancyLicenceDocuments', claimPage('upload-tenancy-agreement')],
    ['REQUIRED:notice_Documents', claimPage('upload-notice')],
    ['REQUIRED:rentArrears.rentStatementDocuments', claimPage('upload-rent-statement')],
    ['TOO_LONG:otherDocuments[0]', claimPage('upload-other-documents')],
    ['REQUIRED:walesNoticeServed', claimPage('notice-served')],
    ['TOO_LONG:walesNoticeStatement', claimPage('notice-served')],
    ['TOO_LONG:walesTypeOfNoticeServed', claimPage('wales-notice-type')],
    ['TOO_LONG:notice_UnableToUploadReason', claimPage('notice-available')],
    ['TOO_LONG:claimantCircumstances.claimantCircumstancesDetails', claimPage('claimant-circumstances')],
    ['TOO_LONG:defendantCircumstances.defendantCircumstancesInfo', claimPage('defendant-circumstances')],
    ['TOO_LONG:additionalReasonsForPossession.reasons', claimPage('other-reasons')],
    ['TOO_LONG:statementOfTruth.positionParty', '#statementOfTruthPosition'],
  ])('links %s to %s', (code, href) => {
    expect(items(code)).toEqual([
      { text: expect.any(String), href: href.startsWith('#') ? href : withReturnTo(href, 'check-your-answers') },
    ]);
  });

  it('says whether an answer is missing or too long', () => {
    const [missing] = items('REQUIRED:claimant.address');
    const [tooLong] = items('TOO_LONG:claimant.address');
    expect(missing.text).toBe('makeAClaim:submitErrors.required(makeAClaim:submitErrors.pages.claimant-address)');
    expect(tooLong.text).toBe('makeAClaim:submitErrors.tooLong(makeAClaim:submitErrors.pages.claimant-address)');
  });

  it('sends a path it does not know to the task list', () => {
    expect(items('REQUIRED:somethingNew')).toEqual([
      { text: 'makeAClaim:submitErrors.checkAnswers', href: claimPage('task-list') },
    ]);
  });

  it('sends other grounds given as rent arrears grounds back to the rent arrears grounds page', () => {
    expect(items('RENT_ARREARS_GROUND_NOT_ALLOWED')).toEqual([
      {
        text: 'makeAClaim:submitErrors.rentArrearsGroundNotAllowed',
        href: withReturnTo(claimPage('rent-arrears-grounds'), 'check-your-answers'),
      },
    ]);
    expect(submitRefusalOutcome(refused('RENT_ARREARS_GROUND_NOT_ALLOWED'))).toEqual({
      codes: ['RENT_ARREARS_GROUND_NOT_ALLOWED'],
    });
  });

  it('explains a lost draft, one changed elsewhere, the payment service being down, and anything else', () => {
    expect(items('DRAFT_NOT_FOUND', 'DRAFT_CHANGED', 'PAYMENT_SERVICE_UNAVAILABLE', 'failed')).toEqual([
      { text: 'makeAClaim:submitErrors.draftNotFound', href: '/make-a-claim' },
      { text: 'makeAClaim:submitErrors.draftChanged' },
      { text: 'makeAClaim:submitErrors.paymentServiceUnavailable' },
      { text: 'makeAClaim:submitErrors.failed' },
    ]);
  });

  it.each([
    ['REQUIRED:helpWithFees.needHwf', 'do-you-need-help-paying-the-fee'],
    ['REQUIRED:helpWithFees.appliedForHwf', 'have-you-already-applied-for-help-with-fees'],
    ['REQUIRED:helpWithFees.hwfReference', 'have-you-already-applied-for-help-with-fees'],
    ['TOO_LONG:helpWithFees.hwfReference', 'have-you-already-applied-for-help-with-fees'],
    ['INVALID_FORMAT:helpWithFees.hwfReference', 'have-you-already-applied-for-help-with-fees'],
  ])('links %s to the Help with fees page that asks it', (code, step) => {
    expect(items(code)[0].href).toBe(withReturnTo(claimPage(step), 'check-your-answers'));
  });

  it('sends a claimant who has not applied for Help with Fees back to say whether they have', () => {
    expect(submitRefusalOutcome(refused('MUST_APPLY_FOR_HELP_WITH_FEES'))).toEqual({
      codes: ['MUST_APPLY_FOR_HELP_WITH_FEES'],
    });
    expect(submitErrorCodes('MUST_APPLY_FOR_HELP_WITH_FEES')).toEqual(['MUST_APPLY_FOR_HELP_WITH_FEES']);
    expect(items('MUST_APPLY_FOR_HELP_WITH_FEES')).toEqual([
      {
        text: 'makeAClaim:submitErrors.mustApplyForHelpWithFees',
        href: withReturnTo(claimPage('have-you-already-applied-for-help-with-fees'), 'check-your-answers'),
      },
    ]);
  });

  it('shows the same problem once', () => {
    expect(items('REQUIRED:claimant.firstName', 'REQUIRED:claimant.lastName')).toHaveLength(1);
  });
});

describe('draft changed elsewhere', () => {
  it('is recognised from the refusal and sends the claimant to check their answers again', () => {
    expect(isDraftChanged(refused('DRAFT_CHANGED'))).toBe(true);
    expect(isDraftChanged(refused('DRAFT_NOT_FOUND'))).toBe(false);
    expect(isDraftChanged(new Error('DRAFT_CHANGED'))).toBe(false);
    expect(draftChangedUrl(CASE)).toBe(`${claimPage('check-your-answers')}?submitError=DRAFT_CHANGED`);
  });
});

describe('submitErrorCodes', () => {
  it('reads only the codes the page explains', () => {
    expect(
      submitErrorCodes('REQUIRED:claimant.address,<script>,TOO_LONG:rentArrears.recoverySteps,DRAFT_NOT_FOUND,failed')
    ).toEqual(['REQUIRED:claimant.address', 'TOO_LONG:rentArrears.recoverySteps', 'DRAFT_NOT_FOUND', 'failed']);
    expect(submitErrorCodes(undefined)).toEqual([]);
  });
});
