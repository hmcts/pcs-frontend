import type { Request } from 'express';

import { CallbackRejectedError, HTTPError } from '../../../../main/HttpError';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { withReturnTo } from '../../../../main/steps/make-a-claim/returnTo';
import {
  draftChangedUrl,
  isDraftChanged,
  sectionDraftChangedItems,
  submitErrorCodes,
  submitErrorItems,
  submitRefusalOutcome,
} from '../../../../main/steps/make-a-claim/submitErrors';

jest.mock('@modules/steps', () => ({
  getTranslationFunction: () => (key: string, options?: { page?: string }) =>
    options?.page ? `${key}(${options.page})` : key,
  getStepTranslations: (_req: unknown, step: string) =>
    step.endsWith('start-date')
      ? { errors: { date: { futureDate: `${step} must be today or in the past` } } }
      : { dateErrors: { postedDate: { futureDate: `${step} posted must be today or in the past` } } },
  loadStepNamespaces: jest.fn(),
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
    ['REQUIRED:plGrounds_RegulatedMandatoryGrounds', claimPage('regulated-grounds')],
    ['TOO_LONG:plGrounds_RegulatedOtherGroundDescription', claimPage('regulated-grounds')],
    ['REQUIRED:plGrounds_RegulatedOwedRent', claimPage('rent-arrears-claim')],
    ['REQUIRED:plRegulatedReasons_Ground13', `${claimPage('ground-reason')}?ground=REGULATED_GROUND_13`],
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
      'REQUIRED:introGrounds_IntroductoryDemotedOrOtherGrounds',
      claimPage('other-tenancy-grounds'),
    ],
    [
      { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER' },
      'REQUIRED:antiSocialBehaviourGround',
      `${claimPage('ground-reason')}?ground=ANTI_SOCIAL`,
    ],
    [
      {
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'OTHER' },
      },
      'TOO_LONG:otherGround',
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
      'REQUIRED:secureGroundsWales_EstateManagementGrounds',
      claimPage('wales-grounds'),
    ],
    [
      {
        eligibility: { legislativeCountry: 'Wales' },
        occupationLicenceDetailsWales: { occupationLicenceTypeWales: 'SECURE_CONTRACT' },
      },
      'REQUIRED:walesSecureBuildingWorksReason',
      `${claimPage('ground-reason')}?ground=BUILDING_WORKS`,
    ],
  ])('links on a claim with %j the refusal %s to %s', (claim, code, page) => {
    expect(submitErrorItems(claimFor(claim), [code])[0].href).toBe(withReturnTo(page, 'check-your-answers'));
  });

  it('links a Wales contract start date that is not in the past to its page, with the page’s own message', () => {
    const wales = claimFor({ eligibility: { legislativeCountry: 'Wales' } });
    expect(submitErrorItems(wales, ['NOT_IN_PAST:occupationLicenceDetailsWales.licenceStartDate'])).toEqual([
      {
        text: 'occupation-contract-start-date must be today or in the past',
        href: withReturnTo(claimPage('occupation-contract-start-date'), 'check-your-answers'),
      },
    ]);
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
    ['INVALID_FORMAT:welshCompliance.landlordRegistrationNumber', claimPage('rent-smart-wales')],
    ['INVALID_FORMAT:welshCompliance.licensedAgentRegistrationNumber', claimPage('licensed-agent')],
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
    ['REQUIRED:rentDetails_Frequency', claimPage('rent-frequency')],
    ['REQUIRED:rentStatement.rentPaymentPattern', claimPage('rent-payment-pattern')],
    ['REQUIRED:rentStatement.rentDueWeekday', claimPage('rent-due-weekday')],
    ['REQUIRED:rentStatement.rentDueDay', claimPage('rent-due-day')],
    ['REQUIRED:rentStatement.rentIntervalCount', claimPage('rent-interval')],
    ['REQUIRED:rentStatement.rentIntervalUnit', claimPage('rent-interval')],
    ['TOO_LONG:rentArrears_RecoveryAttemptDetails', claimPage('recovery-steps')],
    ['REQUIRED:notice_OtherNoticeTypeDetails', claimPage('notice-type')],
    ['REQUIRED:claimDueToRentArrears', claimPage('rent-arrears-claim')],
    ['REQUIRED:rentArrears_RentArrearsGrounds', claimPage('rent-arrears-grounds')],
    ['REQUIRED:hasOtherAdditionalGrounds', claimPage('other-grounds-claim')],
    ['REQUIRED:plGrounds_NoArrearsMandatoryGrounds', claimPage('other-grounds')],
    ['TOO_LONG:claimant.organisationName', claimPage('organisation-name')],
    ['TOO_LONG:claimant.emailAddress', claimPage('claimant-email')],
    ['REQUIRED:defendants', claimPage('defendant-name')],
    ['REQUIRED:defendants[0].lastName', claimPage('defendant-name')],
    ['REQUIRED:defendants[2].firstName', `${claimPage('defendant-name')}?index=2`],
    ['REQUIRED:defendants[1].correspondenceAddress', `${claimPage('defendant-address')}?index=1`],
    ['REQUIRED:tenancy_DetailsOfOtherTypeOfTenancyLicence', claimPage('tenancy-type')],
    ['REQUIRED:grounds', claimPage('rent-arrears-claim')],
    ['TOO_LONG:plAssuredReasons_Ground1A', `${claimPage('ground-reason')}?ground=GROUND_1A`],
    ['REQUIRED:plAssuredReasons_Ground14ZA', `${claimPage('ground-reason')}?ground=GROUND_14ZA`],
    ['REQUIRED:plGrounds_AdditionalOtherGroundDescription', claimPage('other-grounds')],
    ['REQUIRED:possessionGroundsWales_MandatoryGrounds', claimPage('wales-grounds')],
    ['REQUIRED:introGrounds_HasIntroductoryDemotedOtherGroundsForPossession', claimPage('excluded-grounds-claim')],
    ['REQUIRED:introGrounds_OtherGroundDescription', claimPage('excluded-grounds')],
    ['REQUIRED:noGrounds', claimPage('excluded-reason')],
    ['REQUIRED:breachOfTheTenancyGround', `${claimPage('ground-reason')}?ground=BREACH_OF_THE_TENANCY`],
    [
      'REQUIRED:walesSeriousArrearsPeriodicS181Reason',
      `${claimPage('ground-reason')}?ground=SERIOUS_ARREARS_PERIODIC_S181`,
    ],
    ['REQUIRED:walesLandlordBreakClauseS199Reason', `${claimPage('ground-reason')}?ground=LANDLORD_BREAK_CLAUSE_S199`],
    ['REQUIRED:walesDocs_HasEnergyPerformanceCertificate', claimPage('epc-available')],
    ['REQUIRED:walesDocs_NoGasReportReason', claimPage('gas-safety-available')],
    ['REQUIRED:walesDocs_ElectricalInstallation', claimPage('upload-eicr')],
    ['TOO_LONG:walesDocs_NoEicrReason', claimPage('eicr-available')],
    ['TOO_LONG:welshCompliance.noEnergyPerformanceServedReason', claimPage('epc-served')],
    ['REQUIRED:welshCompliance.writtenTermsService.methods', claimPage('written-terms-method')],
    ['REQUIRED:welshCompliance.depositSchemeNumber', claimPage('deposit-protected')],
    ['REQUIRED:rentArrears_Total', claimPage('current-arrears')],
    ['TOO_LONG:notice_OtherNoticeTypeDetails', claimPage('notice-type')],
    ['TOO_LONG:notice_EmailAddress', claimPage('notice-method')],
    ['REQUIRED:languageUsed', claimPage('language-used')],
    ['REQUIRED:statementOfTruth.agreementClaimant', '#statementOfTruth'],
    ['TOO_LONG:statementOfTruth.fullNameParty', '#statementOfTruthFullName'],
    ['REQUIRED:rentDetails_CurrentRent', claimPage('rent-amount')],
    ['TOO_LONG:rentArrears_ArrearsAtNoticeDate', claimPage('arrears-at-notice')],
    ['REQUIRED:rentStatement.rentHistoryTable', claimPage('rent-statement')],
    ['REQUIRED:rentStatement.rentHistoryTable[2].dateDue', claimPage('rent-statement')],
    ['REQUIRED:rentStatement.rentHistoryTable[2].amountPaid', `${claimPage('rent-statement-payment')}?row=2`],
    ['REQUIRED:tenancy_TenancyLicenceDocuments', claimPage('upload-tenancy-agreement')],
    ['REQUIRED:notice_Documents', claimPage('upload-notice')],
    ['REQUIRED:rentArrears_StatementDocuments', claimPage('upload-rent-statement')],
    ['REQUIRED:walesDocs_EnergyPerformance', claimPage('upload-epc')],
    ['REQUIRED:walesDocs_GasSafetyReport', claimPage('upload-gas-safety')],
    ['REQUIRED:claimant.address.PostTown', claimPage('claimant-address')],
    ['INVALID_FORMAT:claimant.address.PostCode', claimPage('claimant-address')],
    ['REQUIRED:additionalClaimants[1].address.PostTown', `${claimPage('additional-claimant-address')}?index=1`],
    ['INVALID_FORMAT:additionalClaimants[0].address.PostCode', claimPage('additional-claimant-address')],
    ['REQUIRED:defendants[0].correspondenceAddress.PostTown', claimPage('defendant-address')],
    ['TOO_LONG:otherDocuments[0]', claimPage('upload-other-documents')],
    ['REQUIRED:walesNoticeServed', claimPage('notice-served')],
    ['TOO_LONG:walesNoticeStatement', claimPage('notice-served')],
    ['TOO_LONG:walesTypeOfNoticeServed', claimPage('wales-notice-type')],
    ['TOO_LONG:notice_UnableToUploadReason', claimPage('notice-available')],
    ['TOO_LONG:claimantCircumstances.claimantCircumstancesDetails', claimPage('claimant-circumstances')],
    ['TOO_LONG:defendantCircumstancesInfo', claimPage('defendant-circumstances')],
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

  it.each([
    ['NOT_IN_PAST:notice_PostedDate', claimPage('notice-method'), 'notice-method posted must be today or in the past'],
    [
      'NOT_IN_PAST:welshCompliance.writtenTermsService.postedDate',
      claimPage('written-terms-method'),
      'written-terms-method posted must be today or in the past',
    ],
    [
      'NOT_IN_PAST:tenancy_TenancyLicenceDate',
      claimPage('tenancy-start-date'),
      'tenancy-start-date must be today or in the past',
    ],
  ])('links %s to %s with the page’s own date message', (code, href, text) => {
    expect(items(code)).toEqual([{ text, href: withReturnTo(href, 'check-your-answers') }]);
  });

  it('says a date that is not in the past is not in the correct format when its page has no message for it', () => {
    expect(items('NOT_IN_PAST:notice_DeliveredDate')[0].text).toBe(
      'makeAClaim:submitErrors.invalidFormat(makeAClaim:submitErrors.pages.notice-method)'
    );
  });

  it('says a postcode is not in the correct format, and an upload is missing', () => {
    expect(items('INVALID_FORMAT:claimant.address.PostCode')[0].text).toBe(
      'makeAClaim:submitErrors.invalidFormat(makeAClaim:submitErrors.pages.claimant-address)'
    );
    expect(items('REQUIRED:notice_Documents')[0].text).toBe(
      'makeAClaim:submitErrors.required(makeAClaim:submitErrors.pages.upload-notice)'
    );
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

  it("sends a refused save from a section's page to that section's check your answers page (HDPI-10428)", () => {
    const page = (step: string) => `/case/${CASE}/make-a-claim/${step}?submitError=DRAFT_CHANGED`;
    expect(draftChangedUrl(CASE, 'claimant-name')).toBe(page('claimant-cya'));
    expect(draftChangedUrl(CASE, 'claimant-cya')).toBe(page('claimant-cya'));
    expect(draftChangedUrl(CASE, 'tenancy-cya')).toBe(page('tenancy-cya'));
    expect(draftChangedUrl(CASE, 'language-used')).toBe(page('check-your-answers'));
    expect(draftChangedUrl(CASE, 'defendant-name')).toBe(page('defendant-cya'));
    expect(draftChangedUrl(CASE, 'remove-claimant')).toBe(page('claimant-cya'));
    expect(draftChangedUrl(CASE, 'remove-defendant')).toBe(page('defendant-cya'));
    expect(draftChangedUrl(CASE, 'not-a-step')).toBe(page('check-your-answers'));
  });

  it('keeps the summary page a Change link came from, so Continue goes back there (HDPI-10428)', () => {
    const page = (step: string) => `/case/${CASE}/make-a-claim/${step}?submitError=DRAFT_CHANGED`;
    expect(draftChangedUrl(CASE, 'claimant-name', undefined, 'check-your-answers')).toBe(
      `${page('claimant-cya')}&returnTo=check-your-answers`
    );
    expect(draftChangedUrl(CASE, 'not-a-step', undefined, 'check-your-answers')).toBe(page('check-your-answers'));
    // The rent summary is mid-section, so Continue on the section's check your answers must still reach it
    expect(draftChangedUrl(CASE, 'rent-amount', undefined, 'rent-summary')).toBe(
      `${page('arrears-cya')}&returnTo=rent-summary`
    );
    // Returning to the section's own check your answers is where it already leads
    expect(draftChangedUrl(CASE, 'rent-amount', undefined, 'arrears-cya')).toBe(page('arrears-cya'));
  });

  it("sends a refused rent arrears page to the rent arrears section's page only while that section applies", () => {
    const page = (step: string) => `/case/${CASE}/make-a-claim/${step}?submitError=DRAFT_CHANGED`;
    const claimed = { claimDueToRentArrears: 'Yes' } as CitizenPossessionClaim;
    const notClaimed = { claimDueToRentArrears: 'No' } as CitizenPossessionClaim;
    expect(draftChangedUrl(CASE, 'rent-amount')).toBe(page('arrears-cya'));
    expect(draftChangedUrl(CASE, 'rent-amount', claimed)).toBe(page('arrears-cya'));
    expect(draftChangedUrl(CASE, 'rent-amount', notClaimed)).toBe(page('check-your-answers'));
    expect(draftChangedUrl(CASE, 'claimant-name', notClaimed)).toBe(page('claimant-cya'));
  });

  it("tells the claimant on a section's check your answers page, without asking them to submit again", () => {
    const req = (submitError?: string) => ({ query: { submitError } }) as unknown as Request;
    expect(sectionDraftChangedItems(req('DRAFT_CHANGED'))).toEqual([
      { text: 'makeAClaim:submitErrors.sectionDraftChanged' },
    ]);
    expect(sectionDraftChangedItems(req())).toEqual([]);
    expect(sectionDraftChangedItems(req('failed'))).toEqual([]);
  });
});

describe('submitErrorCodes', () => {
  it('reads only the codes the page explains', () => {
    expect(
      submitErrorCodes(
        'REQUIRED:claimant.address,<script>,TOO_LONG:rentArrears_RecoveryAttemptDetails,DRAFT_NOT_FOUND,failed'
      )
    ).toEqual([
      'REQUIRED:claimant.address',
      'TOO_LONG:rentArrears_RecoveryAttemptDetails',
      'DRAFT_NOT_FOUND',
      'failed',
    ]);
    expect(submitErrorCodes(undefined)).toEqual([]);
  });
});
