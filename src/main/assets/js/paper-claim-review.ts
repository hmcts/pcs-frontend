import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

import {
  answerPathForName,
  claimantOptionsFor,
  fieldsForPath,
  isConfirmable,
  pathsRelated,
  polygonPoints,
  regionTop,
} from '@utils/paperClaimReview/linking';
import { calculateDailyCharge } from '@utils/paperClaimReview/money';
import type { PaperClaimReviewStart, ScanField, ScanPage } from '@utils/paperClaimReview/types';

const PDFJS_BASE = '/pdfjs';
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const SVG_NS = 'http://www.w3.org/2000/svg';

interface ClientData {
  documentUrl: string;
  pages: ScanPage[];
  fields: ScanField[];
  divisors: PaperClaimReviewStart['options']['dailyRentDivisors'];
  claimantTypes: PaperClaimReviewStart['options']['claimantTypes'];
}

function readData(): ClientData | undefined {
  const element = document.getElementById('paper-claim-review-data');
  return element?.textContent ? (JSON.parse(element.textContent) as ClientData) : undefined;
}

function controlValue(form: HTMLFormElement, name: string): string {
  const control = form.elements.namedItem(name) as RadioNodeList | HTMLInputElement | HTMLSelectElement | null;
  return control?.value ?? '';
}

/** Shows what depends on an answer only while that answer is given: `name=A|B` or `name!=A|B`. */
export function applyConditions(form: HTMLFormElement): void {
  form.querySelectorAll<HTMLElement>('[data-show-when]').forEach(element => {
    const [, name, negate, values] = /^([^=!]+)(!?)=(.*)$/.exec(element.dataset.showWhen ?? '') ?? [];
    if (!name) {
      return;
    }
    const matches = values.split('|').includes(controlValue(form, name));
    element.hidden = negate ? matches : !matches;
  });
}

/** Shows the daily rate's status and Confirm with the daily charge input for another frequency, and with the daily rate otherwise. */
export function placeFrequencyStatuses(form: HTMLFormElement): void {
  const slot = form.querySelector<HTMLElement>(
    `[data-status-slot="${controlValue(form, 'rent-frequency') === 'OTHER' ? 'other' : 'fixed'}"]`
  );
  if (!slot) {
    return;
  }
  form.querySelectorAll<HTMLElement>('[data-follows-frequency]').forEach(status => {
    if (status.parentElement !== slot) {
      slot.append(status);
    }
  });
}

function renumberDefendants(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('[data-defendant]').forEach((group, index) => {
    const elements = [group, ...Array.from(group.querySelectorAll<HTMLElement>('*'))];
    for (const element of elements) {
      for (const attribute of ['id', 'name', 'for', 'data-show-when', 'aria-describedby']) {
        const value = element.getAttribute(attribute);
        if (value && /defendants-\d+-/.test(value)) {
          element.setAttribute(attribute, value.replace(/defendants-\d+-/g, `defendants-${index}-`));
        }
      }
      if (element.getAttribute('value')?.match(/^remove-defendant-\d+$/)) {
        element.setAttribute('value', `remove-defendant-${index}`);
      }
    }
    group.querySelectorAll('[data-defendant-number]').forEach(number => {
      number.textContent = String(index + 1);
    });
  });
}

/** Offers the claimant types of the chosen country, keeping the chosen type if it still applies. */
export function repopulateClaimantTypes(form: HTMLFormElement, claimantTypes: ClientData['claimantTypes']): void {
  const select = form.querySelector<HTMLSelectElement>('select[name="claimantType"]');
  if (!select) {
    return;
  }
  const chosen = select.value;
  const placeholder = select.options[0];
  const options = claimantOptionsFor(controlValue(form, 'legislativeCountry'), claimantTypes).map(option => {
    const element = document.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    return element;
  });
  select.replaceChildren(...(placeholder?.value === '' ? [placeholder] : []), ...options);
  select.value = options.some(option => option.value === chosen) ? chosen : '';
}

class ScanViewer {
  private doc?: PDFDocumentProxy;
  private pageNumber = 1;
  private zoomIndex = ZOOM_STEPS.indexOf(1);
  private activeField?: string;
  private renderTask?: RenderTask;
  private generation = 0;
  private queue: Promise<void> = Promise.resolve();
  private ready: Promise<void>;

  private readonly stage: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly overlay: SVGSVGElement;
  private readonly status: HTMLElement;
  private readonly toolbar: HTMLElement;
  private onRegionClick: (fieldKey: string) => void = () => undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly data: ClientData
  ) {
    this.stage = root.querySelector<HTMLElement>('[data-scan-stage]')!;
    this.sheet = root.querySelector<HTMLElement>('[data-scan-sheet]')!;
    this.canvas = root.querySelector<HTMLCanvasElement>('[data-scan-canvas]')!;
    this.overlay = root.querySelector<SVGSVGElement>('[data-scan-overlay]')!;
    this.status = root.querySelector<HTMLElement>('[data-scan-status]')!;
    this.toolbar = root.querySelector<HTMLElement>('[role="toolbar"]')!;
    this.ready = this.load();
    this.bindControls();
  }

  setRegionClickHandler(handler: (fieldKey: string) => void): void {
    this.onRegionClick = handler;
  }

  private async load(): Promise<void> {
    try {
      const pdfjs = await import(/* webpackChunkName: "pdfjs" */ 'pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
      this.doc = await pdfjs.getDocument({
        url: this.data.documentUrl,
        wasmUrl: `${PDFJS_BASE}/wasm/`,
        standardFontDataUrl: `${PDFJS_BASE}/standard_fonts/`,
      }).promise;
      this.toolbar.hidden = false;
      await this.render();
    } catch {
      this.doc = undefined;
      this.status.textContent = '';
      const link = document.createElement('a');
      link.className = 'govuk-link';
      link.href = this.data.documentUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open the scan in a new tab (opens in a new tab)';
      this.status.append('The scan could not be shown here. ', link, '.');
    }
  }

  private bindControls(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-scan-page]').forEach(button => {
      button.addEventListener('click', () => void this.goToPage(Number(button.dataset.scanPage)));
    });
    this.root.querySelector('[data-scan-zoom-in]')?.addEventListener('click', () => void this.zoom(1));
    this.root.querySelector('[data-scan-zoom-out]')?.addEventListener('click', () => void this.zoom(-1));
    let timer: number | undefined;
    window.addEventListener('resize', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void this.render(), 150);
    });
  }

  async zoom(direction: number): Promise<void> {
    const next = Math.min(ZOOM_STEPS.length - 1, Math.max(0, this.zoomIndex + direction));
    if (next !== this.zoomIndex) {
      this.zoomIndex = next;
      await this.render();
    }
  }

  async goToPage(number: number): Promise<void> {
    await this.ready;
    if (!this.doc || number < 1 || number > this.doc.numPages) {
      return;
    }
    if (number !== this.pageNumber) {
      this.pageNumber = number;
      await this.render();
    }
  }

  /** Outlines every region of the field more strongly, showing its first region's page and scrolling to it. */
  async highlight(field: ScanField): Promise<void> {
    this.activeField = field.key;
    const first = field.regions[0];
    if (!first) {
      this.drawOverlay();
      return;
    }
    await this.goToPage(first.page);
    this.drawOverlay();
    const top = regionTop(first) * this.sheet.offsetHeight;
    this.stage.scrollTo({ top: Math.max(0, top - this.stage.clientHeight / 3) });
  }

  /** Renders one at a time, so that of two quick requests only the last is drawn, with its overlay and zoom label. */
  private render(): Promise<void> {
    const generation = ++this.generation;
    this.renderTask?.cancel();
    this.queue = this.queue.then(() => this.draw(generation)).catch(() => undefined);
    return this.queue;
  }

  private async draw(generation: number): Promise<void> {
    if (!this.doc || generation !== this.generation) {
      return;
    }
    const page = await this.doc.getPage(this.pageNumber);
    if (generation !== this.generation) {
      return;
    }
    const natural = page.getViewport({ scale: 1 });
    const available = Math.max(200, this.stage.clientWidth - 24);
    const scale = (available / natural.width) * ZOOM_STEPS[this.zoomIndex];
    const viewport = page.getViewport({ scale });
    const ratio = window.devicePixelRatio || 1;

    this.canvas.width = Math.floor(viewport.width * ratio);
    this.canvas.height = Math.floor(viewport.height * ratio);
    this.sheet.style.width = `${viewport.width}px`;
    this.sheet.style.height = `${viewport.height}px`;

    const context = this.canvas.getContext('2d')!;
    this.renderTask = page.render({
      canvas: this.canvas,
      canvasContext: context,
      viewport,
      transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    });
    try {
      await this.renderTask.promise;
    } catch {
      return;
    }
    if (generation !== this.generation) {
      return;
    }

    this.drawOverlay();
    this.updateControls();
  }

  private updateControls(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-scan-page]').forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.scanPage) === this.pageNumber));
    });
    const level = this.root.querySelector('[data-scan-zoom-level]');
    if (level) {
      level.textContent = `${Math.round(ZOOM_STEPS[this.zoomIndex] * 100)}%`;
    }
  }

  private drawOverlay(): void {
    this.overlay.replaceChildren();
    for (const field of this.data.fields) {
      for (const region of field.regions.filter(candidate => candidate.page === this.pageNumber)) {
        const polygon = document.createElementNS(SVG_NS, 'polygon');
        polygon.setAttribute('points', polygonPoints(region));
        polygon.setAttribute(
          'class',
          `pcs-region pcs-region--${field.outcome.toLowerCase()}${field.key === this.activeField ? ' pcs-region--active' : ''}`
        );
        polygon.dataset.field = field.key;
        polygon.addEventListener('click', () => this.onRegionClick(field.key));
        this.overlay.append(polygon);
      }
    }
  }
}

function inputsForField(form: HTMLFormElement, field: ScanField): HTMLElement[] {
  return Array.from(form.querySelectorAll<HTMLElement>('input[name], select[name], textarea[name]')).filter(element => {
    const path = answerPathForName((element as HTMLInputElement).name);
    return (
      path !== undefined &&
      (element as HTMLInputElement).type !== 'hidden' &&
      !element.closest('[hidden]') &&
      field.answers.some(answer => pathsRelated(answer, path))
    );
  });
}

function bindChecked(form: HTMLFormElement, data: ClientData): void {
  const counter = form.querySelector<HTMLElement>('[data-checked-count]');
  const confirmBoxes = (): HTMLInputElement[] =>
    Array.from(form.querySelectorAll<HTMLInputElement>('input[name="checked"]'));
  const total = form.querySelector<HTMLElement>('[data-confirmable-count]');
  const update = (): void => {
    const shown = confirmBoxes().filter(box => !box.closest('[hidden]'));
    if (counter) {
      counter.textContent = String(shown.filter(box => box.checked).length);
    }
    if (total) {
      total.textContent = String(shown.length);
    }
  };

  const markEdited = (event: Event): void => {
    const target = event.target as HTMLInputElement;
    const path = target.name ? answerPathForName(target.name) : undefined;
    if (!path) {
      return;
    }
    for (const field of fieldsForPath(data.fields, path).filter(isConfirmable)) {
      const box = form.querySelector<HTMLInputElement>(`input[name="checked"][value="${field.key}"]`);
      if (box) {
        box.checked = true;
      }
    }
    update();
  };

  update();
  form.addEventListener('input', markEdited);
  form.addEventListener('change', update);
  form.addEventListener('change', event => {
    if ((event.target as HTMLInputElement).name === 'checked') {
      update();
    } else {
      markEdited(event);
    }
  });
}

function bindDailyCharge(form: HTMLFormElement, data: ClientData): void {
  const output = form.querySelector<HTMLElement>('[data-calculated-daily-charge]');
  if (!output) {
    return;
  }
  const update = (): void => {
    const charge = calculateDailyCharge(
      controlValue(form, 'rent-amount'),
      controlValue(form, 'rent-frequency'),
      data.divisors
    );
    output.textContent = charge ? `£${charge}` : 'Enter the rent amount and how often it is paid';
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
}

function bindDefendants(form: HTMLFormElement): void {
  const container = form.querySelector<HTMLElement>('[data-defendants]');
  const template = document.getElementById('defendant-template') as HTMLTemplateElement | null;
  if (!container || !template) {
    return;
  }

  form.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const remove = target.closest<HTMLElement>('[data-remove-defendant]');
    if (remove) {
      event.preventDefault();
      remove.closest('[data-defendant]')?.remove();
      renumberDefendants(container);
      applyConditions(form);
      return;
    }
    if (target.closest('[data-add-defendant]')) {
      event.preventDefault();
      const count = container.querySelectorAll('[data-defendant]').length;
      container.insertAdjacentHTML('beforeend', template.innerHTML.replace(/__INDEX__/g, String(count)));
      renumberDefendants(container);
      applyConditions(form);
      container.querySelector<HTMLElement>('[data-defendant]:last-of-type input')?.focus();
    }
  });
}

export function initPaperClaimReview(): void {
  const data = readData();
  const form = document.getElementById('paper-claim-review-details') as HTMLFormElement | null;
  const viewerRoot = document.getElementById('scan-viewer');
  if (!data || !form || !viewerRoot) {
    return;
  }

  const refresh = (): void => {
    placeFrequencyStatuses(form);
    applyConditions(form);
  };
  refresh();
  form.addEventListener('change', refresh);
  form.addEventListener('input', refresh);
  bindChecked(form, data);
  bindDailyCharge(form, data);
  bindDefendants(form);
  form.addEventListener('change', event => {
    if ((event.target as HTMLInputElement).name === 'legislativeCountry') {
      repopulateClaimantTypes(form, data.claimantTypes);
    }
  });

  const viewer = new ScanViewer(viewerRoot, data);

  form.addEventListener('focusin', event => {
    const target = event.target as HTMLInputElement;
    const path = target.name === 'checked' ? undefined : target.name && answerPathForName(target.name);
    const fields =
      target.name === 'checked'
        ? data.fields.filter(field => field.key === target.value)
        : path
          ? fieldsForPath(data.fields, path)
          : [];
    const exact = fields.filter(field => path && field.answers.includes(path));
    const field = [...exact, ...fields].find(candidate => candidate.regions.length > 0);
    if (field) {
      void viewer.highlight(field);
    }
  });

  viewer.setRegionClickHandler(fieldKey => {
    const field = data.fields.find(candidate => candidate.key === fieldKey);
    const input = field && inputsForField(form, field)[0];
    if (input) {
      input.scrollIntoView({ block: 'center' });
      input.focus();
    } else if (field) {
      void viewer.highlight(field);
    }
  });
}
