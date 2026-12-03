import { type DocWeaveSnapshot, renderText } from '@hmcts-cft/docweave';

import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
  control,
  openPage,
  recordAttendance,
  selectTab,
  startWithOrder,
  submittedOrders,
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;
const TABS = ['tab-outright', 'tab-suspended', 'tab-adjournment', 'tab-strike-out', 'tab-free-form'];
const TRANSFER =
  'Enforcement of the Order of Possession is transferred to the High Court pursuant to section 42 of the County Courts Act 1984.';

interface SentOrder {
  action: string;
  order: { orderType: string; formData: Record<string, string>; docweaveSnapshot: DocWeaveSnapshot };
}

/** Answers for every order type, with costs and a transfer to the High Court, which every order type orders. */
function answerEveryOrderType(): void {
  recordAttendance();
  check('outright-possession', 'forthwith');
  check('outright-grounds-type', 'mandatory');
  check('adj-type', 'generally');
  check('strike-claim-outcome', 'dismissed');
  check('costs', 'yes');
  check('costs-choice', 'reserved');
  check('transfer-enforcement', 'yes');
}

describe('make an order: switching order type', () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp();
  });
  afterEach(() => app.close());

  it('keeps the preview to the chosen order type from every order type to every other, with costs and a transfer', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    answerEveryOrderType();
    for (const from of TABS) {
      for (const to of TABS.filter(tab => tab !== from)) {
        selectTab(from);
        expect(page.documentText()).toBe(page.orderText());
        selectTab(to);
        expect(page.documentText()).toBe(page.orderText());
      }
    }
    expect(control('#order-preview-out-of-date').hidden).toBe(true);
  });

  it('sends a dismissal chosen after immediate possession as the dismissal alone', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    answerEveryOrderType();
    selectTab('tab-strike-out');

    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
    const [sent] = submittedOrders() as unknown as SentOrder[];
    expect(sent.order.orderType).toBe('STRIKE_OUT_DISMISSAL');
    const wording = renderText(sent.order.docweaveSnapshot);
    expect(wording).toContain("The Claimant's claim is dismissed.");
    expect(wording).toContain('Costs reserved.');
    expect(wording).toContain(TRANSFER);
    expect(wording).not.toContain('give up possession');
  });

  it('will not save or send an order whose preview cannot be brought up to date, until the judge starts it again', async () => {
    let page = await openPage((await app.get(PAGE)).text);
    answerEveryOrderType();
    selectTab('tab-strike-out');
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);

    // A draft saved with its transfer before its costs, the other way round from the order generated now.
    const [saved] = submittedOrders() as unknown as SentOrder[];
    const snapshot = saved.order.docweaveSnapshot;
    for (const document of [snapshot.current, snapshot.generated]) {
      const claimClauses = (document.content as { attrs: { id: string }; content: { attrs: { id: string } }[] }[]).find(
        node => node.attrs.id === 'ordered-list:claim-clauses'
      )!;
      const costs = claimClauses.content.findIndex(item => item.attrs.id.endsWith(':costs'));
      claimClauses.content.push(...claimClauses.content.splice(costs, 1));
    }
    startWithOrder({ docweaveSnapshot: snapshot });

    page = await openPage((await app.get(PAGE)).text);
    const outOfDate = control('#order-preview-out-of-date');
    expect(outOfDate.hidden).toBe(false);
    expect(outOfDate.textContent).toContain('The order preview could not be updated to match your answers');
    expect(() => page.body('SUBMIT_FOR_REVIEW')).toThrow('The page refused to submit the form');
    expect(document.activeElement).toBe(outOfDate);
    expect(() => page.body('SAVE_DRAFT')).toThrow('The page refused to submit the form');
    check('costs-choice', 'no-order');
    expect(outOfDate.hidden).toBe(false);
    expect(() => page.body('SUBMIT_FOR_REVIEW')).toThrow('The page refused to submit the form');

    control<HTMLButtonElement>('#order-preview-start-again').click();
    expect(outOfDate.hidden).toBe(true);
    expect(page.documentText()).toBe(page.orderText());
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });
});
