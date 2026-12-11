import { Page, test } from '@playwright/test';

import {
  enable_axe_audit,
  enable_content_validation,
  enable_error_message_validation,
  enable_navigation_tests,
} from '../../../../playwright.config';
import { axe_exclusions } from '../config/axe-exclusions.config';
import { loadPlaywrightSetupEnvIntoProcess } from '../config/load-playwright-setup-env';

import { TriggerPageFunctionalTestsAction } from './actions/custom-actions';
import { resolveLdFlagged } from './actions/custom-actions/launchDarkly.action';
import { actionData, actionRecord, actionTuple, validationData, validationRecord, validationTuple } from './interfaces';
import { ActionRegistry, ValidationRegistry } from './registry';
import {
  ErrorMessageValidation,
  PageContentValidation,
  PageNavigationValidation,
  VisibilityValidation,
} from './validations/custom-validations';

loadPlaywrightSetupEnvIntoProcess();

/** Set by `.sauce/config-sauce-nightly.yml` only — per-step PNGs in Playwright report, not for Jenkins VM E2E. */
const sauceStepScreenshots = process.env.PLAYWRIGHT_SAUCE_STEP_SCREENSHOTS === 'true';

let testExecutor: { page: Page };
let previousUrl: string = '';
let skipAxeAuditForCurrentPage = false;
let startFunctionalTests = false;
let startAxeAudit = false;
let sauceJourneyScreenshotStep = 0;

async function attachSauceJourneyStepScreenshot(page: Page): Promise<void> {
  if (!sauceStepScreenshots) {
    return;
  }
  try {
    sauceJourneyScreenshotStep += 1;
    const name = `page${String(sauceJourneyScreenshotStep).padStart(3, '0')}.png`;
    const body = await page.screenshot({ fullPage: true });
    await test.info().attach(name, { body, contentType: 'image/png' });
  } catch {
    // e.g. page closed or navigating
  }
}

/**
 * Used to mark an individual errorMessage validation step as failed in reporting,
 * while allowing PFT journeys to continue and aggregate failures at the end.
 */
class SoftErrorMessageStepFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SoftErrorMessageStepFailed';
  }
}

export function initializeExecutor(page: Page): void {
  testExecutor = { page };
  previousUrl = page.url();
  skipAxeAuditForCurrentPage = false;
  sauceJourneyScreenshotStep = 0;
}

export function isExecutorInitialized(): boolean {
  return !!testExecutor;
}

/** EMV specs under this folder drive their own checks; skip navigation-triggered PFT even when nightly enables all page functional tests. */
function isFunctionalValidationTestFile(): boolean {
  try {
    const file = test.info().file;
    return file.replace(/\\/g, '/').includes('/functionalValidationTest/');
  } catch {
    return false;
  }
}

function getExecutor(): { page: Page } {
  if (!testExecutor) {
    throw new Error('Test executor not initialized. Call initializeExecutor(page) first.');
  }
  return testExecutor;
}

async function detectPageNavigation(): Promise<boolean> {
  const executor = getExecutor();
  const currentUrl = executor.page.url();
  const testPages = [
    'access-your-case',
    'start-now',
    'choose-an-application',
    'start-evidence-upload',
    'claims',
    'make-order',
  ];
  if (!startAxeAudit && testPages.some(page => currentUrl.includes(page))) {
    startAxeAudit = true;
    startFunctionalTests = true;
  }
  const pageNavigated = currentUrl !== previousUrl;

  if (pageNavigated) {
    skipAxeAuditForCurrentPage = isExternalPage(previousUrl, currentUrl);
    previousUrl = currentUrl;
  }

  return pageNavigated;
}

function isExternalPage(previousPageUrl: string, currentPageUrl: string): boolean {
  try {
    return new URL(previousPageUrl).origin !== new URL(currentPageUrl).origin;
  } catch {
    return false;
  }
}

async function validatePageIfNavigated(action: string): Promise<void> {
  if (action.includes('click') || action.includes('navigateToUrl') || /statementoftruth/i.test(action)) {
    const pageNavigated = await detectPageNavigation();
    const executor = getExecutor();
    if (pageNavigated) {
      if (
        startFunctionalTests &&
        !isFunctionalValidationTestFile() &&
        (enable_content_validation === 'true' ||
          enable_error_message_validation === 'true' ||
          enable_navigation_tests === 'true')
      ) {
        await performAction('triggerFunctionalTests');
      }
      if (startAxeAudit && enable_axe_audit === 'true' && !skipAxeAuditForCurrentPage) {
        try {
          const { AxeUtils } = await import('@hmcts/playwright-common');
          await test.step('Running Accessibility Scan', async () => {
            await new AxeUtils(executor.page).audit({
              exclude: axe_exclusions,
              disableRules: ['aria-allowed-attr'],
            });
          });
        } catch (error) {
          const errorMessage = String((error as Error).message || error).toLowerCase();
          if (
            errorMessage.includes('execution context was destroyed') ||
            errorMessage.includes('navigation') ||
            errorMessage.includes('documentelement')
          ) {
            console.warn(`Accessibility audit skipped due to navigation: ${errorMessage}`);
          } else {
            throw error;
          }
        }
      }
    }
  }
}

function isPage(actionResult: unknown): actionResult is Page {
  return (
    typeof actionResult === 'object' && actionResult !== null && 'locator' in actionResult && 'url' in actionResult
  );
}

export async function performAction(
  action: string,
  flaggedFieldName?: actionData | actionRecord,
  flaggedValue?: actionData | actionRecord
): Promise<void> {
  const fieldName = await resolveLdFlagged(flaggedFieldName);
  const value = await resolveLdFlagged(flaggedValue);
  const executor = getExecutor();
  if (action === 'reloadPage') {
    await test.step('reloadPage', async () => {
      await executor.page.reload({ waitUntil: 'networkidle' });
    });

    return;
  }
  const actionInstance = ActionRegistry.getAction(action);

  let displayFieldName = fieldName;
  let displayValue = value ?? fieldName;

  // Matches "Password" and hmcts-access's "Enter your password".
  if (typeof fieldName === 'string' && fieldName.toLowerCase().includes('password') && typeof value === 'string') {
    displayValue = '*'.repeat(value.length);
  } else if (typeof fieldName === 'object' && fieldName !== null && 'password' in fieldName) {
    const obj = fieldName as Record<string, never>;
    displayValue = { ...obj, password: '*'.repeat(String(obj.password).length) };
    displayFieldName = displayValue;
  }

  const stepText = `${action}${
    displayFieldName !== undefined
      ? ` - ${typeof displayFieldName === 'object' ? readValuesFromInputObjects(displayFieldName) : displayFieldName}`
      : ''
  }${
    displayValue !== undefined && value !== undefined
      ? ` with value '${typeof displayValue === 'object' ? readValuesFromInputObjects(displayValue) : displayValue}'`
      : ''
  }`;
  await validatePageIfNavigated(action);

  await test.step(stepText, async () => {
    const actionResult = await actionInstance.execute(executor.page, action, fieldName, value);
    if (isPage(actionResult)) {
      testExecutor.page = actionResult;
    }
  });
  await validatePageIfNavigated(action);
  await attachSauceJourneyStepScreenshot(getExecutor().page);
}

export async function performValidation(
  validation: string,
  flaggedFieldName?: validationData | validationRecord,
  flaggedData?: validationData | validationRecord
): Promise<void> {
  const executor = getExecutor();
  const inputFieldName = await resolveLdFlagged(flaggedFieldName);
  const inputData = await resolveLdFlagged(flaggedData);

  const [fieldName, data] =
    inputFieldName === undefined
      ? ['', undefined]
      : typeof inputFieldName === 'string'
        ? [inputFieldName, inputData]
        : ['', inputFieldName];

  const validationInstance = ValidationRegistry.getValidation(validation);
  const validationStepText = `Validated ${validation}${
    fieldName ? ` - '${typeof fieldName === 'object' ? readValuesFromInputObjects(fieldName) : fieldName}'` : ''
  }${data !== undefined ? ` with value '${typeof data === 'object' ? readValuesFromInputObjects(data) : data}'` : ''}`;
  if (validation !== 'errorMessage') {
    await test.step(validationStepText, async () => {
      await validationInstance.validate(executor.page, validation, fieldName, data);
    });
    return;
  }

  try {
    await test.step(validationStepText, async () => {
      const start = ErrorMessageValidation.peekResultsLength();
      await validationInstance.validate(executor.page, validation, fieldName, data);
      const failedChecks = ErrorMessageValidation.getResultsSliceSince(start).filter(result => !result.passed);

      if (failedChecks.length === 0) {
        return;
      }

      const failureDetail = failedChecks
        .map(result => `${result.pageName || fieldName || 'errorMessage'}: ${result.expected}`)
        .join('\n');
      throw new SoftErrorMessageStepFailed(failureDetail);
    });
  } catch (error) {
    if (error instanceof SoftErrorMessageStepFailed) {
      return;
    }
    throw error;
  }
}

export async function performActions(groupName: string, ...actions: actionTuple[]): Promise<void> {
  getExecutor();
  await test.step(`${groupName}`, async () => {
    for (const action of actions) {
      const [actionName, fieldName, value] = action;
      await performAction(actionName, fieldName, value);
    }
  });
}

export async function performValidations(groupName: string, ...validations: validationTuple[]): Promise<void> {
  getExecutor();
  await test.step(`${groupName}`, async () => {
    for (const validation of validations) {
      const [validationType, fieldName, data] = validation;
      await performValidation(validationType, fieldName, data);
    }
  });
}

function readValuesFromInputObjects(obj: object): string {
  const keys = Object.keys(obj);
  const formattedPairs = keys.map(key => {
    const value = (obj as actionRecord)[key];
    let valueString: string;
    if (Array.isArray(value)) {
      valueString = `[${value
        .map(item => (typeof item === 'object' ? `{ ${readValuesFromInputObjects(item)} }` : String(item)))
        .join(', ')}]`;
    } else if (typeof value === 'object' && value !== null) {
      valueString = `{ ${readValuesFromInputObjects(value)} }`;
    } else {
      valueString = String(value);
    }
    return `${key}: ${valueString}`;
  });
  return `${formattedPairs.join(', ')}`;
}

export function finaliseAllValidations(): void {
  const errors: Error[] = [];

  TriggerPageFunctionalTestsAction.resetTestedPages();

  try {
    PageContentValidation.finaliseTest();
  } catch (error) {
    errors.push(error as Error);
  }

  try {
    VisibilityValidation.finaliseTest();
  } catch (error) {
    errors.push(error as Error);
  }

  try {
    ErrorMessageValidation.finaliseTest();
  } catch (error) {
    errors.push(error as Error);
  }

  try {
    PageNavigationValidation.finaliseTest();
  } catch (error) {
    errors.push(error as Error);
  }

  if (errors.length > 0) {
    const errorMessages = errors.map(e => e.message).join('\n\n');
    throw new Error(`\n❌ VALIDATION FAILURES:\n\n${errorMessages}`);
  }
}
