import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

import {
  GROUND_REASON_MAX_LENGTH,
  type ReasonSource,
  addedTo,
  keyReasons,
  reasonForNote,
  withoutGroundPrefix,
} from '@utils/paperClaimReview/groundReasons';
import {
  groundSetNameFor,
  groundsFor,
  groundsQuestionAnswered,
  groundsToTick,
  groupGrounds,
} from '@utils/paperClaimReview/grounds';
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
import { isOtherFeeBranch } from '@utils/paperClaimReview/pages';
import type {
  GroundOption,
  PaperClaimGroundReason,
  PaperClaimReviewStart,
  ScanField,
  ScanPage,
} from '@utils/paperClaimReview/types';

const PDFJS_BASE = '/pdfjs';
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const SVG_NS = 'http://www.w3.org/2000/svg';

interface ClientData {
  documentUrl: string;
  pages: (ScanPage & { label: string })[];
  /** Whether anything was located on the scan, so the answers can be shown a page at a time. */
  paged: boolean;
  initialPage: number;
  fields: ScanField[];
  divisors: PaperClaimReviewStart['options']['dailyRentDivisors'];
  claimantTypes: PaperClaimReviewStart['options']['claimantTypes'];
  groundSets: PaperClaimReviewStart['options']['groundSets'];
  groundSetFor: PaperClaimReviewStart['options']['groundSetFor'];
  groundReasons: PaperClaimGroundReason[];
  unassignedReasons: string[];
  namedGrounds: string[];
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

/**
 * There is one agreement for the signer chosen: the other signer's box is cleared and left out of what is posted,
 * so changing signer after ticking never leaves two values.
 */
export function syncAgreements(form: HTMLFormElement): void {
  form.querySelectorAll<HTMLInputElement>('input[name="statementOfTruth-agreement"]').forEach(box => {
    const hidden = Boolean(box.closest('[hidden]'));
    if (hidden) {
      box.checked = false;
    }
    box.disabled = hidden;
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

interface RepeatedGroup {
  /** The attribute marking each group, and the container they sit in. */
  group: string;
  container: string;
  template: string;
  /** What the group's control names start with, as in `defendants-0-firstName`. */
  prefix: string;
  add: string;
  remove: string;
  removeValue: string;
  number: string;
  /** The number shown for the first group: claimant 2 is the first additional claimant. */
  firstNumber: number;
}

const DEFENDANTS: RepeatedGroup = {
  group: 'data-defendant',
  container: 'data-defendants',
  template: 'defendant-template',
  prefix: 'defendants',
  add: 'data-add-defendant',
  remove: 'data-remove-defendant',
  removeValue: 'remove-defendant',
  number: 'data-defendant-number',
  firstNumber: 1,
};

const CLAIMANTS: RepeatedGroup = {
  group: 'data-claimant',
  container: 'data-claimants',
  template: 'claimant-template',
  prefix: 'additionalClaimants',
  add: 'data-add-claimant',
  remove: 'data-remove-claimant',
  removeValue: 'remove-claimant',
  number: 'data-claimant-number',
  firstNumber: 2,
};

function renumber(container: HTMLElement, repeated: RepeatedGroup): void {
  const controlName = new RegExp(`${repeated.prefix}-\\d+-`, 'g');
  const removeValue = new RegExp(`^${repeated.removeValue}-\\d+$`);
  container.querySelectorAll<HTMLElement>(`[${repeated.group}]`).forEach((group, index) => {
    const elements = [group, ...Array.from(group.querySelectorAll<HTMLElement>('*'))];
    for (const element of elements) {
      for (const attribute of ['id', 'name', 'for', 'data-show-when', 'aria-describedby']) {
        const value = element.getAttribute(attribute);
        if (value && controlName.test(value)) {
          controlName.lastIndex = 0;
          element.setAttribute(attribute, value.replace(controlName, `${repeated.prefix}-${index}-`));
        }
        controlName.lastIndex = 0;
      }
      if (removeValue.test(element.getAttribute('value') ?? '')) {
        element.setAttribute('value', `${repeated.removeValue}-${index}`);
      }
    }
    group.querySelectorAll(`[${repeated.number}]`).forEach(number => {
      number.textContent = String(index + repeated.firstNumber);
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

const THUMBNAIL_WIDTH = 100;
const NEEDS_CHECK = ['LOW_CONFIDENCE', 'UNREADABLE', 'MISSING'];

class ScanViewer {
  private doc?: PDFDocumentProxy;
  private pageNumber: number;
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
  private onRegionHover: (fieldKey: string | null) => void = () => undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly data: ClientData,
    private readonly thumbnails: HTMLElement | null = null
  ) {
    this.pageNumber = data.initialPage || 1;
    this.stage = root.querySelector<HTMLElement>('[data-scan-stage]')!;
    this.sheet = root.querySelector<HTMLElement>('[data-scan-sheet]')!;
    this.canvas = root.querySelector<HTMLCanvasElement>('[data-scan-canvas]')!;
    this.overlay = root.querySelector<SVGSVGElement>('[data-scan-overlay]')!;
    this.status = root.querySelector<HTMLElement>('[data-scan-status]')!;
    this.toolbar = root.querySelector<HTMLElement>('[role="toolbar"]')!;
    this.ready = this.load();
    this.bindControls();
  }

  setRegionHandlers(onClick: (fieldKey: string) => void, onHover: (fieldKey: string | null) => void): void {
    this.onRegionClick = onClick;
    this.onRegionHover = onHover;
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
      void this.renderThumbnails();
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

  /** Draws each page small, one after the other, so the pages are there to choose from. */
  private async renderThumbnails(): Promise<void> {
    const canvases = Array.from(this.thumbnails?.querySelectorAll<HTMLCanvasElement>('[data-thumb-canvas]') ?? []);
    for (const canvas of canvases) {
      const number = Number(canvas.closest<HTMLElement>('[data-scan-page]')?.dataset.scanPage);
      try {
        const page = await this.doc?.getPage(number);
        if (!page) {
          return;
        }
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: THUMBNAIL_WIDTH / natural.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
      } catch {
        // A page that will not draw is left blank; its label still names it.
      }
    }
  }

  private bindControls(): void {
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

  get page(): number {
    return this.pageNumber;
  }

  async setPage(number: number): Promise<void> {
    if (number === this.pageNumber) {
      return;
    }
    this.pageNumber = number;
    await this.ready;
    await this.render();
  }

  scrollToTop(): void {
    this.stage.scrollTo?.({ top: 0 });
  }

  /** Outlines every region of the field on the page shown, more strongly than the others; null clears it. */
  setActive(fieldKey: string | null): void {
    this.activeField = fieldKey ?? undefined;
    this.overlay.querySelectorAll<SVGElement>('[data-field]').forEach(polygon => {
      polygon.classList.toggle('pcs-region--active', polygon.dataset.field === this.activeField);
    });
  }

  /** Scrolls the field's first region on the page shown into view. */
  scrollToField(field: ScanField): void {
    const first = field.regions.find(region => region.page === this.pageNumber);
    if (first) {
      const top = regionTop(first) * this.sheet.offsetHeight;
      this.stage.scrollTo?.({ top: Math.max(0, top - this.stage.clientHeight / 3) });
    }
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
    this.updateZoomLevel();
  }

  private updateZoomLevel(): void {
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
        polygon.addEventListener('mouseenter', () => this.onRegionHover(field.key));
        polygon.addEventListener('mouseleave', () => this.onRegionHover(null));
        this.overlay.append(polygon);
      }
    }
  }
}

/** The inputs of a field's answers on the page shown. */
function inputsForField(form: HTMLFormElement, field: ScanField): HTMLElement[] {
  return Array.from(form.querySelectorAll<HTMLElement>('input[name], select[name], textarea[name]')).filter(element => {
    const path = answerPathForName((element as HTMLInputElement).name);
    return (
      path !== undefined &&
      (element as HTMLInputElement).type !== 'hidden' &&
      !element.closest('[hidden], [data-off-page]') &&
      field.answers.some(answer => pathsRelated(answer, path))
    );
  });
}

/** Ticks Confirm for the fields an answer was edited for, and tells the page when a field is dealt with. */
function bindChecked(form: HTMLFormElement, data: ClientData, touched: Set<string>, onChange: () => void): void {
  const markEdited = (event: Event): void => {
    const target = event.target as HTMLInputElement;
    const path = target.name ? answerPathForName(target.name) : undefined;
    if (!path) {
      return;
    }
    if (target.name === 'fees') {
      // Choosing how the fee is paid is not filling in its reason, method or account.
      onChange();
      return;
    }
    for (const field of fieldsForPath(data.fields, path)) {
      touched.add(field.key);
      if (isConfirmable(field)) {
        const box = form.querySelector<HTMLInputElement>(`input[name="checked"][value="${field.key}"]`);
        if (box) {
          box.checked = true;
        }
      }
    }
    onChange();
  };

  form.addEventListener('input', markEdited);
  form.addEventListener('change', event => {
    if ((event.target as HTMLInputElement).name === 'checked') {
      onChange();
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

/** Adds and removes the groups of questions that repeat, such as each defendant. */
function bindRepeated(form: HTMLFormElement, repeated: RepeatedGroup): void {
  const container = form.querySelector<HTMLElement>(`[${repeated.container}]`);
  const template = document.getElementById(repeated.template) as HTMLTemplateElement | null;
  if (!container || !template) {
    return;
  }

  form.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const remove = target.closest<HTMLElement>(`[${repeated.remove}]`);
    if (remove) {
      event.preventDefault();
      remove.closest(`[${repeated.group}]`)?.remove();
      renumber(container, repeated);
      applyConditions(form);
      return;
    }
    if (target.closest(`[${repeated.add}]`)) {
      event.preventDefault();
      const count = container.querySelectorAll(`[${repeated.group}]`).length;
      container.insertAdjacentHTML('beforeend', template.innerHTML.replace(/__INDEX__/g, String(count)));
      renumber(container, repeated);
      applyConditions(form);
      container.querySelector<HTMLElement>(`[${repeated.group}]:last-of-type input`)?.focus();
    }
  });
}

/**
 * What the caseworker has ticked or unticked for each ground the form has shown, kept while no set applies or a
 * different one does. A ground never shown before starts as the scan ticked it.
 */
const knownGrounds = new WeakMap<HTMLFormElement, Map<string, boolean>>();

/** Shows the grounds that apply to the claim, keeping the caseworker's choices when the set changes. */
export function refreshGrounds(
  form: HTMLFormElement,
  data: Pick<ClientData, 'groundSets' | 'groundSetFor'> & { namedGrounds?: string[] }
): void {
  const container = form.querySelector<HTMLElement>('[data-grounds]');
  const chosenMarker = form.querySelector<HTMLInputElement>('[data-grounds-chosen]');
  const hint = form.querySelector<HTMLElement>('[data-grounds-hint]');
  const description = form.querySelector<HTMLElement>('[data-grounds-description]');
  if (!container || !chosenMarker) {
    return;
  }

  const question = {
    country: controlValue(form, 'legislativeCountry'),
    tenancyType: controlValue(form, 'tenancy-type'),
    tenancyWalesType: controlValue(form, 'tenancy-walesType'),
    claimantType: controlValue(form, 'claimantType'),
  };
  const set = groundsFor(data, question);
  const boxes = (): HTMLInputElement[] =>
    Array.from(container.querySelectorAll<HTMLInputElement>('input[name="grounds"]'));
  const shown = boxes().map(box => box.value);

  const known = knownGrounds.get(form) ?? new Map<string, boolean>();
  knownGrounds.set(form, known);
  boxes().forEach(box => known.set(box.value, box.checked));

  if (!set) {
    container.replaceChildren();
  } else if (set.map(ground => ground.value).join('|') !== shown.join('|')) {
    const initial = groundsToTick(set, [], false, data.namedGrounds);
    const ticked = set
      .filter(ground => known.get(ground.value) ?? initial.includes(ground.value))
      .map(ground => ground.value);
    container.replaceChildren(...groundGroupElements(set, ticked));
  }
  chosenMarker.disabled = !set;
  const setMarker = form.querySelector<HTMLInputElement>('[data-grounds-set]');
  if (setMarker) {
    setMarker.disabled = !set;
    setMarker.value = groundSetNameFor(data, question) ?? '';
  }
  const answered = groundsQuestionAnswered(question);
  if (hint) {
    hint.hidden = Boolean(set) || answered;
  }
  const none = form.querySelector<HTMLElement>('[data-grounds-none]');
  if (none) {
    none.hidden = Boolean(set) || !answered;
  }
  if (description) {
    description.hidden = !boxes().some(box => box.checked && box.hasAttribute('data-needs-description'));
  }
}

function reasonElement(value: string, label: string, text: string): HTMLElement {
  const id = `particulars-groundReasons-${value}`;
  const wrapper = document.createElement('div');
  wrapper.className = 'pcs-reason';
  wrapper.setAttribute('data-reason-for', value);
  wrapper.setAttribute('data-reason-label', label);
  const group = document.createElement('div');
  group.className = 'govuk-form-group';
  const heading = document.createElement('label');
  heading.className = 'govuk-label govuk-label--s';
  heading.htmlFor = id;
  heading.textContent = `Reason for ${label}`;
  const area = document.createElement('textarea');
  area.className = 'govuk-textarea';
  area.id = id;
  area.name = id;
  area.rows = 5;
  area.value = text;
  const hint = document.createElement('div');
  hint.className = 'govuk-hint';
  hint.textContent = `You can enter up to ${GROUND_REASON_MAX_LENGTH} characters`;
  group.append(heading, area, hint);
  wrapper.append(group);
  return wrapper;
}

function leftoverElement(index: number, text: string): HTMLElement {
  const item = document.createElement('li');
  item.className = 'pcs-leftover';
  item.setAttribute('data-leftover', '');
  const paragraph = document.createElement('p');
  paragraph.className = 'govuk-body';
  paragraph.setAttribute('data-leftover-text', '');
  paragraph.textContent = text;
  const hidden = document.createElement('input');
  hidden.type = 'hidden';
  hidden.name = `particulars-unassigned-${index}`;
  hidden.value = text;
  const group = document.createElement('div');
  group.className = 'govuk-form-group';
  const label = document.createElement('label');
  label.className = 'govuk-label govuk-label--s';
  label.htmlFor = `particulars-unassigned-${index}-for`;
  label.textContent = 'What to do with this reason';
  const select = document.createElement('select');
  select.className = 'govuk-select';
  select.id = `particulars-unassigned-${index}-for`;
  select.name = `particulars-unassigned-${index}-for`;
  select.setAttribute('data-leftover-for', '');
  group.append(label, select);
  item.append(paragraph, hidden, group);
  return item;
}

function nextLeftoverIndex(list: HTMLElement): number {
  const indexes = Array.from(list.querySelectorAll<HTMLInputElement>('input[type="hidden"]')).map(input =>
    Number(/-(\d+)$/.exec(input.name)?.[1] ?? -1)
  );
  return Math.max(-1, ...indexes) + 1;
}

/** Offers each leftover reason the grounds chosen to add it to, keeping what was picked while it still applies. */
function syncLeftoverChoices(list: HTMLElement, chosen: readonly { value: string; label: string }[]): void {
  for (const select of Array.from(list.querySelectorAll<HTMLSelectElement>('[data-leftover-for]'))) {
    const current = select.value;
    const keep = document.createElement('option');
    keep.value = '';
    keep.textContent = 'Record it in the case note';
    select.replaceChildren(
      keep,
      ...chosen.map(ground => {
        const option = document.createElement('option');
        option.value = ground.value;
        option.textContent = `Add it to the reason for ${ground.label}`;
        return option;
      })
    );
    select.value = chosen.some(ground => ground.value === current) ? current : '';
  }
}

/**
 * Keeps one reason box for each ticked ground. The reasons read from the form are keyed to the grounds once, when the
 * grounds first show; after that a ground ticked gets an empty box, and the reason in the box of a ground unticked moves
 * to the reasons for the case note, never to another ground.
 */
export function refreshGroundReasons(form: HTMLFormElement, read: ReasonSource): void {
  const container = form.querySelector<HTMLElement>('[data-ground-reasons]');
  if (!container) {
    return;
  }
  const labelOf = (box: HTMLInputElement): string =>
    form.querySelector(`label[for="${box.id}"]`)?.textContent?.trim() ?? box.value;
  const all = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="grounds"]'));
  const set = all.map(box => ({ value: box.value, label: labelOf(box) }));
  const chosen = all.filter(box => box.checked).map(box => ({ value: box.value, label: labelOf(box) }));
  const marker = form.querySelector<HTMLInputElement>('[data-reasons-keyed]');
  const list = form.querySelector<HTMLElement>('[data-ground-reason-leftover-list]');
  const keyed = marker ? !marker.disabled : true;

  if (!keyed && set.length > 0) {
    const state = keyReasons(read, chosen, set);
    container.replaceChildren(
      ...chosen.map(ground => reasonElement(ground.value, ground.label, state.byGround[ground.value] ?? ''))
    );
    list?.replaceChildren(...state.leftover.map((text, index) => leftoverElement(index, text)));
    if (marker) {
      marker.disabled = false;
    }
  } else if (keyed) {
    const wanted = new Set(chosen.map(ground => ground.value));
    const existing = new Map<string, HTMLElement>();
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('[data-reason-for]'))) {
      const value = el.dataset.reasonFor ?? '';
      if (wanted.has(value)) {
        existing.set(value, el);
      } else {
        const text = el.querySelector('textarea')?.value.trim() ?? '';
        if (text && list) {
          list.append(leftoverElement(nextLeftoverIndex(list), reasonForNote(el.dataset.reasonLabel ?? value, text)));
        }
        el.remove();
      }
    }
    for (const ground of chosen) {
      if (!existing.has(ground.value)) {
        container.append(reasonElement(ground.value, ground.label, ''));
      }
    }
  }

  if (list) {
    syncLeftoverChoices(list, chosen);
  }
  const hint = form.querySelector<HTMLElement>('[data-ground-reasons-hint]');
  if (hint) {
    hint.hidden = chosen.length > 0;
  }
  const box = form.querySelector<HTMLElement>('[data-ground-reason-leftover]');
  if (box && list) {
    box.hidden = list.querySelectorAll('[data-leftover]').length === 0;
  }
}

/** Adds a leftover reason to the reason of the ground picked for it, and takes it off the list. */
export function moveLeftover(form: HTMLFormElement, select: HTMLSelectElement): void {
  const item = select.closest<HTMLElement>('[data-leftover]');
  const text = item?.querySelector<HTMLElement>('[data-leftover-text]')?.textContent ?? '';
  const area = select.value
    ? form.querySelector<HTMLTextAreaElement>(`textarea[name="particulars-groundReasons-${select.value}"]`)
    : null;
  if (!item || !area) {
    return;
  }
  area.value = addedTo(area.value, withoutGroundPrefix(text));
  const box =
    item.closest<HTMLElement>('[data-ground-reason-leftover]') ??
    form.querySelector<HTMLElement>('[data-ground-reason-leftover]');
  item.remove();
  if (box) {
    box.hidden = box.querySelectorAll('[data-leftover]').length === 0;
  }
  area.focus();
}

function groundGroupElements(set: readonly GroundOption[], ticked: readonly string[]): HTMLElement[] {
  let position = 0;
  return groupGrounds(set).map(group => {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'govuk-fieldset govuk-!-margin-bottom-4';
    const legend = document.createElement('legend');
    legend.className = 'govuk-fieldset__legend govuk-fieldset__legend--s';
    legend.textContent = group.heading;
    const boxes = document.createElement('div');
    boxes.className = 'govuk-checkboxes govuk-checkboxes--small';
    for (const ground of group.grounds) {
      const id = position++ === 0 ? 'grounds' : `grounds-${position}`;
      const item = document.createElement('div');
      item.className = 'govuk-checkboxes__item';
      const input = document.createElement('input');
      input.className = 'govuk-checkboxes__input';
      input.id = id;
      input.name = 'grounds';
      input.type = 'checkbox';
      input.value = ground.value;
      input.checked = ticked.includes(ground.value);
      if (ground.needsDescription) {
        input.setAttribute('data-needs-description', '');
      }
      const label = document.createElement('label');
      label.className = 'govuk-label govuk-checkboxes__label';
      label.htmlFor = id;
      label.textContent = ground.label;
      item.append(input, label);
      boxes.append(item);
    }
    fieldset.append(legend, boxes);
    return fieldset;
  });
}

/** The pages of the scan a row of the form is shown on, from its data-pages. */
function pagesOf(row: HTMLElement | null | undefined): number[] {
  return (row?.dataset.pages ?? '').split(' ').filter(Boolean).map(Number);
}

/** The page of the scan being shown: which answers are on the right, which thumbnail is marked, and what the buttons do. */
class Pager {
  private current: number;
  private readonly numbers: number[];
  private readonly rows: HTMLElement[];
  private readonly sections: HTMLElement[];
  private readonly thumbnails: HTMLElement | null;
  private readonly formPane: HTMLElement | null;
  private readonly next: HTMLButtonElement | null;
  private readonly submit: HTMLElement | null;
  private readonly empty: HTMLElement | null;
  private readonly announce: HTMLElement | null;
  readonly paged: boolean;

  constructor(
    private readonly form: HTMLFormElement,
    private readonly data: ClientData,
    private readonly viewer: ScanViewer,
    private readonly touched: ReadonlySet<string>
  ) {
    this.current = data.initialPage || 1;
    this.numbers = data.pages.map(page => page.number);
    this.rows = Array.from(form.querySelectorAll<HTMLElement>('[data-row][data-pages]'));
    this.sections = Array.from(form.querySelectorAll<HTMLElement>('[data-section]'));
    this.thumbnails = document.querySelector<HTMLElement>('[data-scan-thumbs]');
    this.formPane = document.querySelector<HTMLElement>('[data-form-pane]');
    this.next = form.querySelector<HTMLButtonElement>('[data-next-page]');
    this.submit = form.querySelector<HTMLElement>('[data-continue]');
    this.empty = form.querySelector<HTMLElement>('[data-page-empty]');
    this.announce = document.querySelector<HTMLElement>('[data-page-announce]');
    this.paged = data.paged && this.rows.length > 0;

    if (this.thumbnails) {
      this.thumbnails.hidden = false;
      this.thumbnails.closest('.pcs-review')?.classList.add('pcs-review--paged');
      this.thumbnails.addEventListener('click', event => {
        const button = (event.target as HTMLElement).closest<HTMLElement>('[data-scan-page]');
        if (button) {
          this.show(Number(button.dataset.scanPage), true);
        }
      });
    }
    this.next?.addEventListener('click', () => this.goNext());
    this.sync();
    this.updateBadges();
  }

  get page(): number {
    return this.current;
  }

  isLast(): boolean {
    return this.current === this.numbers[this.numbers.length - 1];
  }

  goNext(): void {
    const index = this.numbers.indexOf(this.current);
    if (index >= 0 && index < this.numbers.length - 1) {
      this.show(this.numbers[index + 1], true);
    }
  }

  /** Shows a page's answers and scan; `reset` also takes the panes back to the top, as for a new page. */
  show(number: number, reset = false): void {
    const changed = number !== this.current;
    this.current = number;
    this.sync();
    void this.viewer.setPage(number);
    if (changed || reset) {
      const label = this.data.pages.find(page => page.number === number)?.label;
      if (this.announce && label) {
        this.announce.textContent = `Showing ${label}`;
      }
    }
    if (reset) {
      if (this.formPane) {
        this.formPane.scrollTop = 0;
      }
      this.viewer.scrollToTop();
      document.getElementById('paper-claim-review')?.scrollIntoView?.({ block: 'start' });
    }
  }

  /** Shows the answers of the current page only, and the right buttons for it. */
  sync(): void {
    if (this.paged) {
      for (const row of this.rows) {
        row.toggleAttribute('data-off-page', !pagesOf(row).includes(this.current));
      }
    }
    const visible = (row: HTMLElement): boolean => !row.hidden && !row.hasAttribute('data-off-page');
    for (const section of this.sections) {
      const rows = Array.from(section.querySelectorAll<HTMLElement>('[data-row]'));
      section.toggleAttribute('data-off-page', this.paged && !rows.some(visible));
    }
    if (this.empty) {
      this.empty.hidden = !this.paged || this.rows.some(visible);
    }
    const last = !this.paged || this.isLast();
    if (this.next) {
      this.next.hidden = last;
    }
    if (this.submit) {
      this.submit.hidden = !last;
    }
    this.thumbnails?.querySelectorAll<HTMLElement>('[data-scan-page]').forEach(button => {
      const here = Number(button.dataset.scanPage) === this.current;
      button.classList.toggle('pcs-thumb--current', here);
      if (here) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });
  }

  /** The pages an answer is shown on, which follow it if it is moved to another row. */
  pagesOfField(key: string): number[] {
    return pagesOf(this.form.querySelector(`[data-field="${key}"]`)?.closest<HTMLElement>('[data-pages]'));
  }

  /** The pages an answer counts towards on the thumbnails: those it was read from, else the first of its row. */
  private pagesToCheck(field: ScanField): number[] {
    const read = [...new Set(field.regions.map(region => region.page))];
    return read.length > 0 ? read : this.pagesOfField(field.key).slice(0, 1);
  }

  /** How many answers on each page still need checking, shown on its thumbnail. */
  updateBadges(): void {
    if (!this.thumbnails) {
      return;
    }
    const counts = new Map<number, number>();
    const fees = {
      branch: controlValue(this.form, 'fees'),
      paymentMethod: controlValue(this.form, 'fees-paymentMethod'),
    };
    for (const field of this.data.fields) {
      const ticked = this.form.querySelector<HTMLInputElement>(`input[name="checked"][value="${field.key}"]`)?.checked;
      if (
        NEEDS_CHECK.includes(field.outcome) &&
        !ticked &&
        !this.touched.has(field.key) &&
        !isOtherFeeBranch(field, fees)
      ) {
        for (const page of this.pagesToCheck(field)) {
          counts.set(page, (counts.get(page) ?? 0) + 1);
        }
      }
    }
    this.thumbnails.querySelectorAll<HTMLElement>('[data-scan-page]').forEach(button => {
      const count = counts.get(Number(button.dataset.scanPage)) ?? 0;
      const badge = button.querySelector<HTMLElement>('[data-thumb-badge]');
      if (badge) {
        badge.textContent = String(count);
        badge.hidden = count === 0;
      }
      button.setAttribute('aria-label', `${button.dataset.label ?? ''}${count > 0 ? `, ${count} to check` : ''}`);
    });
  }
}

/** Keeps one answer and its place on the scan marked at a time, from either side. */
class Linker {
  private hovered: string | null = null;
  private focused: string | null = null;

  constructor(
    private readonly form: HTMLFormElement,
    private readonly data: ClientData,
    private readonly viewer: ScanViewer,
    private readonly pager: Pager
  ) {}

  private field(key: string): ScanField | undefined {
    return this.data.fields.find(candidate => candidate.key === key);
  }

  private rowOf(key: string): HTMLElement | null {
    return this.form.querySelector(`[data-field="${key}"]`)?.closest<HTMLElement>('[data-row]') ?? null;
  }

  private onPage(field: ScanField | undefined): field is ScanField {
    return Boolean(field?.regions.some(region => region.page === this.pager.page));
  }

  /** `from` is the side the pointer is on: the answers scroll the scan, and the scan scrolls the answers. */
  setHover(key: string | null, from: 'form' | 'scan' = 'form'): void {
    if (key !== this.hovered) {
      this.hovered = key;
      this.render(from);
    }
  }

  setFocus(key: string | null): void {
    if (key !== this.focused) {
      this.focused = key;
      this.render('form');
    }
  }

  /** Marks the hovered answer, else the focused one: the form group on the right and the regions on the scan. */
  private render(from: 'form' | 'scan'): void {
    const key = this.hovered ?? this.focused;
    this.form.querySelectorAll('.pcs-row--active').forEach(row => row.classList.remove('pcs-row--active'));
    const field = key ? this.field(key) : undefined;
    this.viewer.setActive(key && this.onPage(field) ? key : null);
    if (!key) {
      return;
    }
    const row = this.rowOf(key);
    if (row && !row.hasAttribute('data-off-page')) {
      row.classList.add('pcs-row--active');
    }
    if (from === 'form' && this.onPage(field)) {
      this.viewer.scrollToField(field);
    }
    if (from === 'scan' && row && !row.hasAttribute('data-off-page')) {
      scrollWithin(document.querySelector<HTMLElement>('[data-form-pane]'), row);
    }
  }

  /** The field whose region to show for a control: the one that names its answer exactly, else any that covers it. */
  fieldForControl(target: HTMLInputElement): ScanField | undefined {
    const path = target.name === 'checked' ? undefined : target.name && answerPathForName(target.name);
    const fields =
      target.name === 'checked'
        ? this.data.fields.filter(field => field.key === target.value)
        : path
          ? fieldsForPath(this.data.fields, path)
          : [];
    const exact = fields.filter(field => path && field.answers.includes(path));
    return this.withRegionOnPage([...exact, ...fields]);
  }

  /** The first of the fields with a region on the page shown, else the first with a region anywhere. */
  withRegionOnPage(fields: readonly ScanField[]): ScanField | undefined {
    return (
      fields.find(field => field.regions.some(region => region.page === this.pager.page)) ??
      fields.find(field => field.regions.length > 0)
    );
  }

  /** A click on a region: go to its answer's page and move to its first input. */
  activate(key: string): void {
    const field = this.field(key);
    const pages = this.pager.pagesOfField(key);
    if (!field) {
      return;
    }
    if (this.pager.paged && pages.length > 0 && !pages.includes(this.pager.page)) {
      this.pager.show(pages[0]);
    }
    const input = inputsForField(this.form, field)[0];
    if (input) {
      scrollWithin(document.querySelector<HTMLElement>('[data-form-pane]'), input);
      input.focus();
    }
  }
}

/** Scrolls a pane just enough to bring an element into view, without moving the page. */
function scrollWithin(pane: HTMLElement | null, element: HTMLElement): void {
  if (!pane) {
    element.scrollIntoView?.({ block: 'nearest' });
    return;
  }
  const inner = element.getBoundingClientRect();
  const outer = pane.getBoundingClientRect();
  if (inner.top < outer.top) {
    pane.scrollTop -= outer.top - inner.top;
  } else if (inner.bottom > outer.bottom) {
    pane.scrollTop += inner.bottom - outer.bottom;
  }
}

/** An error summary link goes to the answer, on the first of its pages unless it is on the page shown. */
function bindErrorSummary(form: HTMLFormElement, pager: Pager): void {
  document.addEventListener('click', event => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('.govuk-error-summary a[href^="#"]');
    const target = link ? document.getElementById(link.getAttribute('href')!.slice(1)) : null;
    if (!link || !target || !form.contains(target)) {
      return;
    }
    event.preventDefault();
    const pages = pagesOf(target.closest<HTMLElement>('[data-pages]'));
    if (pager.paged && pages.length > 0 && !pages.includes(pager.page)) {
      pager.show(pages[0]);
    }
    scrollWithin(document.querySelector<HTMLElement>('[data-form-pane]'), target);
    target.focus();
  });
}

export function initPaperClaimReview(): void {
  const data = readData();
  const form = document.getElementById('paper-claim-review-details') as HTMLFormElement | null;
  const viewerRoot = document.getElementById('scan-viewer');
  if (!data || !form || !viewerRoot) {
    return;
  }

  const touched = new Set<string>();
  const viewer = new ScanViewer(viewerRoot, data, document.querySelector<HTMLElement>('[data-scan-thumbs]'));
  const pager = new Pager(form, data, viewer, touched);
  const linker = new Linker(form, data, viewer, pager);

  const refresh = (): void => {
    placeFrequencyStatuses(form);
    applyConditions(form);
    syncAgreements(form);
    refreshGrounds(form, data);
    refreshGroundReasons(form, { groundReasons: data.groundReasons, unassignedReasons: data.unassignedReasons });
    pager.sync();
    pager.updateBadges();
  };
  refresh();
  form.addEventListener('change', event => {
    const target = event.target as HTMLElement;
    if (target.matches('[data-leftover-for]')) {
      moveLeftover(form, target as HTMLSelectElement);
    }
    if ((event.target as HTMLInputElement).name === 'legislativeCountry') {
      repopulateClaimantTypes(form, data.claimantTypes);
    }
    refresh();
  });
  form.addEventListener('input', refresh);
  bindChecked(form, data, touched, () => pager.updateBadges());
  bindDailyCharge(form, data);
  bindRepeated(form, DEFENDANTS);
  bindRepeated(form, CLAIMANTS);
  bindErrorSummary(form, pager);

  /** A link to an answer, such as a Change link on check your answers, opens on a page the answer is on. */
  const showHash = (): void => {
    const target = window.location.hash
      ? document.getElementById(decodeURIComponent(window.location.hash.slice(1)))
      : null;
    if (!target || !form.contains(target)) {
      return;
    }
    const pages = pagesOf(target.closest<HTMLElement>('[data-pages]'));
    if (pager.paged && pages.length > 0 && !pages.includes(pager.page)) {
      pager.show(pages[0]);
    }
    scrollWithin(document.querySelector<HTMLElement>('[data-form-pane]'), target);
  };
  showHash();
  window.addEventListener('hashchange', showHash);

  form.addEventListener('focusin', event => {
    const field = linker.fieldForControl(event.target as HTMLInputElement);
    linker.setFocus(field?.key ?? null);
  });
  form.addEventListener('focusout', event => {
    if (!form.contains((event as FocusEvent).relatedTarget as Node | null)) {
      linker.setFocus(null);
    }
  });
  form.addEventListener('mouseover', event => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
    const inRow = Array.from(row?.querySelectorAll<HTMLElement>('[data-field]') ?? [])
      .map(node => data.fields.find(field => field.key === node.dataset.field))
      .filter((field): field is ScanField => Boolean(field));
    linker.setHover(linker.withRegionOnPage(inRow)?.key ?? null);
  });
  form.addEventListener('mouseleave', () => linker.setHover(null));

  viewer.setRegionHandlers(
    key => linker.activate(key),
    key => linker.setHover(key)
  );
}
