/**
 * @jest-environment jsdom
 */

const FIELDS = [
  {
    key: 'ADDRESS',
    label: 'Property address',
    outcome: 'LOW_CONFIDENCE',
    answers: ['propertyAddress'],
    regions: [{ page: 1, polygon: [0.1, 0.1, 0.5, 0.1, 0.5, 0.2, 0.1, 0.2] }],
  },
  { key: 'TYPE', label: 'Claimant type', outcome: 'MISSING', answers: ['claimantType'], regions: [] },
  {
    key: 'DEFENDANTS',
    label: 'Defendants',
    outcome: 'LOW_CONFIDENCE',
    answers: ['defendants'],
    regions: [
      { page: 1, polygon: [0.1, 0.3, 0.5, 0.3, 0.5, 0.35, 0.1, 0.35] },
      { page: 2, polygon: [0.1, 0.1, 0.5, 0.1, 0.5, 0.15, 0.1, 0.15] },
    ],
  },
  {
    key: 'RENT',
    label: 'Rent',
    outcome: 'EXTRACTED',
    answers: ['rent.amount'],
    regions: [{ page: 2, polygon: [0.1, 0.4, 0.5, 0.4, 0.5, 0.5, 0.1, 0.5] }],
  },
];

const pageData = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  documentUrl: '/scan.pdf',
  pages: [
    { number: 1, label: 'N5 page 1' },
    { number: 2, label: 'N5 page 2' },
    { number: 3, label: 'N119 page 1' },
  ],
  fields: FIELDS,
  paged: true,
  initialPage: 1,
  divisors: {},
  claimantTypes: { ENGLAND: [], WALES: [] },
  groundSets: {},
  groundSetFor: {},
  ...overrides,
});

const thumb = (number: number, label: string, toCheck: number): string => `<li>
  <button type="button" data-scan-page="${number}" data-label="${label}" aria-label="${label}${toCheck ? `, ${toCheck} to check` : ''}">
    <canvas data-thumb-canvas></canvas><span data-thumb-badge${toCheck ? '' : ' hidden'}>${toCheck}</span></button></li>`;

function build(data: Record<string, unknown>, summary = ''): void {
  document.body.innerHTML = `${summary}
    <div class="pcs-review" id="paper-claim-review">
      <nav data-scan-thumbs hidden><ol>${thumb(1, 'N5 page 1', 3)}${thumb(2, 'N5 page 2', 1)}${thumb(3, 'N119 page 1', 0)}</ol></nav>
      <p data-page-announce></p>
      <div id="scan-viewer"><div role="toolbar" hidden></div>
        <div data-scan-stage><div data-scan-sheet><canvas data-scan-canvas></canvas><svg data-scan-overlay></svg></div></div>
        <p data-scan-status></p></div>
      <div data-form-pane>
        <form id="paper-claim-review-details">
          <div data-section><div data-row="propertyAddress" data-pages="1">
            <input type="text" name="propertyAddress-postCode" id="propertyAddress-postCode">
            <div data-field="ADDRESS"><input type="checkbox" name="checked" value="ADDRESS"></div></div>
            <div data-row="claimantType" data-pages="1">
              <select name="claimantType" id="claimantType"><option value=""></option><option value="X">x</option></select>
              <div data-field="TYPE"></div></div></div>
          <div data-section><div data-row="defendants" data-pages="1 2">
            <input type="text" name="defendants-0-firstName" id="defendants-0-firstName">
            <div data-field="DEFENDANTS"></div></div></div>
          <div data-section><div data-row="rentAmount" data-pages="2">
            <input type="text" name="rent-amount" id="rent-amount">
            <div data-field="RENT"><input type="checkbox" name="checked" value="RENT"></div></div></div>
          <p data-page-empty hidden>Nothing was read from this page.</p>
          <button type="button" data-next-page hidden>Next page</button>
          <button type="submit" data-continue>Continue</button>
        </form></div></div>
      <script type="application/json" id="paper-claim-review-data">${JSON.stringify(data)}</script>`;
}

const q = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;
const offPage = (selector: string): boolean => q(selector).hasAttribute('data-off-page');
const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 30));

describe('the review a page at a time', () => {
  const state = { drawn: 0 };

  beforeEach(() => {
    jest.resetModules();
    state.drawn = 0;
    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({})) as never;
    jest.doMock('pdfjs-dist', () => ({
      GlobalWorkerOptions: {},
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 3,
          getPage: async () => ({
            getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }),
            render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
              state.drawn += canvas.hasAttribute('data-scan-canvas') ? 1 : 0;
              return { promise: Promise.resolve(), cancel: jest.fn() };
            },
          }),
        }),
      }),
    }));
  });

  afterEach(() => jest.dontMock('pdfjs-dist'));

  const start = async (data: Record<string, unknown> = pageData(), summary = ''): Promise<void> => {
    build(data, summary);
    const { initPaperClaimReview } = await import('../../../../main/assets/js/paper-claim-review');
    initPaperClaimReview();
    await flush();
  };

  describe('which answers are shown', () => {
    it('shows only the answers read from the page being shown, and the thumbnails', async () => {
      await start();

      expect(offPage('[data-row="propertyAddress"]')).toBe(false);
      expect(offPage('[data-row="claimantType"]')).toBe(false);
      expect(offPage('[data-row="rentAmount"]')).toBe(true);
      expect(offPage('[data-row="defendants"]')).toBe(false);
      expect(offPage('[data-section]:nth-of-type(3)')).toBe(true);
      expect(q('[data-scan-thumbs]').hidden).toBe(false);
      expect(q('#paper-claim-review').classList.contains('pcs-review--paged')).toBe(true);
    });

    it('keeps the answer with no region where its section puts it, on the page of the answers it goes with', async () => {
      await start();

      expect(q('[data-row="claimantType"]').dataset.page).toBe(q('[data-row="propertyAddress"]').dataset.page);
      expect(offPage('[data-row="claimantType"]')).toBe(false);
    });

    it('says nothing was read from a page with no answers', async () => {
      await start();

      q<HTMLButtonElement>('[data-scan-page="3"]').click();

      expect(q('[data-page-empty]').hidden).toBe(false);
      expect(offPage('[data-row="propertyAddress"]')).toBe(true);
      expect(offPage('[data-row="rentAmount"]')).toBe(true);
    });

    it('does not say so on a page with answers', async () => {
      await start();

      expect(q('[data-page-empty]').hidden).toBe(true);
    });

    it('starts on the page it is told to', async () => {
      await start(pageData({ initialPage: 2 }));

      expect(offPage('[data-row="rentAmount"]')).toBe(false);
      expect(offPage('[data-row="propertyAddress"]')).toBe(true);
      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
    });

    it('shows every answer, with no next page, when nothing was located on the scan', async () => {
      await start(pageData({ paged: false }));

      expect(document.querySelectorAll('[data-off-page]')).toHaveLength(0);
      expect(q('[data-next-page]').hidden).toBe(true);
      expect(q('[data-continue]').hidden).toBe(false);
      expect(q('[data-page-empty]').hidden).toBe(true);
    });
  });

  describe('an answer read from several pages', () => {
    it('is shown on each of those pages, as one set of inputs', async () => {
      await start();
      const defendants = q('[data-row="defendants"]');

      expect(offPage('[data-row="defendants"]')).toBe(false);
      q<HTMLButtonElement>('[data-scan-page="2"]').click();
      expect(offPage('[data-row="defendants"]')).toBe(false);
      q<HTMLButtonElement>('[data-scan-page="3"]').click();
      expect(offPage('[data-row="defendants"]')).toBe(true);

      expect(document.querySelectorAll('[name="defendants-0-firstName"]')).toHaveLength(1);
      expect(defendants.isConnected).toBe(true);
    });

    it('keeps what was typed when moving between its pages', async () => {
      await start();
      q<HTMLInputElement>('#defendants-0-firstName').value = 'Tomasz';

      q<HTMLButtonElement>('[data-scan-page="2"]').click();

      expect(q<HTMLInputElement>('#defendants-0-firstName').value).toBe('Tomasz');
    });

    it('outlines only the places on the page shown', async () => {
      await start();
      q<HTMLInputElement>('#defendants-0-firstName').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(document.querySelectorAll('polygon[data-field="DEFENDANTS"]')).toHaveLength(1);

      q<HTMLButtonElement>('[data-scan-page="2"]').click();
      await flush();

      expect(document.querySelectorAll('polygon[data-field="DEFENDANTS"]')).toHaveLength(1);
      expect(document.querySelector('polygon[data-field="ADDRESS"]')).toBeNull();
    });

    it('stays on the page when a place on the scan is clicked and its answer is already there', async () => {
      await start();
      q<HTMLButtonElement>('[data-scan-page="2"]').click();
      await flush();

      document.querySelector('polygon[data-field="DEFENDANTS"]')!.dispatchEvent(new MouseEvent('click'));

      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
      expect(document.activeElement).toBe(q('#defendants-0-firstName'));
    });

    it('is reached by an error summary link on the page shown if it is there, else on the first of its pages', async () => {
      await start(
        pageData({ initialPage: 2 }),
        '<div class="govuk-error-summary"><a href="#defendants-0-firstName">Enter a name</a></div>'
      );

      q<HTMLAnchorElement>('a[href="#defendants-0-firstName"]').click();
      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
      expect(document.activeElement).toBe(q('#defendants-0-firstName'));

      q<HTMLButtonElement>('[data-scan-page="3"]').click();
      q<HTMLAnchorElement>('a[href="#defendants-0-firstName"]').click();
      expect(q('[data-scan-page="1"]').getAttribute('aria-current')).toBe('page');
    });
  });

  describe('moving between pages', () => {
    it('marks the thumbnail of the page shown, and says which page it is', async () => {
      await start();

      q<HTMLButtonElement>('[data-scan-page="2"]').click();

      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
      expect(q('[data-scan-page="2"]').classList.contains('pcs-thumb--current')).toBe(true);
      expect(q('[data-scan-page="1"]').hasAttribute('aria-current')).toBe(false);
      expect(offPage('[data-row="rentAmount"]')).toBe(false);
      expect(offPage('[data-row="propertyAddress"]')).toBe(true);
      expect(q('[data-page-announce]').textContent).toBe('Showing N5 page 2');
    });

    it('keeps what was typed when moving away and back', async () => {
      await start();
      q<HTMLInputElement>('#propertyAddress-postCode').value = 'M21 9TB';

      q<HTMLButtonElement>('[data-scan-page="2"]').click();
      q<HTMLButtonElement>('[data-scan-page="1"]').click();

      expect(q<HTMLInputElement>('#propertyAddress-postCode').value).toBe('M21 9TB');
      expect(q('form').contains(q('#rent-amount'))).toBe(true);
    });

    it('goes to the next page in order, and back to the top of the panes', async () => {
      await start();
      const pane = q('[data-form-pane]');
      pane.scrollTop = 300;
      q('[data-next-page]').hidden = false;

      q<HTMLButtonElement>('[data-next-page]').click();

      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
      expect(pane.scrollTop).toBe(0);
    });

    it('offers Next page on every page but the last, and Continue only on the last', async () => {
      await start();
      expect(q('[data-next-page]').hidden).toBe(false);
      expect(q('[data-continue]').hidden).toBe(true);

      q<HTMLButtonElement>('[data-next-page]').click();
      expect(q('[data-next-page]').hidden).toBe(false);
      expect(q('[data-continue]').hidden).toBe(true);

      q<HTMLButtonElement>('[data-next-page]').click();
      expect(q('[data-scan-page="3"]').getAttribute('aria-current')).toBe('page');
      expect(q('[data-next-page]').hidden).toBe(true);
      expect(q('[data-continue]').hidden).toBe(false);
    });

    it('lets a thumbnail jump straight to the last page, where Continue is', async () => {
      await start();

      q<HTMLButtonElement>('[data-scan-page="3"]').click();

      expect(q('[data-continue]').hidden).toBe(false);
    });
  });

  describe('what each thumbnail says needs checking', () => {
    it('shows how many answers on the page need checking, counting one with no region where it is shown', async () => {
      await start();

      expect(q('[data-scan-page="1"] [data-thumb-badge]').textContent).toBe('3');
      expect(q('[data-scan-page="1"] [data-thumb-badge]').hidden).toBe(false);
      expect(q('[data-scan-page="1"]').getAttribute('aria-label')).toBe('N5 page 1, 3 to check');
      expect(q('[data-scan-page="2"]').getAttribute('aria-label')).toBe('N5 page 2, 1 to check');
      expect(q('[data-scan-page="3"] [data-thumb-badge]').hidden).toBe(true);
      expect(q('[data-scan-page="3"]').getAttribute('aria-label')).toBe('N119 page 1');
    });

    it('counts down as answers are confirmed or edited', async () => {
      await start();

      const confirm = q<HTMLInputElement>('input[value="ADDRESS"]');
      confirm.checked = true;
      confirm.dispatchEvent(new Event('change', { bubbles: true }));
      expect(q('[data-scan-page="1"] [data-thumb-badge]').textContent).toBe('2');

      const type = q<HTMLSelectElement>('#claimantType');
      type.value = 'X';
      type.dispatchEvent(new Event('change', { bubbles: true }));

      expect(q('[data-scan-page="1"] [data-thumb-badge]').textContent).toBe('1');

      const defendant = q<HTMLInputElement>('#defendants-0-firstName');
      defendant.value = 'Tomasz';
      defendant.dispatchEvent(new Event('input', { bubbles: true }));

      expect(q('[data-scan-page="1"] [data-thumb-badge]').hidden).toBe(true);
      expect(q('[data-scan-page="2"] [data-thumb-badge]').hidden).toBe(true);
      expect(q('[data-scan-page="1"]').getAttribute('aria-label')).toBe('N5 page 1');
    });
  });

  describe('pointing at an answer or its place on the scan', () => {
    const polygon = (field: string): SVGElement =>
      document.querySelector<SVGElement>(`polygon[data-field="${field}"]`)!;
    const active = (): string[] =>
      Array.from(document.querySelectorAll<HTMLElement>('.pcs-row--active')).map(row => row.dataset.row!);

    it('outlines the place on the scan when an input is focused, and marks its answer', async () => {
      await start();

      q<HTMLInputElement>('#propertyAddress-postCode').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

      expect(polygon('ADDRESS').classList.contains('pcs-region--active')).toBe(true);
      expect(active()).toEqual(['propertyAddress']);
    });

    it('outlines the place on the scan when the pointer is over an answer', async () => {
      await start();

      q('[data-row="propertyAddress"] input').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(polygon('ADDRESS').classList.contains('pcs-region--active')).toBe(true);

      q('form').dispatchEvent(new MouseEvent('mouseleave'));
      expect(polygon('ADDRESS').classList.contains('pcs-region--active')).toBe(false);
      expect(active()).toEqual([]);
    });

    it('marks the answer when the pointer is over its place on the scan', async () => {
      await start();

      polygon('ADDRESS').dispatchEvent(new MouseEvent('mouseenter'));
      expect(active()).toEqual(['propertyAddress']);
      expect(polygon('ADDRESS').classList.contains('pcs-region--active')).toBe(true);

      polygon('ADDRESS').dispatchEvent(new MouseEvent('mouseleave'));
      expect(active()).toEqual([]);
    });

    it('marks only one pair at a time, the one under the pointer over the one with focus', async () => {
      await start(pageData({ initialPage: 2 }));
      q<HTMLButtonElement>('[data-scan-page="1"]').click();
      await flush();

      q<HTMLInputElement>('#propertyAddress-postCode').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      q('[data-row="claimantType"] select').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(active()).toEqual(['propertyAddress']);
      expect(document.querySelectorAll('.pcs-region--active')).toHaveLength(1);
    });

    it('moves focus to the first input of the answer when its place on the scan is clicked', async () => {
      await start();

      polygon('ADDRESS').dispatchEvent(new MouseEvent('click'));

      expect(document.activeElement).toBe(q('#propertyAddress-postCode'));
    });

    it('goes to the page an answer is on when its place on the scan is clicked from another page', async () => {
      const [first, ...rest] = FIELDS;
      const spanning = {
        ...first,
        regions: [...first.regions, { page: 2, polygon: [0.1, 0.6, 0.5, 0.6, 0.5, 0.7, 0.1, 0.7] }],
      };
      await start(pageData({ fields: [spanning, ...rest], initialPage: 2 }));

      polygon('ADDRESS').dispatchEvent(new MouseEvent('click'));

      expect(q('[data-scan-page="1"]').getAttribute('aria-current')).toBe('page');
      expect(offPage('[data-row="propertyAddress"]')).toBe(false);
      expect(document.activeElement).toBe(q('#propertyAddress-postCode'));
    });
  });

  describe('a link to an answer', () => {
    afterEach(() => {
      window.location.hash = '';
    });

    it('opens on a page the answer is on, as a Change link on check your answers does', async () => {
      window.location.hash = '#rent-amount';

      await start();

      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
      expect(offPage('[data-row="rentAmount"]')).toBe(false);
    });

    it('stays on the page when the answer is already there', async () => {
      window.location.hash = '#defendants-0-firstName';

      await start();

      expect(q('[data-scan-page="1"]').getAttribute('aria-current')).toBe('page');
    });
  });

  describe('error summary links', () => {
    const summary = `<div class="govuk-error-summary"><ul>
      <li><a href="#rent-amount">Enter the rent amount</a></li>
      <li><a href="#paper-claim-review-form">pcs-api says no</a></li></ul></div>`;

    it('goes to the page the answer is on, then focuses it', async () => {
      await start(pageData(), summary);
      expect(offPage('[data-row="rentAmount"]')).toBe(true);

      q<HTMLAnchorElement>('a[href="#rent-amount"]').click();

      expect(offPage('[data-row="rentAmount"]')).toBe(false);
      expect(q('[data-scan-page="2"]').getAttribute('aria-current')).toBe('page');
      expect(document.activeElement).toBe(q('#rent-amount'));
    });

    it('leaves a link that is not to an answer alone', async () => {
      await start(pageData(), summary);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });

      q<HTMLAnchorElement>('a[href="#paper-claim-review-form"]').dispatchEvent(click);

      expect(click.defaultPrevented).toBe(false);
      expect(q('[data-scan-page="1"]').getAttribute('aria-current')).toBe('page');
    });
  });
});

describe('the court fee and the statement of truth on the page', () => {
  const region = { page: 6, polygon: [0, 0, 1, 0, 1, 1, 0, 1] };
  const fee = (key: string, outcome: string, answers: string[]): Record<string, unknown> => ({
    key,
    label: key,
    outcome,
    answers,
    regions: [region],
  });
  const data = {
    documentUrl: '/scan.pdf',
    pages: [{ number: 6, label: 'N5 page 6' }],
    fields: [
      fee('FEE_NOT_INCLUDED', 'MISSING', ['fees.notIncludedReason']),
      fee('FEE_PAYMENT_METHOD', 'EXTRACTED', ['fees.paymentMethod']),
      fee('FEE_ACCOUNT', 'MISSING', ['fees.accountNumber', 'fees.reference']),
    ],
    paged: true,
    initialPage: 6,
    divisors: {},
    claimantTypes: { ENGLAND: [], WALES: [] },
    groundSets: {},
    groundSetFor: {},
  };

  beforeEach(() => {
    jest.resetModules();
    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({})) as never;
    jest.doMock('pdfjs-dist', () => ({
      GlobalWorkerOptions: {},
      getDocument: () => ({ promise: new Promise(() => undefined) }),
    }));
    document.body.innerHTML = `<div class="pcs-review" id="paper-claim-review">
      <nav data-scan-thumbs hidden><ol>${thumb(6, 'N5 page 6', 3)}</ol></nav>
      <div id="scan-viewer"><div role="toolbar" hidden></div><div data-scan-stage><div data-scan-sheet>
        <canvas data-scan-canvas></canvas><svg data-scan-overlay></svg></div></div><p data-scan-status></p></div>
      <div data-form-pane><form id="paper-claim-review-details">
        <div data-section><div data-row="fees" data-pages="6">
          <input type="radio" name="fees" id="fees" value="NOT_INCLUDED">
          <input type="radio" name="fees" value="PAID">
          <input type="radio" name="fees-paymentMethod" value="CARD">
          <input type="radio" name="fees-paymentMethod" value="PBA">
          <div data-field="FEE_NOT_INCLUDED"></div><div data-field="FEE_PAYMENT_METHOD"></div><div data-field="FEE_ACCOUNT"></div>
        </div></div>
        <div data-section><div data-row="statementOfTruth" data-pages="6">
          <input type="radio" name="statementOfTruth-completedBy" value="CLAIMANT">
          <input type="radio" name="statementOfTruth-completedBy" value="LEGAL_REPRESENTATIVE">
          <div data-show-when="statementOfTruth-completedBy=CLAIMANT"><input type="checkbox" name="statementOfTruth-agreement" value="BELIEVE_TRUE" id="believe"></div>
          <div data-show-when="statementOfTruth-completedBy=LEGAL_REPRESENTATIVE"><input type="checkbox" name="statementOfTruth-agreement" value="AGREED" id="agreed"></div>
        </div></div>
      </form></div></div>
      <script type="application/json" id="paper-claim-review-data">${JSON.stringify(data)}</script>`;
  });

  afterEach(() => jest.dontMock('pdfjs-dist'));

  const init = async (): Promise<void> => {
    const { initPaperClaimReview } = await import('../../../../main/assets/js/paper-claim-review');
    initPaperClaimReview();
  };
  const choose = (selector: string): void => {
    const input = q<HTMLInputElement>(selector);
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const badge = (): string => (q('[data-thumb-badge]').hidden ? '' : q('[data-thumb-badge]').textContent!);
  const posted = (): string[] =>
    new FormData(q<HTMLFormElement>('form')).getAll('statementOfTruth-agreement') as string[];

  describe('the agreement', () => {
    it('only ever posts the one for the signer chosen, after ticking one and then changing signer', async () => {
      await init();

      choose('input[value="CLAIMANT"]');
      q<HTMLInputElement>('#believe').checked = true;
      choose('input[value="LEGAL_REPRESENTATIVE"]');

      expect(q<HTMLInputElement>('#believe').checked).toBe(false);
      expect(q<HTMLInputElement>('#believe').disabled).toBe(true);
      expect(q<HTMLInputElement>('#agreed').disabled).toBe(false);

      q<HTMLInputElement>('#agreed').checked = true;
      q<HTMLInputElement>('#agreed').dispatchEvent(new Event('change', { bubbles: true }));

      expect(posted()).toEqual(['AGREED']);
    });

    it('posts nothing for the other signer when it is changed back', async () => {
      await init();
      choose('input[value="LEGAL_REPRESENTATIVE"]');
      q<HTMLInputElement>('#agreed').checked = true;

      choose('input[value="CLAIMANT"]');

      expect(q<HTMLInputElement>('#agreed').checked).toBe(false);
      expect(posted()).toEqual([]);
    });
  });

  describe('the badge for the page', () => {
    it('counts the missing fee fields while the question is unanswered', async () => {
      await init();

      expect(badge()).toBe('2');
    });

    it('clears when it is paid another way than the fee account, as the branch not chosen is not missing', async () => {
      await init();

      choose('input[name="fees"][value="PAID"]');
      choose('input[name="fees-paymentMethod"][value="CARD"]');

      expect(badge()).toBe('');
      expect(q('[data-scan-page="6"]').getAttribute('aria-label')).toBe('N5 page 6');
    });

    it('still counts the fee account when paying by PBA, until it is filled in', async () => {
      await init();

      choose('input[name="fees"][value="PAID"]');
      choose('input[name="fees-paymentMethod"][value="PBA"]');

      expect(badge()).toBe('1');
    });

    it('does not count the payment fields once a reason for not including payment is chosen', async () => {
      await init();

      choose('input[name="fees"][value="NOT_INCLUDED"]');

      expect(badge()).toBe('1');
    });
  });
});
