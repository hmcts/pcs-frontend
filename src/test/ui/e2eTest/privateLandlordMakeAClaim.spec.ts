import { expect, test } from '@playwright/test';

import {
  CLAIM_FORM,
  ENGLISH_PROPERTY,
  GENERATED_RENT_STATEMENT,
  GROUND_1A_AND_14,
  SCOTTISH_PROPERTY,
  WELSH_PROPERTY,
  answerFinalQuestions,
  becomeEligible,
  choosePrivateLandlord,
  completeAboutYou,
  completeCircumstances,
  completeDefendants,
  completeNotice,
  completeOccupationContractAndGrounds,
  completeRentArrearsWithTable,
  completeRentArrearsWithUpload,
  completeTenancyAndGrounds,
  completeUploadDocuments,
  completeWalesDocuments,
  continueOn,
  createLandlord,
  declineClaimFeeCard,
  enterAddress,
  giveProperty,
  isMakeAClaimEnabled,
  payClaimFee,
  startAndSignIn,
  startClaim,
  submitClaim,
  viewClaimantDashboardAndAccount,
  viewGeneratedDocuments,
} from '../utils/common/privateLandlordClaim.journey';
import { finaliseAllValidations, initializeExecutor } from '../utils/controller';

const startUrl = `${process.env.TEST_URL}/make-a-claim`;

test.afterEach(async () => {
  finaliseAllValidations();
});

test.describe('Private landlord makes a possession claim @privateLandlord', () => {
  test.beforeEach(async ({ page }) => {
    initializeExecutor(page);
    test.skip(!(await isMakeAClaimEnabled()), 'private-landlord-make-a-claim-enabled is off');
  });

  test('Rent arrears claim with a rent statement uploaded', async ({ page }) => {
    await createLandlord();
    await becomeEligible(page, startUrl);
    await startClaim(page);
    await completeAboutYou(page);
    await completeDefendants(page);
    await completeTenancyAndGrounds(page, GROUND_1A_AND_14);
    await completeNotice(page);
    await completeRentArrearsWithUpload(page);
    await completeCircumstances(page);
    await completeUploadDocuments(page);
    await answerFinalQuestions(page);
    await submitClaim(page);
    await payClaimFee(page);
    await viewClaimantDashboardAndAccount(page);
    await viewGeneratedDocuments(page);
  });

  test('Rent arrears claim for a property in Wales, with the occupation contract, written terms, Rent Smart Wales, mandatory documents and Wales grounds', async ({
    page,
  }) => {
    await createLandlord();
    await becomeEligible(page, startUrl, WELSH_PROPERTY);
    await startClaim(page);
    await completeAboutYou(page);
    await completeDefendants(page);
    await completeOccupationContractAndGrounds(page);
    await completeNotice(page, true);
    await completeRentArrearsWithUpload(page);
    await completeCircumstances(page);
    await completeWalesDocuments(page);
    await completeUploadDocuments(page, true);
    await answerFinalQuestions(page);
    await submitClaim(page);
    await payClaimFee(page);
    await viewGeneratedDocuments(page);
  });

  test('A claim with a second claimant shows them on the About you check your answers', async ({ page }) => {
    await createLandlord();
    await becomeEligible(page, startUrl);
    await startClaim(page);
    await completeAboutYou(page, true);
  });

  test('Rent arrears claim with a rent statement created', async ({ page }) => {
    await createLandlord();
    await becomeEligible(page, startUrl);
    await startClaim(page);
    await completeAboutYou(page);
    await completeDefendants(page);
    await completeTenancyAndGrounds(page);
    await completeNotice(page);
    await completeRentArrearsWithTable(page);
    await completeCircumstances(page);
    await completeUploadDocuments(page);
    await answerFinalQuestions(page);
    await submitClaim(page);
    await payClaimFee(page);
    await viewGeneratedDocuments(page, [CLAIM_FORM, GENERATED_RENT_STATEMENT]);
  });
});

test.describe('Private landlord claim fee card declined @privateLandlord', () => {
  test.beforeEach(async ({ page }) => {
    initializeExecutor(page);
    test.skip(!(await isMakeAClaimEnabled()), 'private-landlord-make-a-claim-enabled is off');
  });

  test('A declined card returns to the claim fee page to try again', async ({ page }) => {
    await createLandlord();
    await becomeEligible(page, startUrl);
    await startClaim(page);
    await completeAboutYou(page);
    await completeDefendants(page);
    await completeTenancyAndGrounds(page);
    await completeNotice(page);
    await completeRentArrearsWithUpload(page);
    await completeCircumstances(page);
    await completeUploadDocuments(page);
    await answerFinalQuestions(page);
    await submitClaim(page);
    await declineClaimFeeCard(page);
  });
});

test.describe('Private landlord cannot use the service @privateLandlord', () => {
  test.beforeEach(async ({ page }) => {
    initializeExecutor(page);
    test.skip(!(await isMakeAClaimEnabled()), 'private-landlord-make-a-claim-enabled is off');
  });

  test('A mortgage provider is sent to MyHMCTS', async ({ page }) => {
    await createLandlord();
    await giveProperty(page, startUrl);
    await page.getByRole('radio', { name: 'Mortgage provider', exact: true }).check();
    await continueOn(page);
    await expect(page.getByRole('heading', { level: 1, name: 'You cannot use this service' })).toBeVisible();
    await expect(page.getByText('Only private landlords can use this service.')).toBeVisible();
  });

  test('A claim against trespassers is sent to the paper forms', async ({ page }) => {
    await createLandlord();
    await startAndSignIn(page, startUrl);
    await page.getByRole('radio', { name: /^Yes – my claim is against a trespasser/ }).check();
    await continueOn(page);
    await expect(page.getByRole('heading', { level: 1, name: 'You cannot use this service yet' })).toBeVisible();
  });

  test('A solicitor is sent to MyHMCTS', async ({ page }) => {
    await createLandlord();
    await startAndSignIn(page, startUrl);
    await page.getByRole('radio', { name: /^No – my claim is against a tenant/ }).check();
    await continueOn(page);
    await enterAddress(page, 'property', ENGLISH_PROPERTY);
    await continueOn(page);
    await choosePrivateLandlord(page);
    await page.getByRole('radio', { name: 'A client – I’m their solicitor', exact: true }).check();
    await continueOn(page);
    await expect(page.getByText('Solicitors must make possession claims using MyHMCTS.')).toBeVisible();
  });

  test('A litigation friend is sent to form N5', async ({ page }) => {
    await createLandlord();
    await startAndSignIn(page, startUrl);
    await page.getByRole('radio', { name: /^No – my claim is against a tenant/ }).check();
    await continueOn(page);
    await enterAddress(page, 'property', ENGLISH_PROPERTY);
    await continueOn(page);
    await choosePrivateLandlord(page);
    await page.getByRole('radio', { name: 'Someone else – I’m their litigation friend', exact: true }).check();
    await continueOn(page);
    await expect(page.getByText('You cannot use this service to make a claim as a litigation friend.')).toBeVisible();
  });

  test('A property outside England and Wales cannot be claimed', async ({ page }) => {
    await createLandlord();
    await giveProperty(page, startUrl, SCOTTISH_PROPERTY);
    await expect(page).toHaveURL(/\/make-a-claim\/property-ineligible$/);
    await expect(
      page.getByText('You can only make a possession claim against a property in England or Wales using this service.')
    ).toBeVisible();
  });

  test('A property in Wales is offered the Wales claimant types', async ({ page }) => {
    await createLandlord();
    await giveProperty(page, startUrl, WELSH_PROPERTY);
    await expect(page).toHaveURL(/\/make-a-claim\/claimant-type$/);
    await expect(page.getByRole('radio', { name: 'Registered community landlord', exact: true })).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Registered provider of social housing/ })).toHaveCount(0);
    await choosePrivateLandlord(page);
    await expect(page).toHaveURL(/\/make-a-claim\/who-is-claiming$/);
  });
});

test.describe('Private landlord journey switched off @privateLandlord', () => {
  test('Every page of the journey is not found', async ({ page }) => {
    test.skip(await isMakeAClaimEnabled(), 'private-landlord-make-a-claim-enabled is on in this environment');
    for (const path of [
      '/make-a-claim',
      '/make-a-claim/claimant-type',
      '/case/1777027600017761/make-a-claim/task-list',
    ]) {
      const response = await page.goto(`${process.env.TEST_URL}${path}`);
      expect(response?.status(), path).toBe(404);
    }
  });
});
