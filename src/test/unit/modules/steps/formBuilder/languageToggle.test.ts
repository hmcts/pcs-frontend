import type { Request } from 'express';
import type { TFunction } from 'i18next';

import { languageToggleFor } from '../../../../../main/modules/steps/formBuilder/languageToggle';

describe('languageToggleFor', () => {
  const t = (() => '<a href="?lang=cy" class="govuk-link language">Cymraeg</a>') as unknown as TFunction;
  const toggleOn = (originalUrl: string) => languageToggleFor({ originalUrl } as Request, t);

  it('links to the same page in the other language, keeping its query', () => {
    expect(toggleOn('/case/1/make-a-claim/defendant-name?index=1')).toBe(
      '<a href="?index=1&amp;lang=cy" class="govuk-link language">Cymraeg</a>'
    );
  });

  it('replaces a language already in the query, and leaves a page without a query as it was', () => {
    expect(toggleOn('/page?lang=en&index=2#main')).toBe(
      '<a href="?lang=cy&amp;index=2" class="govuk-link language">Cymraeg</a>'
    );
    expect(toggleOn('/page')).toBe('<a href="?lang=cy" class="govuk-link language">Cymraeg</a>');
  });

  it('keeps a query value from breaking out of the link', () => {
    expect(toggleOn('/page?name="><script>')).toBe(
      '<a href="?name=%22%3E%3Cscript%3E&amp;lang=cy" class="govuk-link language">Cymraeg</a>'
    );
  });
});
