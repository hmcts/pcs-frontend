# PCS Frontend – Playwright Test Automation

This folder (`src/test/ui`) holds the Playwright UI automation for pcs-frontend: E2E journeys, smoke tests,
error-message validation specs, and page functional tests (PFT) that run automatically as a journey
moves through the app.

Tests are written as calls to a small controller API (`performAction` / `performValidation`). Each call
looks up its implementation in a registry, so specs describe the journey and the actions and
validations hold the Playwright code.

## Contents

1. [Quick start](#1-quick-start)
2. [Folder structure](#2-folder-structure)
3. [How a test run works](#3-how-a-test-run-works)
4. [Writing tests](#4-writing-tests)
5. [Test data](#5-test-data)
6. [Page functional tests (PFT)](#6-page-functional-tests-pft)
7. [Running tests](#7-running-tests)
8. [Environment variables](#8-environment-variables)
9. [Tags](#9-tags)
10. [CI pipelines](#10-ci-pipelines)
11. [Reports](#11-reports)
12. [Accessibility audits](#12-accessibility-audits)
13. [Extending the framework](#13-extending-the-framework)
14. [Troubleshooting](#14-troubleshooting)

## 1. Quick start

**Before you start:** use the Node version in [.nvmrc](../../../.nvmrc) (`nvm use`), make sure your machine
can reach the internal `*.internal` S2S URL that the setup project calls, and get the secret values for
`.env` from the `pcs-aat` key vault (`az keyvault secret show --vault-name pcs-aat --name <secret>`).

From the repository root:

```bash
yarn install
cp .env.example .env          # then fill in the variables listed in section 8
yarn test:smoke               # @sanity tests on Chrome
yarn test:functional          # @regression tests (default scope) on Chrome
yarn test:openAllureReport    # open the Allure report
```

Playwright reads `.env` from the repository root ([playwright.config.ts](../../../playwright.config.ts)).
Browsers are installed automatically by each `yarn test:*` script (`yarn playwright install`).

## 2. Folder structure

```
src/test/ui/
├── setup/                       # Playwright "setup" project – runs before every browser project
│   ├── auth.setup.ts            #   gets S2S + IDAM tokens, saves them to .auth/setup-env.json
│   └── upload.setup.ts
├── config/
│   ├── global-setup.config.ts   # derives IDAM/S2S/CDAM URLs from ENVIRONMENT; token helpers
│   ├── global-teardown.config.ts# deletes documents uploaded during the run
│   ├── load-playwright-setup-env.ts # loads .auth/setup-env.json into each worker
│   ├── urlToFileMapping.config.ts   # URL slug -> page name (drives PFT)
│   ├── axe-exclusions.config.ts     # rules/elements excluded from axe audits
│   └── clean-attachments.config.ts  # tidies Allure attachments after a run
├── e2eTest/                     # end-to-end journeys (*.spec.ts) – citizen, LR, Wales, dashboard, documents, gen apps
├── smokeTest/                   # @sanity smoke journey
├── functionalValidationTest/    # error-message validation (EMV) journeys (*.errorMessageValidation.spec.ts)
├── functional/                  # page functional tests (*.pft.ts) – NOT run directly, triggered by navigation
│   ├── legalRepresentative-functional/   # LR variants (*.pft.lr.ts)
│   ├── documents-functional/
│   └── genApps-functional/
├── data/
│   ├── page-data/               # expected page content, English (*.page.data.ts); LR in lr-page-data/
│   ├── page-data-cy/            # expected page content, Welsh (*.page.data.cy.ts)
│   ├── section-data/            # shared page sections (e.g. "Contact us")
│   ├── api-data/                # payloads for API set-up actions (create/submit case, PINs, payments…)
│   ├── user-data/               # permanent test users
│   ├── inputFiles/              # files used by upload tests
│   └── index.selector.ts
├── utils/
│   ├── controller.ts            # performAction / performValidation / finaliseAllValidations
│   ├── registry/                # name -> implementation maps for actions and validations
│   ├── interfaces/              # IAction, IValidation
│   ├── actions/
│   │   ├── element-actions/     # generic UI interactions (click, fill, select, upload…)
│   │   └── custom-actions/      # journey and API actions (login, createCaseAPI, respondToClaim…)
│   ├── validations/
│   │   ├── element-validations/ # generic checks (text, visibility, errors, summary lists…)
│   │   └── custom-validations/  # page content, EMV, navigation, visibility (PFT engines)
│   └── common/                  # helpers: dates, uploads, locators, test fixture, Slack notifier…
└── sauceCrossbrowser/           # Sauce Labs cross-browser runner
```

## 3. How a test run works

1. **Global setup** (`config/global-setup.config.ts`) works out the service URLs (IDAM, S2S, DM Store, CDAM)
   from `ENVIRONMENT` (`aat`, `demo`, `perftest`, `ithc`). If `ENVIRONMENT` isn't set, it uses the AAT URLs.
   Any URL you export yourself takes precedence.
2. **Setup project** (`setup/auth.setup.ts`) fetches an S2S token and an IDAM bearer token and writes them
   to `.auth/setup-env.json`, which is git-ignored. Every browser project depends on `setup`.
3. **Each worker** loads `.auth/setup-env.json` into `process.env` when it imports the controller.
4. **Specs** call `initializeExecutor(page)` in `beforeEach`, then drive the journey with actions and validations.
   When an action navigates to a new page, the controller can run [PFT](#6-page-functional-tests-pft)
   and axe audits on that page.
5. **`finaliseAllValidations()`** in `afterEach` turns the PFT results gathered during the test into a pass or fail.
6. **Global teardown** deletes any test documents that were uploaded.

Key settings in [playwright.config.ts](../../../playwright.config.ts):

| Setting                     | Value                                                                           |
| --------------------------- | ------------------------------------------------------------------------------- |
| Test timeout                | 10 minutes                                                                      |
| `expect` timeout            | 10 seconds                                                                      |
| Action / navigation timeout | 60 seconds                                                                      |
| Retries                     | 1 on CI, 0 locally                                                              |
| Workers                     | 2 (1 for `test:fullfunctional`)                                                 |
| Headless                    | headless on CI, headed locally                                                  |
| Screenshots / video / trace | on failure / retained on failure / on first retry                               |
| Projects                    | `chrome` locally; `firefox`, `webkit`, `edge`, `mobile-*` only when `CI` is set |

## 4. Writing tests

### Basic spec

```typescript
import { createCaseApiData } from '../data/api-data';
import { startNow } from '../data/page-data';
import { test } from '../utils/common/test-with-case-role-cleanup';
import { finaliseAllValidations, initializeExecutor, performAction, performValidation } from '../utils/controller';

test.beforeEach(async ({ page }) => {
  initializeExecutor(page);
  await performAction('skipTestIfLdFlagDisabled', 'cui-respond-to-claim-enabled');
  await test.step('Given an issued possession claim against a defendant with no solicitor', async () => {
    await performAction('createCaseAPI', { data: createCaseApiData.createCasePayload });
    // ...submit, link defendant, login, navigate, etc.
  });
});

test.afterEach(async () => {
  finaliseAllValidations();
});

test.describe('Respond to a claim: start', () => {
  test(
    'Defendant can start their response from the start page',
    {
      tag: ['@regression', '@RTC'],
      annotation: [
        { type: 'issue', description: 'HDPI-XXXX' },
        { type: 'ac', description: 'HDPI-XXXX AC1' },
      ],
    },
    async () => {
      await test.step('When they choose to start their response', async () => {
        await performValidation('mainHeader', startNow.mainHeader);
        await performAction('clickButton', startNow.startNowButton);
      });
      await test.step('Then they are asked about free legal advice', async () => {
        // performValidation(...)
      });
    }
  );
});
```

- Import `test` from `utils/common/test-with-case-role-cleanup`, not from `@playwright/test`, in any spec
  that creates a case. Its `afterEach` removes the case role created for the test.
- Pass **text from the page data files** as the locator name, for example `startNow.startNowButton`.
  Don't hard-code strings in specs.
- Each action and validation call shows up as a named step in the Playwright and Allure reports.
  Password values are masked.

### Test conventions: readable and traceable tests

> **Status:** proposed for pcs-frontend and pcs-api. See
> [Proposal: Readable and traceable Playwright E2E tests for PCS](https://hmcts.atlassian.net/wiki/spaces/RRFM/pages/343737010/Proposal+Readable+and+traceable+Playwright+E2E+tests+for+PCS).
> Follow these conventions in new and updated tests. Most existing specs still use the older style and will be
> converted gradually.

Tests are written in a **BDD style** (Given / When / Then) using Playwright's own `test.step`, `tag` and
`annotation` features. This doesn't use Cucumber or feature files. The controller, registries, actions,
validations and folder structure stay the same. Only titles, step wrappers and metadata change, which keeps
merge conflicts with development work low.

The aim is that:

- a BA, PO or business stakeholder can read a test and its report and understand what behaviour it proves
- every test links to the story and acceptance criteria (AC) it covers, and every AC can be traced to a test
- known defect workarounds and skipped coverage show in the report, not only in code comments
- one convention applies across pcs-api and pcs-frontend

#### Describe blocks and titles

- **`test.describe`** names the feature or story, for example `Respond to a claim: flexible tenancy, non rent arrears`.
- **Test titles** state the behaviour in plain English, as a sentence a PO could accept: who does what, and what
  happens. Keep them under about 120 characters.
- Put **data variants** (tenancy type, notice options, Yes or No answers) in the step text, not the title.
- Put **no tags in the title**. Use the `tag` option instead (see [section 9](#9-tags)).

| Avoid                                                                                                                         | Prefer                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `NonRentArrears - Flexible - NoticeServed - Yes NoticeDateProvided - No - ... - SelectCounterClaim - Yes @secureFlexible @PR` | `Defendant can dispute the claim, make a counterclaim and submit their response while asking for help with the counterclaim fee` |

#### Given / When / Then steps

Group each test into `test.step` blocks:

| Step      | Contains                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------ |
| **Given** | The starting context, such as a case created through the API or a user signed in at a start page |
| **When**  | The behaviour under test                                                                         |
| **Then**  | The outcome the AC describes                                                                     |
| **And**   | A continuation of the step before it                                                             |

- Existing `performAction`, `performValidation` and PFT calls go **inside** the steps, unchanged.
- `test.step` also works in hooks, so API setup in `beforeEach` can become a readable **Given** step.
- If a test proves two separate outcomes, use two **Then** / **And** steps.

```typescript
test.describe('Respond to a claim: flexible tenancy, non rent arrears', () => {
  test(
    'Defendant can dispute the claim, make a counterclaim and submit their response while asking for help with the counterclaim fee',
    {
      tag: ['@PR', '@regression', '@nightly', '@RTC'],
      annotation: [
        { type: 'issue', description: 'HDPI-XXXX' },
        { type: 'ac', description: 'HDPI-XXXX AC2, AC5' },
      ],
    },
    async () => {
      await test.step('Given a defendant with no solicitor is responding to a non rent arrears claim on a flexible tenancy', async () => {
        await performAction('selectLegalAdvice', freeLegalAdvice.preferNotToSayRadioOption);
        await performAction('selectDoYouHaveASolicitor', doYouHaveASolicitor.noRadioOption);
        // ...
      });
      await test.step('When they are unsure of the tenancy and notice details and dispute other parts of the claim', async () => {
        // ...
      });
      await test.step('And they make a counterclaim for compensation and say they need help with the fee', async () => {
        await performAction('selectCounterClaim', counterClaim.yesRadioOption);
        await performAction('selectCounterClaimFee', counterClaimFee.iNeedHelpRadioOption);
        // ...
      });
      await test.step('Then the response is submitted and they return to the dashboard', async () => {
        await performValidation('mainHeader', dashboard.mainHeader);
      });
    }
  );
});
```

#### Annotations

Every test carries annotations:

| `type`   | `description`                                | Purpose                                                       |
| -------- | -------------------------------------------- | ------------------------------------------------------------- |
| `issue`  | Story key, e.g. `HDPI-1234`                  | Links the test to its story. Allure shows it as an issue link |
| `ac`     | Story key and ACs, e.g. `HDPI-1234 AC1, AC3` | Feeds the traceability matrix                                 |
| `defect` | Bug key, e.g. `HDPI-5786`                    | Flags a workaround or partial coverage caused by an open bug  |
| `note`   | Free text                                    | Anything else. Don't use `issue` as a placeholder             |

Annotations appear in the Allure report. `issue` becomes a link; any other type appears as a step named
`<type>: <description>`, for example `defect: HDPI-5786`. See [section 11](#11-reports).

#### Blocked tests and defect workarounds

- Don't comment out code to get around an open bug. A green report would then hide the part of the journey
  that isn't being checked.
- For a test that's blocked by a bug, use `test.fixme` with a `defect` annotation instead of commented-out code
  or an unexplained `test.skip`:

  ```typescript
  test.fixme(
    'Defendant can upload a supporting document',
    { annotation: [{ type: 'defect', description: 'HDPI-5786' }] },
    async () => {
      // ...
    }
  );
  ```

- If a test still runs but works around a bug, add a `defect` annotation. Where part of the journey is covered
  by a manual test instead, link to that manual test in a `note`.
- How these are signed off is agreed during QA governance sign-off.

### Controller API (`utils/controller.ts`)

| Function                                                | Purpose                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| `initializeExecutor(page)`                              | Binds the page; call first in every test                             |
| `performAction(name, fieldName?, value?)`               | Runs the action registered under `name` (`'reloadPage'` is built in) |
| `performValidation(name, fieldName?, data?)`            | Runs the validation registered under `name`                          |
| `performActions(groupName, ...[name, field, value])`    | Runs several actions as one grouped report step                      |
| `performValidations(groupName, ...[name, field, data])` | Runs several validations as one grouped report step                  |
| `finaliseAllValidations()`                              | Fails the test if any PFT validation gathered during it failed       |

```typescript
await performActions(
  'Enter defendant name',
  ['inputText', defendantNameCapture.firstNameTextLabel, 'John'],
  ['inputText', defendantNameCapture.lastNameTextLabel, 'Smith'],
  ['clickButton', defendantNameCapture.saveAndContinueButton]
);

await performValidations(
  'Dashboard checks',
  ['mainHeader', dashboard.mainHeader],
  ['elementToBeVisible', dashboard.uploadAdditionalDocumentsLink]
);
```

If an action returns a `Page`, for example `clickLinkAndSwitchToNewTab`, the controller switches to that page.

### Available actions and validations

The registries are the source of truth:

- Actions are in [utils/registry/action.registry.ts](utils/registry/action.registry.ts)
- Validations are in [utils/registry/validation.registry.ts](utils/registry/validation.registry.ts)

Commonly used ones:

| Type                 | Names                                                                                                                                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Element actions      | `clickButton`, `clickLink`, `clickRadioButton`, `check`, `uncheck`, `inputText`, `select`, `clickTab`, `clickSummary`, `uploadFile`, `clickLinkAndSwitchToNewTab`                                                                                                                                                |
| Set-up / API actions | `createCaseAPI`, `submitCaseAPI`, `getCaseAPI`, `fetchPINsAPI`, `validateAccessCodeAPI`, `linkSolicitorAPI`, `deleteCaseRole`, `updatePaymentAPI`                                                                                                                                                                |
| Session / navigation | `login`, `createUser`, `navigateToUrl`, `skipTestIfLdFlagDisabled`                                                                                                                                                                                                                                               |
| Journey actions      | Respond-to-claim steps (`selectLegalAdvice`, `inputDefendantDetails`, …), LR variants (suffix `LR`), gen apps, documents, payments, CYA                                                                                                                                                                          |
| Validations          | `text`, `textNotVisible`, `mainHeader`, `errorMessage`, `inputError`, `bannerAlert`, `elementToBeVisible`, `elementNotToBeVisible`, `radioButtonChecked`, `summaryRow`, `summaryListValue`, `formLabelValue`, `optionList`, `inputTextValue`, `pageNavigation`, `autoValidatePageContent`, `validatePdfDocument` |

### Feature flags

Start a test with `performAction('skipTestIfLdFlagDisabled', '<launchdarkly-flag-key>')`. If the
LaunchDarkly flag is off in the target environment, the test is skipped instead of failing.

## 5. Test data

| Folder                         | Naming                           | Used for                                                         |
| ------------------------------ | -------------------------------- | ---------------------------------------------------------------- |
| `data/page-data/`              | `<pageName>.page.data.ts`        | Expected text for each page. Also used as locator names in specs |
| `data/page-data/lr-page-data/` | `<pageName>.page.data.lr.ts`     | Legal representative variants                                    |
| `data/page-data-cy/`           | `<pageName>.page.data.cy.ts`     | Welsh content (used when `RUN_E2E_IN_WELSH=true`)                |
| `data/section-data/`           | `<section>.section.data[.cy].ts` | Shared sections such as "Contact us"                             |
| `data/api-data/`               | `<name>.api.data.ts`             | Payloads for API set-up actions                                  |
| `data/user-data/`              | –                                | Permanent users                                                  |
| `data/inputFiles/`             | –                                | Upload fixtures (pdf, docx, png, xlsx, ppt)                      |

Page data files export one object per page. Property suffixes describe the kind of element
(`Header`, `Paragraph`, `Button`, `Link`, `List`, `Label`, …), and `pageSlug` holds the URL slug.
Export every new file from the folder's `index.ts`.

## 6. Page functional tests (PFT)

Page functional tests run **automatically** whenever a journey moves to a new page. They aren't
separate specs.

How it works:

1. The page URL is matched to a page name using [config/urlToFileMapping.config.ts](config/urlToFileMapping.config.ts).
   If no mapping is found, the run logs `[PFT] WARNING mapping missing …`.
2. Each page is tested **once per run**.
3. Which checks run is controlled by environment variables:

| Check                          | Env var                                 | Source                                                                                   |
| ------------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------- |
| Page content validation        | `ENABLE_CONTENT_VALIDATION=true`        | `data/page-data/<pageName>.page.data.ts`                                                 |
| Error message validation (EMV) | `ENABLE_ERROR_MESSAGES_VALIDATION=true` | `functional/<pageName>.pft.ts` → `export function <pageName>ErrorValidation()`           |
| Navigation tests               | `ENABLE_NAVIGATION_TESTS=true`          | `functional/<pageName>.pft.ts` → `export function <pageName>NavigationTests()`           |
| Visibility validation          | `ENABLE_VISIBILITY_VALIDATION=true`     | `functional/<pageName>.pft.ts` → `export function <pageName>VisibilityValidationTests()` |
| Nightly preset                 | `ENABLE_ALL_PAGE_FUNCTIONAL_TESTS=true` | Turns on content and navigation; turns off EMV and visibility                            |

Tests with `@LR` in the title read from `functional/legalRepresentative-functional/` and `lr-page-data/`.
Tests with `@NonAutomaticEMV` in the title skip automatic EMV.

Example navigation PFT (`functional/startNow.pft.ts`):

```typescript
export async function startNowNavigationTests(): Promise<void> {
  await performValidation('pageNavigation', startNow.feedbackLink, {
    element: feedback.tellUsWhatYouThinkParagraph,
    pageSlug: startNow.pageSlug,
  });
  await performValidation('pageNavigation', startNow.backLink, dashboard.mainHeader);
}
```

At the end of each test, each validator prints a summary:

```
📊 PAGE CONTENT VALIDATION SUMMARY (Test #1):
Total pages validated: 3
Pages passed: 2
Pages failed: 1
Missing elements: Submit button, Continue link
```

### Error message validation (EMV) specs

The journeys in `functionalValidationTest/` run their own EMV checks. Automatic PFT is skipped for them.

- Use `softErrorMessageValidation(pageKey, validationOrReason)` in journey specs.
- `pageKey` is the key of the first page in the journey, for example `tenancyTypeDetails`.
- `validationOrReason` is either the page's PFT error-validation function, or a string explaining why EMV
  isn't run yet (for example, the page is read-only, is a placeholder, or its EMV is still to be built).
- `errorMessage` failures are **soft**: the step is marked failed in the report, the journey carries on,
  and the failures are collected at the end.

For detailed guidelines, see Confluence: https://tools.hmcts.net/confluence/x/14FLd

To print environment variables while debugging PFT, set `enable_pft_debug_log = true` in
[playwright.config.ts](../../../playwright.config.ts). It is `false` by default.

## 7. Running tests

All commands run from the repository root.

| Command                    | What runs                                                         |
| -------------------------- | ----------------------------------------------------------------- |
| `yarn test:smoke`          | `@sanity` on Chrome                                               |
| `yarn test:functional`     | Tests matching `E2E_TEST_SCOPE` (default `@regression`) on Chrome |
| `yarn test:fullfunctional` | Every test on Chrome, 1 worker                                    |
| `yarn test:EndToEnd`       | The project set by `PLAYWRIGHT_PROJECT` (default `chrome`)        |
| `yarn test:crossbrowser`   | Sauce Labs cross-browser run (`@crossbrowser`)                    |

Narrowing a run:

```bash
E2E_TEST_SCOPE=@PR yarn test:functional                  # by tag (regex)
E2E_SPEC=respondToAClaim yarn test:functional            # by spec name (matches **/*respondToAClaim*.spec.ts, case-sensitive)
E2E_SPEC="dashboard;documents" E2E_TEST_SCOPE= yarn test:functional   # several specs, no tag filter
ENABLE_CONTENT_VALIDATION=true yarn test:functional      # turn on PFT content checks
RUN_E2E_IN_WELSH=true yarn test:functional               # validate against Welsh page data
CI=true PLAYWRIGHT_PROJECT=firefox yarn test:EndToEnd    # non-Chrome projects need CI set
```

You can also use the Playwright CLI directly:

```bash
yarn playwright test src/test/ui/e2eTest/dashboard.spec.ts --project chrome --headed
yarn playwright test --project chrome --grep "@sanity" --debug
```

## 8. Environment variables

Put these in the root `.env`, which is git-ignored, or export them.

**Required**

| Variable                                        | Purpose                                                  |
| ----------------------------------------------- | -------------------------------------------------------- |
| `TEST_URL`                                      | Frontend under test, e.g. `http://localhost:3209`        |
| `NODE_CONFIG_ENV`                               | Config environment                                       |
| `PCS_FRONTEND_IDAM_SECRET`                      | IDAM client secret for `pcs-frontend`                    |
| `IDAM_SYSTEM_USERNAME` / `IDAM_SYSTEM_PASSWORD` | System user                                              |
| `IDAM_PCS_USER_PASSWORD`                        | Password for generated test users                        |
| `PCS_LOCAL_AUTH_AUTOMATION_UID`                 | Local-authority automation user                          |
| `PCS_API_URL`                                   | pcs-api base URL                                         |
| `PCS_API_CHANGE_ID`                             | pcs-api preview PR number (if testing against a preview) |
| `DATA_STORE_URL_BASE`                           | CCD data store URL                                       |

**Optional**

| Variable                                 | Default                    | Purpose                                                           |
| ---------------------------------------- | -------------------------- | ----------------------------------------------------------------- |
| `ENVIRONMENT`                            | AAT URLs                   | `aat` / `demo` / `perftest` / `ithc`; sets the IDAM/S2S/CDAM URLs |
| `E2E_TEST_SCOPE`                         | `@regression` (functional) | Tag regex. Set it empty to skip tag filtering                     |
| `E2E_SPEC`                               | –                          | Spec name keywords, separated by `,` or `;`                       |
| `PLAYWRIGHT_PROJECT`                     | `chrome`                   | Project for `test:EndToEnd`                                       |
| `ENABLE_CONTENT_VALIDATION` etc.         | `false`                    | See [section 6](#6-page-functional-tests-pft)                     |
| `ENABLE_AXE_AUDIT`                       | `false`                    | Run axe accessibility audits on each page                         |
| `RUN_E2E_IN_WELSH`                       | `false`                    | Use Welsh page data                                               |
| `IDAM_WEB_URL`, `S2S_URL`, `CDAM_URL`, … | derived                    | Override the derived service URLs                                 |

## 9. Tags

`E2E_TEST_SCOPE` is matched as a regex against both the test title and its tags. Existing specs put tags in
the title. New and updated tests should use the `tag` option instead, which `E2E_TEST_SCOPE` still matches:

```typescript
test('Defendant can submit their response', { tag: ['@PR', '@regression', '@RTC'] }, async () => { ... });
```

**Proposed tag families** (see [Test conventions](#test-conventions-readable-and-traceable-tests)). Use only these two:

| Family       | Tags                                                                               |
| ------------ | ---------------------------------------------------------------------------------- |
| Run scope    | `@PR`, `@smoke`, `@regression`, `@nightly`, `@healthCheck`, `@crossbrowser`        |
| Feature area | `@MAC`, `@RTC`, `@LR`, `@GenApps`, `@CM`, `@CC`, `@enforcement`, `@noticeOfChange` |

Data variant tags (for example `@secureFlexible`, `@citizenDraftRevocation`) are being replaced by step text or
annotations. Before removing **any** tag, check that nothing references it in Jenkins (`E2E_TEST_SCOPE`,
`PLAYWRIGHT_GREP_TAG`, PR labels), `package.json` scripts or the Sauce Labs config (`.sauce/`). The team still
needs to agree whether `@smoke` or `@sanity` is the single smoke tag. Until then, `yarn test:smoke` runs `@sanity`.

**Tags in use today:**

| Tag                | Meaning                                                          |
| ------------------ | ---------------------------------------------------------------- |
| `@sanity`          | Smoke journey (`test:smoke`, and the default PR run)             |
| `@PR`              | Critical tests (PR label `enable_critical_test`)                 |
| `@regression`      | Default scope for `test:functional`                              |
| `@nightly`         | Nightly browser matrix                                           |
| `@healthCheck`     | Master build check                                               |
| `@crossbrowser`    | Sauce Labs suite                                                 |
| `@LR`              | Legal representative journey. Switches PFT to LR data            |
| `@EMV`             | Error message validation journeys in `functionalValidationTest/` |
| `@NonAutomaticEMV` | Turns off automatic EMV for the test                             |

Scenario tags such as `@rent`, `@nonRent`, `@rentNonRent`, `@assured`, `@secureFlexible`, `@singleDefendant`,
`@multiDefendant`, `@noDefendants` and `@privateLandlord` let you pick out particular case types or journeys.

No spec is currently tagged `@smoke` or `@e2e`, so filtering on either tag runs no tests.

## 10. CI pipelines

### PR and master ([Jenkinsfile_CNP](../../../Jenkinsfile_CNP))

- **PR:** runs `yarn test:functional` on Chrome with `E2E_TEST_SCOPE=@sanity` by default.
- **PR labels:**
  - `enable_critical_test` runs `@PR` tests.
  - `e2e-tag:<tag>` sets `E2E_TEST_SCOPE`, for example `e2e-tag:@regression` or `e2e-tag:@PR`.
  - `e2e-spec:<specFilter>` sets `E2E_SPEC`. The filter is case-sensitive.
  - `enable_full_functional_tests` runs the full functional pipeline. **If you use it, the `e2e-tag:` and
    `e2e-spec:` labels are ignored.**
- **Master:** `E2E_TEST_SCOPE=@healthCheck`.

### Nightly ([Jenkinsfile_nightly](../../../Jenkinsfile_nightly))

- Runs `yarn test:EndToEnd` once for each selected browser or device stage. Chrome is on by default.
- `E2E_TARGET_ENV` (`aat`, `demo`, `perftest`, `ithc`) selects the key vault `pcs-<env>` and sets `ENVIRONMENT`,
  `TEST_URL`, `PCS_API_URL` and `DATA_STORE_URL_BASE`.
- `PLAYWRIGHT_GREP_TAG` sets `E2E_TEST_SCOPE`. The choices are `@nightly` (default), `@healthCheck`, `@e2e` and
  `@regression`. No spec is tagged `@e2e`, so choosing it runs no tests.
- `PLAYWRIGHT_SPEC` sets `E2E_SPEC`.
- Each stage publishes its own Allure report and Slack message. A failed stage doesn't stop the stages after it.

## 11. Reports

- **Allure:** every run generates `allure-report/`. Open it with `yarn test:openAllureReport`.
- **JUnit:** on CI only, written to `functional-output/junit-result.xml` (`smoke-output/` for smoke runs).
- **Artifacts:** screenshots, videos and traces go to `test-results/`. View a trace with
  `yarn playwright show-trace <trace.zip>`.

### Traceability

Allure handles [annotations](#annotations) as follows:

- `issue` is turned into an Allure issue link. For it to open the Jira story, the `allure-playwright` reporter in
  [playwright.config.ts](../../../playwright.config.ts) needs a link template, for example
  `links: { issue: { urlTemplate: 'https://hmcts.atlassian.net/browse/%s' } }`. **This isn't configured yet**, so
  for now the key shows without a working link.
- `ac`, `defect` and `note` appear as steps named `<type>: <description>` on the test.

**Traceability matrix.** With annotations in place, you can generate the matrix instead of maintaining it by
hand. This lists every test with its title, file, tags and annotations without running anything:

```bash
PLAYWRIGHT_JSON_OUTPUT_NAME=test-list.json yarn playwright test --list --reporter=json
```

Use `PLAYWRIGHT_JSON_OUTPUT_NAME` rather than redirecting stdout (`> test-list.json`). `dotenv` prints a log line
to stdout when the config loads, which would make the redirected file invalid JSON. Listing the whole suite
takes a few minutes, because every spec file has to be loaded.

> **Known limitation:** listing only works after a test run has created `src/test/ui/.auth/test-documents.json`.
> The `setup` project writes that file. `data/api-data/submitCaseWales.api.data.ts` reads it as soon as it's
> imported, so on a clean checkout `--list` reports 0 tests and an `ENOENT` error in the JSON `errors` array.
> Check `errors` is empty before you trust the output.

The proposal is a small script, run in both pcs-frontend and pcs-api, that turns this output into a single PCS
table: story, ACs, test name, repo, spec file and run scope tags.

## 12. Accessibility audits

Set `ENABLE_AXE_AUDIT=true` to run axe on every PCS page the journey visits. You can exclude rules
or elements in [config/axe-exclusions.config.ts](config/axe-exclusions.config.ts). Pages on other origins,
such as the third-party payment page, are skipped because PCS doesn't own their markup. Audits start
again when the journey returns to a PCS page.

## 13. Extending the framework

### Add an action

1. Create `utils/actions/element-actions/<name>.action.ts` for a generic interaction, or
   `utils/actions/custom-actions/<name>.action.ts` for a journey or API step:

   ```typescript
   import { Page } from '@playwright/test';
   import { IAction, actionData, actionRecord } from '../../interfaces';

   export class MyAction implements IAction {
     async execute(
       page: Page,
       action: string,
       fieldName?: actionData | actionRecord,
       value?: actionData | actionRecord
     ) {
       // one class can handle several action names: switch (action) { ... }
     }
   }
   ```

2. Export it from the folder's `index.ts`.
3. Register it in [utils/registry/action.registry.ts](utils/registry/action.registry.ts): `['myAction', new MyAction()]`.

### Add a validation

1. Create `utils/validations/element-validations/<name>.validation.ts` and implement
   `IValidation.validate(page, validation, fieldName?, data?)`.
2. Export it from the folder's `index.ts`.
3. Register it in [utils/registry/validation.registry.ts](utils/registry/validation.registry.ts).

### Add PFT coverage for a new page

1. Add `data/page-data/<pageName>.page.data.ts` (plus `.cy.ts` and `.lr.ts` variants if needed), and export it from `index.ts`.
2. Map the URL slug in [config/urlToFileMapping.config.ts](config/urlToFileMapping.config.ts): `'my-page-slug': 'myPage'`.
3. Optionally add `functional/<pageName>.pft.ts` exporting `<pageName>ErrorValidation`,
   `<pageName>NavigationTests` and/or `<pageName>VisibilityValidationTests`.

## 14. Troubleshooting

| Problem                                           | Fix                                                                                                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Action not found` / `Validation not found`       | Check the name is registered in the registry                                                                                                                |
| `[PFT] WARNING mapping missing …`                 | Add the URL slug to `urlToFileMapping.config.ts`                                                                                                            |
| Setup fails getting the S2S or IDAM token         | Check `PCS_FRONTEND_IDAM_SECRET` and `ENVIRONMENT`. The default S2S URL is on the internal `*.internal` network, so your machine has to be able to reach it |
| Project `firefox` / `edge` / `mobile-*` not found | Those projects only exist when `CI` is set                                                                                                                  |
| Test skipped unexpectedly                         | A `skipTestIfLdFlagDisabled` flag is off in that environment                                                                                                |
| Locator failures                                  | Check the page data text matches the UI exactly, including curly quotes `’`                                                                                 |
| A PFT page is never re-tested                     | Pages are tested once per run. Locally, stale locks in `test-results/pft-locks` are cleared on setup                                                        |
