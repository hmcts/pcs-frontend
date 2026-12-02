import { expect, test } from '@playwright/test';

import {
  ENGLISH_PROPERTY,
  SCOTTISH_PROPERTY,
  becomeEligible,
  continueOn,
  createLandlord,
  enterAddress,
  giveProperty,
  isMakeAClaimEnabled,
  startAsPrivateLandlord,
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
    await expect(page.getByRole('heading', { level: 1, name: 'You’re eligible to use this service' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start now', exact: true })).toBeVisible();
  });
});

test.describe('Private landlord cannot use the service @privateLandlord', () => {
  test.beforeEach(async ({ page }) => {
    initializeExecutor(page);
    test.skip(!(await isMakeAClaimEnabled()), 'private-landlord-make-a-claim-enabled is off');
  });

  test('A mortgage provider is sent to MyHMCTS', async ({ page }) => {
    await page.goto(startUrl);
    await page.getByRole('button', { name: 'Start now' }).click();
    await page.getByRole('radio', { name: 'Mortgage provider', exact: true }).check();
    await continueOn(page);
    await expect(page.getByRole('heading', { level: 1, name: 'You cannot use this service' })).toBeVisible();
    await expect(page.getByText('Only private landlords can use this service.')).toBeVisible();
  });

  test('A claim against trespassers is sent to the paper forms', async ({ page }) => {
    await createLandlord();
    await startAsPrivateLandlord(page, startUrl);
    await page.getByRole('radio', { name: /^Yes – my claim is against a trespasser/ }).check();
    await continueOn(page);
    await expect(page.getByRole('heading', { level: 1, name: 'You cannot use this service yet' })).toBeVisible();
  });

  test('A solicitor is sent to MyHMCTS', async ({ page }) => {
    await createLandlord();
    await startAsPrivateLandlord(page, startUrl);
    await page.getByRole('radio', { name: /^No – my claim is against a tenant/ }).check();
    await continueOn(page);
    await enterAddress(page, 'property', ENGLISH_PROPERTY);
    await continueOn(page);
    await page.getByRole('radio', { name: 'A client – I’m their solicitor', exact: true }).check();
    await continueOn(page);
    await expect(page.getByText('Solicitors must make possession claims using MyHMCTS.')).toBeVisible();
  });

  test('A litigation friend is sent to form N5', async ({ page }) => {
    await createLandlord();
    await startAsPrivateLandlord(page, startUrl);
    await page.getByRole('radio', { name: /^No – my claim is against a tenant/ }).check();
    await continueOn(page);
    await enterAddress(page, 'property', ENGLISH_PROPERTY);
    await continueOn(page);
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
});

test.describe('Private landlord journey switched off @privateLandlord', () => {
  test('Every page of the journey is not found', async ({ page }) => {
    test.skip(await isMakeAClaimEnabled(), 'private-landlord-make-a-claim-enabled is on in this environment');
    for (const path of [
      '/make-a-claim',
      '/make-a-claim/claimant-type',
      '/make-a-claim/who-is-claiming',
      '/case/1777027600017761/make-a-claim/eligible',
    ]) {
      const response = await page.goto(`${process.env.TEST_URL}${path}`);
      expect(response?.status(), path).toBe(404);
    }
  });
});
