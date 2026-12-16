import type { Request } from 'express';

import { getNextStep, getPreviousStep, isStepVisible } from '../../../../main/modules/steps/flow';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import type {
  CitizenGrounds,
  CitizenPossessionClaim,
} from '../../../../main/services/citizenPossessionClaim.interface';
import { withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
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

const next = (claim: CitizenPossessionClaim, step: string) => getNextStep(requestFor(claim), step, flowConfig, {});
const visible = (claim: CitizenPossessionClaim, step: string) => isStepVisible(flowConfig, step, requestFor(claim));

const previous = (claim: CitizenPossessionClaim, step: string) =>
  getPreviousStep(requestFor(claim), step, flowConfig, {});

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

describe('the tenancy and grounds pages', () => {
  it.each([
    ['tenancy-details', {}, 'tenancy-type'],
    ['tenancy-type', {}, 'tenancy-start-date'],
    ['tenancy-start-date', {}, 'tenancy-agreement'],
    ['tenancy-agreement', { tenancy_HasCopyOfTenancyLicence: 'YES' }, 'upload-tenancy-agreement'],
    ['tenancy-agreement', { tenancy_HasCopyOfTenancyLicence: 'NO' }, 'rent-arrears-claim'],
    ['upload-tenancy-agreement', { tenancy_HasCopyOfTenancyLicence: 'YES' }, 'rent-arrears-claim'],
    ['rent-arrears-claim', withGrounds({}, { hasRentArrearsGrounds: 'YES' }), 'rent-arrears-grounds'],
    ['rent-arrears-claim', withGrounds({}, { hasRentArrearsGrounds: 'NO' }), 'other-grounds'],
    ['rent-arrears-grounds', withGrounds({}, { hasRentArrearsGrounds: 'YES' }), 'other-grounds-claim'],
    ['other-grounds-claim', withGrounds({}, { hasRentArrearsGrounds: 'YES', hasOtherGrounds: 'YES' }), 'other-grounds'],
    ['other-grounds-claim', withGrounds({}, { hasRentArrearsGrounds: 'YES', hasOtherGrounds: 'NO' }), 'tenancy-cya'],
    ['other-grounds', withGrounds({}, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_1A'] }), 'ground-reason'],
    ['other-grounds', withGrounds({}, { hasRentArrearsGrounds: 'NO', otherGrounds: ['OTHER'] }), 'tenancy-cya'],
    [
      'other-grounds',
      withGrounds({}, { hasRentArrearsGrounds: 'YES', hasOtherGrounds: 'YES', otherGrounds: ['GROUND_8'] }),
      'tenancy-cya',
    ],
    ['ground-reason', withGrounds({}, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_6'] }), 'tenancy-cya'],
  ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
    await expect(next(claim, step)).resolves.toBe(expected);
  });

  it('goes back to the page before, skipping the pages not asked', async () => {
    const owedRent: CitizenPossessionClaim = withGrounds(
      { tenancy_HasCopyOfTenancyLicence: 'YES' },
      { hasRentArrearsGrounds: 'YES', hasOtherGrounds: 'YES' }
    );
    await expect(previous(owedRent, 'rent-arrears-claim')).resolves.toBe('upload-tenancy-agreement');
    await expect(previous(owedRent, 'other-grounds')).resolves.toBe('other-grounds-claim');
    const notOwed: CitizenPossessionClaim = withGrounds(
      { tenancy_HasCopyOfTenancyLicence: 'NO' },
      { hasRentArrearsGrounds: 'NO' }
    );
    await expect(previous(notOwed, 'rent-arrears-claim')).resolves.toBe('tenancy-agreement');
    await expect(previous(notOwed, 'other-grounds')).resolves.toBe('rent-arrears-claim');
  });

  describe('on an excluded tenancy', () => {
    const excluded = (grounds: CitizenGrounds = {}): CitizenPossessionClaim =>
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY', tenancy_HasCopyOfTenancyLicence: 'NO' },
        grounds
      );

    it.each([
      ['tenancy-agreement', excluded(), 'excluded-grounds-claim'],
      ['upload-tenancy-agreement', excluded(), 'excluded-grounds-claim'],
      ['excluded-grounds-claim', excluded({ hasExcludedGrounds: 'YES' }), 'excluded-grounds'],
      ['excluded-grounds-claim', excluded({ hasExcludedGrounds: 'NO' }), 'excluded-reason'],
      ['excluded-grounds', excluded({ hasExcludedGrounds: 'YES', excludedGrounds: ['ANTI_SOCIAL'] }), 'ground-reason'],
      ['excluded-grounds', excluded({ hasExcludedGrounds: 'YES', excludedGrounds: ['RENT_ARREARS'] }), 'tenancy-cya'],
      ['excluded-reason', excluded({ hasExcludedGrounds: 'NO' }), 'tenancy-cya'],
    ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
      await expect(next(claim, step)).resolves.toBe(expected);
    });

    it('goes back from the reason to the grounds when there are some, and to the question when there are none', async () => {
      await expect(
        previous(excluded({ hasExcludedGrounds: 'YES', excludedGrounds: ['ANTI_SOCIAL'] }), 'ground-reason')
      ).resolves.toBe('excluded-grounds');
      await expect(previous(excluded({ hasExcludedGrounds: 'NO' }), 'excluded-reason')).resolves.toBe(
        'excluded-grounds-claim'
      );
    });
  });

  describe('on an Other tenancy', () => {
    const other = (grounds: CitizenGrounds = {}): CitizenPossessionClaim =>
      withGrounds(
        {
          tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER',
          tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
          tenancy_HasCopyOfTenancyLicence: 'NO',
        },
        grounds
      );

    it.each([
      ['tenancy-agreement', other(), 'other-tenancy-grounds'],
      ['upload-tenancy-agreement', other(), 'other-tenancy-grounds'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['RENT_ARREARS'] }), 'tenancy-cya'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['ANTI_SOCIAL'] }), 'ground-reason'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['RENT_ARREARS', 'ABSOLUTE_GROUNDS'] }), 'ground-reason'],
      ['other-tenancy-grounds', other({ otherTenancyGrounds: ['OTHER'] }), 'ground-reason'],
      ['ground-reason', other({ otherTenancyGrounds: ['OTHER'] }), 'tenancy-cya'],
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

  describe('on a regulated tenancy', () => {
    const regulated = (grounds: CitizenGrounds = {}): CitizenPossessionClaim =>
      withGrounds(
        { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY', tenancy_HasCopyOfTenancyLicence: 'NO' },
        grounds
      );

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
    ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
      await expect(next(claim, step)).resolves.toBe(expected);
    });

    it('goes back from the grounds to the agreement pages, and from the owed rent question to the grounds', async () => {
      await expect(previous(regulated(), 'regulated-grounds')).resolves.toBe('tenancy-agreement');
      await expect(
        previous(
          {
            ...regulated(),
            tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY',
            tenancy_HasCopyOfTenancyLicence: 'YES',
          },
          'regulated-grounds'
        )
      ).resolves.toBe('upload-tenancy-agreement');
      await expect(
        previous(regulated({ regulatedGrounds: ['REGULATED_GROUND_1'] }), 'rent-arrears-claim')
      ).resolves.toBe('regulated-grounds');
    });
  });
});

describe('the claim journey', () => {
  it.each([
    ['individual-or-organisation', { claimant: { clientClaimantType: 'INDIVIDUAL' } }, 'claimant-name'],
    ['individual-or-organisation', { claimant: { clientClaimantType: 'ORGANISATION' } }, 'organisation-name'],
    ['claimant-name', { claimant: { clientClaimantType: 'INDIVIDUAL' } }, 'claimant-address'],
    ['claimant-phone', { claimant: { contactByPhone: 'YES' } }, 'claimant-text-message'],
    ['claimant-phone', { claimant: { contactByPhone: 'NO' } }, 'claimant-text-message'],
    ['multiple-claimants', {}, 'claimant-cya'],
    ['language-used', {}, 'check-your-answers'],
  ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
    await expect(next(claim, step)).resolves.toBe(expected);
  });
});

describe('the circumstances pages', () => {
  it.each([
    ['circumstances', 'defendant-circumstances'],
    ['defendant-circumstances', 'claimant-circumstances'],
    ['claimant-circumstances', 'situation-cya'],
  ])('goes from %s to %s', async (step, expected) => {
    await expect(next({}, step)).resolves.toBe(expected);
  });

  it.each([
    ['defendant-circumstances', 'circumstances'],
    ['claimant-circumstances', 'defendant-circumstances'],
    ['situation-cya', 'claimant-circumstances'],
  ])('goes back from %s to %s', async (step, expected) => {
    await expect(previous({}, step)).resolves.toBe(expected);
  });
});

describe('the notice questions', () => {
  const wales = { eligibility: { legislativeCountry: 'Wales' as const } };

  it('asks England for the type of notice and Wales to type it in, then how it was served', async () => {
    await expect(next({ noticeServed: 'Yes' }, 'notice-served')).resolves.toBe('notice-type');
    await expect(next({ ...wales, walesNoticeServed: 'Yes' }, 'notice-served')).resolves.toBe('wales-notice-type');
    await expect(next({ noticeServed: 'Yes' }, 'notice-type')).resolves.toBe('notice-method');
    await expect(next({ ...wales, walesNoticeServed: 'Yes' }, 'wales-notice-type')).resolves.toBe('notice-method');
  });

  it('asks for the copy only when there is one, and skips the rest when notice was not served', async () => {
    const served = { noticeServed: 'Yes' as const };
    await expect(
      next({ ...served, notice_PrivateLandlordAbleToUploadDocument: 'YES' }, 'notice-available')
    ).resolves.toBe('upload-notice');
    await expect(
      next({ ...served, notice_PrivateLandlordAbleToUploadDocument: 'NO' }, 'notice-available')
    ).resolves.toBe('notice-cya');
    await expect(next({ noticeServed: 'No' }, 'notice-served')).resolves.toBe('notice-warning');
    await expect(next({ ...wales, walesNoticeServed: 'No' }, 'notice-served')).resolves.toBe('notice-cya');
    await expect(next({ noticeServed: 'No' }, 'notice-warning')).resolves.toBe('notice-cya');
  });

  describe('the notice section', () => {
    const served = { noticeServed: 'Yes' as const };
    const rentArrears = withGrounds({ ...served }, { hasRentArrearsGrounds: 'YES' as const });

    it('warns that notice should be served after No, in England only', () => {
      expect(visible({ noticeServed: 'No' }, 'notice-warning')).toBe(true);
      expect(visible(served, 'notice-warning')).toBe(false);
      expect(visible({ ...wales, walesNoticeServed: 'No' }, 'notice-warning')).toBe(false);
    });

    it('asks the arrears at the time notice was served only when notice was served for a rent arrears ground', () => {
      expect(visible(rentArrears, 'arrears-at-notice')).toBe(true);
      expect(visible(served, 'arrears-at-notice')).toBe(false);
      expect(visible(withGrounds({ noticeServed: 'No' }, { hasRentArrearsGrounds: 'YES' }), 'arrears-at-notice')).toBe(
        false
      );
    });

    it('asks the arrears after how notice was served and before whether a copy can be uploaded', async () => {
      await expect(next(rentArrears, 'notice-method')).resolves.toBe('arrears-at-notice');
      await expect(next(served, 'notice-method')).resolves.toBe('notice-available');
      await expect(next(rentArrears, 'arrears-at-notice')).resolves.toBe('notice-available');
      await expect(previous(rentArrears, 'notice-available')).resolves.toBe('arrears-at-notice');
      await expect(previous(rentArrears, 'arrears-at-notice')).resolves.toBe('notice-method');
    });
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

  it('goes on from the general application to the support, equality and language pages', async () => {
    await expect(next({}, 'general-application')).resolves.toBe('your-support');
    await expect(next({}, 'your-support')).resolves.toBe('equality-and-diversity');
    await expect(next({}, 'equality-and-diversity')).resolves.toBe('language-used');
    await expect(previous({}, 'your-support')).resolves.toBe('general-application');
  });
});
