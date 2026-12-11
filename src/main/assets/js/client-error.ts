export const CLIENT_ERROR_PATH = '/client-error';
// The judge's make order journey and the caseworker's order review journey.
const REPORTED_JOURNEY = /^\/case\/[^/]+\/(make-order|confirm-order-review)(?:\/([a-z-]+))?\/?$/;
const MAX_REPORTS_PER_PAGE = 5;

/**
 * Sends uncaught errors on the make order and order review pages to the server, which logs their stack frames to App Insights.
 * The server keeps only our bundles' file:line:col frames, so nothing the user typed reaches the logs.
 */
export function initClientErrorReporting(): () => void {
  const [, journey, page] = REPORTED_JOURNEY.exec(window.location.pathname) ?? [];
  const csrfToken = document.querySelector<HTMLInputElement>('input[name="_csrf"]')?.value;
  if (!journey || !csrfToken) {
    return () => undefined;
  }
  let reports = 0;

  const report = (error: unknown): void => {
    if (!(error instanceof Error) || reports >= MAX_REPORTS_PER_PAGE) {
      return;
    }
    reports += 1;
    fetch(CLIENT_ERROR_PATH, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
      body: JSON.stringify({ journey, page, name: error.name, stack: error.stack }),
    }).catch(() => undefined);
  };

  const listening = new AbortController();
  window.addEventListener('error', event => report(event.error), { signal: listening.signal });
  window.addEventListener('unhandledrejection', event => report(event.reason), { signal: listening.signal });
  return () => listening.abort();
}
