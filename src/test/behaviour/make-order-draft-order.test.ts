import { type DocWeaveSnapshot, renderText } from '@hmcts-cft/docweave';

import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  control,
  openPage,
  recordAttendance,
  submittedOrders,
  writeInPreview,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;
const P = 'app-gen-app-1';

const ADJOURN = {
  id: 'gen-app-1',
  reference: 'GA1',
  type: 'Adjourn the hearing',
  adjournment: true,
  applicant: 'Alex Example',
  applicantPartyId: 'defendant-id',
  submittedOn: '2026-10-01',
  listed: false,
  documents: [],
  draftOrderWording:
    '<h3>Adjournment</h3><ol><li>The hearing is <strong>adjourned</strong>.</li><li>Costs reserved.</li></ol>' +
    '<ul><li>The defendant\'s "letter" is filed.</li></ul>',
};

const WARRANT = {
  id: 'gen-app-2',
  reference: 'GA2',
  type: 'Suspend enforcement',
  enforcementSuspension: true,
  applicant: 'Alex Example',
  applicantPartyId: 'defendant-id',
  submittedOn: '2026-10-09',
  listed: false,
  documents: [],
  draftOrderWording: ' ',
};

/** The order's lines from "IT IS ORDERED THAT:" on. */
function ordered(text: string): string[] {
  const lines = text.split('\n');
  return lines.slice(lines.indexOf('IT IS ORDERED THAT:'));
}

/** Decides to use the applicant's wording, and inserts it. */
function addDraftOrder(): void {
  check(`${P}-decision`, 'applicant-wording');
  control<HTMLButtonElement>(`[data-application-prefix="${P}"] [data-draft-order]`).click();
}

describe("make an order: the applicant's draft order", () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp({ applications: [ADJOURN, WARRANT] });
  });
  afterEach(() => app.close());

  it("offers to use the applicant's wording only on an application with some, which reveals inserting it", async () => {
    await openPage((await app.get(PAGE)).text);
    expect(document.querySelector('[name="app-gen-app-2-decision"][value="applicant-wording"]')).toBeNull();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-draft-order]')];
    expect(buttons.map(button => button.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      "Insert the applicant's wording from application GA1",
    ]);
    expect(buttons[0].closest<HTMLElement>('[data-application]')?.dataset.applicationReference).toBe('GA1');
    const reveal = buttons[0].closest<HTMLElement>('[data-decision-shows]')!;
    expect(reveal.hidden).toBe(true);
    check(`${P}-decision`, 'applicant-wording');
    expect(reveal.hidden).toBe(false);
  });

  it("sends a decision to use the applicant's wording only on an application with some", async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    check(`${P}-decision`, 'applicant-wording');

    const refused = page.body('SUBMIT_FOR_REVIEW');
    refused.set('app-gen-app-2-decision', 'applicant-wording');
    const noWording = await app.post(PAGE, refused);
    expect(noWording.status).toBe(400);
    expect(noWording.text).toContain('Select what you decide about application GA2');

    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });

  it('adds the draft order as clauses after "IT IS ORDERED THAT:", which undo takes out', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    check(`${P}-decision`, 'applicant-wording');
    const before = page.documentText();

    control<HTMLButtonElement>(`[data-application-prefix="${P}"] [data-draft-order]`).click();

    expect(ordered(page.documentText()).slice(0, 5)).toEqual([
      'IT IS ORDERED THAT:',
      'Adjournment',
      'The hearing is adjourned.',
      'Costs reserved.',
      '• The defendant\'s "letter" is filed.',
    ]);
    const snapshot = JSON.parse(control<HTMLTextAreaElement>('#order-document').value);
    expect(snapshot.current.content.map((node: { type: string }) => node.type)).toEqual(
      expect.arrayContaining(['heading', 'ordered_list', 'bullet_list'])
    );
    const textbox = control<HTMLElement>('#order-editor [role="textbox"]');
    expect(document.activeElement).toBe(textbox);
    expect(control('#order-editor [role="status"]').textContent).toBe('The draft order from application GA1 is added.');

    textbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));

    expect(page.documentText()).toBe(before);
  });

  it("keeps the draft order as the judge changes that application's decision", async () => {
    const page = await openPage((await app.get(PAGE)).text);
    addDraftOrder();

    check(`${P}-decision`, 'dismiss');
    check(`${P}-decision`, 'none');

    expect(page.documentText()).toContain('The hearing is adjourned.');
    expect(page.documentText()).toContain('Costs reserved.');
  });

  it("will not send the applicant's wording with another decision until the judge checks it agrees", async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    const wordingCheck = (): HTMLElement => control(`[data-application-prefix="${P}"] [data-wording-check]`);
    expect(wordingCheck().hidden).toBe(true);
    addDraftOrder();
    expect(wordingCheck().hidden).toBe(true);

    check(`${P}-decision`, 'dismiss');
    expect(wordingCheck().hidden).toBe(false);
    expect(wordingCheck().textContent).toContain('The order still has the wording you inserted from application GA1');
    const refused = await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'));
    expect(refused.status).toBe(400);
    expect(refused.text).toContain('Confirm the wording from application GA1 agrees with your decision');
    expect(submittedOrders()).toEqual([]);

    // Saved as a draft and opened again, the order still needs the check.
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);
    const reopened = await openPage((await app.get(PAGE)).text);
    expect(wordingCheck().hidden).toBe(false);
    expect((await app.post(PAGE, reopened.body('SUBMIT_FOR_REVIEW'))).status).toBe(400);

    check(`${P}-wording-checked`, 'yes');
    // Another change of decision asks again.
    check(`${P}-decision`, 'none');
    expect(control<HTMLInputElement>(`[name="${P}-wording-checked"]`).checked).toBe(false);
    expect((await app.post(PAGE, reopened.body('SUBMIT_FOR_REVIEW'))).status).toBe(400);
    check(`${P}-decision`, 'dismiss');
    check(`${P}-wording-checked`, 'yes');

    expect((await app.post(PAGE, reopened.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
    const sent = submittedOrders().at(-1) as { action: string; order: { docweaveSnapshot: DocWeaveSnapshot } };
    expect(sent.action).toBe('SUBMIT_FOR_REVIEW');
    expect(renderText(sent.order.docweaveSnapshot)).toContain('is dismissed.');
  });

  it("asks for no check once the decision is to use the applicant's wording again", async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    addDraftOrder();
    check(`${P}-decision`, 'dismiss');
    check(`${P}-decision`, 'applicant-wording');

    expect(control(`[data-application-prefix="${P}"] [data-wording-check]`).hidden).toBe(true);
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });

  it("asks for no check of wording the judge wrote themselves, without inserting the applicant's", async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    check(`${P}-decision`, 'dismiss');
    writeInPreview('The Defendant may apply again once the arrears are paid.');

    expect(control(`[data-application-prefix="${P}"] [data-wording-check]`).hidden).toBe(true);
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
    const sent = submittedOrders().at(-1) as { order: { docweaveSnapshot: DocWeaveSnapshot } };
    expect(renderText(sent.order.docweaveSnapshot)).toContain(
      'The Defendant may apply again once the arrears are paid.'
    );
  });
});
