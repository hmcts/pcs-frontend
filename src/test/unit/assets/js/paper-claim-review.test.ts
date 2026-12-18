/**
 * @jest-environment jsdom
 */

import { placeFrequencyStatuses, repopulateClaimantTypes } from '../../../../main/assets/js/paper-claim-review';

const claimantTypes = {
  ENGLAND: [
    { value: 'PRIVATE_LANDLORD', label: 'Private landlord' },
    { value: 'PROVIDER_OF_SOCIAL_HOUSING', label: 'Registered provider' },
  ],
  WALES: [
    { value: 'PRIVATE_LANDLORD', label: 'Private landlord' },
    { value: 'COMMUNITY_LANDLORD', label: 'Community landlord' },
  ],
};

function setUp(country: string, chosen: string): HTMLFormElement {
  document.body.innerHTML = `<form>
    <input type="radio" name="legislativeCountry" value="ENGLAND"${country === 'ENGLAND' ? ' checked' : ''}>
    <input type="radio" name="legislativeCountry" value="WALES"${country === 'WALES' ? ' checked' : ''}>
    <select name="claimantType"><option value="">Choose a claimant type</option>
      <option value="PRIVATE_LANDLORD">Private landlord</option>
      <option value="PROVIDER_OF_SOCIAL_HOUSING">Registered provider</option></select></form>`;
  const form = document.querySelector('form')!;
  form.querySelector<HTMLSelectElement>('select')!.value = chosen;
  return form;
}

const values = (form: HTMLFormElement): string[] =>
  Array.from(form.querySelectorAll('option')).map(option => option.value);

describe('repopulateClaimantTypes', () => {
  it('offers the types of the chosen country and keeps the chosen type if it still applies', () => {
    const form = setUp('WALES', 'PRIVATE_LANDLORD');

    repopulateClaimantTypes(form, claimantTypes);

    expect(values(form)).toEqual(['', 'PRIVATE_LANDLORD', 'COMMUNITY_LANDLORD']);
    expect(form.querySelector('select')!.value).toBe('PRIVATE_LANDLORD');
  });

  it('clears a chosen type that does not apply in the country', () => {
    const form = setUp('WALES', 'PROVIDER_OF_SOCIAL_HOUSING');

    repopulateClaimantTypes(form, claimantTypes);

    expect(form.querySelector('select')!.value).toBe('');
  });

  it('offers each type of both countries once while no country is chosen', () => {
    const form = setUp('', '');

    repopulateClaimantTypes(form, claimantTypes);

    expect(values(form)).toEqual(['', 'PRIVATE_LANDLORD', 'PROVIDER_OF_SOCIAL_HOUSING', 'COMMUNITY_LANDLORD']);
  });
});

describe('scan viewer renders', () => {
  const state = { active: 0, overlapped: false, started: 0, drawn: [] as number[] };

  beforeEach(() => {
    jest.resetModules();
    state.active = 0;
    state.overlapped = false;
    state.started = 0;
    state.drawn = [];
    jest.doMock('pdfjs-dist', () => ({
      GlobalWorkerOptions: {},
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 17,
          getPage: async () => {
            await new Promise(resolve => setTimeout(resolve, 5));
            return {
              getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }),
              render: ({ viewport }: { viewport: { width: number } }) => {
                state.started += 1;
                state.active += 1;
                state.overlapped = state.overlapped || state.active > 1;
                let cancelled = false;
                const promise = new Promise<void>((resolve, reject) =>
                  setTimeout(() => {
                    state.active -= 1;
                    if (cancelled) {
                      return reject(new Error('cancelled'));
                    }
                    state.drawn.push(viewport.width);
                    resolve();
                  }, 20)
                );
                return { promise, cancel: () => (cancelled = true) };
              },
            };
          },
        }),
      }),
    }));
  });

  afterEach(() => jest.dontMock('pdfjs-dist'));

  it('draws only the last of two quick zooms, and never two renders on the canvas at once', async () => {
    document.body.innerHTML = `<form id="paper-claim-review-details"></form>
      <div id="scan-viewer"><div role="toolbar" hidden>
        <button type="button" data-scan-zoom-in></button><span data-scan-zoom-level></span></div>
        <div data-scan-stage><div data-scan-sheet><canvas data-scan-canvas></canvas>
        <svg data-scan-overlay></svg></div></div><p data-scan-status></p></div>
      <script type="application/json" id="paper-claim-review-data">
        {"documentUrl":"/scan.pdf","pages":[],"fields":[],"divisors":{},"claimantTypes":{"ENGLAND":[],"WALES":[]}}
      </script>`;
    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({})) as never;
    const { initPaperClaimReview } = await import('../../../../main/assets/js/paper-claim-review');
    initPaperClaimReview();
    await new Promise(resolve => setTimeout(resolve, 80));
    const zoomIn = document.querySelector<HTMLButtonElement>('[data-scan-zoom-in]')!;
    state.drawn = [];

    zoomIn.click();
    zoomIn.click();
    await new Promise(resolve => setTimeout(resolve, 150));

    expect(state.overlapped).toBe(false);
    expect(state.drawn).toHaveLength(1);
    expect(document.querySelector('[data-scan-zoom-level]')?.textContent).toBe('150%');
  });
});

describe('placeFrequencyStatuses', () => {
  const setUpStatuses = (frequency: string): HTMLFormElement => {
    document.body.innerHTML = `<form>
      <input type="radio" name="rent-frequency" value="MONTHLY"${frequency === 'MONTHLY' ? ' checked' : ''}>
      <input type="radio" name="rent-frequency" value="OTHER"${frequency === 'OTHER' ? ' checked' : ''}>
      <div data-status-slot="other"></div>
      <div data-status-slot="fixed"><div data-follows-frequency data-field="DAILY_RENT"></div></div></form>`;
    return document.querySelector('form')!;
  };
  const slotOf = (form: HTMLFormElement): string | undefined =>
    form.querySelector<HTMLElement>('[data-follows-frequency]')?.parentElement?.dataset.statusSlot;

  it('moves the daily rate status to the daily charge input for another frequency and back', () => {
    const form = setUpStatuses('OTHER');

    placeFrequencyStatuses(form);
    expect(slotOf(form)).toBe('other');

    form.querySelector<HTMLInputElement>('input[value="MONTHLY"]')!.checked = true;
    placeFrequencyStatuses(form);
    expect(slotOf(form)).toBe('fixed');
  });
});

describe('the checked counter', () => {
  it('counts only the boxes that are shown, from the start', () => {
    document.body.innerHTML = `<form id="paper-claim-review-details">
      <p><span data-checked-count>0</span> of <span data-confirmable-count>3</span> checked</p>
      <input type="checkbox" name="checked" value="A" checked>
      <input type="checkbox" name="checked" value="B">
      <div hidden><input type="checkbox" name="checked" value="C" checked></div></form>
      <div id="scan-viewer"><div role="toolbar" hidden></div><div data-scan-stage><div data-scan-sheet>
      <canvas data-scan-canvas></canvas><svg data-scan-overlay></svg></div></div><p data-scan-status></p></div>
      <script type="application/json" id="paper-claim-review-data">
        {"documentUrl":"/scan.pdf","pages":[],"fields":[],"divisors":{},"claimantTypes":{"ENGLAND":[],"WALES":[]}}
      </script>`;

    const { initPaperClaimReview } = require('../../../../main/assets/js/paper-claim-review');

    initPaperClaimReview();

    expect(document.querySelector('[data-checked-count]')?.textContent).toBe('1');
    expect(document.querySelector('[data-confirmable-count]')?.textContent).toBe('2');
  });
});
