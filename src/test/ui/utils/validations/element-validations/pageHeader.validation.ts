import { Page, expect } from '@playwright/test';

import { escapeForRegex } from '../../common/string.utils';
import { IValidation } from '../../interfaces';

export class MainHeaderValidation implements IValidation {
  async validate(page: Page, validation: string, fieldName: string): Promise<void> {
    const locator = page
      .locator(
        'legend h1.govuk-fieldset__heading, h1.govuk-heading-xl, h1.govuk-heading-l, h1.govuk-heading-m, h1.govuk-panel__title, legend.govuk-fieldset__legend--l'
      )
      .first();
    // Headings with a <br> (e.g. confirmation panels) render extra spaces, so match any run of whitespace.
    const pattern = escapeForRegex(fieldName).replace(/\s+/g, '\\s+');
    await expect(locator).toHaveText(new RegExp(`^\\s*${pattern}\\s*$`));
  }
}
