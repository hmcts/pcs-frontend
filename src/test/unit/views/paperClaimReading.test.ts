import fs from 'fs';
import path from 'path';

import nunjucks from 'nunjucks';

const source = fs.readFileSync(path.resolve(__dirname, '../../../main/views/paper-claim-review/reading.njk'), 'utf8');
const page = /\{% block page %\}([\s\S]*)\{% endblock %\}/.exec(source)![1];
const head = /\{% block head %\}([\s\S]*?)\{% endblock %\}/.exec(source)![1];

const render = (template: string, slow = false): string =>
  nunjucks.configure({ autoescape: true }).renderString(template.replace('{{ super() }}', ''), {
    statusUrl: '/s',
    nextUrl: '/n',
    uploadUrl: '/u',
    elapsedMs: 0,
    expectedReadSeconds: 30,
    refreshSeconds: 5,
    slow,
  });

describe('the reading page without JavaScript', () => {
  const html = render(page);

  it('lists the steps in order, none of them marked done or current', () => {
    const texts = [...html.matchAll(/<span class="pcs-steps__text">([^<]*)<\/span>/g)].map(match => match[1]);

    expect(texts).toEqual([
      'Opening file…',
      'Extracting fields…',
      'Reading text…',
      'Mapping text to fields…',
      'Validating…',
    ]);
    expect(html).not.toContain('pcs-steps__item--done');
    expect(html).not.toContain('pcs-steps__item--current');
    expect(html).not.toContain('aria-current');
  });

  it('hides the ticks and the bar from assistive technology', () => {
    expect([...html.matchAll(/<span class="pcs-steps__tick" aria-hidden="true">/g)]).toHaveLength(5);
    expect(html).toContain('<div class="pcs-reading__bar" data-reading-bar aria-hidden="true">');
  });

  it('says how long it usually takes and keeps the polite live region for what changes', () => {
    expect(html).toContain('It usually takes about 30 seconds.');
    expect(html).toMatch(/role="status" aria-live="polite" aria-atomic="false"/);
    expect(html).toContain('data-reading-step-live');
  });

  it('keeps the refresh for a browser without JavaScript', () => {
    expect(render(head)).toContain('<noscript><meta http-equiv="refresh" content="5"></noscript>');
  });
});
