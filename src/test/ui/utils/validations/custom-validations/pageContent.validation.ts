import * as fs from 'fs';
import * as path from 'path';

import { Page, test } from '@playwright/test';

import { home } from '../../../data/index.selector';
import { contactUs } from '../../../data/section-data/contactUs.section.data';
import { contactUsCy } from '../../../data/section-data/contactUs.section.data.cy';
import { isLdFlagged, resolveLdFlagged } from '../../actions/custom-actions/launchDarkly.action';
import { takeValidationFailureScreenshot } from '../../common/pft-validation-screenshot';
import { escapeForRegex, exactTextWithOptionalWhitespaceRegex } from '../../common/string.utils';
import { performAction } from '../../controller';
import { IValidation } from '../../interfaces';

const isWelsh = (): boolean => process.env.RUN_E2E_IN_WELSH === 'true' && process.env.WELSH_ENABLED === 'true';

const ELEMENT_TYPES = [
  'Button',
  'Link',
  'Header',
  'Caption',
  'Checkbox',
  'Question',
  'RadioOption',
  'SelectLabel',
  'SelectOption',
  'HintText',
  'TextLabel',
  'Paragraph',
  'List',
  'Summary',
] as const;

type ValidationResult = { element: string; expected: string; status: 'pass' | 'fail' };

export class PageContentValidation implements IValidation {
  private static validationResults = new Map<string, ValidationResult[]>();
  private static validationExecuted = false;
  private static pagesWithData = new Set<string>();
  private static pagesValidated = new Set<string>();
  private static missingDataFiles = new Set<string>();
  private static testCounter = 0;
  private static pageToHeaderTextMap = new Map<string, string>();

  private static readonly PAGE_DATA_DIR = path.join(__dirname, '../../../data/page-data');
  private static readonly PAGE_DATA_LR_DIR = path.join(__dirname, '../../../data/page-data/lr-page-data');
  private static readonly PAGE_DATA_CY_DIR = path.join(__dirname, '../../../data/page-data-cy');
  private static readonly PAGE_DATA_LR_CY_DIR = path.join(__dirname, '../../../data/page-data-cy/lr-page-data-cy');
  private static readonly PAGE_READY_TIMEOUT_MS = 15_000;
  private static readonly ELEMENT_TIMEOUT_MS = 3_000;

  private readonly locatorPatterns = {
    Button: (page: Page, value: string) =>
      page.locator(`
                    button:text-is("${value}"),
                    [value="${value}"],
                    [role="link"]:text-is("${value}"),
                    a:text-is("${value}"),
                    button:has(:text-is("${value}"))`),
    Link: (page: Page, value: string) =>
      page.locator(`
                    a:text-is("${value}"),
                    a.govuk-link:text-is("${value}"),
                    button.govuk-js-link:text-is("${value}"),
                    [role="link"]:text-is("${value}"),
                    [aria-label="${value}"]`),
    Summary: (page: Page, value: string) =>
      page.locator(`
                    summary:text-is("${value}"),
                    summary .govuk-details__summary-text:text-is("${value}")`),
    Header: (page: Page, value: string) =>
      page.getByRole('heading', { name: new RegExp(`^${escapeForRegex(value)}$`) }).or(
        page.locator(`
                    legend:text-is("${value}"),
                    h1:text-is("${value}"),
                    h2:text-is("${value}"),
                    h3:text-is("${value}")`)
      ),
    Caption: (page: Page, value: string) =>
      page.locator(`
                    caption:text-is("${value}"),
                    .caption:text-is("${value}"),
                    figcaption:text-is("${value}"),
                    .figcaption:text-is("${value}"),
                    span.govuk-caption-l:text-is("${value}"),
                    [aria-label="${value}"]`),
    Checkbox: (page: Page, value: string) =>
      page.getByRole('checkbox', { name: new RegExp(`^${escapeForRegex(value)}$`) }).or(
        page.locator(`
                    label:text-is("${value}") ~ input[type="checkbox"],
                    label:text-is("${value}") + input[type="checkbox"],
                    .checkbox:text-is("${value}") ~ input[type="checkbox"]`)
      ),
    Question: (page: Page, value: string) =>
      page.getByText(value, { exact: true }).or(
        page.locator(`
                    h1:text-is("${value}"),
                    legend:text-is("${value}"),
                    label:text-is("${value}") ~ input[type="radio"]`)
      ),
    RadioOption: (page: Page, value: string) =>
      page.getByRole('radio', { name: new RegExp(`^${escapeForRegex(value)}$`) }).or(
        page.locator(`
                    label:text-is("${value}") ~ input[type="radio"],
                    label:text-is("${value}") + input[type="radio"],
                    .radio-option:text-is("${value}") ~ input[type="radio"]`)
      ),
    SelectLabel: (page: Page, value: string) =>
      page.locator(`
                    label:text-is("${value}") ~ select,
                    .select:text-is("${value}") ~ select`),
    SelectOption: (page: Page, value: string) =>
      page.locator(`
                    option:text-is("${value}"),
                    select option:text-is("${value}")`),
    HintText: (page: Page, value: string) =>
      page.locator(`
                    .govuk-hint:text-is("${value}"),
                    div:text-is("${value}")`),
    TextLabel: (page: Page, value: string) =>
      page.locator(`
                    label:text-is("${value}"),
                    .label:text-is("${value}")`),
    Paragraph: (page: Page, value: string) =>
      page
        .getByText(value, { exact: true })
        .or(page.getByText(exactTextWithOptionalWhitespaceRegex(value)))
        .or(
          page.locator(`span:text-is("${value}"),
                    .paragraph:text-is("${value}"),
                    p:text-is("${value}"),
                    markdown:text-is("${value}"),
                    .govuk-caption-l:text-is("${value}"),
                    .body:text-is("${value}"),
                    .text-content:text-is("${value}"),
                    .govuk-body:text-is("${value}"),
                    .govuk-list:text-is("${value}")`)
        ),
    List: (page: Page, value: string) =>
      page.getByText(exactTextWithOptionalWhitespaceRegex(value)).or(
        page.locator(`
                    li:text-is("${value}"),
                    ul li:text-is("${value}"),
                    ol li:text-is("${value}")`)
      ),
    Text: (page: Page, value: string) => page.locator(`:text-is("${value}")`),
    Tab: (page: Page, value: string) => page.getByRole('tab', { name: new RegExp(`^${escapeForRegex(value)}$`) }),
  };

  async validate(_page: Page, _validation: string, _fieldName?: string, _data?: never): Promise<void> {}

  async validateCurrentPage(page: Page, pageName: string): Promise<void> {
    if (isWelsh()) {
      const cymraegLink = page.getByText(home.cymraegLink, { exact: true });
      if (await cymraegLink.isVisible()) {
        await performAction('clickLink', home.cymraegLink);
        // Wait for the Welsh reload (Cymraeg link goes away), otherwise the checks below run against the old English page
        await cymraegLink
          .waitFor({ state: 'hidden', timeout: PageContentValidation.PAGE_READY_TIMEOUT_MS })
          .catch(() => undefined);
      }
    }
    await page.waitForLoadState('load');
    await page
      .locator('h1')
      .first()
      .waitFor({ state: 'visible', timeout: PageContentValidation.PAGE_READY_TIMEOUT_MS })
      .catch(() => undefined);
    const pageUrl = page.url();
    const pageResults: ValidationResult[] = [];
    try {
      const pageData = await this.getPageData(pageName);

      if (!pageData) {
        return;
      }

      PageContentValidation.pagesValidated.add(pageName);

      for (const [key, value] of Object.entries(pageData)) {
        if (
          key.includes('Input') ||
          key.includes('Hidden') ||
          key.startsWith('lr') ||
          key.includes('Validation') ||
          key.includes('pageSlug') ||
          key.includes('ErrorMessage') ||
          key.includes('Dynamic')
        ) {
          continue;
        }
        const expected = isLdFlagged(value) ? await resolveLdFlagged(value) : value;
        if (typeof expected === 'string' && expected.trim() !== '') {
          const elementType = this.getElementType(key);
          const isVisible = await this.isElementVisible(page, expected, elementType);
          pageResults.push({ element: key, expected, status: isVisible ? 'pass' : 'fail' });
        }
      }

      PageContentValidation.validationResults.set(pageUrl, pageResults);
      if (pageResults.some(r => r.status === 'fail')) {
        await takeValidationFailureScreenshot(page, 'page-content', pageName);
      }
    } catch (error) {
      await takeValidationFailureScreenshot(page, 'page-content', pageName);
      // Add the error as a validation failure
      pageResults.push({
        element: 'SectionData',
        expected: error instanceof Error ? error.message : String(error),
        status: 'fail',
      });
      PageContentValidation.pagesValidated.add(pageName);
      PageContentValidation.validationResults.set(pageUrl, pageResults);
    }
  }

  private async getPageData(pageName: string): Promise<object | null> {
    const pageData = this.loadPageDataFile(pageName);
    if (
      !(pageName === 'home' || pageName === 'claims' || pageName === 'accessYourCase') &&
      !test.info().title.includes('@LR')
    ) {
      const contactUsData = this.loadSectionDataFile('contactUs');
      if (contactUsData) {
        await performAction(
          'clickSummary',
          isWelsh() ? contactUsCy.contactUsForHelpParagraph : contactUs.contactUsForHelpParagraph
        );
        return { ...pageData, ...contactUsData };
      }
    }
    return pageData;
  }

  private loadPageDataFile(fileName: string): object | null {
    const isLR = test.info().title.includes('@LR');
    const englishDir = isLR ? PageContentValidation.PAGE_DATA_LR_DIR : PageContentValidation.PAGE_DATA_DIR;
    const welshDir = isLR ? PageContentValidation.PAGE_DATA_LR_CY_DIR : PageContentValidation.PAGE_DATA_CY_DIR;
    const baseDir = isWelsh() ? welshDir : englishDir;
    const suffix = `.page.data${isLR ? '.lr' : ''}${isWelsh() ? '.cy' : ''}.ts`;
    const filePath = this.resolveDataFilePath(baseDir, `${fileName}${suffix}`);

    if (!filePath || !fs.existsSync(filePath)) {
      console.warn(`Path not found for the file ${fileName}`);
      PageContentValidation.missingDataFiles.add(fileName);
      return null;
    }
    try {
      delete require.cache[require.resolve(filePath)];
      const module = require(filePath);
      const data = module.default || module[fileName] || module[Object.keys(module)[0]];
      return typeof data === 'function' ? data(test.info().title) : data;
    } catch {
      PageContentValidation.missingDataFiles.add(fileName);
      return null;
    }
  }

  private loadSectionDataFile(fileName: string): object | null {
    const filePath = path.join(
      __dirname,
      '../../../data/section-data',
      `${fileName}.section.data${isWelsh() ? '.cy' : ''}.ts`
    );
    if (!fs.existsSync(filePath)) {
      return null;
    }
    try {
      delete require.cache[require.resolve(filePath)];
      const module = require(filePath);
      return module.default || module[fileName] || module[Object.keys(module)[0]];
    } catch {
      return null;
    }
  }

  private resolveDataFilePath(baseDir: string, pageName: string): string | null {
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

  private async isElementVisible(page: Page, expectedValue: string, elementType: string): Promise<boolean> {
    const pattern = this.locatorPatterns[elementType as keyof typeof this.locatorPatterns];
    if (!pattern) {
      return false;
    }
    try {
      const locator = pattern(page, expectedValue);
      await locator
        .filter({ visible: true })
        .first()
        .waitFor({ state: 'visible', timeout: PageContentValidation.ELEMENT_TIMEOUT_MS });
      return true;
    } catch {
      return false;
    }
  }

  private getElementType(key: string): string {
    for (const type of ELEMENT_TYPES) {
      if (key.includes(type)) {
        return type;
      }
    }
    return 'Text';
  }

  static trackPageWithData(pageName: string): void {
    PageContentValidation.pagesWithData.add(pageName);
  }

  static trackMissingDataFile(pageName: string): void {
    PageContentValidation.missingDataFiles.add(pageName);
  }

  static trackValidationError(pageName: string, _error?: unknown): void {
    PageContentValidation.missingDataFiles.add(pageName);
  }

  static finaliseTest(): void {
    PageContentValidation.testCounter++;

    if (
      PageContentValidation.validationExecuted &&
      PageContentValidation.validationResults.size === 0 &&
      PageContentValidation.missingDataFiles.size === 0
    ) {
      return;
    }

    PageContentValidation.validationExecuted = true;

    const failedPages = new Map<string, Map<string, string[]>>();
    const passedPages = new Set<string>();

    const pageToResults = new Map<string, ValidationResult[]>();

    for (const [pageUrl, results] of Array.from(PageContentValidation.validationResults.entries())) {
      let pageName = 'unknown';
      const urlParts = pageUrl.split('/');
      if (urlParts.length > 0) {
        pageName = urlParts[urlParts.length - 1] || 'home';
      }
      pageToResults.set(pageName, results);
    }

    for (const [pageName, results] of Array.from(pageToResults.entries())) {
      const failedResults = results.filter(r => r.status === 'fail');

      if (failedResults.length === 0) {
        passedPages.add(pageName);
        continue;
      }

      const pageFailuresByType = new Map<string, string[]>();
      for (const result of failedResults) {
        const elementType = PageContentValidation.getElementTypeStatic(result.element);
        const elements = pageFailuresByType.get(elementType) || [];
        pageFailuresByType.set(elementType, [...elements, result.expected]);
      }
      failedPages.set(pageName, pageFailuresByType);
    }

    const totalValidated = PageContentValidation.pagesValidated.size;
    const passedCount = passedPages.size;
    const failedCount = failedPages.size;
    const missingFilesCount = PageContentValidation.missingDataFiles.size;

    console.log(`\n📊 PAGE CONTENT VALIDATION SUMMARY (Test #${PageContentValidation.testCounter}):`);
    console.log(`   Total pages validated: ${totalValidated}`);
    console.log(`   Number of pages passed: ${passedCount}`);
    console.log(`   Number of pages failed: ${failedCount}`);
    console.log(`   Missing data files: ${missingFilesCount}`);

    if (passedCount > 0) {
      console.log(`   Passed pages: ${Array.from(passedPages).join(', ')}`);
    }

    if (failedCount > 0) {
      console.log(`   Failed pages: ${Array.from(failedPages.keys()).join(', ')}`);
    }

    if (missingFilesCount > 0) {
      console.log(`   Page files not found: ${Array.from(PageContentValidation.missingDataFiles).join(', ')}`);
    }

    if (failedPages.size > 0) {
      console.log('\n❌ VALIDATION FAILED:');
      for (const [pageName, pageFailures] of failedPages) {
        console.log(`   Page: ${pageName}`);
        let pageFailureCount = 0;
        for (const [elementType, elements] of pageFailures) {
          pageFailureCount += elements.length;
          console.log(`     ${elementType} elements (${elements.length}):`);
          elements.forEach(element => console.log(`       - ${element}`));
        }
        console.log(`     Total missing on this page: ${pageFailureCount}\n`);
      }
    } else if (totalValidated > 0) {
      console.log('\n✅ VALIDATION PASSED: All intended pages validated successfully!\n');
    } else if (missingFilesCount > 0) {
      console.log('\n⚠️  NO VALIDATION: Missing data files for all pages\n');
    }

    PageContentValidation.clearValidationResults();

    // Throw after clearing so failures don't cascade into subsequent tests
    if (failedPages.size > 0) {
      throw new Error(`Page content validation failed: ${failedPages.size} pages have missing elements`);
    }
  }

  private static getElementTypeStatic(key: string): string {
    for (const type of ELEMENT_TYPES) {
      if (key.includes(type)) {
        return type;
      }
    }
    return 'Text';
  }

  static clearValidationResults(): void {
    PageContentValidation.validationResults.clear();
    PageContentValidation.missingDataFiles.clear();
    PageContentValidation.pagesWithData.clear();
    PageContentValidation.pagesValidated.clear();
    PageContentValidation.pageToHeaderTextMap.clear();
    PageContentValidation.validationExecuted = false;
  }
}
