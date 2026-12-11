import { type DocWeaveSnapshot, renderText } from '@hmcts-cft/docweave';

import {
  CASE_REFERENCE,
  type TestApp,
  bootApp,
  check,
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

interface ClauseNode {
  attrs: { id: string };
  content?: ClauseNode[];
}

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

  it('lets the judge add words within the dismissal, which stay when it becomes a strike out', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    answerEveryOrderType();
    selectTab('tab-strike-out');
    const clause = document.querySelector('#order-editor .ProseMirror > ol > li p')!;
    const wording = [...clause.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
    expect(wording?.textContent).toBe("The Claimant's claim is ");

    // As typing does, this changes the text on the page, which the editor then reads.
    wording!.textContent += 'summarily ';
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(page.documentText()).toContain("The Claimant's claim is summarily dismissed.");

    check('strike-claim-outcome', 'struck-out');
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
    const [sent] = submittedOrders() as unknown as SentOrder[];
    expect(renderText(sent.order.docweaveSnapshot)).toContain("The Claimant's claim is summarily struck out.");
  });

  /** Saves the strike out/dismiss order, then has the case hold it with its claim's clauses rearranged as given. */
  async function saveRearranged(rearrange: (clauses: ClauseNode[]) => ClauseNode[]): Promise<void> {
    const page = await openPage((await app.get(PAGE)).text);
    answerEveryOrderType();
    selectTab('tab-strike-out');
    expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);
    const snapshot = (submittedOrders()[0] as unknown as SentOrder).order.docweaveSnapshot;
    for (const document of [snapshot.current, snapshot.generated]) {
      const claimClauses = (document.content as ClauseNode[]).find(
        node => node.attrs.id === 'ordered-list:claim-clauses'
      )!;
      claimClauses.content = rearrange(claimClauses.content!);
    }
    startWithOrder({ docweaveSnapshot: snapshot });
  }

  it('updates a draft saved with its costs after the transfer, as they were before', async () => {
    await saveRearranged(clauses => {
      const old = JSON.parse(JSON.stringify(clauses).replaceAll('claim-costs', 'costs')) as ClauseNode[];
      const costs = old.findIndex(item => item.attrs.id.endsWith(':costs'));
      return [...old.filter((_, index) => index !== costs), old[costs]];
    });

    const page = await openPage((await app.get(PAGE)).text);
    check('costs-choice', 'no-order');
    expect(page.documentText()).toBe(page.orderText());
    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
  });
});
