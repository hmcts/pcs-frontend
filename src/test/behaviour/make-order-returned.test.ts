import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  openPage,
  recordAttendance,
  refuseNextStart,
  submittedOrders,
  type,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;
const RETURNED = `${PAGE}?orderId=order-returned&taskId=task-2`;

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function errors(html: string): string[] {
  return [...parse(html).querySelectorAll('.govuk-error-summary__list li')].map(item => item.textContent!.trim());
}

describe('make an order: an order a caseworker returned', () => {
  let app: TestApp;
  afterEach(() => app.close());

  it("shows the judge the caseworker's query on the order they chose, and sends it back with their answer", async () => {
    app = await bootApp({
      order: {
        id: 'order-returned',
        version: 4,
        orderType: 'FREE_FORM',
        formData: { 'staff-message': ['yes'], 'staff-message-text': 'Serve this by post.' },
        queryFromCaseworker: 'Which defendant does paragraph 2 mean?',
      },
    });

    const page = await openPage((await app.get(RETURNED)).text);
    // The top of the page links to the query, which sits with its answer above the buttons that send the order back.
    expect(document.querySelector<HTMLAnchorElement>('#returned-order-banner a')?.getAttribute('href')).toBe(
      '#caseworker-query'
    );
    expect(document.querySelector('#caseworker-query')?.textContent).toContain(
      'Which defendant does paragraph 2 mean?'
    );
    expect(
      [...document.querySelectorAll('[name="query-outcome"]')].map(radio => radio.parentElement?.textContent)
    ).toEqual([
      expect.stringContaining('I have changed the order'),
      expect.stringContaining('No change is needed, the order is right as it is'),
      expect.stringContaining('Court staff can make the change'),
    ]);
    // The answer is the judge's message for court staff, in place of a separate one.
    expect(document.querySelector('[name="staff-message"]')).toBeNull();
    expect(document.querySelector('#submit-order-for-review')?.textContent).toContain(
      'Send order back to caseworker for review'
    );

    // The query stays on the page when the order cannot be sent yet, which it cannot without an answer.
    recordAttendance();
    const unanswered = await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'));
    expect(unanswered.status).toBe(400);
    expect(errors(unanswered.text)).toEqual([
      'Select how you have dealt with the query',
      'Enter your answer to the caseworker',
    ]);
    expect(parse(unanswered.text).querySelector('#caseworker-query')?.textContent).toContain(
      'Which defendant does paragraph 2 mean?'
    );

    check('query-outcome', 'NO_CHANGE');
    type('query-answer', 'I meant the first defendant, as the order says.');
    const sent = await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'));
    expect(sent.location).toBe(`${PAGE}/sent-for-review`);
    const [submitted] = submittedOrders() as { order: { formData: Record<string, unknown> }; taskId: string }[];
    expect(submitted.order.formData).toMatchObject({
      'query-outcome': 'NO_CHANGE',
      'query-answer': 'I meant the first defendant, as the order says.',
    });
    expect(submitted.order.formData).not.toHaveProperty('staff-message-text');
    // The judge's task, which the link named, goes back with the order so pcs-api can close it.
    expect(submitted.taskId).toBe('task-2');

    // pcs-api will not start the order again while it is with the caseworker.
    refuseNextStart('The order is no longer waiting for you to change it');
    const refused = await app.get(RETURNED);
    expect(refused.status).toBe(422);
    expect(parse(refused.text).querySelector('[data-refusal]')?.textContent).toBe(
      'The order is no longer waiting for you to change it'
    );
  });

  it("keeps the judge's answer when the order cannot be sent yet, and saves it with a draft", async () => {
    app = await bootApp({
      order: {
        id: 'order-returned',
        version: 4,
        orderType: 'FREE_FORM',
        queryFromCaseworker: 'Which defendant does paragraph 2 mean?',
      },
    });

    const page = await openPage((await app.get(RETURNED)).text);
    check('query-outcome', 'STAFF_TO_CHANGE');
    type('query-answer', 'Please name the first defendant in paragraph 2.');
    const incomplete = parse((await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'))).text);
    expect(incomplete.querySelector<HTMLInputElement>('[name="query-outcome"][value="STAFF_TO_CHANGE"]')?.checked).toBe(
      true
    );
    expect(incomplete.querySelector<HTMLTextAreaElement>('[name="query-answer"]')?.value).toBe(
      'Please name the first defendant in paragraph 2.'
    );

    // A draft can be saved before the query is answered.
    type('query-answer', '');
    const saved = await app.post(RETURNED, page.body('SAVE_DRAFT'));
    expect(saved.status).toBe(302);
  });

  it('asks for an answer of no more than the length every long text box has', async () => {
    app = await bootApp({
      order: { id: 'order-returned', version: 4, orderType: 'FREE_FORM', queryFromCaseworker: 'Which defendant?' },
    });

    const page = await openPage((await app.get(RETURNED)).text);
    recordAttendance();
    check('query-outcome', 'CHANGED');
    type('query-answer', 'a'.repeat(30001));
    const tooLong = await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'));
    expect(errors(tooLong.text)).toEqual(['Your answer must be 30,000 characters or less']);
  });
});
