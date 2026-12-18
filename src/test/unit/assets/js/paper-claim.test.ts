/**
 * @jest-environment jsdom
 */

import { redirectTo } from '../../../../main/assets/js/navigate';
import { formatElapsed, initPaperClaimReading, initPaperClaimUpload } from '../../../../main/assets/js/paper-claim';

jest.mock('../../../../main/assets/js/navigate', () => ({ redirectTo: jest.fn() }));

const redirectToMock = redirectTo as jest.Mock;
const fetchMock = jest.fn();

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
};

const readingDom = (elapsedMs = 0, expectedSeconds = 30, live = ''): void => {
  document.body.innerHTML = `<div id="paper-claim-reading" data-status-url="/paper-claim/x/status" data-next-url="/paper-claim/x/review"
    data-elapsed-ms="${elapsedMs}" data-expected-seconds="${expectedSeconds}"
    data-slow-text="Taking longer than usual" data-done-text="The scan has been read">
    <p data-reading-expected>It usually takes about ${expectedSeconds} seconds.</p>
    <p data-reading-timer hidden>This has taken <span data-reading-elapsed></span></p>
    <div data-reading-bar></div>
    <div role="status"><p data-reading-live>${live}</p></div>
    <p data-reading-expired hidden></p><p data-reading-stalled hidden></p></div>`;
};

const q = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;

const matchMedia = (reduced: boolean): void => {
  window.matchMedia = jest.fn().mockReturnValue({ matches: reduced, addEventListener: jest.fn() });
};

describe('formatElapsed', () => {
  it.each([
    [0, '0 seconds'],
    [1, '1 second'],
    [12, '12 seconds'],
    [59.9, '59 seconds'],
    [60, '1 minute'],
    [65, '1 minute 5 seconds'],
    [121, '2 minutes 1 second'],
    [-3, '0 seconds'],
  ])('writes %s seconds as "%s"', (seconds, text) => {
    expect(formatElapsed(seconds)).toBe(text);
  });
});

describe('paper claim reading page', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    global.fetch = fetchMock;
    matchMedia(false);
    readingDom();
  });

  afterEach(() => jest.useRealTimers());

  it('polls every 2 seconds and opens the review when the scan has been read', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'EXTRACTION_SUBMITTED' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'EXTRACTED' }) });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(redirectToMock).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(redirectToMock).toHaveBeenCalledWith('/paper-claim/x/review');
  });

  it('shows how long it has taken, ticking each second, outside the live region', async () => {
    readingDom(12_000);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'EXTRACTION_SUBMITTED' }) });

    initPaperClaimReading();

    expect(q('[data-reading-timer]').hidden).toBe(false);
    expect(q('[data-reading-elapsed]').textContent).toBe('12 seconds');
    expect(q('[data-reading-timer]').closest('[role="status"]')).toBeNull();
    await jest.advanceTimersByTimeAsync(3000);
    expect(q('[data-reading-elapsed]').textContent).toBe('15 seconds');
  });

  it('reads minutes and seconds past a minute', () => {
    readingDom(65_000, 90);

    initPaperClaimReading();

    expect(q('[data-reading-elapsed]').textContent).toBe('1 minute 5 seconds');
  });

  it('swaps what it usually takes for the longer than usual wording at the expected time, announcing it once', async () => {
    readingDom(28_000);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'EXTRACTION_SUBMITTED' }) });

    initPaperClaimReading();
    expect(q('[data-reading-expected]').hidden).toBe(false);
    expect(q('[data-reading-live]').textContent).toBe('');

    await jest.advanceTimersByTimeAsync(2000);

    expect(q('[data-reading-expected]').hidden).toBe(true);
    expect(q('[data-reading-live]').textContent).toBe('Taking longer than usual');
    expect(q('[data-reading-live]').closest('[role="status"]')).not.toBeNull();
  });

  it('does not announce the longer wording again when the page was already past the expected time', () => {
    readingDom(40_000, 30, 'Taking longer than usual');

    initPaperClaimReading();

    expect(q('[data-reading-expected]').hidden).toBe(true);
    expect(q('[data-reading-live]').textContent).toBe('Taking longer than usual');
  });

  it('announces that it is done, and stops the timer', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'FAILED' }) });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    const shown = q('[data-reading-elapsed]').textContent;
    await jest.advanceTimersByTimeAsync(5000);

    expect(q('[data-reading-live]').textContent).toBe('The scan has been read');
    expect(redirectToMock).toHaveBeenCalledWith('/paper-claim/x/review');
    expect(q('[data-reading-elapsed]').textContent).toBe(shown);
  });

  it.each([
    ['asks for less motion', true, true],
    ['has no preference', false, false],
  ])('keeps the bar %s', (_name, reduced, still) => {
    matchMedia(reduced);

    initPaperClaimReading();

    expect(q('[data-reading-bar]').classList.contains('pcs-reading__bar--still')).toBe(still);
  });

  it('follows a change to the motion preference', () => {
    const media = { matches: false, addEventListener: jest.fn() };
    window.matchMedia = jest.fn().mockReturnValue(media);

    initPaperClaimReading();
    const change = media.addEventListener.mock.calls[0][1] as () => void;
    expect(q('[data-reading-bar]').classList.contains('pcs-reading__bar--still')).toBe(false);

    media.matches = true;
    change();

    expect(q('[data-reading-bar]').classList.contains('pcs-reading__bar--still')).toBe(true);
  });

  it('stops and offers to start again when the scan is not found', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    await jest.advanceTimersByTimeAsync(10000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(q('[data-reading-stalled]').hidden).toBe(false);
    expect(q('[data-reading-live]').textContent).toBe('');
  });

  it('stops on an expired scan and offers to upload it again, without looping', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'EXPIRED' }) });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    await jest.advanceTimersByTimeAsync(10000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(redirectToMock).not.toHaveBeenCalled();
    expect(q('[data-reading-expired]').hidden).toBe(false);
  });

  it('stops after five failures in a row', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 502 });

    initPaperClaimReading();
    for (let i = 0; i < 8; i++) {
      await jest.advanceTimersByTimeAsync(2000);
      await flush();
    }

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(q('[data-reading-stalled]').hidden).toBe(false);
  });

  it('keeps polling through errors', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    await jest.advanceTimersByTimeAsync(2000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('paper claim upload page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock;
    document.body.innerHTML = `<div id="paper-claim-upload-errors" tabindex="-1"></div>
      <form id="paper-claim-upload" action="/paper-claim/upload">
        <input type="hidden" name="_csrf" value="csrf-token"><input type="file" name="scan">
        <button id="paper-claim-upload-button">Upload scan</button>
      </form>`;
    initPaperClaimUpload();
  });

  const submit = async (): Promise<void> => {
    document.getElementById('paper-claim-upload')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
  };

  it('uploads with the CSRF token and goes to the reading page', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ next: '/paper-claim/x/reading' }),
    });

    await submit();

    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'x-csrf-token': 'csrf-token' });
    expect(redirectToMock).toHaveBeenCalledWith('/paper-claim/x/reading');
  });

  it('refuses a file over the size limit without uploading it', async () => {
    const form = document.getElementById('paper-claim-upload') as HTMLFormElement;
    form.dataset.maxMb = '1';
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [{ size: 2 * 1024 * 1024 }] });

    await submit();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector('.govuk-error-summary__list')?.textContent).toBe(
      'The scanned paper claim must be smaller than 1MB'
    );
  });

  it.each([
    ['an HTML error page', { ok: false, headers: new Headers({ 'content-type': 'text/html' }), json: jest.fn() }],
    ['a response with no content type', { ok: false, headers: new Headers(), json: jest.fn() }],
  ])('shows the general message for %s without reading it as JSON', async (_name, response) => {
    fetchMock.mockResolvedValue(response);

    await submit();

    expect(response.json).not.toHaveBeenCalled();
    expect(document.querySelector('.govuk-error-summary__list')?.textContent).toBe(
      'The scan could not be uploaded. Try again.'
    );
  });

  it('shows the general message when the request itself fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('network'));

    await submit();

    expect(document.querySelector('.govuk-error-summary__list')?.textContent).toBe(
      'The scan could not be uploaded. Try again.'
    );
  });

  it('goes to sign in again when the session has ended', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, headers: new Headers() });

    await submit();

    expect(redirectToMock).toHaveBeenCalledWith(window.location.href);
    expect(document.querySelector('.govuk-error-summary')).toBeNull();
  });

  it('shows the errors in an error summary and lets the caseworker try again', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
      json: async () => ({ errors: ['The scanned paper claim must be a PDF'] }),
    });

    await submit();

    expect(document.querySelector('.govuk-error-summary__list')?.textContent).toBe(
      'The scanned paper claim must be a PDF'
    );
    expect((document.getElementById('paper-claim-upload-button') as HTMLButtonElement).disabled).toBe(false);
    expect(redirectToMock).not.toHaveBeenCalled();
  });
});
