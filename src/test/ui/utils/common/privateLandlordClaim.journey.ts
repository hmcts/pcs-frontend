import { randomUUID } from 'crypto';

import { type Page, expect, test } from '@playwright/test';

import { formatCaseReferenceForDisplay } from '../../../../main/utils/caseReference';
import { ENABLE_CUI_YOUR_SUPPORT } from '../../../../main/utils/cuiYourSupportFlags';
import { ENABLE_CUI_PCQ, RELEASE_1_3_ENABLED } from '../../../../main/utils/featureFlags';
import { viewDocuments } from '../../data/page-data/documents-page-data/viewDocuments.page.data';
import { paymentDetails } from '../../data/page-data/paymentDetails.page.data';
import { getLdFlag } from '../actions/custom-actions/launchDarkly.action';
import { performAction, performValidation } from '../controller';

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

/** "You're eligible" ends the start questions with a Start now button, which creates the claim. */
export async function startClaim(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'You’re eligible to use this service' })).toBeVisible();
  await page.getByRole('button', { name: 'Start now', exact: true }).click();
}

export async function saveAndContinue(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click();
}

export async function continueOn(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

export async function answer(page: Page, option: string): Promise<void> {
  await page.getByRole('radio', { name: option, exact: true }).check();
  await saveAndContinue(page);
}

export async function fillDate(page: Page, name: string, day: string, month: string, year: string): Promise<void> {
  await page.locator(`[id="${name}-day"]`).fill(day);
  await page.locator(`[id="${name}-month"]`).fill(month);
  await page.locator(`[id="${name}-year"]`).fill(year);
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

export async function openTask(page: Page, task: string): Promise<void> {
  await expect(page.getByRole('heading', { level: 2, name: '1. Your claim' })).toBeVisible();
  await page.getByRole('link', { name: task, exact: true }).click();
}

export async function expectTaskStatus(page: Page, task: string, status: string): Promise<void> {
  const item = page.locator('.govuk-task-list__item').filter({ hasText: task });
  await expect(item.locator('.govuk-task-list__status')).toHaveText(status);
}

/** From the public start page to signing in, the journey every claimant begins with. */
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

/** Says the claimant needs no help paying the claim fee, asked in the start questions after who the claim is for. */
export async function completeHelpWithFees(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Do you need help paying the claim fee?' })).toBeVisible();
  await page.getByRole('radio', { name: 'I do not need help paying the fee', exact: true }).check();
  await continueOn(page);
}

/**
 * Answers the questions asked before the claim exists, Help with Fees last, then continues from the page that checks
 * them, ending on "You're eligible" for a new claim.
 */
export async function becomeEligible(page: Page, startUrl: string, property = ENGLISH_PROPERTY): Promise<void> {
  await giveProperty(page, startUrl, property);
  await choosePrivateLandlord(page);
  await page.getByRole('radio', { name: 'Myself – I’m the claimant', exact: true }).check();
  await continueOn(page);
  await completeHelpWithFees(page);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Check your answers before you start your claim' })
  ).toBeVisible();
  await continueOn(page);
}

export const ADDITIONAL_CLAIMANT = {
  firstName: 'Alex',
  lastName: 'Morgan',
  address: { line1: '3 Mill Lane', town: 'Leeds', postcode: 'LS1 4AB' },
};

/** Adds an individual as a further claimant, then says there are no more, ending on the About you summary. */
async function addAdditionalClaimant(page: Page): Promise<void> {
  const heading = (name: string) => page.getByRole('heading', { level: 1, name });
  await expect(heading('Is the next claimant an individual or a registered company?')).toBeVisible();
  await answer(page, 'An individual');
  await page.getByLabel('First name').fill(ADDITIONAL_CLAIMANT.firstName);
  await page.getByLabel('Last name').fill(ADDITIONAL_CLAIMANT.lastName);
  await saveAndContinue(page);
  await expect(heading('What is their postal address?')).toBeVisible();
  await enterAddress(page, 'additionalClaimant', ADDITIONAL_CLAIMANT.address);
  await saveAndContinue(page);
  await expect(heading('What is their email address?')).toBeVisible();
  await saveAndContinue(page);
  await answer(page, 'No');
  await answer(page, 'No');
  await expect(heading('Do you want to add another claimant to this claim?')).toBeVisible();
  await answer(page, 'No');
}

/** Answers the About you questions as an individual; with `additionalClaimant`, adds a second claimant too. */
export async function completeAboutYou(page: Page, additionalClaimant = false): Promise<void> {
  await openTask(page, 'About you and your contact preferences');
  await continueOn(page);
  await answer(page, 'An individual');
  await page.getByLabel('First name').fill('Billy');
  await page.getByLabel('Last name').fill('Wright');
  await saveAndContinue(page);
  await enterAddress(page, 'claimant', { line1: '12 High Street', town: 'London', postcode: 'NW1 1AA' });
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await answer(page, 'No');
  await answer(page, 'No');
  if (additionalClaimant) {
    await answer(page, 'Yes');
    await addAdditionalClaimant(page);
  } else {
    await answer(page, 'No');
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  if (additionalClaimant) {
    const card = page.locator('.govuk-summary-card').filter({ has: page.locator('#summary-additionalClaimant1') });
    await expect(card.locator('.govuk-summary-card__title')).toHaveText('Additional claimant 1');
    await expect(
      card
        .locator('.govuk-summary-list__value')
        .filter({ hasText: `${ADDITIONAL_CLAIMANT.firstName} ${ADDITIONAL_CLAIMANT.lastName}` })
    ).toHaveCount(1);
    await expect(
      card.locator('.govuk-summary-list__value').filter({ hasText: ADDITIONAL_CLAIMANT.address.postcode })
    ).toHaveCount(1);
  }
  await saveAndContinue(page);
  await expectTaskStatus(page, 'About you and your contact preferences', 'Done');
}

export async function completeDefendants(page: Page): Promise<void> {
  await openTask(page, 'About the defendants');
  await continueOn(page);
  await page.getByRole('radio', { name: 'Yes', exact: true }).check();
  await page.getByLabel('First name').fill('Brian');
  await page.getByLabel('Last name').fill('Springford');
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await answer(page, 'No');
  await saveAndContinue(page);
  await expectTaskStatus(page, 'About the defendants', 'Done');
}

/** Other grounds to claim on as well as rent arrears, each with the reason the claimant gives for it. */
export type OtherGroundReasons = { ground: RegExp; heading: string; reason: string }[];

export const GROUND_1A_AND_14: OtherGroundReasons = [
  { ground: /\(Ground 1A\)$/, heading: 'ground 1A (sale of dwelling house)', reason: 'I am selling the property' },
  {
    ground: /^Antisocial behaviour \(Ground 14\)$/,
    heading: 'ground 14 (antisocial behaviour)',
    reason: 'Noise complaints',
  },
];

export async function completeTenancyAndGrounds(page: Page, otherGrounds: OtherGroundReasons = []): Promise<void> {
  await openTask(page, 'About the tenancy and your grounds for possession');
  await continueOn(page);
  await answer(page, 'Assured or assured periodic tenancy');
  await fillDate(page, 'tenancyStartDate', '15', '1', '2018');
  await saveAndContinue(page);
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await page
    .getByLabel('Why can you not upload a copy of the tenancy or licence agreement?')
    .fill('The agreement was verbal');
  await saveAndContinue(page);
  await completeGrounds(page, otherGrounds);
}

/** The tenancy task for a property in Wales, which asks about the occupation contract instead of the tenancy. */
export async function completeOccupationContractAndGrounds(page: Page): Promise<void> {
  await openTask(page, 'About the tenancy and your grounds for possession');
  await continueOn(page);
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'What type of occupation contract or licence is in place, or was in place?',
    })
  ).toBeVisible();
  await answer(page, 'Standard contract');
  await fillDate(page, 'occupationContractStartDate', '27', '9', '2022');
  await saveAndContinue(page);
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await page
    .getByLabel('Explain why you cannot upload a copy of the occupation contract or licence agreement')
    .fill('The contract was lost');
  await saveAndContinue(page);
  await completeWrittenTermsAndLicence(page);
  await completeWalesGrounds(page);
}

/** "How did you serve …?": by first class post, on a date. */
async function servedByPost(page: Page, question: string): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: question })).toBeVisible();
  await page
    .getByRole('checkbox', {
      name: 'By first class post or a different service which provides for delivery on the next business day',
    })
    .check();
  await fillDate(page, 'methods.postedDate', '20', '9', '2022');
  await saveAndContinue(page);
}

/** The written terms were served and cannot be uploaded; the landlord is licensed by Rent Smart Wales. */
async function completeWrittenTermsAndLicence(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Have you served written terms of the occupation contract on the contract holder?',
    })
  ).toBeVisible();
  await answer(page, 'Yes');
  await servedByPost(page, 'How did you serve the written terms of the occupation contract?');
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await page.getByLabel('Tell us why you do not have a copy').fill('The copy was lost');
  await saveAndContinue(page);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Are you registered and licensed with Rent Smart Wales?' })
  ).toBeVisible();
  await page.getByRole('radio', { name: 'Yes', exact: true }).check();
  await page.getByLabel('Landlord registration number').fill('RN0001');
  await saveAndContinue(page);
}

/**
 * Wales only: no deposit and not an HMO, then the documents a landlord must have given and served on the contract
 * holder: two uploaded, one explained, each served by post.
 */
export async function completeWalesDocuments(page: Page): Promise<void> {
  await openTask(page, 'Deposit, licence and mandatory documents');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Did you receive a deposit from the contract holders?' })
  ).toBeVisible();
  await answer(page, 'No');
  await answer(page, 'No');
  await expect(page.getByRole('heading', { level: 1, name: 'Mandatory documents' })).toBeVisible();
  await continueOn(page);
  await answer(page, 'Yes');
  await expect(page.getByRole('heading', { level: 1, name: 'Upload energy performance certificate' })).toBeVisible();
  await performAction('uploadFile', 'NoticeServiceJurisdiction.docx');
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await servedByPost(page, 'How did you serve the energy performance certificate?');
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await page
    .getByLabel('Explain why you cannot upload a copy of the current gas safety report.')
    .fill('The property has no gas supply');
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await servedByPost(page, 'How did you serve the gas safety report?');
  await answer(page, 'Yes');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Upload Electrical Installation Condition Report (EICR)' })
  ).toBeVisible();
  await performAction('uploadFile', 'NoticeServiceJurisdiction.docx');
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await servedByPost(page, 'How did you serve the Electrical Installation Condition Report?');
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  await saveAndContinue(page);
  await expectTaskStatus(page, 'Deposit, licence and mandatory documents', 'Done');
}

/** Rent arrears (section 157) leads into the rent arrears task; the other breach of contract needs a reason. */
async function completeWalesGrounds(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'What are your grounds for possession?' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Rent arrears (breach of contract) (section 157)' }).check();
  await page.getByRole('checkbox', { name: 'Other breach of contract (section 157)' }).check();
  await saveAndContinue(page);
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Why are you making a claim for possession under Other breach of contract (section 157)?',
    })
  ).toBeVisible();
  await page
    .getByLabel('Why are you making a claim for possession under Other breach of contract (section 157)?')
    .fill('The tenant keeps a dog against the contract');
  await saveAndContinue(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  await saveAndContinue(page);
  await expectTaskStatus(page, 'About the tenancy and your grounds for possession', 'Done');
}

async function completeGrounds(page: Page, otherGrounds: OtherGroundReasons = []): Promise<void> {
  await answer(page, 'Yes');
  await page.getByRole('checkbox', { name: /\(Ground 8\)$/ }).check();
  await saveAndContinue(page);
  if (otherGrounds.length > 0) {
    await answer(page, 'Yes');
    for (const { ground } of otherGrounds) {
      await page.getByRole('checkbox', { name: ground }).check();
    }
    await saveAndContinue(page);
    for (let asked = 0; asked < otherGrounds.length; asked++) {
      const question = (await page.locator('h1').innerText()).trim();
      const ground = otherGrounds.find(({ heading }) => question.includes(heading));
      expect(ground, `a reason for "${question}"`).toBeDefined();
      await page.getByLabel(question).fill(ground!.reason);
      await saveAndContinue(page);
    }
  } else {
    await answer(page, 'No');
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  await saveAndContinue(page);
  await expectTaskStatus(page, 'About the tenancy and your grounds for possession', 'Done');
}

/** The served date is asked only under the method the notice was served by, then the arrears at that time. */
/** In Wales the notice served is typed in, for example Form RHW20, instead of chosen. */
export async function completeNotice(page: Page, wales = false): Promise<void> {
  await openTask(page, 'About the notice you served');
  await continueOn(page);
  await answer(page, 'Yes');
  if (wales) {
    await page.getByLabel('What type of notice did you serve?').fill('Form RHW20');
    await saveAndContinue(page);
  } else {
    await answer(page, 'Notice seeking possession');
  }
  await page.getByRole('checkbox', { name: 'By personally handing it to or leaving it with someone' }).check();
  await page.getByLabel('Who was the notice left with?').fill('Brian Springford');
  await fillDate(page, 'noticeMethods.handedDate', '9', '6', '2026');
  await saveAndContinue(page);
  await page.getByLabel('What were the rent arrears at the time notice was served?').fill('3000');
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await performAction('uploadFile', 'NoticeServiceJurisdiction.docx');
  await saveAndContinue(page);
  await saveAndContinue(page);
  await expectTaskStatus(page, 'About the notice you served', 'Done');
}

/** The rent and how often it is due come first, then the arrears, the money judgment and the steps taken, which are checked together. */
async function startRentArrears(page: Page): Promise<void> {
  await openTask(page, 'Proof of rent arrears');
  await continueOn(page);
  await page.getByLabel('How much is the current rent?').fill('1000');
  await saveAndContinue(page);
  await answer(page, 'Monthly');
  await page.getByLabel('How much are the rent arrears on today’s date?').fill('2880');
  await saveAndContinue(page);
  await answer(page, 'Yes');
  await page.getByLabel('What steps have you already taken to recover any arrears?').fill('Sent two letters');
  await saveAndContinue(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  await expect(page.locator('.govuk-summary-card__title')).toHaveText('Rent arrears summary');
  await saveAndContinue(page);
}

async function finishRentArrears(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  await saveAndContinue(page);
  await expectTaskStatus(page, 'Proof of rent arrears', 'Done');
}

/** The claimant uploads a rent statement of their own. */
export async function completeRentArrearsWithUpload(page: Page): Promise<void> {
  await startRentArrears(page);
  await answer(page, 'Upload a rent statement that follows the guidelines above');
  await performAction('uploadFile', 'NoticeServiceJurisdiction.docx');
  await saveAndContinue(page);
  await finishRentArrears(page);
}

/** The first day of the month two months ago in the UK, so a statement from it holds three monthly periods to today. */
function statementStartTwoMonthsAgo(): { month: string; year: string; monthName: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: 'numeric' })
    .formatToParts(new Date())
    .reduce<Record<string, number>>((found, part) => ({ ...found, [part.type]: Number(part.value) }), {});
  const start = new Date(Date.UTC(parts.year, parts.month - 3, 1));
  return {
    month: String(start.getUTCMonth() + 1),
    year: String(start.getUTCFullYear()),
    monthName: start.toLocaleString('en-GB', { timeZone: 'UTC', month: 'long' }),
  };
}

async function addPayment(
  page: Page,
  day: string,
  month: string,
  year: string,
  amount: string,
  addAnother: 'Yes' | 'No'
) {
  await page.getByLabel('Amount paid').fill(amount);
  await fillDate(page, 'datePaid', day, month, year);
  await page
    .getByRole('group', { name: 'Do you want to add another payment in this period?' })
    .getByRole('radio', { name: addAnother })
    .check();
  await saveAndContinue(page);
}

/** The service lays out the rent due each period and the claimant adds the payments made in each. */
export async function completeRentArrearsWithTable(page: Page): Promise<void> {
  await startRentArrears(page);
  await answer(page, 'Create a rent statement');
  await page.getByLabel('Which date of the month is rent due?').fill('1');
  await saveAndContinue(page);

  const { month, year } = statementStartTwoMonthsAgo();
  await fillDate(page, 'statementStart', '1', month, year);
  await saveAndContinue(page);
  const periods = page.locator('.govuk-summary-card');
  const calculated = page.locator('.govuk-inset-text');
  await expect(periods).toHaveCount(3);
  await expect(calculated).toContainText('The defendant owes £3,000.00 in rent arrears');

  await page.getByRole('link', { name: 'Add payment (Period 1)' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: /^Add a payment in this period \(1 \w+ \d{4} to \d+ \w+ \d{4}\)$/ })
  ).toBeVisible();
  await addPayment(page, '5', month, year, '120', 'Yes');
  await addPayment(page, '15', month, year, '200', 'No');
  await expect(calculated).toContainText('The defendant owes £2,680.00 in rent arrears');

  await page.getByRole('link', { name: 'Remove Payment 2 (Period 1)' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Are you sure you want to remove this payment?' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Yes, remove it', exact: true }).click();
  await expect(periods).toHaveCount(3);
  await expect(calculated).toContainText('The defendant owes £2,880.00 in rent arrears');
  await saveAndContinue(page);
  await finishRentArrears(page);
}

export async function completeCircumstances(page: Page): Promise<void> {
  await openTask(page, 'Circumstances');
  await continueOn(page);
  await saveAndContinue(page);
  await saveAndContinue(page);
  await saveAndContinue(page);
  await expectTaskStatus(page, 'Circumstances', 'Done');
}

/** In Wales the task also asks which documents have been uploaded. */
export async function completeUploadDocuments(page: Page, wales = false): Promise<void> {
  await openTask(page, 'Upload documents');
  await saveAndContinue(page);
  if (wales) {
    await page.getByRole('checkbox', { name: 'Energy performance certificate' }).check();
    await saveAndContinue(page);
  }
  await expectTaskStatus(page, 'Upload documents', 'Done');
}

/** The check your answers task asks its final questions, then runs straight on to checking the answers. */
export async function answerFinalQuestions(page: Page): Promise<void> {
  await openTask(page, 'Check your answers and submit');
  await continueOn(page);
  await answer(page, 'No');
  await answer(page, 'No');
  await expect(page.getByRole('heading', { level: 1, name: 'Tell us if you need support' })).toBeVisible();
  const startSupport = page.getByRole('button', { name: 'Continue to the questions', exact: true });
  await expect(startSupport).toHaveCount((await getLdFlag(ENABLE_CUI_YOUR_SUPPORT)) ? 1 : 0);
  await page.getByRole('button', { name: 'I do not need any support at this time' }).click();
  await skipEqualityQuestions(page);
  await answer(page, 'English');
}

/**
 * The equality questions are offered only when both PCQ flags are on and the PCQ service is up, which the flags cannot
 * say, so with both on either page may follow; with either off the language question must.
 */
async function skipEqualityQuestions(page: Page): Promise<void> {
  const equality = page.getByRole('heading', { level: 1, name: 'Equality and diversity questions' });
  const language = page.getByRole('heading', { level: 1, name: 'Which language did you use to complete this claim?' });
  const pcqOn = (await getLdFlag(RELEASE_1_3_ENABLED)) && (await getLdFlag(ENABLE_CUI_PCQ));
  if (!pcqOn) {
    await expect(language).toBeVisible();
    await expect(equality).toHaveCount(0);
    return;
  }
  await expect(equality.or(language)).toBeVisible();
  if (await equality.isVisible()) {
    await page.getByRole('button', { name: 'I do not want to answer these questions' }).click();
  }
}

/** Signs the statement of truth and submits, ending on the claim fee page. */
export async function submitClaim(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Check your answers' })).toBeVisible();
  await expect(page.getByText('Billy Wright').first()).toBeVisible();
  await page.getByRole('checkbox', { name: /^I understand that proceedings for contempt of court/ }).check();
  await page.getByRole('checkbox', { name: 'I believe that the facts stated in this claim form are true.' }).check();
  await page.getByLabel('Your full name').fill('Billy Wright');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pay your claim fee' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay claim fee' })).toBeVisible();
}

/** The claim the browser is on, from the page's address. */
function caseReferenceOnPage(page: Page): string {
  const caseReference = /\/case\/(\d{16})\//.exec(page.url())?.[1];
  expect(caseReference, `a case reference in ${page.url()}`).toBeDefined();
  return caseReference as string;
}

/** From the claim fee page to GOV.UK Pay's test service, with the card details entered. */
async function enterClaimFeeCard(page: Page, cardNumber: string): Promise<void> {
  await page.getByRole('button', { name: 'Pay claim fee' }).click();
  await performValidation('mainHeader', paymentDetails.mainHeader);
  await performAction('inputCounterClaimPaymentDetails', { cardNumber });
}

/**
 * Pays the claim fee by card and checks the confirmation. Payments tells pcs-api about the payment a little later,
 * so the page may still say the payment is being processed; either way it names the claim.
 */
export async function payClaimFee(page: Page): Promise<void> {
  const caseReference = caseReferenceOnPage(page);
  await enterClaimFeeCard(page, paymentDetails.validCardNumber);
  await performValidation('mainHeader', paymentDetails.confirmPaymentHeader);
  await performAction('clickButton', paymentDetails.confirmPaymentButton);
  await expect(page).toHaveURL(new RegExp(`/case/${caseReference}/claim-submitted`));
  await expect(page.locator('.govuk-panel__title')).toHaveText(
    /^\s*(Your payment was successful|Your payment is being processed)\s*$/
  );
  await expect(page.locator('.govuk-panel__body')).toContainText(formatCaseReferenceForDisplay(caseReference));
}

/**
 * From the claim submitted page, follows the claim form link to the claimant dashboard, then finds the claim in the
 * account page as a submitted claim that leads back to the dashboard.
 */
export async function viewClaimantDashboardAndAccount(page: Page): Promise<void> {
  const caseReference = caseReferenceOnPage(page);
  await page.getByRole('link', { name: 'View your claim form' }).click();
  await expect(page).toHaveURL(new RegExp(`/case/${caseReference}/claimant-dashboard$`));
  await expect(page.getByText(`Case number: ${formatCaseReferenceForDisplay(caseReference)}`)).toBeVisible();
  await expect(page.getByText('You’ve made a property possession claim')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Find out about mediation' })).toHaveAttribute(
    'href',
    'https://www.gov.uk/guidance/a-guide-to-civil-mediation'
  );
  await expect(page.getByRole('link', { name: 'View the claim', exact: true })).toHaveAttribute(
    'href',
    `/case/${caseReference}/view-documents`
  );
  await expect(page.getByRole('link', { name: 'View documents' })).toBeVisible();
  await expect(page.getByText('Contact us for help')).toBeVisible();

  // The claim shows as unpaid until Payments' callback reaches pcs-api, which can lag the confirmation page.
  await expect(async () => {
    await page.goto(`${process.env.TEST_URL}/claims`);
    await expect(page.getByRole('heading', { level: 1, name: 'Your property possession account' })).toBeVisible();
    await expect(
      page.getByRole('row', { name: new RegExp(`Submitted claim ${formatCaseReferenceForDisplay(caseReference)}`) })
    ).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 90000, intervals: [5000] });
  await expect(page.getByRole('button', { name: 'Make a housing possession claim' })).toHaveAttribute(
    'href',
    '/make-a-claim'
  );
  await page.getByRole('link', { name: 'Submitted claim' }).click();
  await expect(page).toHaveURL(new RegExp(`/case/${caseReference}/claimant-dashboard$`));
}

export interface GeneratedDocument {
  sectionHeader: string;
  documentName: string;
}

export const CLAIM_FORM: GeneratedDocument = {
  sectionHeader: viewDocuments.statementsOfCaseSubHeader,
  documentName: viewDocuments.claimFormLink,
};

export const GENERATED_RENT_STATEMENT: GeneratedDocument = {
  sectionHeader: viewDocuments.propertyDocumentsSubHeader,
  documentName: viewDocuments.generatedRentStatementLink,
};

/**
 * The documents pcs-api generates once the claim is paid, listed on View documents and served as PDFs. They are
 * generated after the payment callback reaches pcs-api, so the page is reloaded until they appear.
 */
export async function viewGeneratedDocuments(page: Page, documents: GeneratedDocument[] = [CLAIM_FORM]): Promise<void> {
  const waitMs = 240_000;
  // The wait comes on top of a whole claim journey, so the test gets that long again rather than timing out first.
  if (test.info().timeout > 0) {
    test.info().setTimeout(test.info().timeout + waitMs);
  }
  const caseReference = caseReferenceOnPage(page);
  await performAction('navigateToUrl', `${process.env.TEST_URL}/case/${caseReference}/${viewDocuments.pageSlug}`);
  await performAction('validateViewDocuments', {
    timeout: waitMs,
    documents: documents.map(document => ({ ...document, submittedDate: viewDocuments.getSubmittedDate() })),
  });

  for (const { sectionHeader, documentName } of documents) {
    const section = page.locator('.govuk-summary-card').filter({
      has: page.locator(`.govuk-summary-card__title:text-is("${sectionHeader}")`),
    });
    const href = await section
      .getByRole('link', { name: documentName, exact: true })
      .getAttribute('href', { timeout: 10_000 });
    expect(href, `${documentName} link`).toMatch(
      new RegExp(`^/case/${caseReference}/${viewDocuments.pageSlug}/[0-9a-f-]{36}$`)
    );
    const response = await page.request.get(new URL(href as string, page.url()).href);
    const body = await response.body();
    const got = `${response.status()} ${response.headers()['content-type']} from ${response.url()}, starting ${JSON.stringify(body.subarray(0, 40).toString('latin1'))}`;
    expect(response.status(), `${documentName}: ${got}`).toBe(200);
    expect(response.headers()['content-type'], `${documentName}: ${got}`).toContain('application/pdf');
    expect(body.subarray(0, 5).toString('latin1'), `${documentName}: ${got}`).toBe('%PDF-');
  }
}

/** A declined card returns the claimant to the claim fee page, told it failed, with the payment to try again. */
export async function declineClaimFeeCard(page: Page): Promise<void> {
  const caseReference = caseReferenceOnPage(page);
  await enterClaimFeeCard(page, paymentDetails.declinedCardNumber);
  await performValidation('mainHeader', 'Your payment has been declined');
  await performAction('clickButton', paymentDetails.startDynamicButton);
  await expect(page).toHaveURL(new RegExp(`/case/${caseReference}/pay-claim-fee\\?payment=failed$`));
  await expect(page.getByText('Your payment was not successful. You have not been charged. Try again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay claim fee' })).toBeVisible();
}
