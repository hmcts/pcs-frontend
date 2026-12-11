/**
 * @jest-environment jsdom
 */

import { CLIENT_ERROR_PATH, initClientErrorReporting } from '../../../../main/assets/js/client-error';

describe('initClientErrorReporting', () => {
  let mockFetch: jest.Mock;
  let stopReporting: () => void = () => undefined;

  beforeEach(() => {
    mockFetch = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = mockFetch;
    document.body.innerHTML = '<form><input type="hidden" name="_csrf" value="token-1"></form>';
    window.history.pushState({}, '', '/case/1234123412341234/make-order');
  });

  afterEach(() => stopReporting());

  const throwUncaught = (error: Error) => window.dispatchEvent(new ErrorEvent('error', { error }));

  it('posts the error name and stack with the CSRF token', () => {
    stopReporting = initClientErrorReporting();
    const error = new TypeError('broken');

    throwUncaught(error);

    expect(mockFetch).toHaveBeenCalledWith(CLIENT_ERROR_PATH, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'token-1' },
      body: JSON.stringify({ journey: 'make-order', name: 'TypeError', stack: error.stack }),
    });
  });

  it('reports from the caseworker order review pages', () => {
    window.history.pushState({}, '', '/case/1234123412341234/confirm-order-review/record');
    stopReporting = initClientErrorReporting();

    throwUncaught(new Error('broken'));

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual(
      expect.objectContaining({ journey: 'confirm-order-review', page: 'record' })
    );
  });

  it('does nothing on other pages', () => {
    window.history.pushState({}, '', '/case/1234123412341234/hearings');
    stopReporting = initClientErrorReporting();

    throwUncaught(new Error('broken'));

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('reports unhandled promise rejections', () => {
    stopReporting = initClientErrorReporting();
    const rejection = new Event('unhandledrejection') as Event & { reason: unknown };
    rejection.reason = new Error('rejected');

    window.dispatchEvent(rejection);

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('sends at most five reports from one page', () => {
    stopReporting = initClientErrorReporting();

    for (let i = 0; i < 8; i += 1) {
      throwUncaught(new Error(`error ${i}`));
    }

    expect(mockFetch).toHaveBeenCalledTimes(5);
  });

  it('does nothing without a CSRF token on the page', () => {
    document.body.innerHTML = '';
    stopReporting = initClientErrorReporting();

    throwUncaught(new Error('broken'));

    expect(mockFetch).not.toHaveBeenCalled();
  });
});
