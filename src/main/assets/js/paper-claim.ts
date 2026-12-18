import { redirectTo } from './navigate';

const POLL_MS = 2000;
const SLOW_AFTER_MS = 60_000;
const FINISHED = ['EXTRACTED', 'FAILED', 'ANSWERS_SAVED', 'CASE_CREATED'];

/** Polls the scan until it has been read, then opens the review. */
export function initPaperClaimReading(): void {
  const root = document.getElementById('paper-claim-reading');
  if (!root?.dataset.statusUrl || !root.dataset.nextUrl) {
    return;
  }
  const { statusUrl, nextUrl } = root.dataset;
  const startedAt = Date.now() - Number(root.dataset.elapsedMs ?? 0);
  const slow = root.querySelector<HTMLElement>('[data-reading-slow]');

  const poll = async (): Promise<void> => {
    try {
      const response = await fetch(statusUrl, { headers: { Accept: 'application/json' } });
      if (response.ok) {
        const { status } = (await response.json()) as { status: string };
        if (FINISHED.includes(status)) {
          redirectTo(nextUrl);
          return;
        }
      }
    } catch {
      // The next poll tries again.
    }
    if (slow && Date.now() - startedAt >= SLOW_AFTER_MS) {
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
    const csrf = form.querySelector<HTMLInputElement>('input[name="_csrf"]')?.value ?? '';
    button.disabled = true;
    button.setAttribute('aria-disabled', 'true');
    void fetch(form.action, {
      method: 'POST',
      body: new FormData(form),
      headers: { 'x-csrf-token': csrf, Accept: 'application/json' },
    })
      .then(async response => {
        const body = (await response.json()) as { next?: string; errors?: string[] };
        if (response.ok && body.next) {
          redirectTo(body.next);
          return;
        }
        throw new Error(body.errors?.join('\n') ?? 'failed');
      })
      .catch((error: Error) => {
        const messages =
          error.message === 'failed' ? ['The scan could not be uploaded. Try again'] : error.message.split('\n');
        showErrors(errors, messages);
        button.disabled = false;
        button.removeAttribute('aria-disabled');
      });
  });
}
