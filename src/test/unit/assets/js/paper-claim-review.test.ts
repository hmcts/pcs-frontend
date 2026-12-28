/**
 * @jest-environment jsdom
 */

import {
  initPaperClaimReview as initReview,
  moveLeftover,
  placeFrequencyStatuses,
  refreshGroundReasons,
  refreshGrounds,
  repopulateClaimantTypes,
} from '../../../../main/assets/js/paper-claim-review';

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

describe('grounds and additional claimants', () => {
  const data = {
    groundSets: {
      ASSURED: [
        { value: 'A', label: 'Ground A', group: 'Mandatory grounds', preselected: true },
        { value: 'OTHER', label: 'Other', group: 'Other grounds', needsDescription: true },
      ],
      SECURE: [
        { value: 'S', label: 'Ground S', group: 'Discretionary grounds' },
        { value: 'OTHER', label: 'Other', group: 'Other grounds', needsDescription: true },
      ],
    },
    groundSetFor: {
      'ENGLAND.ASSURED_TENANCY.PRIVATE_LANDLORD': 'ASSURED',
      'ENGLAND.SECURE_TENANCY.PRIVATE_LANDLORD': 'SECURE',
    },
  };

  const page = (): HTMLFormElement => {
    document.body.innerHTML = `<form id="f">
      <input type="radio" name="legislativeCountry" value="ENGLAND" checked>
      <select name="tenancy-type"><option value=""></option><option value="ASSURED_TENANCY">a</option><option value="SECURE_TENANCY">s</option></select>
      <select name="tenancy-walesType"><option value=""></option></select>
      <select name="claimantType"><option value=""></option><option value="PRIVATE_LANDLORD">p</option></select>
      <p data-grounds-hint>Choose</p>
      <input type="hidden" name="grounds-chosen" value="YES" data-grounds-chosen disabled>
      <div data-grounds></div>
      <div data-grounds-description hidden></div></form>`;
    return document.getElementById('f') as HTMLFormElement;
  };
  const choose = (form: HTMLFormElement, tenancy: string, claimant = 'PRIVATE_LANDLORD'): void => {
    form.querySelector<HTMLSelectElement>('[name="tenancy-type"]')!.value = tenancy;
    form.querySelector<HTMLSelectElement>('[name="claimantType"]')!.value = claimant;
  };
  const boxes = (form: HTMLFormElement): string[] =>
    Array.from(form.querySelectorAll<HTMLInputElement>('input[name="grounds"]')).map(
      box => `${box.value}${box.checked ? '*' : ''}`
    );

  it('shows the hint and no grounds until the tenancy and claimant types are chosen', () => {
    const form = page();

    refreshGrounds(form, data);

    expect(boxes(form)).toEqual([]);
    expect(form.querySelector<HTMLElement>('[data-grounds-hint]')!.hidden).toBe(false);
    expect(form.querySelector<HTMLInputElement>('[data-grounds-chosen]')!.disabled).toBe(true);
  });

  it("shows the set with the scan's ticks, with the same ids the server gives, and reveals the description for Other", () => {
    const form = page();
    choose(form, 'ASSURED_TENANCY');

    refreshGrounds(form, data);

    expect(boxes(form)).toEqual(['A*', 'OTHER']);
    expect(Array.from(form.querySelectorAll('input[name="grounds"]')).map(box => box.id)).toEqual([
      'grounds',
      'grounds-2',
    ]);
    expect(form.querySelector('legend')?.textContent).toBe('Mandatory grounds');
    expect(form.querySelector<HTMLElement>('[data-grounds-hint]')!.hidden).toBe(true);
    expect(form.querySelector<HTMLElement>('[data-grounds-description]')!.hidden).toBe(true);

    form.querySelector<HTMLInputElement>('[value="OTHER"]')!.checked = true;
    refreshGrounds(form, data);
    expect(form.querySelector<HTMLElement>('[data-grounds-description]')!.hidden).toBe(false);
  });

  it('keeps the ticks that still apply when the tenancy type changes, and does not pre-select again', () => {
    const form = page();
    choose(form, 'ASSURED_TENANCY');
    refreshGrounds(form, data);
    form.querySelector<HTMLInputElement>('[value="OTHER"]')!.checked = true;
    form.querySelector<HTMLInputElement>('[value="A"]')!.checked = false;

    choose(form, 'SECURE_TENANCY');
    refreshGrounds(form, data);

    expect(boxes(form)).toEqual(['S', 'OTHER*']);
  });

  it('says there are no grounds, rather than to choose, once everything that decides the set is chosen', () => {
    const form = page();
    form.insertAdjacentHTML(
      'beforeend',
      '<p data-grounds-none hidden>None</p><input type="hidden" data-grounds-set disabled>'
    );
    choose(form, 'SECURE_TENANCY', 'PRIVATE_LANDLORD');
    form
      .querySelector<HTMLSelectElement>('[name="tenancy-type"]')!
      .insertAdjacentHTML('beforeend', '<option value="DEMOTED">d</option>');
    form.querySelector<HTMLSelectElement>('[name="tenancy-type"]')!.value = 'DEMOTED';

    refreshGrounds(form, data);

    expect(form.querySelector<HTMLElement>('[data-grounds-none]')!.hidden).toBe(false);
    expect(form.querySelector<HTMLElement>('[data-grounds-hint]')!.hidden).toBe(true);

    choose(form, 'ASSURED_TENANCY');
    refreshGrounds(form, data);
    expect(form.querySelector<HTMLElement>('[data-grounds-none]')!.hidden).toBe(true);
    expect(form.querySelector<HTMLInputElement>('[data-grounds-set]')!.value).toBe('ASSURED');
  });

  it('keeps what the caseworker unticked while no set applies, and when it comes back', () => {
    const form = page();
    choose(form, 'ASSURED_TENANCY');
    refreshGrounds(form, data);
    form.querySelector<HTMLInputElement>('[value="A"]')!.checked = false;

    choose(form, '');
    refreshGrounds(form, data);
    expect(boxes(form)).toEqual([]);

    choose(form, 'ASSURED_TENANCY');
    refreshGrounds(form, data);
    expect(boxes(form)).toEqual(['A', 'OTHER']);
  });

  it('keeps what the caseworker ticked across a set that does not have the ground', () => {
    const form = page();
    choose(form, 'ASSURED_TENANCY');
    refreshGrounds(form, data);
    form.querySelector<HTMLInputElement>('[value="OTHER"]')!.checked = true;

    choose(form, 'SECURE_TENANCY');
    refreshGrounds(form, data);
    choose(form, 'ASSURED_TENANCY');
    refreshGrounds(form, data);

    expect(boxes(form)).toEqual(['A*', 'OTHER*']);
  });

  it('works out the grounds from the claimant type of the new country, not the old one', () => {
    document.body.innerHTML = `<form id="paper-claim-review-details">
      <input type="radio" name="legislativeCountry" value="ENGLAND" checked>
      <input type="radio" name="legislativeCountry" value="WALES">
      <select name="tenancy-type"><option value=""></option></select>
      <select name="tenancy-walesType"><option value=""></option><option value="STANDARD_CONTRACT" selected>s</option></select>
      <select name="claimantType"><option value=""></option><option value="PRIVATE_LANDLORD">p</option><option value="PROVIDER" selected>x</option></select>
      <p data-grounds-hint hidden>Choose</p>
      <input type="hidden" name="grounds-chosen" value="YES" data-grounds-chosen>
      <div data-grounds><input type="checkbox" name="grounds" value="W" checked></div>
      <div data-grounds-description></div></form>
      <div id="scan-viewer"><div role="toolbar" hidden></div><div data-scan-stage><div data-scan-sheet>
      <canvas data-scan-canvas></canvas><svg data-scan-overlay></svg></div></div><p data-scan-status></p></div>
      <script type="application/json" id="paper-claim-review-data">
        {"documentUrl":"/scan.pdf","pages":[],"fields":[],"divisors":{},
         "claimantTypes":{"ENGLAND":[{"value":"PRIVATE_LANDLORD","label":"p"},{"value":"PROVIDER","label":"x"}],"WALES":[{"value":"PRIVATE_LANDLORD","label":"p"}]},
         "groundSets":{"W":[{"value":"W","label":"W","group":"G"}]},
         "groundSetFor":{"WALES.STANDARD_CONTRACT.OTHER":"W"}}
      </script>`;
    initReview();
    const wales = document.querySelector<HTMLInputElement>('input[value="WALES"]')!;

    wales.checked = true;
    wales.dispatchEvent(new Event('change', { bubbles: true }));

    expect(document.querySelector<HTMLSelectElement>('[name="claimantType"]')!.value).toBe('');
    expect(document.querySelectorAll('input[name="grounds"]')).toHaveLength(0);
    expect(document.querySelector<HTMLElement>('[data-grounds-hint]')!.hidden).toBe(false);
  });

  it('adds and removes additional claimants, numbering them from 2', async () => {
    document.body.innerHTML = `<form id="paper-claim-review-details">
      <div data-claimants>
        <div data-claimant><h3><span data-claimant-number>2</span></h3>
          <input type="radio" name="additionalClaimants-0-type" id="additionalClaimants-0-type" value="PERSON" checked>
          <div data-show-when="additionalClaimants-0-type=PERSON"></div>
          <button type="submit" value="remove-claimant-0" data-remove-claimant>Remove</button></div></div>
      <button type="submit" data-add-claimant>Add</button></form>
      <template id="claimant-template"><div data-claimant><h3><span data-claimant-number></span></h3>
        <input type="radio" name="additionalClaimants-__INDEX__-type" id="additionalClaimants-__INDEX__-type" value="PERSON">
        <div data-show-when="additionalClaimants-__INDEX__-type=PERSON"></div>
        <button type="submit" value="remove-claimant-__INDEX__" data-remove-claimant>Remove</button></div></template>
      <div id="scan-viewer"><div role="toolbar" hidden></div><div data-scan-stage><div data-scan-sheet>
      <canvas data-scan-canvas></canvas><svg data-scan-overlay></svg></div></div><p data-scan-status></p></div>
      <script type="application/json" id="paper-claim-review-data">
        {"documentUrl":"/scan.pdf","pages":[],"fields":[],"divisors":{},"claimantTypes":{"ENGLAND":[],"WALES":[]},"groundSets":{},"groundSetFor":{}}
      </script>`;
    initReview();
    const names = (): string[] =>
      Array.from(document.querySelectorAll<HTMLInputElement>('[data-claimant] input')).map(input => input.name);
    const numbers = (): string[] =>
      Array.from(document.querySelectorAll('[data-claimant-number]')).map(number => number.textContent ?? '');

    document.querySelector<HTMLButtonElement>('[data-add-claimant]')!.click();
    expect(names()).toEqual(['additionalClaimants-0-type', 'additionalClaimants-1-type']);
    expect(numbers()).toEqual(['2', '3']);

    document.querySelector<HTMLButtonElement>('[data-remove-claimant]')!.click();
    expect(names()).toEqual(['additionalClaimants-0-type']);
    expect(document.querySelector<HTMLElement>('[data-remove-claimant]')!.getAttribute('value')).toBe(
      'remove-claimant-0'
    );
    expect(document.querySelector('[data-show-when]')!.getAttribute('data-show-when')).toBe(
      'additionalClaimants-0-type=PERSON'
    );
  });
});

describe('refreshGroundReasons', () => {
  const read = {
    groundReasons: [
      { ground: '8', reason: 'Owes rent.' },
      { ground: '14', reason: 'Noise.' },
    ],
    unassignedReasons: ['The claimants rely on grounds 8 and 10.'],
  };
  const page = (keyed = false): HTMLFormElement => {
    document.body.innerHTML = `<form id="f">
      <input type="checkbox" name="grounds" id="g8" value="G8" checked><label for="g8">Serious rent arrears (ground 8)</label>
      <input type="checkbox" name="grounds" id="g10" value="G10"><label for="g10">Some rent arrears (ground 10)</label>
      <div data-ground-reasons></div>
      <p data-ground-reasons-hint>Tick</p>
      <input type="hidden" name="particulars-reasonsKeyed" value="YES" data-reasons-keyed${keyed ? '' : ' disabled'}>
      <div data-ground-reason-leftover hidden><ul data-ground-reason-leftover-list></ul></div></form>`;
    return document.getElementById('f') as HTMLFormElement;
  };
  const areas = (form: HTMLFormElement): Record<string, string> =>
    Object.fromEntries(
      Array.from(form.querySelectorAll<HTMLTextAreaElement>('textarea')).map(area => [area.name, area.value])
    );
  const leftovers = (form: HTMLFormElement): string[] =>
    Array.from(form.querySelectorAll('[data-leftover-text]')).map(el => el.textContent ?? '');

  it('keys the reasons read from the form to the ticked grounds once, and lists the rest', () => {
    const form = page();
    refreshGroundReasons(form, read);

    expect(areas(form)).toEqual({ 'particulars-groundReasons-G8': 'Owes rent.' });
    expect(form.querySelector<HTMLInputElement>('[data-reasons-keyed]')!.disabled).toBe(false);
    expect(form.querySelector('[data-ground-reasons-hint]')!.hasAttribute('hidden')).toBe(true);
    expect(form.querySelector('[data-ground-reason-leftover]')!.hasAttribute('hidden')).toBe(false);
    expect(leftovers(form)).toEqual(['Ground 14: Noise.', 'The claimants rely on grounds 8 and 10.']);
  });

  it('does not key them again when another ground is ticked, which gets an empty box', () => {
    const form = page();
    refreshGroundReasons(form, read);
    form.querySelector<HTMLTextAreaElement>('textarea')!.value = 'My words';

    form.querySelector<HTMLInputElement>('#g10')!.checked = true;
    refreshGroundReasons(form, read);

    expect(areas(form)).toEqual({ 'particulars-groundReasons-G8': 'My words', 'particulars-groundReasons-G10': '' });
    expect(leftovers(form)).toHaveLength(2);
  });

  it('moves the reason of a ground that is unticked to the leftovers, not to another ground', () => {
    const form = page();
    refreshGroundReasons(form, read);
    form.querySelector<HTMLInputElement>('#g10')!.checked = true;
    refreshGroundReasons(form, read);

    form.querySelector<HTMLInputElement>('#g8')!.checked = false;
    refreshGroundReasons(form, read);

    expect(areas(form)).toEqual({ 'particulars-groundReasons-G10': '' });
    expect(leftovers(form)).toContain('Ground 8: Owes rent.');
  });

  it('offers each leftover the chosen grounds, and adds it to the one picked', () => {
    document.body.innerHTML = '';
    const form = page();
    refreshGroundReasons(form, read);
    const select = form.querySelector<HTMLSelectElement>('[data-leftover-for]')!;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'G8']);

    select.value = 'G8';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    moveLeftover(form, select);

    expect(areas(form)['particulars-groundReasons-G8']).toBe('Owes rent.\n\nNoise.');
    expect(leftovers(form)).toEqual(['The claimants rely on grounds 8 and 10.']);
  });

  it('leaves the boxes the page was rendered with alone', () => {
    const form = page(true);
    form.querySelector('[data-ground-reasons]')!.innerHTML =
      '<div data-reason-for="G8" data-reason-label="Serious rent arrears (ground 8)"><textarea name="particulars-groundReasons-G8">Typed</textarea></div>';
    refreshGroundReasons(form, read);
    expect(areas(form)).toEqual({ 'particulars-groundReasons-G8': 'Typed' });
  });
});
