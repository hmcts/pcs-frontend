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
} from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

/**
 * jsdom has no stylesheet, so GOV.UK tabs do not start and every order type's panel is on the page at once, as below
 * the tablet breakpoint or when zoomed in a browser.
 */
describe('make an order: every order type shown at once, as on a narrow screen', () => {
  let app: TestApp;
  beforeEach(async () => {
    app = await bootApp();
  });
  afterEach(() => app.close());

  it('makes the order type whose questions the judge answers, without its tab being opened', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    recordAttendance();
    check('outright-possession', 'forthwith');
    check('outright-grounds-type', 'mandatory');
    expect(control('#order-type').value).toBe('OUTRIGHT_POSSESSION');

    // Scrolled straight down to the strike out/dismiss questions.
    check('strike-claim-outcome', 'dismissed');
    expect(control('#order-type').value).toBe('STRIKE_OUT_DISMISSAL');
    expect(page.documentText()).toContain("The Claimant's claim is dismissed.");
    expect(page.documentText()).not.toContain('give up possession');

    expect((await app.post(PAGE, page.body('SUBMIT_FOR_REVIEW'))).status).toBe(302);
    const [sent] = submittedOrders() as unknown as {
      order: { orderType: string; docweaveSnapshot: DocWeaveSnapshot };
    }[];
    expect(sent.order.orderType).toBe('STRIKE_OUT_DISMISSAL');
    const wording = renderText(sent.order.docweaveSnapshot);
    expect(wording).toContain("The Claimant's claim is dismissed.");
    expect(wording).not.toContain('give up possession');
  });

  it('goes back to an order type when the judge answers its questions again', async () => {
    const page = await openPage((await app.get(PAGE)).text);
    check('strike-claim-outcome', 'dismissed');
    expect(control('#order-type').value).toBe('STRIKE_OUT_DISMISSAL');

    check('outright-possession', 'forthwith');
    expect(control('#order-type').value).toBe('OUTRIGHT_POSSESSION');
    expect(page.documentText()).toContain('immediately');
    expect(page.documentText()).not.toContain('is dismissed');
  });
});
