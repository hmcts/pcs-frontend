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

const TICK_MS = 1000;
const READING_TEXT_AFTER_MS = 3000;
const FINAL_STEP_MS = 600;

const STEP_OPENING = 0;
const STEP_EXTRACTING = 1;
const STEP_READING_TEXT = 2;
const STEP_MAPPING = 3;
const STEP_VALIDATING = 4;

const plural = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;

/** How long the scan has been read for, such as "12 seconds" or "1 minute 5 seconds". */
export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) {
    return plural(rest, 'second');
  }
  return rest === 0 ? plural(minutes, 'minute') : `${plural(minutes, 'minute')} ${plural(rest, 'second')}`;
}

/**
 * Shows how long the scan has been read for and polls it until it has, then opens the review. Only the changes that
 * matter are announced: going past the expected time, and being done. The timer itself is not in the live region.
 */
export function initPaperClaimReading(): void {
  const root = document.getElementById('paper-claim-reading');
  if (!root?.dataset.statusUrl || !root.dataset.nextUrl) {
    return;
  }
  const { statusUrl, nextUrl } = root.dataset;
  const expectedMs = Number(root.dataset.expectedSeconds) * 1000;
  const startedAt = Date.now() - Number(root.dataset.elapsedMs ?? 0);
  const live = root.querySelector<HTMLElement>('[data-reading-live]');
  const expectedText = root.querySelector<HTMLElement>('[data-reading-expected]');
  const timer = root.querySelector<HTMLElement>('[data-reading-timer]');
  const elapsed = root.querySelector<HTMLElement>('[data-reading-elapsed]');
  const bar = root.querySelector<HTMLElement>('[data-reading-bar]');
  const stalled = root.querySelector<HTMLElement>('[data-reading-stalled]');
  const expired = root.querySelector<HTMLElement>('[data-reading-expired]');
  let failures = 0;
  let announcedSlow = false;

  const stepItems = Array.from(root.querySelectorAll<HTMLElement>('[data-reading-step]'));
  const stepLive = root.querySelector<HTMLElement>('[data-reading-step-live]');
  let step = -1;
  let advanceTimer: number | undefined;

  /** Marks the steps before this one done and this one current, with the bar under it; steps only go forward. */
  const showStep = (number: number): void => {
    if (stepItems.length === 0 || number <= step || number >= stepItems.length) {
      return;
    }
    step = number;
    stepItems.forEach((item, index) => {
      item.classList.toggle('pcs-steps__item--done', index < number);
      item.classList.toggle('pcs-steps__item--current', index === number);
      if (index === number) {
        item.setAttribute('aria-current', 'step');
        if (bar) {
          item.append(bar);
        }
      } else {
        item.removeAttribute('aria-current');
      }
    });
    if (stepLive) {
      stepLive.textContent = stepItems[number].querySelector('.pcs-steps__text')?.textContent ?? '';
    }
  };

  const completeSteps = (): void => {
    stepItems.forEach(item => {
      item.classList.add('pcs-steps__item--done');
      item.classList.remove('pcs-steps__item--current');
      item.removeAttribute('aria-current');
    });
  };

  /** Follows the status: extracting, then, after a few seconds, reading text, which it holds until the status changes. */
  const followStatus = (status: string): void => {
    if (status === 'EXTRACTION_SUBMITTED' && step < STEP_EXTRACTING) {
      showStep(STEP_EXTRACTING);
      advanceTimer = window.setTimeout(() => showStep(STEP_READING_TEXT), READING_TEXT_AFTER_MS);
    }
  };

  /** Once the scan has been read, ticks through mapping and validating, then carries on. */
  const tickThrough = (then: () => void): void => {
    window.clearTimeout(advanceTimer);
    if (stepItems.length === 0) {
      return then();
    }
    showStep(STEP_MAPPING);
    window.setTimeout(() => {
      showStep(STEP_VALIDATING);
      window.setTimeout(() => {
        completeSteps();
        then();
      }, FINAL_STEP_MS);
    }, FINAL_STEP_MS);
  };
  showStep(STEP_OPENING);

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const showMotion = (): void => {
    bar?.classList.toggle('pcs-reading__bar--still', Boolean(reducedMotion?.matches));
  };
  showMotion();
  reducedMotion?.addEventListener?.('change', showMotion);

  const tick = (): void => {
    const ms = Date.now() - startedAt;
    if (elapsed) {
      elapsed.textContent = formatElapsed(ms / 1000);
    }
    if (ms >= expectedMs) {
      if (expectedText) {
        expectedText.hidden = true;
      }
      if (!announcedSlow) {
        announcedSlow = true;
        if (live) {
          live.textContent = root.dataset.slowText ?? '';
        }
      }
    }
  };
  if (timer) {
    timer.hidden = false;
  }
  announcedSlow = Boolean(live?.textContent?.trim());
  tick();
  const ticker = window.setInterval(tick, TICK_MS);

  const finish = (): void => {
    window.clearTimeout(advanceTimer);
    window.clearInterval(ticker);
    if (bar) {
      bar.hidden = true;
    }
  };

  const stop = (): void => {
    finish();
    if (live) {
      live.textContent = '';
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
          finish();
          if (live) {
            live.textContent = '';
          }
          if (expired) {
            expired.hidden = false;
          }
          return;
        }
        const done = (): void => {
          finish();
          if (live) {
            live.textContent = root.dataset.doneText ?? '';
          }
          redirectTo(nextUrl);
        };
        if (status === 'EXTRACTED') {
          tickThrough(done);
          return;
        }
        if (FINISHED.includes(status)) {
          window.clearTimeout(advanceTimer);
          done();
          return;
        }
        followStatus(status);
      } else {
        failures += 1;
      }
    } catch {
      failures += 1;
    }
    if (failures >= MAX_FAILURES_IN_A_ROW) {
      return stop();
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
