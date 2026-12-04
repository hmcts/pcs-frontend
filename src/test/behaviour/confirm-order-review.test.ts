import {
  CASE_REFERENCE,
  MANAGE_CASE_URL,
  type Page,
  type TestApp,
  before,
  bootApp,
  check,
  control,
  eventStarts,
  futureDate,
  openPage,
  recordAttendance,
  refuseNextEvent,
  refuseNextStart,
  selectTab,
  startWithLiveParts,
  startWithOrder,
  submittedEventTokens,
  submittedReviews,
  type,
  typeDate,
  writeInPreview,
} from './harness';

// The routes read config as they load, so the test does not import them for the message.
const NO_WORDING = "The order's wording did not load. Reload the page and review the order again";
const DECIDED_SINCE =
  'An application the Judge decided in this order has closed or been decided by another order since. Return the ' +
  'order to the Judge with a query';
const MAKE_ORDER = `/case/${CASE_REFERENCE}/make-order`;
const BASE = `/case/${CASE_REFERENCE}/confirm-order-review`;
const INTRO = `${BASE}?orderId=order-awaiting-review&taskId=task-1`;
const REVIEW = `${BASE}/review`;
const RECORD = `${BASE}/record`;
const CHECK_YOUR_ANSWERS = `${BASE}/check-your-answers`;

type Order = { orderType: string; formData: Record<string, unknown>; docweaveSnapshot: unknown };

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function errors(html: string): string[] {
  return [...parse(html).querySelectorAll('.govuk-error-summary__list li')].map(item => item.textContent!.trim());
}

/**
 * The order a judge sends for review from the make order page, an outright order unless a tab is named, with the
 * Docweave document the page built; `edit` changes that document as the judge would in the preview.
 */
async function judgesOrder(
  options: {
    tab?: string;
    staffMessage?: string;
    edit?: () => void;
    applications?: (Record<string, unknown> & { id: string })[];
    hearings?: (Record<string, unknown> & { id: number; date: string })[];
    decide?: () => void;
    /** The application of the task the judge opened the order from. */
    task?: string;
  } = {}
): Promise<Order> {
  const judgeApp = await bootApp({ applications: options.applications, hearings: options.hearings });
  try {
    const link = options.task ? `${MAKE_ORDER}?genAppId=${options.task}` : MAKE_ORDER;
    const page = await openPage((await judgeApp.get(link)).text);
    if (options.decide) {
      options.decide();
    } else if (options.tab) {
      selectTab(options.tab);
    } else {
      // An outright order the make order page would send: possession forthwith, on mandatory grounds.
      check('outright-possession', 'forthwith');
      check('outright-grounds-type', 'mandatory');
    }
    recordAttendance();
    if (options.staffMessage) {
      check('staff-message', 'yes');
      type('staff-message-text', options.staffMessage);
    }
    options.edit?.();
    const body = page.body();
    const { orderType, orderDocument } = Object.fromEntries(body);
    const formData: Record<string, unknown> = {};
    const hidden = ['_csrf', 'action', 'eventToken', 'orderId', 'orderVersion', 'orderType', 'orderDocument'];
    body.forEach((value, name) => {
      if (!hidden.includes(name)) {
        formData[name] = value;
      }
    });
    return {
      orderType,
      formData,
      docweaveSnapshot: JSON.parse(Buffer.from(orderDocument, 'base64url').toString('utf8')),
    };
  } finally {
    await judgeApp.close();
  }
}

/** Changes the wording of the first generated paragraph of plain text. */
function changeGeneratedWording(text = 'Wording the judge rewrote'): void {
  const field = document.querySelector<HTMLTextAreaElement>('#order-document')!;
  const snapshot = JSON.parse(field.value);
  // A generated paragraph of plain text: one with facts, as the order's opening line, must keep them.
  const paragraph = snapshot.current.content.find(
    (node: { type: string; attrs?: { id?: string | null }; content?: { type: string }[] }) =>
      node.type === 'paragraph' && node.attrs?.id && node.content?.every(child => child.type === 'text')
  );
  paragraph.content = [{ type: 'text', text }];
  field.value = JSON.stringify(snapshot);
}

/** A review page's answers as the page posts them, with the order it is the review of. */
const form = (answers: Record<string, string>) =>
  new URLSearchParams({ reviewOrderId: 'order-awaiting-review', ...answers });

// Making an order boots the judge's page, so the plain order most tests review is made once.
let plainOrder: Promise<Order> | undefined;

/** The order as pcs-api starts its review, the given one or else the plain one. */
async function awaitingReview(order?: Order) {
  return { id: 'order-awaiting-review', version: 3, ...(order ?? (await (plainOrder ??= judgesOrder()))) };
}

async function caseworkerReviewing(
  order?: Order,
  applications?: (Record<string, unknown> & { id: string })[],
  liveParts?: { kind: string; id: string; label: string }[]
): Promise<TestApp> {
  return bootApp({ caseworker: true, order: await awaitingReview(order), applications, liveParts });
}

const APPLICATIONS = [
  {
    id: 'gen-app-1',
    reference: 'GA1',
    type: 'Something else',
    somethingElseDetails: 'Relief from sanctions',
    applicant: 'Alex Example',
    applicantPartyId: 'defendant-id',
    submittedOn: '2026-10-19',
    whatOrderWanted: 'I missed the deadline through illness.',
    documents: [],
  },
  {
    id: 'gen-app-2',
    reference: 'GA2',
    type: 'Adjourn the hearing',
    applicant: 'Example Housing',
    applicantPartyId: 'claimant-id',
    submittedOn: '2026-10-21',
    whatOrderWanted: null,
    documents: [],
  },
];

/** Opens the review of the order from the caseworker's task, which starts it and shows the review page. */
async function openReview(app: TestApp): Promise<Page> {
  expect((await app.get(INTRO)).location).toBe(REVIEW);
  return openPage((await app.get(REVIEW)).text);
}

/** Goes on to issue the order as the review page shows it, which asks what to record from it next. */
async function issueFromReview(app: TestApp): Promise<void> {
  const page = await openReview(app);
  expect((await app.post(REVIEW, page.body('ISSUE'))).location).toBe(RECORD);
}

/** The record page's answers for an order with no money judgments or review dates, unless changed. */
const recordAnswers = (answers: Record<string, string | string[]> = {}) => {
  const body = form({});
  const all: Record<string, string | string[]> = {
    costs: 'NONE',
    'has-money-judgments': 'no',
    'has-review-dates': 'no',
    'next-steps': 'complete',
    'final-order': 'no',
    'restitution-permission': 'no',
    'serve-all-parties': 'yes',
    seal: 'COUNTY_COURT',
    action: 'continue',
    ...answers,
  };
  Object.entries(all).forEach(([name, value]) => [value].flat().forEach(each => body.append(name, each)));
  return body;
};

/** A date's day, month and year boxes, typed as 27/3/2027. */
const dateFields = (prefix: string, typed: string) => {
  const [day, month, year] = typed.split('/');
  return { [`${prefix}-day`]: day, [`${prefix}-month`]: month, [`${prefix}-year`]: year };
};

/** Posts the record page's answers without the named ones, as a page with them unanswered would. */
const without = (...names: string[]) => {
  const body = recordAnswers();
  names.forEach(name => body.delete(name));
  return body;
};

describe('confirm order review', () => {
  let app: TestApp;
  afterEach(() => app?.close());

  describe('an order on the applications alone', () => {
    it('refuses to issue an order deciding an application that has closed since the Judge sent it', async () => {
      app = await caseworkerReviewing(
        await judgesOrder({
          applications: APPLICATIONS,
          decide: () => {
            check('app-gen-app-1-decision', 'dismiss');
            check('app-gen-app-2-decision', 'dismiss');
          },
        }),
        // Another order has decided the first since.
        [APPLICATIONS[1]]
      );
      const page = await openReview(app);

      const refused = await app.post(REVIEW, page.body('ISSUE'));
      expect(errors(refused.text)).toEqual([DECIDED_SINCE]);
    });

    it('shows the submitted application decisions without offering controls to change them and can issue', async () => {
      app = await caseworkerReviewing(
        await judgesOrder({
          applications: APPLICATIONS,
          task: 'gen-app-2',
          decide: () => {
            check('app-gen-app-1-decision', 'dismiss');
            check('app-gen-app-2-decision', 'dismiss');
          },
        }),
        APPLICATIONS
      );
      const page = await openReview(app);

      expect(document.querySelector('[name="claim-order"], #order-type, [name$="-decision"]')).toBeNull();
      const lines = page.documentText().split('\n');
      expect(lines.slice(lines.indexOf('IT IS ORDERED THAT:'))).toEqual([
        'IT IS ORDERED THAT:',
        "The Defendant's application dated 19 October 2026 is dismissed.",
        "The Claimant's application dated 21 October 2026 is dismissed.",
      ]);

      // The caseworker can go on to issue it as it is.
      expect((await app.post(REVIEW, page.body('ISSUE'))).location).toBe(RECORD);
    });
  });

  describe('an application listed at a hearing that has passed since the judge sent the order', () => {
    it('keeps the submitted hearing in the wording, and asks staff to return the order to the judge', async () => {
      const order = await judgesOrder({
        applications: APPLICATIONS,
        hearings: [{ id: 7, date: '2099-01-12T10:00:00' }],
        decide: () => {
          check('app-gen-app-2-decision', 'list');
          check('app-gen-app-2-list-at', '7');
        },
      });
      app = await bootApp({
        caseworker: true,
        order: await awaitingReview(order),
        applications: APPLICATIONS,
        hearings: [{ id: 7, date: '2026-09-22T10:00:00' }],
      });
      const page = await openReview(app);

      expect(document.querySelector('[name="app-gen-app-2-list-at"]')).toBeNull();
      expect(page.documentText()).toContain(
        "The Claimant's application dated 21 October 2026 shall be heard at the hearing on 12 January 2099 at 10:00am."
      );
      expect(errors((await app.post(REVIEW, page.body('ISSUE'))).text)).toEqual([
        'The hearing application GA2 is listed at has passed. Return the order to the Judge with a query.',
      ]);
    });
  });

  describe('opening the review', () => {
    it('starts the review event and shows the case and the review page, which a refresh does not start again', async () => {
      app = await caseworkerReviewing();

      const opened = await app.get(INTRO);

      expect(opened.location).toBe(REVIEW);
      expect(eventStarts()).toBe(1);
      const review = await app.get(REVIEW);
      expect(review.status).toBe(200);
      const page = parse(review.text);
      expect(page.querySelector('h1')?.textContent?.trim()).toBe('Review the order');
      expect(page.body.textContent).toContain('1777-0276-0001-7760');
      expect(page.body.textContent).toContain('10 Test Street, Bristol, BS1 1AA');
      expect(page.body.textContent).toContain('Example Housing vs Alex Example');
      expect(page.querySelector('.govuk-warning-text')).toBeNull();
      await app.get(REVIEW);
      expect(eventStarts()).toBe(1);
    });

    it('keeps the date in the submitted document when the review has different case context', async () => {
      app = await bootApp({
        caseworker: true,
        hearing: null,
        order: { ...(await awaitingReview()), madeOn: '2026-09-21' },
      });

      expect((await openReview(app)).openingText()).toBe(before('13 October 2026'));
    });

    it('warns that a free form order with added wording needs reviewing in full', async () => {
      app = await caseworkerReviewing(
        await judgesOrder({ tab: 'tab-free-form', edit: () => writeInPreview('The claim is adjourned.') })
      );

      await app.get(INTRO);
      const page = parse((await app.get(REVIEW)).text);

      expect(page.querySelector('#free-form-warning')?.textContent).toContain(
        'The Judge has created a custom order. Review the full order before issuing'
      );
      const edits = page.querySelector('#judge-edits')?.textContent;
      expect(edits).toContain('The Judge added wording to the order');
      expect(edits).not.toContain('The Judge changed generated wording');
    });

    it('tells the caseworker why pcs-api will not start the review, and the way back to the case', async () => {
      app = await caseworkerReviewing();
      refuseNextStart('Open the order to review from its task');

      const refused = await app.get(INTRO);

      expect(refused.status).toBe(422);
      const page = parse(refused.text);
      expect(page.querySelector('[data-refusal]')?.textContent).toBe('Open the order to review from its task');
      expect(page.querySelector('a.govuk-button')?.textContent?.trim()).toBe('Return to case details');
    });

    it('does not exist for someone CCD does not let review orders', async () => {
      app = await bootApp({ order: await awaitingReview() });

      expect((await app.get(INTRO)).status).toBe(404);
    });
  });

  describe('reviewing the order', () => {
    it('links the whole file download when pcs-api gives the reviewer the case bundle', async () => {
      const order = await judgesOrder();
      app = await caseworkerReviewing(order);
      await openReview(app);
      expect(document.querySelector('#case-bundle-link')).toBeNull();
      await app.close();

      app = await bootApp({
        caseworker: true,
        order: await awaitingReview(order),
        caseBundle: { id: 'b0b0b0b0-0000-4000-8000-000000000002', fileName: 'bundle.pdf' },
      });
      await openReview(app);

      expect(document.querySelector<HTMLAnchorElement>('#case-bundle-link')?.href).toContain(
        `/case/${CASE_REFERENCE}/view-documents/b0b0b0b0-0000-4000-8000-000000000002`
      );
    });

    it("shows the judge's message and their order", async () => {
      app = await caseworkerReviewing(await judgesOrder({ staffMessage: 'Please list for a review in 28 days.' }));

      await openReview(app);

      expect(document.querySelector('#judge-message')?.textContent).toContain('Please list for a review in 28 days.');
      expect(document.querySelector('#order-editor')?.textContent).toContain('IT IS ORDERED THAT');
      expect(document.querySelector('#judge-edits')).toBeNull();
      expect(document.querySelector('[data-order-panel]')).toBeNull();
    });

    it('warns of what the judge added and changed, and shows their wording for the caseworker to edit', async () => {
      app = await caseworkerReviewing(
        await judgesOrder({
          staffMessage: 'Please review the additional clause.',
          edit: () => {
            changeGeneratedWording();
            writeInPreview('The defendant may apply to vary this order.');
          },
        })
      );

      const page = await openReview(app);

      const edits = document.querySelector('#judge-edits')?.textContent;
      expect(edits).toContain('The Judge added wording to the order');
      expect(edits).toContain('The Judge changed generated wording');
      expect(document.querySelector('#judge-edits')?.nextElementSibling?.id).toBe('judge-message');
      expect(document.querySelector('#judge-message')?.textContent).toContain('Please review the additional clause.');
      // Docweave marks the clauses the judge added and changed as its editor showed them.
      const editor = document.querySelector('#order-editor')!;
      expect(editor.querySelector('.docweave-clause--inserted')?.textContent).toContain(
        'The defendant may apply to vary this order.'
      );
      expect(editor.querySelector('.docweave-clause--modified')?.textContent).toContain('Wording the judge rewrote');
      expect(document.querySelector('input[name$="-attendance"]')).toBeNull();
      expect(page.documentText()).toContain('to the Claimant immediately.');
      expect(page.documentText()).toContain('Wording the judge rewrote');
    });

    it("keeps the caseworker's wording edits after going back from record or refreshing", async () => {
      app = await caseworkerReviewing(
        await judgesOrder({ edit: () => changeGeneratedWording('The Court heard fom the claimant.') })
      );
      const page = await openReview(app);
      changeGeneratedWording('The Court heard from the claimant.');
      check('send-query', 'yes');
      type('query-to-judge', 'Please check the spelling.');

      expect((await app.post(REVIEW, page.body('ISSUE'))).location).toBe(RECORD);
      expect((await app.post(RECORD, recordAnswers({ action: 'previous' }))).location).toBe(REVIEW);

      const again = await openPage((await app.get(REVIEW)).text);
      expect(again.documentText()).toContain('The Court heard from the claimant.');
      control<HTMLButtonElement>('#restore-judge-wording').click();
      expect(again.documentText()).toContain('The Court heard fom the claimant.');
      expect(again.documentText()).not.toContain('The Court heard from the claimant.');
    });

    it("restores the Judge's wording over the caseworker's edits", async () => {
      app = await caseworkerReviewing(await judgesOrder({ edit: () => writeInPreview('The claim is adjourned.') }));
      const page = await openReview(app);
      changeGeneratedWording('Wording the caseworker rewrote');
      writeInPreview('The claimant may apply to restore the claim.');

      control<HTMLButtonElement>('#restore-judge-wording').click();

      const wording = page.documentText();
      expect(wording).toContain('The claim is adjourned.');
      expect(wording).not.toContain('Wording the caseworker rewrote');
      expect(wording).not.toContain('The claimant may apply to restore the claim.');
    });

    it("refuses a page left open for one order once another order's review is opened, keeping that review", async () => {
      app = await caseworkerReviewing();
      const first = await openReview(app);
      writeInPreview('Wording meant for the first order.');
      const firstBody = first.body('ISSUE');
      // In another tab the caseworker opens the review of a second order on the case.
      startWithOrder({ id: 'second-order', version: 1 });
      await app.get(`${BASE}?orderId=second-order&taskId=task-2`);

      const refused = await app.post(REVIEW, firstBody);

      expect(refused.status).toBe(409);
      expect(parse(refused.text).querySelector('[data-refusal]')?.textContent).toContain(
        'You opened the review of another order on this case after this page'
      );
      const second = await openPage((await app.get(REVIEW)).text);
      expect(second.documentText()).not.toContain('Wording meant for the first order.');
      expect(Object.fromEntries(second.body()).reviewOrderId).toBe('second-order');
      expect(submittedReviews()).toEqual([]);
    });

    it('takes an order whose wording outgrows an ordinary form', async () => {
      app = await caseworkerReviewing();
      const page = await openReview(app);
      writeInPreview('The claimant may apply to restore the claim. '.repeat(3000));

      expect((await app.post(REVIEW, page.body('ISSUE'))).location).toBe(RECORD);
    });

    it('does not go on to issue an order whose wording the page did not send, as when its script did not load', async () => {
      app = await caseworkerReviewing();
      const page = await openReview(app);
      const body = page.body('ISSUE');
      body.set('orderDocument', '');

      const refused = await app.post(REVIEW, body);

      expect(refused.status).toBe(400);
      expect(errors(refused.text)).toEqual([NO_WORDING]);
      expect((await app.get(CHECK_YOUR_ANSWERS)).location).toBe(REVIEW);
      expect(submittedReviews()).toEqual([]);
    });

    it('returns the order to the judge with the query, submitting the event the introduction started', async () => {
      app = await caseworkerReviewing();
      const page = await openReview(app);
      check('send-query', 'yes');
      type('query-to-judge', 'Which defendant does paragraph 2 mean?');

      const returned = await app.post(REVIEW, page.body('RETURN_TO_JUDGE'));

      expect(returned.location).toBe(`${BASE}/confirmed`);
      expect(submittedReviews()).toEqual([
        {
          action: 'RETURN_TO_JUDGE',
          orderId: 'order-awaiting-review',
          version: 3,
          taskId: 'task-1',
          queryToJudge: 'Which defendant does paragraph 2 mean?',
        },
      ]);
      expect(submittedEventTokens()).toEqual(['event-token-1']);
      const confirmation = parse((await app.get(`${BASE}/confirmed`)).text);
      expect(confirmation.querySelector('.govuk-panel__title')?.textContent?.trim()).toBe('Referred to Judge');
      expect(confirmation.querySelector('.govuk-panel__body')?.textContent).toContain(
        'Example Housing vs Alex Example'
      );
      const close = confirmation.querySelector<HTMLAnchorElement>('a.govuk-button');
      expect(close?.textContent?.trim()).toBe('Close and return to case summary');
      expect(close?.href).toBe(MANAGE_CASE_URL);
    });

    it('does not return the order to the judge without a query', async () => {
      app = await caseworkerReviewing();
      await app.get(INTRO);

      const empty = await app.post(REVIEW, form({ 'send-query': 'yes', action: 'RETURN_TO_JUDGE' }));

      expect(empty.status).toBe(400);
      expect(errors(empty.text)).toEqual(['Enter your query for the Judge']);
      expect(submittedReviews()).toEqual([]);
    });

    it('returns the order to the judge with a query of 30,000 characters, as typed', async () => {
      app = await caseworkerReviewing();
      const page = await openReview(app);
      const query = 'Which defendant; paragraph 2 & "costs" (£250)?\n'.repeat(700).slice(0, 30000);
      check('send-query', 'yes');
      type('query-to-judge', query);

      const returned = await app.post(REVIEW, page.body('RETURN_TO_JUDGE'));

      expect(returned.location).toBe(`${BASE}/confirmed`);
      expect(submittedReviews()).toMatchObject([{ action: 'RETURN_TO_JUDGE', queryToJudge: query }]);
    });

    it('does not return the order to the judge with a query of more than 30,000 characters', async () => {
      app = await caseworkerReviewing();
      await app.get(INTRO);

      const tooLong = await app.post(
        REVIEW,
        form({ 'send-query': 'yes', 'query-to-judge': 'a'.repeat(30001), action: 'RETURN_TO_JUDGE' })
      );

      expect(tooLong.status).toBe(400);
      expect(errors(tooLong.text)).toEqual(['Your query for the Judge must be 30,000 characters or less']);
      expect(submittedReviews()).toEqual([]);
    });

    it('cancels the review, keeping nothing, and returns the caseworker to the case', async () => {
      app = await caseworkerReviewing();
      await issueFromReview(app);

      const cancelled = await app.get(`${BASE}/cancel`);

      expect(cancelled.location).toBe(MANAGE_CASE_URL);
      expect((await app.get(RECORD)).location).toBe(BASE);
      expect(submittedReviews()).toEqual([]);
    });
  });

  describe('what a free-form order does', () => {
    const freeFormOrder = () =>
      judgesOrder({
        tab: 'tab-free-form',
        edit: () => {
          check('transfer-enforcement', 'yes');
          writeInPreview('Possession of the property on or before 4 December 2026.');
        },
      });

    beforeEach(async () => {
      app = await caseworkerReviewing(await freeFormOrder());
      await issueFromReview(app);
    });

    it('asks what the order does, and the details of what it does', async () => {
      expect(errors((await app.post(RECORD, recordAnswers())).text)).toEqual(['Select what the order does']);

      const outright = await app.post(RECORD, recordAnswers({ 'order-does': 'outright' }));
      expect(errors(outright.text)).toEqual([
        'Select when possession is ordered',
        'Select the grounds possession is ordered on',
        'Select if the order transfers enforcement to the High Court',
      ]);
      // What was answered is kept.
      expect(parse(outright.text).querySelector<HTMLInputElement>('#order-does')?.checked).toBe(true);

      const noDate = await app.post(
        RECORD,
        recordAnswers({ 'order-does': 'suspended', ...dateFields('suspended-date', '31/2/') })
      );
      expect(errors(noDate.text)).toContain('Enter a real date possession is ordered by');
      expect(parse(noDate.text).querySelector<HTMLInputElement>('#suspended-date-month')?.value).toBe('2');
      // Suspended possession asks only for the date, with no condition or warrant question.
      expect(
        parse(noDate.text).querySelector('[name="suspended-condition"], [name="suspended-warrant-on-notice"]')
      ).toBeNull();
      const suspended = await app.post(
        RECORD,
        recordAnswers({ 'order-does': 'suspended', ...dateFields('suspended-date', '1/2/2099') })
      );
      expect(errors(suspended.text)).not.toContain('Select if the condition is money or non-money');

      const generally = await app.post(
        RECORD,
        recordAnswers({ 'order-does': 'adjournment', adjournment: 'generally' })
      );
      expect(generally.location).toBe(CHECK_YOUR_ANSWERS);
      expect((await app.post(RECORD, recordAnswers({ action: 'previous' }))).location).toBe(REVIEW);
    });

    it('lists what the order does to check, and issues it with what pcs-api records, leaving the wording as the judge wrote it', async () => {
      // A free-form order's money judgments are recorded from nothing, against all the defendants by default.
      expect((await app.post(RECORD, without('has-money-judgments'))).text).toContain(
        'Add the money judgments the order makes, or select that it makes none'
      );
      const add = await app.post(RECORD, recordAnswers({ action: 'add-judgment' }));
      expect(add.location).toBe(`${RECORD}#judgment-1`);
      const judgments = parse((await app.get(RECORD)).text);
      // The claimant is listed first, then the defendant; a judgment still to fill in starts open.
      expect(judgments.querySelector<HTMLDetailsElement>('#judgment-1')?.open).toBe(true);
      expect(judgments.querySelector<HTMLInputElement>('#judgment-1-debtors')?.checked).toBe(false);
      expect(judgments.querySelector<HTMLInputElement>('#judgment-1-debtors-2')?.checked).toBe(true);
      expect(judgments.querySelector('#has-money-judgments')).toBeNull();

      // A judgment with no amount is the amounts' error together, not any one of them.
      const missingAmounts = parse(
        (
          await app.post(
            RECORD,
            recordAnswers({
              'judgment-1-debtors': 'defendant-id',
              'judgment-1-creditors': 'claimant-id',
              action: 'continue',
            })
          )
        ).text
      );
      expect(missingAmounts.querySelector('.govuk-error-summary a[href="#judgment-1-amounts"]')).not.toBeNull();
      expect(missingAmounts.querySelector('#judgment-1-amounts-error')?.textContent).toContain(
        'Enter at least one amount for money judgment 1'
      );
      expect(missingAmounts.querySelector('#judgment-1-arrears-error')).toBeNull();

      const recorded = await app.post(
        RECORD,
        recordAnswers({
          'order-does': 'outright',
          'outright-possession': 'by',
          ...dateFields('outright-date', '4/12/2026'),
          'outright-grounds': 'mandatory',
          'outright-grounds-details': ' Ground 8 ',
          'outright-transfer': 'no',
          'final-order': 'yes',
          costs: 'DEFENDANT_PAYS_FIXED',
          'judgment-1-debtors': 'defendant-id',
          'judgment-1-creditors': 'claimant-id',
          'judgment-1-arrears': '2,450',
          'judgment-1-costs': '355',
          'judgment-1-instalment-amount': '50',
          'judgment-1-instalment-frequency': 'MONTHLY',
          ...dateFields('judgment-1-first-instalment-date', '1/1/2027'),
        })
      );
      expect(recorded.location).toBe(CHECK_YOUR_ANSWERS);

      const page = parse((await app.get(CHECK_YOUR_ANSWERS)).text);
      const rows = [...page.querySelectorAll('#order-details-answers .govuk-summary-list__row')].map(row => [
        row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__value')?.textContent?.trim(),
      ]);
      expect(rows).toEqual([
        ['What does the order do?', 'Outright possession'],
        ['Possession', 'On or before 4 December 2026'],
        ['Grounds', 'Mandatory'],
        ['Details of the grounds', 'Ground 8'],
        ['Transfer to the High Court for enforcement', 'No'],
      ]);
      // Recorded, the judgment is summed up and shut.
      const again = parse((await app.get(RECORD)).text);
      expect(again.querySelector<HTMLDetailsElement>('#judgment-1')?.open).toBe(false);
      expect(again.querySelector('#judgment-1 [data-judgment-summary]')?.textContent).toBe(
        'Defendant 1: Alex Example to pay Claimant 1: Example Housing £2,805.00'
      );
      expect(again.querySelector<HTMLInputElement>('#judgment-1-first-instalment-date-year')?.value).toBe('2027');

      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as {
        issue: {
          claimOutcome: unknown;
          finalOrder: boolean;
          enforcementTransferred: boolean;
          costs: string;
          moneyJudgments: unknown[];
          order: { orderType: string; html: string };
        };
      }[];
      expect(review.issue.costs).toBe('DEFENDANT_PAYS_FIXED');
      expect(review.issue.moneyJudgments).toEqual([
        {
          arrears: 2450,
          costs: 355,
          instalmentAmount: 50,
          instalmentFrequency: 'MONTHLY',
          firstInstalmentDate: '2027-01-01',
          suspended: false,
          debtors: ['defendant-id'],
          creditors: ['claimant-id'],
        },
      ]);
      expect(review.issue.claimOutcome).toEqual({
        kind: 'OUTRIGHT_POSSESSION',
        possessionForthwith: false,
        possessionDate: '2026-12-04',
        grounds: 'MANDATORY',
        groundsDetails: 'Ground 8',
      });
      // The reviewer answered No after the judge selected transfer on the original order.
      expect(review.issue.finalOrder).toBe(true);
      expect(review.issue.enforcementTransferred).toBe(false);
      expect(review.issue.order.orderType).toBe('FREE_FORM');
      expect(review.issue.order.html).toContain('Possession of the property on or before 4 December 2026.');
    });

    it('records a High Court transfer when staff answer Yes for an outright order', async () => {
      const recorded = await app.post(
        RECORD,
        recordAnswers({
          'order-does': 'outright',
          'outright-possession': 'forthwith',
          'outright-grounds': 'mandatory',
          'outright-transfer': 'yes',
        })
      );
      expect(recorded.location).toBe(CHECK_YOUR_ANSWERS);
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as { issue: Record<string, unknown> }[];
      expect(review.issue).toMatchObject({ finalOrder: false, enforcementTransferred: true });
    });

    it('omits the transfer answer when staff change the outcome to adjournment', async () => {
      // Going back can leave the earlier outright answer in the form.
      const recorded = await app.post(
        RECORD,
        recordAnswers({
          'order-does': 'adjournment',
          adjournment: 'generally',
          'outright-transfer': 'yes',
          'final-order': 'yes',
        })
      );
      expect(recorded.location).toBe(CHECK_YOUR_ANSWERS);
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as { issue: Record<string, unknown> }[];
      expect(review.issue.finalOrder).toBe(true);
      expect(review.issue).not.toHaveProperty('enforcementTransferred');
    });
  });

  it('does not ask what an order the judge made from its answers does', async () => {
    app = await caseworkerReviewing();
    await issueFromReview(app);

    const page = parse((await app.get(RECORD)).text);
    expect(page.querySelector('#order-details')).toBeNull();
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Record and issue');
    // Beside the questions, the order to issue and the judge's message.
    expect(page.querySelector('#issuing-order')?.textContent).toContain('IT IS ORDERED THAT');
  });

  it("takes the money judgment from the judge's answers for court staff to check, and issues it as they leave it", async () => {
    app = await caseworkerReviewing(
      await judgesOrder({
        edit: () => {
          check('outright-options', 'money-judgment');
          check('outright-mj-sections', 'arrears');
          type('outright-mj-arrears', '400');
          type('outright-mj-interest', '45');
        },
      })
    );
    await issueFromReview(app);

    const judgments = parse((await app.get(RECORD)).text);
    // Summed up a row each, shut until court staff open one to change it.
    expect(judgments.querySelector<HTMLDetailsElement>('#judgment-1')?.open).toBe(false);
    expect(judgments.querySelector('#judgment-1 [data-judgment-summary]')?.textContent).toBe(
      'Defendant 1: Alex Example to pay Claimant 1: Example Housing £445.00'
    );
    expect(judgments.querySelector<HTMLInputElement>('#judgment-1-arrears')?.value).toBe('400');
    expect(judgments.querySelector<HTMLInputElement>('#judgment-1-other-amount')?.value).toBe('45');
    // Against the defendant, listed after the claimant, in favour of the claimant.
    expect(judgments.querySelector<HTMLInputElement>('#judgment-1-debtors-2')?.checked).toBe(true);
    expect(judgments.querySelector<HTMLInputElement>('#judgment-1-creditors')?.checked).toBe(true);
    // Leaving the page for the review does not make them court staff's, so a change to the judge's answers changes them.
    expect((await app.post(RECORD, form({ action: 'previous' }))).location).toBe(REVIEW);

    // Court staff split it: the arrears stay with the defendant, and the claimant pays the defendant's costs.
    const first = {
      costs: 'CLAIMANT_PAYS_SUMMARY',
      'judgment-1-debtors': 'defendant-id',
      'judgment-1-creditors': 'claimant-id',
      'judgment-1-arrears': '400',
      'judgment-1-other-amount': '45',
    };
    const add = await app.post(RECORD, recordAnswers({ ...first, action: 'add-judgment' }));
    expect(add.location).toBe(`${RECORD}#judgment-2`);
    const saved = await app.post(
      RECORD,
      recordAnswers({
        ...first,
        'judgment-2-debtors': 'claimant-id',
        'judgment-2-creditors': 'defendant-id',
        'judgment-2-costs': '120',
      })
    );
    expect(saved.location).toBe(CHECK_YOUR_ANSWERS);

    const answers = parse((await app.get(CHECK_YOUR_ANSWERS)).text);
    expect(
      [...answers.querySelectorAll('#money-judgments-answers .govuk-summary-list__value')].map(value =>
        value.textContent?.trim()
      )
    ).toEqual([
      "Claimant pays the defendant's summarily assessed costs",
      'Yes',
      'Paid by: Defendant 1: Alex ExamplePaid to: Claimant 1: Example HousingArrears: £400.00Interest or other sum: £45.00',
      'Paid by: Claimant 1: Example HousingPaid to: Defendant 1: Alex ExampleCosts: £120.00',
    ]);
    await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
    const [review] = submittedReviews() as { issue: { costs: string; moneyJudgments: unknown[] } }[];
    expect(review.issue.costs).toBe('CLAIMANT_PAYS_SUMMARY');
    expect(review.issue.moneyJudgments).toEqual([
      { arrears: 400, otherAmount: 45, suspended: false, debtors: ['defendant-id'], creditors: ['claimant-id'] },
      { costs: 120, suspended: false, debtors: ['claimant-id'], creditors: ['defendant-id'] },
    ]);
  });

  it('removes a money judgment, asking again whether the order makes any once none are left', async () => {
    app = await caseworkerReviewing();
    await issueFromReview(app);
    await app.post(RECORD, recordAnswers({ action: 'add-judgment' }));

    const removed = await app.post(RECORD, recordAnswers({ 'judgment-1-arrears': '10', action: 'remove-judgment-1' }));

    expect(removed.location).toBe(`${RECORD}#money-judgments`);
    const page = parse((await app.get(RECORD)).text);
    expect(page.querySelector('#judgment-1')).toBeNull();
    expect(page.querySelector<HTMLInputElement>('#has-money-judgments')?.checked).toBe(false);
  });

  describe('review dates', () => {
    beforeEach(async () => {
      app = await caseworkerReviewing();
      await issueFromReview(app);
    });

    it('asks for review dates or that there are none, then for a real date, a reason and a description of each', async () => {
      const unanswered = await app.post(RECORD, without('has-review-dates'));
      expect(errors(unanswered.text)).toEqual(['Add the review dates the order needs, or select that it needs none']);

      expect((await app.post(RECORD, recordAnswers({ action: 'add-review-date' }))).location).toBe(
        `${RECORD}#review-date-1`
      );
      const incomplete = await app.post(
        RECORD,
        recordAnswers({
          ...dateFields('review-date-1-date', '31/2/2027'),
          'review-date-1-description': 'x'.repeat(501),
        })
      );

      expect(errors(incomplete.text)).toEqual([
        'Date of review 1 must be a real date',
        'Select the reason for review 1',
        'The description of review 1 must be 500 characters or less',
      ]);
      // In a table, a row each, each field with its own label.
      const page = parse(incomplete.text);
      expect(page.querySelector<HTMLInputElement>('#review-date-1-date-day')?.value).toBe('31');
      expect(page.querySelector('#review-date-1')?.getAttribute('aria-label')).toBe('Review date 1');
      expect(page.querySelector('#has-review-dates')).toBeNull();
    });

    it('adds review dates one after another, up to 10', async () => {
      const reviewDate = (n: number) => ({
        ...dateFields(`review-date-${n}-date`, '15/1/2027'),
        [`review-date-${n}-reason`]: 'GENERAL_ORDER',
        [`review-date-${n}-description`]: `Review ${n}`,
      });
      let answers: Record<string, string> = {};
      for (let n = 1; n <= 11; n++) {
        await app.post(RECORD, recordAnswers({ ...answers, action: 'add-review-date' }));
        answers = { ...answers, ...reviewDate(n) };
      }

      const page = parse((await app.get(RECORD)).text);

      expect(page.querySelectorAll('.pcs-review-date')).toHaveLength(10);
      expect(page.querySelector<HTMLInputElement>('#review-date-10-description')?.value).toBe('Review 10');
      expect(page.querySelector('button[value="add-review-date"]')).toBeNull();
      expect(page.body.textContent).toContain('You can add up to 10 review dates.');
    });

    it('removes a review date, keeping the others as they were last typed', async () => {
      await app.post(RECORD, recordAnswers({ action: 'add-review-date' }));
      await app.post(RECORD, recordAnswers({ action: 'add-review-date' }));

      const removing = await app.post(
        RECORD,
        recordAnswers({
          'review-date-1-description': 'Check the stay',
          'review-date-2-description': 'Check compliance',
          action: 'remove-review-date-1',
        })
      );

      expect(removing.location).toBe(`${RECORD}#review-dates`);
      const page = parse((await app.get(RECORD)).text);
      expect(page.querySelectorAll('.pcs-review-date')).toHaveLength(1);
      expect(page.querySelector<HTMLInputElement>('#review-date-1-description')?.value).toBe('Check compliance');
    });
  });

  describe('service and seal', () => {
    beforeEach(async () => {
      app = await caseworkerReviewing();
      await issueFromReview(app);
    });

    it('asks who to serve the order on with no answer chosen, under the County Court seal, without permission for restitution, unless changed', async () => {
      const page = parse((await app.get(RECORD)).text);

      expect(page.querySelector<HTMLInputElement>('input[name="restitution-permission"][value="no"]')?.checked).toBe(
        true
      );
      expect(page.querySelector('#final-order-hint')?.textContent?.trim()).toBe(
        'Select Yes if this order brings the main claim, a general application, counterclaim or enforcement action to an end. The whole case does not need to be concluded.'
      );
      expect(page.querySelector<HTMLInputElement>('input[name="serve-all-parties"]:checked')).toBeNull();
      expect(page.querySelector('#serve-all-parties-hint')?.textContent?.trim()).toBe(
        'If you select No, only the parties you select, court staff and judges will see this order on the case. If you are not sure, go back to the review and send a query to the Judge.'
      );
      expect(page.querySelector<HTMLInputElement>('input[name="seal"][value="COUNTY_COURT"]')?.checked).toBe(true);
      expect(page.querySelector<HTMLInputElement>('input[name="next-steps"]')?.checked).toBe(false);
      expect(page.querySelector<HTMLInputElement>('input[name="final-order"]:checked')).toBeNull();
      expect(page.querySelector('#next-steps-item-hint')?.textContent?.trim()).toBe(
        'You must complete all outstanding tasks before issuing this order and serving it on the parties'
      );
      // The parties to serve, in claim order.
      expect(
        [...page.querySelectorAll('input[name="parties-to-serve"]')].map(input =>
          page.querySelector(`label[for="${input.id}"]`)?.textContent?.trim()
        )
      ).toEqual(['Claimant 1: Example Housing', 'Defendant 1: Alex Example']);
    });

    it('asks every question, and who to serve when not all parties are served', async () => {
      const unanswered = await app.post(
        RECORD,
        form({ costs: 'NONE', 'has-money-judgments': 'no', 'has-review-dates': 'no', 'serve-all-parties': 'no' })
      );

      expect(errors(unanswered.text)).toEqual([
        'Confirm all the next steps for court staff have been completed',
        'Select if this order finally resolves any part of the case',
        'Select if permission has been given to issue a warrant or writ of restitution',
        'Select who to serve the order on',
        'Select which seal this order should have',
      ]);
    });

    it('does not go on until court staff say whether the order is served on all parties', async () => {
      const unanswered = await app.post(RECORD, without('serve-all-parties'));

      expect(errors(unanswered.text)).toEqual(['Select if this order should be served on all parties']);
      // An order with neither statement may still be served on only some parties.
      const some = await app.post(
        RECORD,
        recordAnswers({ 'serve-all-parties': 'no', 'parties-to-serve': 'defendant-id' })
      );
      expect(some.location).toBe(CHECK_YOUR_ANSWERS);
    });

    it('does not go on until court staff confirm they have completed the next steps', async () => {
      const outstanding = await app.post(RECORD, without('next-steps'));

      expect(errors(outstanding.text)).toEqual(['Confirm all the next steps for court staff have been completed']);
    });
  });

  describe('the parts a final order resolves', () => {
    const MAIN_CLAIM = { kind: 'MAIN_CLAIM', id: 'claim-id', label: 'Main claim' };
    const GA1 = { kind: 'GENERAL_APPLICATION', id: 'gen-app-1', label: 'General application GA1 - Defendant 1' };
    const GA2 = { kind: 'GENERAL_APPLICATION', id: 'gen-app-2', label: 'General application GA2 - Claimant 1' };
    const COUNTERCLAIM = { kind: 'COUNTERCLAIM', id: 'counterclaim-id', label: 'Counterclaim CC1 - Defendant 1' };

    const reviewing = async (liveParts: (typeof MAIN_CLAIM)[]) => {
      app = await caseworkerReviewing(undefined, undefined, liveParts);
      await issueFromReview(app);
    };
    const issued = async () => {
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      return (submittedReviews()[0] as { issue: Record<string, unknown> }).issue;
    };
    /** The lines of a check your answers row, if it is shown. */
    const answerRow = async (key: string) =>
      [...parse((await app.get(CHECK_YOUR_ANSWERS)).text).querySelectorAll('.govuk-summary-list__row')]
        .find(row => row.querySelector('.govuk-summary-list__key')?.textContent?.trim() === key)
        ?.querySelector('.pcs-preserve-lines')
        ?.innerHTML.split('<br>');

    it('asks which live parts when there are several, and issues the chosen ones by kind and id', async () => {
      await reviewing([MAIN_CLAIM, GA1, GA2, COUNTERCLAIM]);
      const page = parse((await app.get(RECORD)).text);
      expect(
        [...page.querySelectorAll('#conditional-final-order input[name="final-parts"]')].map(input =>
          page.querySelector(`label[for="${input.id}"]`)?.textContent?.trim()
        )
      ).toEqual([MAIN_CLAIM.label, GA1.label, GA2.label, COUNTERCLAIM.label]);

      const unchosen = await app.post(RECORD, recordAnswers({ 'final-order': 'yes' }));
      expect(errors(unchosen.text)).toEqual(['Select which parts of the claim the final order refers to']);
      expect(parse(unchosen.text).querySelector<HTMLInputElement>('#final-order')?.checked).toBe(true);

      const chosen = {
        'final-order': 'yes',
        'final-parts': ['GENERAL_APPLICATION:gen-app-2', 'COUNTERCLAIM:counterclaim-id'],
      };
      expect((await app.post(RECORD, recordAnswers(chosen))).location).toBe(CHECK_YOUR_ANSWERS);
      expect(await answerRow('Which parts of the claim does the final order refer to?')).toEqual([
        GA2.label,
        COUNTERCLAIM.label,
      ]);
      // Changing the answer shows the parts chosen.
      const change = parse((await app.get(RECORD)).text);
      expect(
        [...change.querySelectorAll<HTMLInputElement>('input[name="final-parts"]:checked')].map(input => input.value)
      ).toEqual(chosen['final-parts']);

      expect(await issued()).toMatchObject({
        finalOrder: true,
        finalParts: [
          { kind: 'GENERAL_APPLICATION', id: 'gen-app-2' },
          { kind: 'COUNTERCLAIM', id: 'counterclaim-id' },
        ],
      });
    });

    it('issues an order changed from Yes to No as resolving no parts', async () => {
      await reviewing([MAIN_CLAIM, GA1]);
      await app.post(RECORD, recordAnswers({ 'final-order': 'yes', 'final-parts': 'MAIN_CLAIM:claim-id' }));
      // The hidden checkboxes are still posted.
      await app.post(RECORD, recordAnswers({ 'final-order': 'no', 'final-parts': 'MAIN_CLAIM:claim-id' }));

      expect(await answerRow('Which parts of the claim does the final order refer to?')).toBeUndefined();
      expect(await issued()).toMatchObject({ finalOrder: false, finalParts: [] });
    });

    it('does not ask about the only live part, which a final order resolves', async () => {
      await reviewing([MAIN_CLAIM]);
      expect(parse((await app.get(RECORD)).text).querySelector('input[name="final-parts"]')).toBeNull();

      await app.post(RECORD, recordAnswers({ 'final-order': 'yes' }));

      expect(await answerRow('Which parts of the claim does the final order refer to?')).toEqual(['Main claim']);
      expect(await issued()).toMatchObject({ finalParts: [{ kind: 'MAIN_CLAIM', id: 'claim-id' }] });
    });

    it('keeps the answers from a review opened before the API supplied open parts', async () => {
      app = await caseworkerReviewing();
      startWithLiveParts();
      await issueFromReview(app);
      startWithLiveParts([MAIN_CLAIM, GA1]);

      const oldForm = await app.post(RECORD, recordAnswers({ 'final-order': 'yes', seal: 'HIGH_COURT' }));
      expect(oldForm.location).toBe(RECORD);
      const refreshed = parse((await app.get(RECORD)).text);
      expect(refreshed.querySelectorAll('input[name="final-parts"]')).toHaveLength(2);
      expect(refreshed.querySelector<HTMLInputElement>('input[value="HIGH_COURT"]')?.checked).toBe(true);
      expect((await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }))).location).toBe(RECORD);
      expect(submittedReviews()).toHaveLength(0);
    });

    it('does not issue a final order when no part of the case is live, or with a part that is not', async () => {
      await reviewing([]);
      expect(errors((await app.post(RECORD, recordAnswers({ 'final-order': 'yes' }))).text)).toEqual([
        'There are no open parts of the case for this order to finally resolve. Select No, or return the order to the Judge',
      ]);
      await app.close();

      await reviewing([MAIN_CLAIM, GA1]);
      const tampered = await app.post(
        RECORD,
        recordAnswers({ 'final-order': 'yes', 'final-parts': 'MAIN_CLAIM:other' })
      );
      expect(errors(tampered.text)).toEqual(['Select which parts of the claim the final order refers to']);
      // A part that closed since the review opened: pcs-api refuses it, and nothing is issued.
      await app.post(RECORD, recordAnswers({ 'final-order': 'yes', 'final-parts': 'GENERAL_APPLICATION:gen-app-1' }));
      const stale = 'A part of the case you selected is no longer open. Reload the order and choose the parts again';
      startWithLiveParts([MAIN_CLAIM]);
      refuseNextEvent(stale);
      const refused = await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      expect(errors(refused.text)).toEqual([stale]);
      expect(parse(refused.text).querySelector('input[name="final-order"]:checked')).toBeNull();
      expect((await app.get(CHECK_YOUR_ANSWERS)).location).toBe(RECORD);
      await app.post(RECORD, recordAnswers({ 'final-order': 'yes' }));
      expect(await answerRow('Which parts of the claim does the final order refer to?')).toEqual(['Main claim']);
    });
  });

  describe('check your answers', () => {
    beforeEach(async () => {
      app = await caseworkerReviewing();
      await issueFromReview(app);
    });

    it('shows the answers beside the order, each with a change link to its section of the record page', async () => {
      await app.post(
        RECORD,
        recordAnswers({ 'serve-all-parties': 'no', 'parties-to-serve': 'defendant-id', seal: 'HIGH_COURT' })
      );

      const page = parse((await app.get(CHECK_YOUR_ANSWERS)).text);
      expect(page.querySelector('button[value="continue"]')?.textContent?.trim()).toBe('Issue order');
      expect(page.querySelector('#issuing-order')?.textContent).toContain('IT IS ORDERED THAT');
      const rows = [...page.querySelectorAll('[id$="-answers"] .govuk-summary-list__row')].map(row => [
        row.querySelector('.govuk-summary-list__key')?.textContent?.trim(),
        row.querySelector('.govuk-summary-list__value')?.textContent?.trim(),
      ]);
      expect(rows).toEqual([
        ['What does the order say about costs?', 'The order says nothing about costs'],
        ['Does the order make a money judgment?', 'No'],
        ['Review dates', 'None'],
        ['Next steps for court staff completed', 'Yes'],
        ['Does this order finally resolve any part of the case?', 'No'],
        ['Has permission been given to issue a warrant/writ of restitution?', 'No'],
        ['Should this order be served on all parties?', 'No'],
        ['Who should the order be served on?', 'Defendant 1: Alex Example'],
        ['Which seal should this order have?', 'High Court seal'],
      ]);

      const changeSeal = [...page.querySelectorAll<HTMLAnchorElement>('.govuk-summary-list__actions a')].at(-1)!;
      expect(changeSeal.getAttribute('href')).toBe(`${RECORD}#service`);
      const changed = await app.post(RECORD, recordAnswers({ seal: 'COUNTY_COURT' }));
      expect(changed.location).toBe(CHECK_YOUR_ANSWERS);
      expect((await app.post(CHECK_YOUR_ANSWERS, form({ action: 'previous' }))).location).toBe(RECORD);
    });

    it("issues the order with the caseworker's changes and answers, submitting the event that opening the review started", async () => {
      const page = await openPage((await app.get(REVIEW)).text);
      const deadline = document.querySelector('#order-editor [data-generated-text$=":deadline"]');
      expect(deadline?.textContent).toBe('immediately');
      expect(deadline?.getAttribute('contenteditable')).toBe('false');
      writeInPreview('The claimant may apply to restore the claim.');
      const body = page.body('ISSUE');
      const orderDocument = body.get('orderDocument')!;
      // The review does not accept changes to the judge's structured answers.
      body.set('orderType', 'ADJOURNMENT');
      body.set('outright-possession', 'by');
      body.set('defendant-defendant-id-attendance', 'litigant-in-person');
      expect((await app.post(REVIEW, body)).location).toBe(RECORD);
      const submittedOrder = await plainOrder!;
      await app.post(RECORD, recordAnswers({ action: 'add-review-date' }));
      await app.post(
        RECORD,
        recordAnswers({
          ...dateFields('review-date-1-date', '5/3/2027'),
          'review-date-1-reason': 'UNLESS_ORDER',
          'review-date-1-description': ' Check compliance ',
          'final-order': 'yes',
          'restitution-permission': 'yes',
        })
      );

      const submitted = await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));

      expect(submitted.location).toBe(`${BASE}/confirmed`);
      expect(submittedReviews()).toEqual([
        {
          action: 'ISSUE',
          orderId: 'order-awaiting-review',
          version: 3,
          taskId: 'task-1',
          issue: {
            order: {
              orderType: submittedOrder.orderType,
              formData: submittedOrder.formData,
              docweaveSnapshot: JSON.parse(Buffer.from(orderDocument, 'base64url').toString('utf8')),
              html: expect.stringContaining('The claimant may apply to restore the claim.'),
              applicationDecisions: [],
            },
            claimOutcome: expect.objectContaining({ kind: expect.any(String) }),
            reviewDates: [{ date: '2027-03-05', reason: 'UNLESS_ORDER', description: 'Check compliance' }],
            moneyJudgments: [],
            restitutionPermitted: true,
            finalOrder: true,
            finalParts: [{ kind: 'MAIN_CLAIM', id: 'claim-id' }],
            nextStepsComplete: true,
            serveAllParties: true,
            partiesToServe: [],
            seal: 'COUNTY_COURT',
          },
        },
      ]);
      const { html } = (submittedReviews()[0] as { issue: { order: { html: string } } }).issue.order;
      expect(html).toContain('The claimant may apply to restore the claim.');
      expect(submittedEventTokens()).toEqual(['event-token-1']);

      const confirmation = parse((await app.get(`${BASE}/confirmed`)).text);
      expect(confirmation.querySelector('.govuk-panel__title')?.textContent?.trim()).toBe('Order issued');
      expect(submittedReviews()).toHaveLength(1);
      // The review is over: its pages start again from opening it.
      expect((await app.get(REVIEW)).location).toBe(BASE);
    });

    it('shows why pcs-api refused the review', async () => {
      await app.post(RECORD, recordAnswers());
      refuseNextEvent('The order has been updated by another user. Reload it and try again');

      const refused = await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));

      expect(refused.status).toBe(422);
      expect(errors(refused.text)).toEqual(['The order has been updated by another user. Reload it and try again']);
    });
  });

  describe('what court staff check before choosing who to serve', () => {
    const MIXED = [
      { ...APPLICATIONS[0], withoutNotice: 'YES' },
      { ...APPLICATIONS[1], withoutNotice: 'NO' },
      {
        ...APPLICATIONS[1],
        id: 'gen-app-3',
        reference: 'GA3',
        withoutNotice: null,
        draftOrderWording: '<p>The hearing is adjourned.</p>',
      },
    ];

    function summary(html: string): string[][] {
      return [...parse(html).querySelectorAll('#issue-summary .govuk-summary-list__row')].map(row => [
        row.querySelector('.govuk-summary-list__key')!.textContent!.trim(),
        ...row
          .querySelector('.govuk-summary-list__value span')!
          .innerHTML.split('<br>')
          .map(line => line.trim()),
      ]);
    }

    it("shows the judge's structured answers and the edited order to issue", async () => {
      const judgeDate = futureDate(20);
      app = await caseworkerReviewing(
        await judgesOrder({
          applications: MIXED,
          staffMessage: 'Serve the defendant by hand',
          decide: () => {
            check('app-gen-app-1-decision', 'freeform');
            check('app-gen-app-2-decision', 'dismiss');
            check('app-gen-app-3-decision', 'applicant-wording');
            check('order-notice', 'without-notice');
            typeDate('without-notice-by', judgeDate.day, judgeDate.month, judgeDate.year);
          },
          edit: () => writeInPreview("The claimant's application is granted."),
        }),
        MIXED
      );
      const review = await openReview(app);
      expect(document.querySelector('[id$="-notice-request"]')).toBeNull();
      expect(control<HTMLButtonElement>('button[value="ISSUE"]').textContent?.trim()).toBe('Continue');

      expect(document.querySelector('[name="without-notice-by-day"]')).toBeNull();
      writeInPreview('The claimant’s application is granted.');
      expect((await app.post(REVIEW, review.body('ISSUE'))).location).toBe(RECORD);

      const asDate = ({ day, month, year }: { day: string; month: string; year: string }) =>
        new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
      const expected = [
        ['Order made', 'At the hearing on 13 October 2026 at 10:00am'],
        ['Statement selected', 'Order without notice'],
        ['Apply-by date entered', asDate(judgeDate)],
        [
          'Applications this order decides',
          'GA1: Something else – Freeform – Without notice requested',
          'GA2: Adjourn the hearing – Dismissed – Without notice not requested',
          "GA3: Adjourn the hearing – Use the applicant's wording – Notice request not recorded",
        ],
        ['Message from the Judge', 'Serve the defendant by hand'],
      ];
      const proceed = (await app.get(RECORD)).text;
      expect(summary(proceed)).toEqual(expected);
      const issuing = parse(proceed).querySelector('#issuing-order');
      expect(issuing?.textContent).toContain(asDate(judgeDate));
      expect(issuing?.textContent).toContain('The claimant’s application is granted.');

      // Without notice, the order may still be served on every party.
      expect((await app.post(RECORD, recordAnswers())).location).toBe(CHECK_YOUR_ANSWERS);
      const answers = (await app.get(CHECK_YOUR_ANSWERS)).text;
      expect(summary(answers)).toEqual(expected);
      expect(parse(answers).querySelector('#issuing-order')?.textContent).toContain(asDate(judgeDate));
    });

    it('does not take a statement the Judge never recorded to be neither', async () => {
      const order = await (plainOrder ??= judgesOrder());
      const { 'order-notice': _notice, ...legacy } = order.formData;
      app = await caseworkerReviewing({ ...order, formData: legacy });
      await issueFromReview(app);

      expect(summary((await app.get(RECORD)).text)).toEqual([
        ['Order made', 'At the hearing on 13 October 2026 at 10:00am'],
        ['Statement selected', 'Not recorded'],
      ]);
    });
  });
});
