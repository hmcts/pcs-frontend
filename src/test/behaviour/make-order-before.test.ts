import { BEFORE_HEARING, CASE_REFERENCE, type TestApp, beforeToday, bootApp, openPage } from './harness';

const PAGE = `/case/${CASE_REFERENCE}/make-order`;

describe('make an order: before whom, where and when it was made', () => {
  let app: TestApp;
  afterEach(() => app.close());

  it('opens with the judge, as a District Judge, at the court managing the case, on the hearing date', async () => {
    app = await bootApp();
    const page = await openPage((await app.get(PAGE)).text);
    expect(page.openingText()).toBe(BEFORE_HEARING);
  });

  it('gives today for an order made without a hearing', async () => {
    app = await bootApp({ hearing: null });
    const page = await openPage((await app.get(PAGE)).text);
    expect(page.openingText()).toBe(beforeToday());
  });

  it('names the judge and court as pcs-api does, placeholders for the judge to fill in included', async () => {
    app = await bootApp({ judge: '[judge’s name and title]', court: '[court]' });
    expect((await openPage((await app.get(PAGE)).text)).openingText()).toBe(
      'This order is made by [judge’s name and title] sitting at the [court] on 13 October 2026.'
    );
  });

  it('lets the judge correct their name on the order', async () => {
    app = await bootApp();
    await openPage((await app.get(PAGE)).text);
    const opening = document.querySelector('#order-editor .ProseMirror p')!;
    const wording = [...opening.childNodes].find(node => node.textContent?.startsWith('This order is made by '));
    expect(wording?.nodeType).toBe(Node.TEXT_NODE);

    // As typing does, this changes the text on the page, which the editor then reads.
    wording!.textContent = 'This order is made by District Judge Corrected sitting at the ';
    await new Promise(resolve => setTimeout(resolve, 50));
    const saved = JSON.parse(document.querySelector<HTMLTextAreaElement>('#order-document')!.value);
    expect(saved.current.content[0].content[0].text).toBe(
      'This order is made by District Judge Corrected sitting at the '
    );
  });

  it('gives the case’s facts as they are, even text that would end the script the page sends them in', async () => {
    app = await bootApp({ judge: 'District Judge Sam </script><b>Judge</b> & Co' });
    expect((await openPage((await app.get(PAGE)).text)).openingText()).toBe(
      'This order is made by District Judge Sam </script><b>Judge</b> & Co sitting at the County Court at Bristol on 13 October 2026.'
    );
  });
});
