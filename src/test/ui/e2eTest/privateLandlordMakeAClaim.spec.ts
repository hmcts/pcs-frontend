import { expect, test } from '@playwright/test';

import {
  ENGLISH_PROPERTY,
  SCOTTISH_PROPERTY,
  WELSH_PROPERTY,
  becomeEligible,
  choosePrivateLandlord,
  continueOn,
  createLandlord,
  enterAddress,
  expectTaskStatus,
  giveProperty,
  isMakeAClaimEnabled,
  startAndSignIn,
  startClaim,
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

  test('A private landlord claiming for themselves is told they are eligible to use the service', async ({ page }) => {
    await createLandlord();
    await becomeEligible(page, startUrl);
    await expect(page).toHaveURL(/\/case\/\d{16}\/make-a-claim\/eligible$/);
    await startClaim(page);
    await expect(page).toHaveURL(/\/case\/\d{16}\/make-a-claim\/task-list$/);
    await expect(page).toHaveTitle(/^Your claim – /);
    await expect(page.getByRole('heading', { level: 1, name: '1 Test Street, Bradford, BD10 0JB' })).toBeVisible();
    await expect(page.getByText(/^Case number: \d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}$/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back', exact: true })).toHaveAttribute('href', '/claims');
    for (const task of [
      'About you and your contact preferences',
      'About the defendants',
      'About the tenancy and your grounds for possession',
      'About the notice you served',
      'Circumstances',
      'Upload documents',
    ]) {
      await expectTaskStatus(page, task, 'Available');
    }
    await expectTaskStatus(page, 'Check your answers and submit', 'Not available yet');
    await expect(page.getByText('Proof of rent arrears')).toHaveCount(0);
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
      '/make-a-claim/who-is-claiming',
      '/case/1777027600017761/make-a-claim/eligible',
      '/case/1777027600017761/make-a-claim/task-list',
    ]) {
      const response = await page.goto(`${process.env.TEST_URL}${path}`);
      expect(response?.status(), path).toBe(404);
    }
  });
});
