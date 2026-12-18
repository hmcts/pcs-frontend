/**
 * @jest-environment jsdom
 */

import { redirectTo } from '../../../../main/assets/js/navigate';
import { initPaperClaimReading, initPaperClaimUpload } from '../../../../main/assets/js/paper-claim';

jest.mock('../../../../main/assets/js/navigate', () => ({ redirectTo: jest.fn() }));

const redirectToMock = redirectTo as jest.Mock;
const fetchMock = jest.fn();

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
};

describe('paper claim reading page', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    global.fetch = fetchMock;
    document.body.innerHTML = `<div id="paper-claim-reading" data-status-url="/paper-claim/x/status" data-next-url="/paper-claim/x/review" data-elapsed-ms="59000" data-slow-after-ms="60000">
      <p data-reading-slow hidden>Taking longer</p></div>`;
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

  it('opens the review when the scan could not be read', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'FAILED' }) });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();

    expect(redirectToMock).toHaveBeenCalledWith('/paper-claim/x/review');
  });

  it('stops and offers to start again when the scan is not found', async () => {
    document.body.innerHTML = `<div id="paper-claim-reading" data-status-url="/s" data-next-url="/n" data-elapsed-ms="0" data-slow-after-ms="60000">
      <p data-reading-slow hidden></p><p data-reading-stalled hidden></p></div>`;
    fetchMock.mockResolvedValue({ ok: false, status: 404 });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    await jest.advanceTimersByTimeAsync(10000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>('[data-reading-stalled]')?.hidden).toBe(false);
  });

  it('stops on an expired scan and offers to upload it again, without looping', async () => {
    document.body.innerHTML = `<div id="paper-claim-reading" data-status-url="/s" data-next-url="/n" data-elapsed-ms="0" data-slow-after-ms="60000">
      <p data-reading-slow hidden></p><p data-reading-expired hidden></p></div>`;
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: 'EXPIRED' }) });

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();
    await jest.advanceTimersByTimeAsync(10000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(redirectToMock).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>('[data-reading-expired]')?.hidden).toBe(false);
  });

  it('stops after five failures in a row', async () => {
    document.body.innerHTML = `<div id="paper-claim-reading" data-status-url="/s" data-next-url="/n" data-elapsed-ms="0" data-slow-after-ms="60000">
      <p data-reading-slow hidden></p><p data-reading-stalled hidden></p></div>`;
    fetchMock.mockResolvedValue({ ok: false, status: 502 });

    initPaperClaimReading();
    for (let i = 0; i < 8; i++) {
      await jest.advanceTimersByTimeAsync(2000);
      await flush();
    }

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(document.querySelector<HTMLElement>('[data-reading-stalled]')?.hidden).toBe(false);
  });

  it('says it is taking longer than usual after a minute and keeps polling through errors', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    initPaperClaimReading();
    await jest.advanceTimersByTimeAsync(2000);
    await flush();

    expect(document.querySelector<HTMLElement>('[data-reading-slow]')?.hidden).toBe(false);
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
