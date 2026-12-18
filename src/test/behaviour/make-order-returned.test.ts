import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  control,
  openPage,
  recordAttendance,
  refuseNextStart,
  submittedOrders,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;
const RETURNED = `${PAGE}?orderId=order-returned&taskId=task-2`;

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('make an order: an order a caseworker returned', () => {
  let app: TestApp;
  afterEach(() => app.close());

  it("shows the caseworker's query beside the buttons, and sends the order back only with the judge's answer", async () => {
    app = await bootApp({
      order: {
        id: 'order-returned',
        version: 4,
        orderType: 'FREE_FORM',
        queryFromCaseworker: 'Which defendant does paragraph 2 mean?',
      },
    });

    const page = await openPage((await app.get(RETURNED)).text);
    const query = document.querySelector('#caseworker-query');
    expect(query?.textContent).toContain('Which defendant does paragraph 2 mean?');
    // Under the order, just above the buttons that send it back.
    const editor = document.querySelector('#order-editor')!;
    const send = document.querySelector('#submit-order-for-review')!;
    expect(editor.compareDocumentPosition(query!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(query!.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...document.querySelectorAll<HTMLInputElement>('[name="query-answer"]')].map(radio => radio.value)).toEqual(
      ['amended', 'no-change']
    );
    // The reply takes the place of the staff message.
    expect(document.querySelector('[name="staff-message-text"]')).toBeNull();

    // The order goes back only with an answer, and the query stays on the page until it does.
    recordAttendance();
    const unanswered = await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'));
    expect(unanswered.status).toBe(400);
    const refused = parse(unanswered.text);
    expect(refused.querySelector('#make-order-error-summary')?.textContent).toContain(
      "Select whether you've amended the order or no change is needed"
    );
    expect(refused.querySelector('a[href="#query-answer"]')).not.toBeNull();
    expect(refused.querySelector('#caseworker-query')?.textContent).toContain('Which defendant does paragraph 2 mean?');
    expect(submittedOrders()).toHaveLength(0);

    control('[name="query-answer"][value="amended"]').checked = true;
    control<HTMLTextAreaElement>('[name="query-reply"]').value = 'Paragraph 2 now names the first defendant.';
    const sent = await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'));
    expect(sent.location).toBe(`${PAGE}/sent-for-review`);
    // The judge's task, which the link named, goes back with the order so pcs-api can close it.
    expect(submittedOrders().at(-1)).toMatchObject({
      taskId: 'task-2',
      order: {
        formData: { 'query-answer': 'amended', 'query-reply': 'Paragraph 2 now names the first defendant.' },
      },
    });

    // pcs-api will not start the order again while it is with the caseworker.
    refuseNextStart('The order is no longer waiting for you to change it');
    const gone = await app.get(RETURNED);
    expect(gone.status).toBe(422);
    expect(parse(gone.text).querySelector('[data-refusal]')?.textContent).toBe(
      'The order is no longer waiting for you to change it'
    );
  });

  it("keeps the judge's answer and reply on a returned order saved as a draft, needing neither to save it", async () => {
    app = await bootApp({
      order: {
        id: 'order-returned',
        version: 4,
        orderType: 'FREE_FORM',
        queryFromCaseworker: 'Which defendant does paragraph 2 mean?',
      },
    });

    let page = await openPage((await app.get(RETURNED)).text);
    // A draft saves without an answer.
    const saved = await app.post(RETURNED, page.body('SAVE_DRAFT'));
    expect(saved.status).toBe(302);

    page = await openPage((await app.get(RETURNED)).text);
    control('[name="query-answer"][value="no-change"]').checked = true;
    control<HTMLTextAreaElement>('[name="query-reply"]').value = 'Paragraph 2 means both defendants.';
    // An order that cannot be sent yet keeps the answer and reply as the judge left them.
    const incomplete = parse((await app.post(RETURNED, page.body('SUBMIT_FOR_REVIEW'))).text);
    expect(incomplete.querySelector<HTMLInputElement>('[name="query-answer"][value="no-change"]')?.checked).toBe(true);
    expect(incomplete.querySelector<HTMLTextAreaElement>('[name="query-reply"]')?.value).toBe(
      'Paragraph 2 means both defendants.'
    );
  });

  it('shows an order no caseworker returned with the staff message, and no query to answer', async () => {
    app = await bootApp({ order: { id: 'order-returned', version: 4, orderType: 'FREE_FORM' } });

    await openPage((await app.get(RETURNED)).text);
    expect(document.querySelector('#caseworker-query')).toBeNull();
    expect(document.querySelector('[name="query-answer"]')).toBeNull();
    expect(document.querySelector('[name="staff-message-text"]')).not.toBeNull();
  });
});
