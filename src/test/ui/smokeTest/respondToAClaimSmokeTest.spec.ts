import { createCaseApiData, submitCaseApiData } from '../data/api-data';
import { freeLegalAdvice, home, setPageDataLanguage, startNow } from '../data/index.selector';
import { DASHBOARD_BEFORE_EACH_ENV_KEYS, logTestEnvAfterBeforeEach } from '../utils/common/log-test-env';
import { test } from '../utils/common/test-with-case-role-cleanup';
import { initializeExecutor, performAction } from '../utils/controller';

const claimantName = submitCaseApiData.submitCasePayload.claimantName;
const home_url = process.env.TEST_URL;
process.env.CLAIMANT_NAME = claimantName;

test.beforeEach(async ({ page }, testInfo) => {
  initializeExecutor(page);
  process.env.NOTICE_SERVED = 'NO';
  process.env.TENANCY_TYPE = 'INTRODUCTORY_TENANCY';
  process.env.GROUNDS = 'RENT_ARREARS_GROUND10';
  await performAction('createCaseAPI', { data: createCaseApiData.createCasePayload });
  await performAction('submitCaseAPI', { data: submitCaseApiData.submitCasePayload });
  logTestEnvAfterBeforeEach(testInfo.title, DASHBOARD_BEFORE_EACH_ENV_KEYS);
  await performAction('updatePaymentAPI');
  await performAction('fetchPINsAPI');
  await performAction('createUser', 'citizen', ['citizen']);
  await performAction('navigateToUrl', home_url);
  await performAction('login');
  process.env.WELSH_ENABLED = String(testInfo.title.includes('@WelshEnabled'));
  setPageDataLanguage();
  if (process.env.RUN_E2E_IN_WELSH === 'true' && process.env.WELSH_ENABLED === 'true') {
    if (await page.getByText(home.cymraegLink, { exact: true }).isVisible()) {
      await performAction('clickLink', home.cymraegLink);
    }
  }
  await performAction('navigateToUrl', home_url + `/access-your-case`);
  await performAction('accessYourCase', { caseNumber: process.env.CASE_NUMBER });
  await performAction('navigateToUrl', home_url + `/case/${process.env.CASE_NUMBER}/respond-to-claim/start-now`);
  await performAction('clickButton', startNow.startNowButton);
});

test.describe('Respond to a claim - smoke test @sanity', async () => {
  test('Respond to a claim E2E Journey @sanity @WelshEnabled', async () => {
    await performAction('selectLegalAdvice', freeLegalAdvice.yesRadioOption);
  });
});
