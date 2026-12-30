import * as fs from 'fs';
import * as path from 'path';

import { Page, test } from '@playwright/test';

import {
  enable_content_validation,
  enable_error_message_validation,
  enable_navigation_tests,
  enable_visibility_validation,
} from '../../../../../../playwright.config';
import { accessDenied } from '../../../data/page-data/accessDenied.page.data';
import { accessDenied as accessDeniedCy } from '../../../data/page-data-cy/accessDenied.page.data.cy';
import { shortUrl, truncateForLog } from '../../common/string.utils';
import { IAction } from '../../interfaces';
import {
  ErrorMessageValidation,
  PageContentValidation,
  PageNavigationValidation,
  VisibilityValidation,
} from '../../validations/custom-validations';

export class TriggerPageFunctionalTestsAction implements IAction {
  private static readonly LOCK_DIR = path.join(process.cwd(), 'test-results', 'pft-locks');
  private static readonly MAPPING_PATH = path.join(__dirname, '../../../config/urlToFileMapping.config.ts');
  private static readonly PFT_DIR = path.join(__dirname, '../../../functional');
  private static readonly LR_PFT_DIR = path.join(__dirname, '../../../functional/legalRepresentative-functional');
  private static readonly PAGE_DATA_DIR = path.join(__dirname, '../../../data/page-data');
  private static readonly PAGE_DATA_LR_DIR = path.join(__dirname, '../../../data/page-data/lr-page-data');
  private static pagesTestedInCurrentRun = new Set<string>();

  static resetTestedPages(): void {
    TriggerPageFunctionalTestsAction.pagesTestedInCurrentRun.clear();
  }

  async execute(page: Page): Promise<void> {
    await this.triggerPageFunctionalTests(page);
  }

  private async triggerPageFunctionalTests(page: Page): Promise<void> {
    const pageName = await this.getFileNameForPage(page);
    const currentTestFile = test.info().file.replace(/\\/g, '/');
    const skipNavigationForTaskListSpec = currentTestFile.includes('/e2eTest/taskList.spec.ts');

    if (!pageName) {
      if (TriggerPageFunctionalTestsAction.isDashboardUrl(page.url())) {
        return;
      }
      const urlSegment = this.getUrlSegment(page.url());
      console.warn(
        `[PFT] WARNING mapping missing in urlToFileMapping.config.ts | test="${truncateForLog(
          test.info().title,
          160
        )}" | url=${shortUrl(page.url())} | key: ${urlSegment}`
      );
      return;
    }

    const isLR = test.info().title.includes('@LR') || false;
    const baseDir = isLR
      ? TriggerPageFunctionalTestsAction.PAGE_DATA_LR_DIR
      : TriggerPageFunctionalTestsAction.PAGE_DATA_DIR;
    const pageDataFilePath = this.resolveFilePath(baseDir, `${pageName}${isLR ? '.page.data.lr.ts' : '.page.data.ts'}`);

    if (TriggerPageFunctionalTestsAction.pagesTestedInCurrentRun.has(pageName)) {
      return;
    }

    // An access-denied page keeps the URL of the page it blocks, so it is not that page; check the real page later.
    if (await TriggerPageFunctionalTestsAction.isAccessDeniedPage(page)) {
      console.log(`[PFT] Skipped access-denied page | url=${shortUrl(page.url())}`);
      return;
    }

    TriggerPageFunctionalTestsAction.pagesTestedInCurrentRun.add(pageName);

    if (enable_content_validation === 'true') {
      if (pageDataFilePath && fs.existsSync(pageDataFilePath)) {
        PageContentValidation.trackPageWithData(pageName);
        await this.runPageContentValidation(page, pageName);
      } else {
        PageContentValidation.trackMissingDataFile(pageName);
      }
    }

    const isLRForPFT = test.info().title.includes('@LR') || false;
    const pftBaseDir = isLRForPFT
      ? TriggerPageFunctionalTestsAction.LR_PFT_DIR
      : TriggerPageFunctionalTestsAction.PFT_DIR;
    const pftFilePath = this.resolveFilePath(pftBaseDir, `${pageName}.pft.ts`);

    if (!pftFilePath || !fs.existsSync(pftFilePath)) {
      if (enable_error_message_validation === 'true') {
        ErrorMessageValidation.trackMissingEMVFile(pageName);
      }
      if (enable_navigation_tests === 'true') {
        PageNavigationValidation.trackMissingNavigationFile(pageName);
      }
      if (enable_visibility_validation === 'true') {
        VisibilityValidation.trackMissingMethod(pageName);
      }
      return;
    }

    let errorValidationFailed = false;
    let navigationTestsFailed = false;
    let visibilityValidationFailed = false;

    // Parent step that groups all functional tests for this page
    await test.step(`PFT triggered for page - ${pageName}`, async () => {
      if (enable_error_message_validation === 'true' && !test.info().title.includes('@NonAutomaticEMV')) {
        await test.step(`EMV triggered for page - ${pageName}`, async () => {
          try {
            await this.runErrorMessageValidation(page, pageName, pftFilePath);
          } catch (error) {
            ErrorMessageValidation.trackValidationError(pageName, error);
            errorValidationFailed = true;
          }
        });
      }

      if (enable_navigation_tests === 'true' && !skipNavigationForTaskListSpec) {
        await test.step(`Navigation tests triggered for page - ${pageName}`, async () => {
          try {
            await this.runNavigationTests(page, pageName, pftFilePath);
          } catch (error) {
            PageNavigationValidation.trackNavigationFailure(pageName, error);
            navigationTestsFailed = true;
          }
        });
      } else if (enable_navigation_tests === 'true' && skipNavigationForTaskListSpec) {
        console.log(`[PFT] Navigation tests skipped for taskList.spec.ts | page="${pageName}"`);
      }

      if (enable_visibility_validation === 'true') {
        await test.step(`Visibility validation triggered for page - ${pageName}`, async () => {
          try {
            await this.runVisibilityValidation(page, pageName, pftFilePath);
          } catch (error) {
            VisibilityValidation.trackValidationError(pageName, error);
            visibilityValidationFailed = true;
          }
        });
      }
    });

    // Update the permanent lock file based on the test outcome
    const anyTestFailed = errorValidationFailed || navigationTestsFailed || visibilityValidationFailed;
    if (anyTestFailed) {
      // Failure: ensure lock file is removed (if it existed)
      this.deleteLockFile(pageName);
    } else {
      // Success: create/keep lock file
      this.createLockFile(pageName);
    }
  }

  private resolveFilePath(baseDir: string, pageName: string): string | null {
    if (!fs.existsSync(baseDir)) {
      throw new Error(`Base directory does not exist: ${baseDir}`);
    }

    const directPath = path.join(baseDir, pageName);
    if (fs.existsSync(directPath)) {
      return directPath;
    }

    const subDirs = fs.readdirSync(baseDir, { withFileTypes: true }).filter(d => d.isDirectory());

    for (const dir of subDirs) {
      const subDirPath = path.join(baseDir, dir.name, pageName);
      if (fs.existsSync(subDirPath)) {
        return subDirPath;
      }
    }

    return null;
  }

  private createLockFile(pageName: string): void {
    try {
      if (!fs.existsSync(TriggerPageFunctionalTestsAction.LOCK_DIR)) {
        fs.mkdirSync(TriggerPageFunctionalTestsAction.LOCK_DIR, { recursive: true });
      }
      const lockPath = path.join(TriggerPageFunctionalTestsAction.LOCK_DIR, `${pageName}.lock`);
      fs.writeFileSync(lockPath, process.pid.toString(), { flag: 'wx' });
    } catch {
      // Ignore lock file creation errors (e.g., file already exists)
    }
  }

  private deleteLockFile(pageName: string): void {
    try {
      const lockPath = path.join(TriggerPageFunctionalTestsAction.LOCK_DIR, `${pageName}.lock`);
      if (fs.existsSync(lockPath)) {
        fs.unlinkSync(lockPath);
      }
    } catch (_error) {
      console.error(_error);
    }
  }

  private async runPageContentValidation(page: Page, pageName: string): Promise<void> {
    try {
      await test.step(`Page content validation for ${pageName}`, async () => {
        const validation = new PageContentValidation();
        await validation.validateCurrentPage(page, pageName);
      });
    } catch (error) {
      PageContentValidation.trackValidationError(pageName, error);
    }
  }

  private async runErrorMessageValidation(page: Page, pageName: string, pftFilePath: string): Promise<void> {
    delete require.cache[require.resolve(pftFilePath)];
    const pftModule = require(pftFilePath);

    const methodName = `${pageName}ErrorValidation`;
    const validationFunction = pftModule[methodName];

    if (typeof validationFunction === 'function') {
      ErrorMessageValidation.trackPageWithEMV(pageName);
      await validationFunction(page);
      ErrorMessageValidation.trackPagePassed(pageName);
    } else {
      ErrorMessageValidation.trackMissingEMVFile(pageName);
    }
  }

  private async runNavigationTests(page: Page, pageName: string, pftFilePath: string): Promise<void> {
    delete require.cache[require.resolve(pftFilePath)];
    const pftModule = require(pftFilePath);

    const methodName = `${pageName}NavigationTests`;
    const navigationFunction = pftModule[methodName];

    if (typeof navigationFunction === 'function') {
      PageNavigationValidation.trackPageWithNavigation(pageName);
      PageNavigationValidation.setSourcePage(pageName);
      await navigationFunction(page);
      PageNavigationValidation.clearSourcePage();
      PageNavigationValidation.trackPagePassed(pageName);
    } else {
      PageNavigationValidation.trackMissingNavigationMethod(pageName);
    }
  }

  private static async isAccessDeniedPage(page: Page): Promise<boolean> {
    const heading = page.locator('h1').first();
    if ((await heading.count()) === 0) {
      return false;
    }
    // Either language: in Welsh runs the page is shown in English until the language is switched
    return [accessDenied.mainHeader, accessDeniedCy.mainHeader].includes(((await heading.textContent()) ?? '').trim());
  }

  /** Dashboard is not in url mapping; skip PFT warn. */
  private static isDashboardUrl(url: string): boolean {
    try {
      return new URL(url).pathname.split('/').filter(Boolean)[0] === 'dashboard';
    } catch {
      return /\/dashboard(\/|$)/.test(url);
    }
  }

  private async runVisibilityValidation(page: Page, pageName: string, pftFilePath: string): Promise<void> {
    delete require.cache[require.resolve(pftFilePath)];
    const pftModule = require(pftFilePath);

    const camelCaseName = pageName.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const methodName = `${camelCaseName}VisibilityValidationTests`;

    const validationFunction = pftModule[methodName];

    if (typeof validationFunction === 'function') {
      VisibilityValidation.trackPageWithVisibilityTests(pageName);
      try {
        await validationFunction(page);
      } catch (error) {
        VisibilityValidation.trackValidationError(pageName, error);
        throw error;
      }
    } else {
      VisibilityValidation.trackMissingMethod(pageName);
    }
  }

  private async getFileNameForPage(page: Page): Promise<string | null> {
    const urlSegment = this.getUrlSegment(page.url());

    const mapping = this.loadMapping();
    if (!mapping) {
      return null;
    }

    if (/^\d+$/.test(urlSegment)) {
      const headerText = await this.getHeaderText(page);
      return headerText ? (mapping[headerText] ?? null) : null;
    }

    return mapping[urlSegment] ?? null;
  }

  private loadMapping(): Record<string, string> | null {
    try {
      if (!fs.existsSync(TriggerPageFunctionalTestsAction.MAPPING_PATH)) {
        return null;
      }

      const mappingContent = fs.readFileSync(TriggerPageFunctionalTestsAction.MAPPING_PATH, 'utf8');
      const match = mappingContent.match(/export default\s*({[\s\S]*?});/);

      if (!match) {
        return null;
      }

      const objectString = match[1].replace(/\s+/g, ' ').replace(/,\s*}/g, '}');
      return eval(`(${objectString})`);
    } catch {
      return null;
    }
  }

  private getUrlSegment(url: string): string {
    try {
      const { pathname } = new URL(url);
      const segments = pathname.split('/').filter(Boolean);
      return this.getLastUrlSegment(segments);
    } catch {
      const segments = url.split('/').filter(Boolean);
      return this.getLastUrlSegment(segments);
    }
  }

  private getLastUrlSegment(segments: string[]): string {
    const lastSegment = segments[segments.length - 1];

    if (lastSegment === 'check-your-answers') {
      return segments.slice(-2).join('/');
    }
    return lastSegment || 'home';
  }

  private async getHeaderText(page: Page): Promise<string | null> {
    for (const selector of ['h1', 'h2']) {
      const el = page.locator(selector).first();
      if (await el.isVisible({ timeout: 2000 }).catch(() => false)) {
        const text = (await el.textContent())?.trim();
        if (text) {
          return text;
        }
      }
    }
    return null;
  }
}
