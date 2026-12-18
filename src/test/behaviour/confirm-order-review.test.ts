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

type Order = {
  orderType: string;
  formData: Record<string, unknown>;
  docweaveSnapshot: unknown;
  queryFromCaseworker?: string;
};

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
  applications?: (Record<string, unknown> & { id: string })[]
): Promise<TestApp> {
  return bootApp({ caseworker: true, order: await awaitingReview(order), applications });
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

    it('links the last issued order when pcs-api gives the reviewer one', async () => {
      app = await bootApp({
        caseworker: true,
        order: await awaitingReview(await judgesOrder()),
        lastOrder: {
          id: 'c0c0c0c0-0000-4000-8000-000000000003',
          orderType: 'OUTRIGHT_POSSESSION',
          state: 'ISSUED',
          on: '2026-12-03T09:00:00Z',
          documentId: 'd0d0d0d0-0000-4000-8000-000000000004',
        },
      });
      await openReview(app);

      expect(document.querySelector<HTMLAnchorElement>('#last-order-link')?.href).toContain(
        `/case/${CASE_REFERENCE}/view-documents/d0d0d0d0-0000-4000-8000-000000000004`
      );
      expect(document.querySelector('#last-order-hint')?.textContent).toBe(
        'Outright possession order issued on 3 December 2026'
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

    it("shows the caseworker's query with the judge's answer to it, which takes the place of a staff message", async () => {
      const order = await judgesOrder({ staffMessage: 'Serve this by post.' });
      app = await caseworkerReviewing({
        ...order,
        formData: {
          ...order.formData,
          'query-answer': 'no-change',
          'query-reply': 'Paragraph 2 means both defendants.',
        },
        queryFromCaseworker: 'Which defendant does paragraph 2 mean?',
      });

      await openReview(app);

      expect(document.querySelector('#caseworker-query')?.textContent).toContain(
        'Which defendant does paragraph 2 mean?'
      );
      expect(document.querySelector('#caseworker-query')?.nextElementSibling?.id).toBe('judge-message');
      const answer = document.querySelector('#judge-message')?.textContent;
      expect(answer).toContain('Answer to your query: no change needed.');
      expect(answer).toContain('Paragraph 2 means both defendants.');
      expect(answer).not.toContain('Serve this by post.');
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
        edit: () => writeInPreview('Possession of the property on or before 4 December 2026.'),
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
      // Suspended possession asks for the date and if a warrant needs notice, with no condition question.
      expect(errors(noDate.text)).toContain(
        'Select if the order says an application for a warrant must be made on notice'
      );
      expect(parse(noDate.text).querySelector('[name="suspended-condition"]')).toBeNull();
      const suspended = await app.post(
        RECORD,
        recordAnswers({
          'order-does': 'suspended',
          ...dateFields('suspended-date', '1/2/2099'),
          'suspended-warrant-on-notice': 'yes',
        })
      );
      expect(suspended.location).toBe(CHECK_YOUR_ANSWERS);
      expect(
        parse((await app.get(CHECK_YOUR_ANSWERS)).text).querySelector('#order-details-answers')?.textContent
      ).toContain('Application for a warrant must be made on notice');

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
          'judgment-1-debtors': 'defendant-id',
          'judgment-1-creditors': 'claimant-id',
          'judgment-1-arrears': '2,450',
          'judgment-1-other-amount': '355',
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
          costs?: unknown;
          moneyJudgments: unknown[];
          order: { orderType: string; html: string };
        };
      }[];
      expect(review.issue.costs).toBeUndefined();
      expect(review.issue.moneyJudgments).toEqual([
        {
          arrears: 2450,
          otherAmount: 355,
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
      expect(review.issue.order.orderType).toBe('FREE_FORM');
      expect(review.issue.order.html).toContain('Possession of the property on or before 4 December 2026.');
    });

    const issued = async (answers: Record<string, string>) => {
      expect((await app.post(RECORD, recordAnswers(answers))).location).toBe(CHECK_YOUR_ANSWERS);
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as { issue: { claimOutcome: unknown; highCourtEnforcement: boolean } }[];
      return review.issue;
    };

    it('records how the claim is adjourned', async () => {
      const issue = await issued({ 'order-does': 'adjournment', adjournment: 'generally' });

      expect(issue.claimOutcome).toEqual({ kind: 'ADJOURNED_GENERALLY' });
      expect(issue.highCourtEnforcement).toBe(false);
    });

    it('records that a suspended order says an application for a warrant must be made on notice', async () => {
      const issue = await issued({
        'order-does': 'suspended',
        ...dateFields('suspended-date', '1/2/2099'),
        'suspended-warrant-on-notice': 'yes',
      });

      expect(issue.claimOutcome).toEqual({
        kind: 'SUSPENDED_POSSESSION',
        possessionDate: '2099-02-01',
        warrantOnNotice: true,
      });
    });

    it('records that an outright order transfers enforcement to the High Court', async () => {
      const issue = await issued({
        'order-does': 'outright',
        'outright-possession': 'forthwith',
        'outright-grounds': 'discretionary',
        'outright-transfer': 'yes',
      });

      expect(issue.highCourtEnforcement).toBe(true);
    });
  });

  it("takes court staff's answer over the Judge's on whether an outright order they wrote transfers enforcement", async () => {
    app = await caseworkerReviewing(
      await judgesOrder({
        tab: 'tab-free-form',
        edit: () => {
          writeInPreview('Possession forthwith.');
          check('transfer-enforcement', 'yes');
        },
      })
    );
    await issueFromReview(app);
    await app.post(
      RECORD,
      recordAnswers({
        'order-does': 'outright',
        'outright-possession': 'forthwith',
        'outright-grounds': 'discretionary',
        'outright-transfer': 'no',
      })
    );
    await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));

    const [review] = submittedReviews() as { issue: { highCourtEnforcement: boolean } }[];
    expect(review.issue.highCourtEnforcement).toBe(false);
  });

  it("records a transfer of enforcement to the High Court from the Judge's answers", async () => {
    app = await caseworkerReviewing(await judgesOrder({ edit: () => check('transfer-enforcement', 'yes') }));
    await issueFromReview(app);
    await app.post(RECORD, recordAnswers());
    await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));

    const [review] = submittedReviews() as { issue: { highCourtEnforcement: boolean } }[];
    expect(review.issue.highCourtEnforcement).toBe(true);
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

    // Court staff split it: the arrears stay with the defendant, and the claimant owes the other sum.
    const first = {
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
        'judgment-2-other-amount': '120',
      })
    );
    expect(saved.location).toBe(CHECK_YOUR_ANSWERS);

    const answers = parse((await app.get(CHECK_YOUR_ANSWERS)).text);
    expect(
      [...answers.querySelectorAll('#money-judgments-answers .govuk-summary-list__value')].map(value =>
        value.textContent?.trim()
      )
    ).toEqual([
      'Yes',
      'Paid by: Defendant 1: Alex ExamplePaid to: Claimant 1: Example HousingArrears: £400.00Interest or other sum: £45.00',
      'Paid by: Claimant 1: Example HousingPaid to: Defendant 1: Alex ExampleInterest or other sum: £120.00',
    ]);
    await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
    const [review] = submittedReviews() as { issue: { costs?: unknown; moneyJudgments: unknown[] } }[];
    expect(review.issue.costs).toBeUndefined();
    expect(review.issue.moneyJudgments).toEqual([
      { arrears: 400, otherAmount: 45, suspended: false, debtors: ['defendant-id'], creditors: ['claimant-id'] },
      { otherAmount: 120, suspended: false, debtors: ['claimant-id'], creditors: ['defendant-id'] },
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

    it('starts serving all parties under the County Court seal, without permission for restitution, unless changed', async () => {
      const page = parse((await app.get(RECORD)).text);

      expect(page.querySelector<HTMLInputElement>('input[name="restitution-permission"][value="no"]')?.checked).toBe(
        true
      );
      expect(page.querySelector('#final-order-hint')?.textContent?.trim()).toBe(
        'Select Yes if this order brings the main claim, a general application, counterclaim or enforcement action to an end. The whole case does not need to be concluded.'
      );
      // An outright possession order ends the claim.
      expect(page.querySelector<HTMLInputElement>('input[name="final-order"]:checked')?.value).toBe('yes');
      // With no open application, only the main claim is to select under Yes, and it ends that.
      expect(
        [...page.querySelectorAll<HTMLInputElement>('input[name="resolved"]')].map(({ value, checked }) => ({
          value,
          checked,
        }))
      ).toEqual([{ value: 'main-claim', checked: true }]);
      expect(page.querySelector('#resolved-item-hint')?.textContent?.trim()).toBe(
        'The case will move to All final orders when you issue the order, unless it has a counterclaim.'
      );
      expect(page.querySelector<HTMLInputElement>('input[name="serve-all-parties"]:checked')?.value).toBe('yes');
      expect(page.querySelector('#serve-all-parties-hint')?.textContent?.trim()).toBe(
        'If you select No, only the parties you select, court staff and judges will see this order on the case. If you are not sure, go back to the review and send a query to the Judge.'
      );
      expect(page.querySelector<HTMLInputElement>('input[name="seal"][value="COUNTY_COURT"]')?.checked).toBe(true);
      expect(page.querySelector<HTMLInputElement>('input[name="next-steps"]')?.checked).toBe(false);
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

    it('tells pcs-api the order resolves the main claim only when court staff select it under Yes', async () => {
      const resolvesClaim = async (answers: Record<string, string | string[]>) => {
        await app.post(RECORD, recordAnswers(answers));
        return parse((await app.get(CHECK_YOUR_ANSWERS)).text);
      };

      const selected = await resolvesClaim({ 'final-order': 'yes', resolved: 'main-claim' });
      expect(
        [...selected.querySelectorAll('.govuk-summary-list__row')]
          .find(row => row.textContent?.includes('What does this order finally resolve?'))
          ?.querySelector('.govuk-summary-list__value')
          ?.textContent?.trim()
      ).toBe('The main claim');

      // A browser still posts the main claim after the answer changes to No.
      await resolvesClaim({ 'final-order': 'no', resolved: 'main-claim' });
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as { issue: { resolvesClaim: boolean } }[];
      expect(review.issue.resolvesClaim).toBe(false);
    });

    it('asks what the order finally resolves when court staff answer Yes', async () => {
      const refused = await app.post(RECORD, recordAnswers({ 'final-order': 'yes' }));

      expect(errors(refused.text)).toEqual(['Select what this order finally resolves']);
    });

    it('asks every question, and who to serve when not all parties are served', async () => {
      const unanswered = await app.post(
        RECORD,
        form({ 'has-money-judgments': 'no', 'has-review-dates': 'no', 'serve-all-parties': 'no' })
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

  describe('the applications an order resolves', () => {
    const GA1 = 'General application GA1 - Defendant 1: Alex Example';
    const GA2 = 'General application GA2 - Claimant 1: Example Housing';

    const reviewing = async (decide: () => void, hearings?: { id: number; date: string }[]) => {
      const order = await judgesOrder({ applications: APPLICATIONS, hearings, decide });
      app = await bootApp({
        caseworker: true,
        order: await awaitingReview(order),
        applications: APPLICATIONS,
        hearings,
      });
      await issueFromReview(app);
    };
    const offered = async () => {
      const page = parse((await app.get(RECORD)).text);
      return [...page.querySelectorAll<HTMLInputElement>('input[name="resolved"]:not([value="main-claim"])')].map(
        input => ({
          label: page.querySelector(`label[for="${input.id}"]`)?.textContent?.trim(),
          checked: input.checked,
          disabled: input.disabled,
          hint: [...(page.getElementById(`${input.id}-item-hint`)?.children ?? [])].map(line =>
            line.textContent?.trim()
          ),
        })
      );
    };
    const recorded = async () =>
      [...parse((await app.get(CHECK_YOUR_ANSWERS)).text).querySelectorAll('.govuk-summary-list__row')]
        .find(row => row.textContent?.includes('What does this order finally resolve?'))
        ?.querySelector('.pcs-preserve-lines')
        ?.innerHTML.split('<br>');
    const issuedDecisions = async () => {
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as { issue: { order: { applicationDecisions: unknown[] } } }[];
      return review.issue.order.applicationDecisions;
    };
    const dismissFirst = () => {
      check('app-gen-app-1-decision', 'dismiss');
      check('app-gen-app-2-decision', 'none');
    };

    it("starts with the Judge's decision and lets court staff add an application the wording resolves", async () => {
      await reviewing(dismissFirst);
      expect(await offered()).toEqual([
        {
          label: GA1,
          checked: true,
          disabled: false,
          hint: [
            'Something else: Relief from sanctions · made 19 October 2026',
            'The Judge dismissed this application. Clear it if the order does not resolve it.',
          ],
        },
        {
          label: GA2,
          checked: false,
          disabled: false,
          hint: [
            'Adjourn the hearing · made 21 October 2026',
            "The Judge did not decide this application. Only select it if the order's wording resolves it.",
          ],
        },
      ]);

      // An id not offered is ignored.
      await app.post(
        RECORD,
        recordAnswers({ 'final-order': 'yes', resolved: ['gen-app-1', 'gen-app-2', 'another-case'] })
      );

      expect(await recorded()).toEqual([GA1, GA2]);
      expect((await offered()).map(({ checked }) => checked)).toEqual([true, true]);
      expect(await issuedDecisions()).toEqual([
        { genAppId: 'gen-app-1', decision: 'DISPOSED' },
        { genAppId: 'gen-app-2', decision: 'DISPOSED' },
      ]);
    });

    it('leaves an application open when court staff clear their selection', async () => {
      await reviewing(dismissFirst);
      await app.post(RECORD, recordAnswers({ 'final-order': 'yes', resolved: 'gen-app-2' }));
      await app.post(RECORD, recordAnswers({ 'final-order': 'yes', resolved: 'gen-app-1' }));

      expect(await recorded()).toEqual([GA1]);
      expect(await issuedDecisions()).toEqual([{ genAppId: 'gen-app-1', decision: 'DISPOSED' }]);
    });

    it('leaves open an application the Judge disposed of when court staff clear it', async () => {
      await reviewing(dismissFirst);
      await app.post(RECORD, recordAnswers({ 'final-order': 'yes', resolved: 'gen-app-2' }));

      expect(await recorded()).toEqual([GA2]);
      expect(await issuedDecisions()).toEqual([{ genAppId: 'gen-app-2', decision: 'DISPOSED' }]);
    });

    it('does not offer an application the Judge listed for a hearing, which stays open', async () => {
      await reviewing(() => {
        check('app-gen-app-1-decision', 'none');
        check('app-gen-app-2-decision', 'list');
        check('app-gen-app-2-list-at', '7');
      }, [{ id: 7, date: '2099-01-12T10:00:00' }]);
      expect((await offered()).map(({ label }) => label)).toEqual([GA1]);

      await app.post(RECORD, recordAnswers({ 'final-order': 'yes', resolved: ['main-claim', 'gen-app-2'] }));

      expect(await recorded()).toEqual(['The main claim']);
      expect(await issuedDecisions()).toEqual([{ genAppId: 'gen-app-2', decision: 'LISTED' }]);
    });

    it('starts at Yes when the Judge has decided an application, and resolves none when court staff answer No', async () => {
      await reviewing(dismissFirst);
      const page = parse((await app.get(RECORD)).text);
      expect(page.querySelector<HTMLInputElement>('input[name="final-order"]:checked')?.value).toBe('yes');

      const no = await app.post(RECORD, recordAnswers({ 'final-order': 'no', resolved: 'gen-app-1' }));

      expect(no.location).toBe(CHECK_YOUR_ANSWERS);
      expect(await recorded()).toBeUndefined();
      expect(await issuedDecisions()).toEqual([]);
    });

    it('resolves no application when court staff select one and then answer No', async () => {
      await reviewing(() => {
        check('app-gen-app-1-decision', 'none');
        check('app-gen-app-2-decision', 'none');
      });
      await app.post(RECORD, recordAnswers({ 'final-order': 'no', resolved: 'gen-app-1' }));

      expect(await recorded()).toBeUndefined();
      expect(await issuedDecisions()).toEqual([]);
    });
  });

  describe("what the judge's answers start the record page with", () => {
    const started = async (decide: () => void) => {
      app = await caseworkerReviewing(await judgesOrder({ decide }));
      await issueFromReview(app);
      return parse((await app.get(RECORD)).text);
    };
    const finalOrder = (page: Document) =>
      page.querySelector<HTMLInputElement>('input[name="final-order"]:checked')?.value;

    it('starts at Yes for an order that strikes out the claim', async () => {
      const page = await started(() => {
        selectTab('tab-strike-out');
        check('strike-subjects', 'claim');
        check('strike-claim-outcome', 'struck-out');
      });

      expect(finalOrder(page)).toBe('yes');
    });

    it('makes no money judgment of the costs the Judge orders, and does not ask about costs', async () => {
      const page = await started(() => {
        selectTab('tab-adjournment');
        check('adj-type', 'generally');
        check('costs', 'yes');
        check('costs-choice', 'def-pay-cl-fixed');
        type('costs-def-pay-cl-fixed-amount', '355');
      });

      expect(page.querySelector('[name="costs"]')).toBeNull();
      expect(page.querySelector('#judgment-1')).toBeNull();
      expect(page.querySelector<HTMLInputElement>('input[name="has-money-judgments"]')?.checked).toBe(true);
    });

    it('starts at No for an adjournment, with no review date unless one is to restore by', async () => {
      const page = await started(() => {
        selectTab('tab-adjournment');
        check('adj-type', 'generally');
      });

      expect(finalOrder(page)).toBe('no');
      expect(page.querySelector<HTMLInputElement>('input[name="resolved"][value="main-claim"]')?.checked).toBe(false);
      expect(page.querySelectorAll('.pcs-review-date')).toHaveLength(0);
    });

    it('adds a review date for the date to apply to restore a claim adjourned generally by, which staff can change', async () => {
      const page = await started(() => {
        selectTab('tab-adjournment');
        check('adj-type', 'generally');
        check('adj-gen', 'restore');
        typeDate('adj-gen-restore-date', '1', '3', '2027');
      });

      expect(page.querySelectorAll('.pcs-review-date')).toHaveLength(1);
      expect(
        ['day', 'month', 'year'].map(part => page.querySelector<HTMLInputElement>(`#review-date-1-date-${part}`)?.value)
      ).toEqual(['1', '3', '2027']);
      expect(page.querySelector<HTMLSelectElement>('#review-date-1-reason')?.value).toBe('UNLESS_ORDER');
      expect(page.querySelector<HTMLTextAreaElement>('#review-date-1-description')?.value).toBe(
        'Check if an application to restore was made'
      );

      await app.post(
        RECORD,
        recordAnswers({
          ...dateFields('review-date-1-date', '2/3/2027'),
          'review-date-1-reason': 'OTHER',
          'review-date-1-description': 'Check the restore application',
          'final-order': 'no',
        })
      );
      await app.post(CHECK_YOUR_ANSWERS, form({ action: 'continue' }));
      const [review] = submittedReviews() as { issue: { reviewDates: unknown[] } }[];
      expect(review.issue.reviewDates).toEqual([
        { date: '2027-03-02', reason: 'OTHER', description: 'Check the restore application' },
      ]);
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
          resolved: 'main-claim',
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
            highCourtEnforcement: false,
            nextStepsComplete: true,
            resolvesClaim: true,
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
      expect((await app.post(RECORD, recordAnswers({ 'final-order': 'yes', resolved: 'main-claim' }))).location).toBe(
        CHECK_YOUR_ANSWERS
      );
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
