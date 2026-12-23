import { Page, expect } from '@playwright/test';

import {
  checkYourAnswers,
  confirmIfTheseDocumentsRelateToAnApplication,
  uploadYourDocuments,
} from '../../../data/page-data/documents-page-data';
import { performAction, performValidation } from '../../controller';
import { IAction, actionData, actionRecord } from '../../interfaces';

export class DocumentsAction implements IAction {
  async execute(page: Page, action: string, fieldName: actionRecord): Promise<void> {
    const actionsMap = new Map<string, () => Promise<void>>([
      ['startEvidenceUpload', () => this.startEvidenceUpload(fieldName)],
      ['uploadDocuments', () => this.uploadDocuments(fieldName)],
      ['verifyCheckYourAnswers', () => this.verifyCheckYourAnswers(fieldName)],
      ['validateViewDocuments', () => this.validateViewDocuments(fieldName)],
      [
        'verifyDocumentRelatesToApplication',
        () => this.verifyDocumentRelatesToApplication(page, fieldName as actionRecord),
      ],
    ]);

    const actionToPerform = actionsMap.get(action);
    if (!actionToPerform) {
      throw new Error(`No action found for '${action}'`);
    }
    await actionToPerform();
  }

  private async startEvidenceUpload(data: actionData): Promise<void> {
    await performAction('clickButton', data);
  }

  private async uploadDocuments(data: actionRecord): Promise<void> {
    if (data?.files) {
      await performAction('uploadFile', data.files);
    }
    await performAction('clickButton', uploadYourDocuments.continueButton);
  }

  private async verifyCheckYourAnswers(data: actionRecord): Promise<void> {
    await performValidation('mainHeader', checkYourAnswers.mainHeader);

    if (data.relatedApplication) {
      await performValidation('summaryRow', checkYourAnswers.relatedApplicationKey, {
        value: data.relatedApplication,
        linkText: 'Change',
      });
    }
    await performValidation('summaryRow', checkYourAnswers.uploadedDocumentsKey, {
      value: data.fileName,
      linkText: 'Change',
    });
    await performValidation('text', {
      elementType: 'link',
      text: 'Cancel',
    });
  }

  private async validateViewDocuments(data: actionRecord): Promise<void> {
    if (Array.isArray(data.documents)) {
      const documents = data.documents as actionRecord[];
      await expect(async () => {
        await performAction('reloadPage');
        for (const document of documents) {
          await performValidation('validateDocumentUnderSection', {
            sectionHeader: document.sectionHeader,
            documentName: document.documentName,
            submittedDate: document.submittedDate,
          });
        }
      }).toPass({
        timeout: typeof data.timeout === 'number' ? data.timeout : 60_000,
        intervals: [1_000, 2_000, 3_000, 5_000, 10_000],
      });
    }
  }

  private async verifyDocumentRelatesToApplication(page: Page, confirmDocumentData: actionRecord) {
    await performValidation('text', {
      elementType: 'paragraph',
      text: confirmIfTheseDocumentsRelateToAnApplication.weUsuallyParagraph,
    });
    await performValidation('text', {
      elementType: 'paragraph',
      text: confirmIfTheseDocumentsRelateToAnApplication.ifYourApplicationParagraph,
    });
    const formattedDate = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
      .format(new Date())
      .replace(',', '');

    const expectedOptions: string[] = [];
    // 1st radio -> option
    const optionText = `${confirmDocumentData.option} ${formattedDate}`;
    expectedOptions.push(optionText);

    // 2nd radio -> previousApplicationOption (if passed)
    if (confirmDocumentData.previousApplicationOption) {
      expectedOptions.push(`${confirmDocumentData.previousApplicationOption} ${formattedDate}`);
    }

    // 3rd radio -> noOption (always visible)
    expectedOptions.push(confirmIfTheseDocumentsRelateToAnApplication.noMainClaimRadioOption);

    console.log('Expected radio order:', expectedOptions);

    // Verify UI order
    const radioLabels = page.locator('.govuk-radios__label');
    for (let i = 0; i < expectedOptions.length; i++) {
      const actualText = ((await radioLabels.nth(i).textContent()) ?? '').replace(/\s+/g, ' ').trim();

      const expectedText = expectedOptions[i].replace(/\s+/g, ' ').trim();

      console.log(`Radio ${i}:`, actualText);
      console.log(`Expected ${i}:`, expectedText);

      if (!actualText.includes(expectedText)) {
        throw new Error(
          `Radio order mismatch at index ${i}.
Expected: "${expectedText}"
Actual: "${actualText}"`
        );
      }
    }

    const selectOption =
      confirmDocumentData.option === confirmIfTheseDocumentsRelateToAnApplication.noMainClaimRadioOption
        ? confirmDocumentData.option
        : `${confirmDocumentData.option} ${formattedDate}`;

    // VERIFY option is visible on UI BEFORE clicking
    await performValidation('elementToBeVisible', { elementType: 'radio', text: selectOption });
    await performAction('clickRadioButton', {
      question: confirmDocumentData.question,
      option: selectOption,
    });
    await performAction('clickButton', confirmIfTheseDocumentsRelateToAnApplication.continueButton);
  }
}
