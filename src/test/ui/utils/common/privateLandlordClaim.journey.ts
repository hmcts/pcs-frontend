import { randomUUID } from 'crypto';

import { type Page, expect } from '@playwright/test';

import { getLdFlag } from '../actions/custom-actions/launchDarkly.action';
import { performAction } from '../controller';

export const MAKE_A_CLAIM_FLAG = 'private-landlord-make-a-claim-enabled';

/** Postcodes pcs-api maps to a court (V026__pilot_postcodes.sql): Bradford in England, Betws-y-Coed in Wales. */
export const ENGLISH_PROPERTY = { line1: '1 Test Street', town: 'Bradford', postcode: 'BD10 0JB' };
export const WELSH_PROPERTY = { line1: '1 Test Street', town: 'Betws-y-Coed', postcode: 'LL24 0BE' };
/** Outside England and Wales, so never claimable however pcs-api maps it. */
export const SCOTTISH_PROPERTY = { line1: '1 Union Street', town: 'Aberdeen', postcode: 'AB10 1XG' };

/** Whether the private landlord journey is switched on for the environment under test; throws when that is unknown. */
export async function isMakeAClaimEnabled(): Promise<boolean> {
  return getLdFlag(MAKE_A_CLAIM_FLAG);
}

export async function createLandlord(): Promise<void> {
  await performAction('createUser', `pl-${randomUUID()}`, ['citizen']);
}

/** "You're eligible" ends the start questions with a Start now button, which goes to the claim's task list. */
export async function startClaim(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'You’re eligible to use this service' })).toBeVisible();
  await page.getByRole('button', { name: 'Start now', exact: true }).click();
}

export async function continueOn(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

/** Types an address in through "Enter the address manually", which every address question has. */
export async function enterAddress(
  page: Page,
  prefix: string,
  address: { line1: string; town: string; postcode: string }
): Promise<void> {
  const manual = page.locator(`[id="${prefix}-enterManuallyDetails"]`);
  if (!(await manual.evaluate(details => (details as HTMLDetailsElement).open))) {
    await manual.locator('summary').click();
  }
  await page.locator(`[id="${prefix}-addressLine1"]`).fill(address.line1);
  await page.locator(`[id="${prefix}-town"]`).fill(address.town);
  await page.locator(`[id="${prefix}-postcode"]`).fill(address.postcode);
}

export async function expectTaskStatus(page: Page, task: string, status: string): Promise<void> {
  const item = page.locator('.govuk-task-list__item').filter({ hasText: task });
  await expect(item.locator('.govuk-task-list__status')).toHaveText(status);
}

/** Opens the start page and signs in for the first question, whether the claim is against trespassers. */
export async function startAndSignIn(page: Page, startUrl: string): Promise<void> {
  await page.goto(startUrl);
  await expect(page.getByRole('heading', { level: 1, name: 'Make a property possession claim online' })).toBeVisible();
  await page.getByRole('button', { name: 'Start now' }).click();
  await performAction('login');
}

/** Answers the claimant type, asked after the property so a property in Wales is offered the Wales types. */
export async function choosePrivateLandlord(page: Page): Promise<void> {
  await page.getByRole('radio', { name: 'Private landlord', exact: true }).check();
  await continueOn(page);
}

/** Answers the start questions up to the property, which is checked as soon as it is given. */
export async function giveProperty(page: Page, startUrl: string, property = ENGLISH_PROPERTY): Promise<void> {
  await startAndSignIn(page, startUrl);
  await page.getByRole('radio', { name: /^No – my claim is against a tenant/ }).check();
  await continueOn(page);
  await enterAddress(page, 'property', property);
  await continueOn(page);
}

/**
 * Answers the questions asked before the claim exists, then continues from the page that checks them, ending on
 * "You're eligible" for a new claim.
 */
export async function becomeEligible(page: Page, startUrl: string, property = ENGLISH_PROPERTY): Promise<void> {
  await giveProperty(page, startUrl, property);
  await choosePrivateLandlord(page);
  await page.getByRole('radio', { name: 'Myself – I’m the claimant', exact: true }).check();
  await continueOn(page);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Check your answers before you start your claim' })
  ).toBeVisible();
  await continueOn(page);
}
