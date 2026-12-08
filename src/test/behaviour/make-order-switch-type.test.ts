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
  writeInPreview,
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

  describe("with the judge's own wording in a saved strike out or dismissal", () => {
    const OWN_WORDING = 'The claim is totally without merit.';

    beforeEach(async () => {
      const page = await openPage((await app.get(PAGE)).text);
      answerEveryOrderType();
      selectTab('tab-strike-out');
      writeInPreview(OWN_WORDING);
      await app.post(PAGE, page.body('SAVE_DRAFT'));
    });

    it('leaves the wording out of every other order type, and has it on coming back, with answers changed since', async () => {
      const page = await openPage((await app.get(PAGE)).text);
      expect(page.documentText()).toContain(OWN_WORDING);

      for (const tab of TABS.filter(other => other !== 'tab-strike-out')) {
        selectTab(tab);
        expect(page.documentText()).toBe(page.orderText());
      }
      check('costs-choice', 'no-order');
      selectTab('tab-strike-out');

      expect(page.documentText()).toContain(OWN_WORDING);
      expect(page.documentText()).toContain("The Claimant's claim is dismissed.");
      expect(page.documentText()).toContain('No order for costs.');
      expect(page.documentText()).not.toContain('Costs reserved.');
    });

    it('sends an order of another type without it', async () => {
      const page = await openPage((await app.get(PAGE)).text);
      selectTab('tab-suspended');

      expect((await app.post(PAGE, page.body('SAVE_DRAFT'))).status).toBe(302);
      const sent = submittedOrders().at(-1) as unknown as SentOrder;
      expect(sent.order.orderType).toBe('SUSPENDED_POSSESSION');
      expect(renderText(sent.order.docweaveSnapshot)).toContain('give up possession');
      expect(renderText(sent.order.docweaveSnapshot)).not.toContain(OWN_WORDING);
    });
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
