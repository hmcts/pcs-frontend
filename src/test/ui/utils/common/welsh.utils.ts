import { Page } from '@playwright/test';

import { home, setPageDataLanguage } from '../../data/index.selector';
import { setLRPageDataLanguage } from '../../data/index.selector.lr';
import { performAction } from '../controller';

/** Welsh runs only when RUN_E2E_IN_WELSH=true and the test is tagged @WelshEnabled. */
export function setTestLanguage(testTitle: string): void {
  process.env.WELSH_ENABLED = String(testTitle.includes('@WelshEnabled'));
  setPageDataLanguage();
  setLRPageDataLanguage();
}

/** Back to English, so later specs in the same worker do not inherit Welsh page data. */
export function resetTestLanguage(): void {
  setTestLanguage('');
}

/**
 * Selects Welsh in the app. Needed after every login that follows cleared cookies or a new context,
 * because the language is held in a cookie. Fails if the page does not turn Welsh. No-op in English runs.
 */
export async function switchToWelshIfEnabled(page: Page): Promise<void> {
  if (process.env.RUN_E2E_IN_WELSH !== 'true' || process.env.WELSH_ENABLED !== 'true') {
    return;
  }
  // Leave the IDAM sign-in pages first, so that only the app's own language link is used
  const appOrigin = new URL(process.env.TEST_URL as string).origin;
  await page.waitForURL(url => url.origin === appOrigin);

  const cymraegLink = page.getByRole('link', { name: home.cymraegLink, exact: true });
  const englishLink = page.getByRole('link', { name: home.englishLink, exact: true });

  await cymraegLink.or(englishLink).first().waitFor({ state: 'visible' });
  if (await cymraegLink.isVisible()) {
    await performAction('clickLink', home.cymraegLink);
  }
  await englishLink.first().waitFor({ state: 'visible' });
}
