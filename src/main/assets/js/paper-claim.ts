import { redirectTo } from './navigate';

const POLL_MS = 2000;
const MAX_FAILURES_IN_A_ROW = 5;
const UPLOAD_FAILED = 'The scan could not be uploaded. Try again.';
class UploadRefused extends Error {
  constructor(readonly errors: string[]) {
    super('The upload was refused');
  }
}

const FINISHED = ['EXTRACTED', 'FAILED', 'ANSWERS_SAVED', 'CASE_CREATED'];

/** Polls the scan until it has been read, then opens the review. */
export function initPaperClaimReading(): void {
  const root = document.getElementById('paper-claim-reading');
  if (!root?.dataset.statusUrl || !root.dataset.nextUrl) {
    return;
  }
  const { statusUrl, nextUrl } = root.dataset;
  const slowAfterMs = Number(root.dataset.slowAfterMs);
  const startedAt = Date.now() - Number(root.dataset.elapsedMs ?? 0);
  const slow = root.querySelector<HTMLElement>('[data-reading-slow]');

  const stalled = root.querySelector<HTMLElement>('[data-reading-stalled]');
  let failures = 0;

  const expired = root.querySelector<HTMLElement>('[data-reading-expired]');

  const stop = (): void => {
    if (slow) {
      slow.hidden = true;
    }
    if (stalled) {
      stalled.hidden = false;
    }
  };

  const poll = async (): Promise<void> => {
    try {
      const response = await fetch(statusUrl, { headers: { Accept: 'application/json' } });
      if (response.status === 404 || response.status === 401 || response.status === 403 || response.redirected) {
        return stop();
      }
      if (response.ok) {
        failures = 0;
        const { status } = (await response.json()) as { status: string };
        if (status === 'EXPIRED') {
          if (slow) {
            slow.hidden = true;
          }
          if (expired) {
            expired.hidden = false;
          }
          return;
        }
        if (FINISHED.includes(status)) {
          redirectTo(nextUrl);
          return;
        }
      } else {
        failures += 1;
      }
    } catch {
      failures += 1;
    }
    if (failures >= MAX_FAILURES_IN_A_ROW) {
      return stop();
    }
    if (slow && Date.now() - startedAt >= slowAfterMs) {
      slow.hidden = false;
    }
    window.setTimeout(() => void poll(), POLL_MS);
  };

  window.setTimeout(() => void poll(), POLL_MS);
}

function showErrors(container: HTMLElement, errors: string[]): void {
  container.replaceChildren();
  const summary = document.createElement('div');
  summary.className = 'govuk-error-summary';
  summary.dataset.module = 'govuk-error-summary';
  const wrapper = document.createElement('div');
  wrapper.setAttribute('role', 'alert');
  const title = document.createElement('h2');
  title.className = 'govuk-error-summary__title';
  title.textContent = 'There is a problem';
  const body = document.createElement('div');
  body.className = 'govuk-error-summary__body';
  const list = document.createElement('ul');
  list.className = 'govuk-list govuk-error-summary__list';
  for (const error of errors) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#scan';
    link.textContent = error;
    item.append(link);
    list.append(item);
  }
  body.append(list);
  wrapper.append(title, body);
  summary.append(wrapper);
  container.append(summary);
  container.focus();
}

/** Uploads the scan from the page, as the script is what carries the CSRF token on a file upload. */
export function initPaperClaimUpload(): void {
  const form = document.getElementById('paper-claim-upload') as HTMLFormElement | null;
  const errors = document.getElementById('paper-claim-upload-errors');
  const button = document.getElementById('paper-claim-upload-button') as HTMLButtonElement | null;
  if (!form || !errors || !button) {
    return;
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const maxMb = Number(form.dataset.maxMb);
    const file = form.querySelector<HTMLInputElement>('input[type="file"]')?.files?.[0];
    if (file && maxMb > 0 && file.size > maxMb * 1024 * 1024) {
      showErrors(errors, [`The scanned paper claim must be smaller than ${maxMb}MB`]);
      return;
    }
    const csrf = form.querySelector<HTMLInputElement>('input[name="_csrf"]')?.value ?? '';
    button.disabled = true;
    button.setAttribute('aria-disabled', 'true');
    void fetch(form.action, {
      method: 'POST',
      body: new FormData(form),
      headers: { 'x-csrf-token': csrf, Accept: 'application/json' },
    })
      .then(async response => {
        if (response.status === 401) {
          redirectTo(window.location.href);
          return;
        }
        const isJson = response.headers.get('content-type')?.includes('application/json');
        const body = isJson ? ((await response.json()) as { next?: string; errors?: string[] }) : {};
        if (response.ok && body.next) {
          redirectTo(body.next);
          return;
        }
        throw new UploadRefused(body.errors ?? []);
      })
      .catch((error: unknown) => {
        const messages = error instanceof UploadRefused && error.errors.length > 0 ? error.errors : [UPLOAD_FAILED];
        showErrors(errors, messages);
        button.disabled = false;
        button.removeAttribute('aria-disabled');
      });
  });
}
