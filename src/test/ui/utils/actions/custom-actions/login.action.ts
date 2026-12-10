import { Page } from '@playwright/test';

import { idamSignIn } from '../../../data/page-data';
import { performAction } from '../../controller';
import { resolveIdamPassword } from '../../idamPassword';
import { IAction, actionData } from '../../interfaces';

export class LoginAction implements IAction {
  async execute(page: Page, action: string, userType?: actionData, roles?: actionData): Promise<void> {
    const actionsMap = new Map<string, () => Promise<void>>([
      ['createUser', () => this.createUser(userType as string, roles as string[])],
      ['login', () => this.login(page, userType as string)],
      ['generateCitizenAccessToken', () => this.generateCitizenAccessToken()],
    ]);
    const actionToPerform = actionsMap.get(action);
    if (!actionToPerform) {
      throw new Error(`No action found for '${action}'`);
    }
    await actionToPerform();
  }

  private async login(page: Page, email?: string): Promise<void> {
    const emailToUse = email && email.trim() !== '' ? email : process.env.IDAM_PCS_USER_EMAIL;

    if (!emailToUse) {
      throw new Error('Email is required for login but not provided');
    }

    const password = resolveIdamPassword();
    const heading = page.locator('h1').first();
    await heading.waitFor({ state: 'visible' });
    const currentHeading = (await heading.innerText()).trim();

    // Legacy idam-web-public: email and password on one page.
    const isSinglePageSignIn =
      (await page.locator('[name="username"]').count()) > 0 && (await page.locator('[name="password"]').count()) > 0;
    if (isSinglePageSignIn) {
      await performAction('inputText', idamSignIn.emailAddressLabel, emailToUse);
      await performAction('inputText', idamSignIn.passwordLabel, password);
      await performAction('clickButton', idamSignIn.signInButton);
      return;
    }

    // hmcts-access: landing page, then separate email and password pages.
    const hmctsAccessHeadings = [
      idamSignIn.signInOrCreateAccountHeader,
      idamSignIn.enterEmailHeader,
      idamSignIn.enterPasswordHeader,
    ];
    if (!hmctsAccessHeadings.includes(currentHeading)) {
      throw new Error(`Unexpected IDAM sign-in page heading: "${currentHeading}"`);
    }
    if (currentHeading === idamSignIn.signInOrCreateAccountHeader) {
      await performAction('clickButtonAndVerifyPageNavigation', idamSignIn.signInButton, idamSignIn.enterEmailHeader);
    }
    // On hmcts-access the page heading is the field's label.
    if (currentHeading !== idamSignIn.enterPasswordHeader) {
      await performAction('inputText', idamSignIn.enterEmailHeader, emailToUse);
      await performAction(
        'clickButtonAndVerifyPageNavigation',
        idamSignIn.continueButton,
        idamSignIn.enterPasswordHeader
      );
    }
    await performAction('inputText', idamSignIn.enterPasswordHeader, password);
    await performAction('clickButton', idamSignIn.continueButton);
  }

  private async createUser(userType: string, roles: string[]): Promise<void> {
    const token = process.env.BEARER_TOKEN as string;
    const password = resolveIdamPassword();
    const random7Digit = Math.floor(1000000 + Math.random() * 9000000);
    const email = (process.env.IDAM_PCS_USER_EMAIL = `TEST_PCS_USER.${userType}.${random7Digit}@test.test`);
    const forename = 'fn_' + random7Digit;
    const surname = 'sn_' + random7Digit;
    const { IdamUtils } = await import('@hmcts/playwright-common');
    await new IdamUtils().createUser({
      bearerToken: token,
      password,
      user: {
        email,
        forename,
        surname,
        roleNames: roles,
      },
    });
    await this.generateCitizenAccessToken();
  }

  private async generateCitizenAccessToken(): Promise<void> {
    const { IdamUtils } = await import('@hmcts/playwright-common');
    process.env.CITIZEN_ACCESS_TOKEN = await new IdamUtils().generateIdamToken({
      username: process.env.IDAM_PCS_USER_EMAIL,
      password: resolveIdamPassword(),
      grantType: 'password',
      clientId: 'pcs-frontend',
      clientSecret: process.env.PCS_FRONTEND_IDAM_SECRET as string,
      scope: 'profile openid roles',
    });
  }
}
