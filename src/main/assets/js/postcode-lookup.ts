/**
 * Lightweight postcode lookup UI behaviour.
 * Expects the following DOM elements (ids are fixed for now):
 * - #lookupPostcode: input for entering postcode
 * - #findAddressBtn: button (type=button) to trigger lookup
 * - #selectedAddress: select populated with results
 * - #addressLine1, #addressLine2, #town, #county, #postcode: inputs to populate
 */
let postcodeLookupDelegatedBound = false;

export function initPostcodeLookup(): void {
  const containers = Array.from(document.querySelectorAll<HTMLElement>('[data-address-component]'));

  // Page-language text the server renders onto the address component
  const componentText = (el: HTMLElement, key: string, fallback: string): string =>
    el.closest<HTMLElement>('[data-address-component]')?.dataset[key] || fallback;

  const visibleErrorText = (el: HTMLElement): string => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.govuk-visually-hidden').forEach(hidden => hidden.remove());
    return (copy.textContent || '').trim();
  };

  // Helper utilities that work per-container
  const getParts = (container: HTMLElement) => {
    const prefix = container.dataset.namePrefix || 'address';

    const byIdOrName = <T extends HTMLElement>(idOrName: string): T | null => {
      return (
        container.querySelector<T>(`#${idOrName}`) ||
        container.querySelector<T>(`[name="${idOrName}"]`) ||
        (document.getElementById(idOrName) as T) ||
        document.querySelector<T>(`[name="${idOrName}"]`)
      );
    };

    return {
      prefix,
      postcodeInput: byIdOrName<HTMLInputElement>(`${prefix}-lookupPostcode`),
      findBtn: byIdOrName<HTMLButtonElement>(`${prefix}-findAddressBtn`),
      select: byIdOrName<HTMLSelectElement>(`${prefix}-selectedAddress`),
      selectContainer: byIdOrName<HTMLDivElement>(`${prefix}-addressSelectContainer`),
      selectFormGroup: byIdOrName<HTMLDivElement>(`${prefix}-selectedAddress-form-group`),
      selectErrorMessage: byIdOrName<HTMLParagraphElement>(`${prefix}-selectedAddress-error`),
      lookupErrorMessage: byIdOrName<HTMLParagraphElement>(`${prefix}-lookup-postcode-error`),
      errorMessage:
        byIdOrName<HTMLParagraphElement>(`${prefix}-postcode-not-found-error`) ||
        byIdOrName<HTMLParagraphElement>(`${prefix}-postcode-error`),
      postcodeFormGroup: byIdOrName<HTMLDivElement>(`${prefix}-postcode-form-group`),
      addressLine1: byIdOrName<HTMLInputElement>(`${prefix}-addressLine1`),
      addressLine2: byIdOrName<HTMLInputElement>(`${prefix}-addressLine2`),
      addressLine3: byIdOrName<HTMLInputElement>(`${prefix}-addressLine3`),
      town: byIdOrName<HTMLInputElement>(`${prefix}-town`),
      county: byIdOrName<HTMLInputElement>(`${prefix}-county`),
      postcodeOut: byIdOrName<HTMLInputElement>(`${prefix}-postcode`),
      enterManuallyDetails: byIdOrName<HTMLDetailsElement>(`${prefix}-enterManuallyDetails`),
      addressesFoundFlag: byIdOrName<HTMLInputElement>(`${prefix}-addressesFoundFlag`),
    };
  };

  const clearOptions = (select: HTMLSelectElement) => {
    while (select.options.length) {
      select.remove(0);
    }
  };

  const populateOptions = (
    select: HTMLSelectElement,
    selectContainer: HTMLDivElement | null,
    addresses: Record<string, string>[]
  ) => {
    clearOptions(select);
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent =
      addresses.length === 1
        ? componentText(select, 'oneAddressFound', '1 address found')
        : componentText(select, 'manyAddressesFound', '{count} addresses found').replace(
            '{count}',
            String(addresses.length)
          );
    select.appendChild(defaultOpt);

    for (let i = 0; i < addresses.length; i++) {
      const addr = addresses[i];
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = addr.fullAddress || '';
      opt.dataset.line1 = addr.addressLine1 || '';
      opt.dataset.line2 = addr.addressLine2 || '';
      opt.dataset.town = addr.town || '';
      opt.dataset.county = addr.county || '';
      opt.dataset.postcode = addr.postcode || '';
      select.appendChild(opt);
    }
    if (selectContainer) {
      selectContainer.hidden = false;
    }
    select.hidden = false;
    select.focus();
  };

  const clearFieldError = (field: HTMLInputElement | null) => {
    if (!field) {
      return;
    }

    field.classList.remove('govuk-input--error');

    const errorId = field
      .getAttribute('aria-describedby')
      ?.split(/\s+/)
      .find(id => id.endsWith('-error'));
    if (errorId) {
      document.getElementById(errorId)?.classList.add('govuk-!-display-none');
    }

    field.closest('.govuk-form-group')?.classList.remove('govuk-form-group--error');

    const fieldTargets = [field.id, field.name].filter(Boolean).map(value => `#${value}`);

    document.querySelectorAll<HTMLUListElement>('.govuk-error-summary__list').forEach(errorList => {
      errorList.querySelectorAll<HTMLAnchorElement>('a').forEach(link => {
        if (fieldTargets.includes(link.getAttribute('href') || '')) {
          link.closest('li')?.remove();
        }
      });

      if (errorList.querySelectorAll('li').length === 0) {
        errorList.closest('.govuk-error-summary')?.setAttribute('hidden', '');
      }
    });
  };

  const populateAddressFields = (container: HTMLElement, selected: HTMLOptionElement) => {
    const { addressLine1, addressLine2, town, county, postcodeOut, enterManuallyDetails } = getParts(container);

    // Ensure the Details component is open so address fields are visible
    if (enterManuallyDetails) {
      enterManuallyDetails.open = true;
    }

    const fieldMappings = [
      { field: addressLine1, value: selected.dataset.line1 },
      { field: addressLine2, value: selected.dataset.line2 },
      { field: town, value: selected.dataset.town },
      { field: county, value: selected.dataset.county },
      { field: postcodeOut, value: selected.dataset.postcode },
    ];

    fieldMappings.forEach(({ field, value }) => {
      if (field) {
        field.value = value || '';
        clearFieldError(field);
      }
    });

    addressLine1?.focus();
  };

  const handleSelectionChange = (container: HTMLElement, select: HTMLSelectElement) => {
    const { selectErrorMessage, selectFormGroup, prefix } = getParts(container);

    // Clear any dropdown errors when user makes a selection
    hideError(selectErrorMessage, select);
    if (selectFormGroup) {
      selectFormGroup.classList.remove('govuk-form-group--error');
    }

    // Remove dropdown error from error summary
    removeErrorFromSummary(`${prefix}-selectedAddress-error`);

    const selected = select.options[select.selectedIndex];
    if (!selected?.value) {
      return;
    }
    populateAddressFields(container, selected);
  };

  const showError = (
    errorMessage: HTMLParagraphElement | null,
    element: HTMLInputElement | HTMLSelectElement | null
  ) => {
    if (errorMessage) {
      // Show the error message by removing the GOV.UK display-none class
      errorMessage.classList.remove('govuk-!-display-none');
    }
    if (element) {
      if (element instanceof HTMLInputElement) {
        element.classList.add('govuk-input--error');
      } else if (element instanceof HTMLSelectElement) {
        element.classList.add('govuk-select--error');
      }
    }
  };

  const hideError = (
    errorMessage: HTMLParagraphElement | null,
    element: HTMLInputElement | HTMLSelectElement | null
  ) => {
    if (errorMessage) {
      // Hide the error message by adding the GOV.UK display-none class
      errorMessage.classList.add('govuk-!-display-none');
    }
    if (element) {
      if (element instanceof HTMLInputElement) {
        element.classList.remove('govuk-input--error');
      } else if (element instanceof HTMLSelectElement) {
        element.classList.remove('govuk-select--error');
      }
    }
  };

  // Helper functions to manage the error summary
  const getErrorSummary = () => {
    return document.querySelector<HTMLDivElement>('.govuk-error-summary');
  };

  const getErrorSummaryList = () => {
    return document.querySelector<HTMLUListElement>('.govuk-error-summary__list');
  };

  const addErrorToSummary = (errorId: string, errorText: string, href: string) => {
    const errorSummary = getErrorSummary();
    const errorList = getErrorSummaryList();

    if (!errorList) {
      return;
    }

    // Check if error already exists
    const existingError = errorList.querySelector(`li[data-error-id="${errorId}"]`);
    if (existingError) {
      return;
    }

    // Create new error list item
    const li = document.createElement('li');
    li.setAttribute('data-error-id', errorId);
    const link = document.createElement('a');
    link.href = href;
    link.textContent = errorText;
    li.appendChild(link);
    errorList.appendChild(li);

    // Show the error summary
    if (errorSummary) {
      errorSummary.removeAttribute('hidden');
      errorSummary.focus();
      // Focus on error summary (GOV.UK pattern)
      errorSummary.focus();
    }
  };

  const removeErrorFromSummary = (errorId: string) => {
    const errorList = getErrorSummaryList();
    if (!errorList) {
      return;
    }

    const errorItem = errorList.querySelector(`li[data-error-id="${errorId}"]`);
    if (errorItem) {
      errorItem.remove();
    }

    // Hide error summary if no errors remain
    const remainingErrors = errorList.querySelectorAll('li');
    if (remainingErrors.length === 0) {
      const errorSummary = getErrorSummary();
      if (errorSummary) {
        errorSummary.setAttribute('hidden', '');
      }
    }
  };

  const showEmptyDropdown = (
    select: HTMLSelectElement,
    selectContainer: HTMLDivElement | null,
    message: string = componentText(select, 'noAddressesFound', 'No addresses found')
  ) => {
    clearOptions(select);
    const opt = document.createElement('option');
    opt.value = '';
    opt.disabled = true;
    opt.textContent = message;
    select.appendChild(opt);
    if (selectContainer) {
      selectContainer.hidden = false;
    }
    select.hidden = false;
  };

  const handleNoAddresses = (
    errorMessage: HTMLParagraphElement | null,
    input: HTMLInputElement | null,
    select: HTMLSelectElement,
    selectContainer: HTMLDivElement | null,
    enterManuallyDetails: HTMLDetailsElement | null,
    addressesFoundFlag: HTMLInputElement | null,
    prefix: string
  ) => {
    showError(errorMessage, input);
    showEmptyDropdown(select, selectContainer);
    if (enterManuallyDetails) {
      enterManuallyDetails.open = true;
      enterManuallyDetails.style.display = '';
    }
    if (addressesFoundFlag) {
      addressesFoundFlag.value = 'false';
    }

    // Add error to error summary
    if (input?.id && errorMessage?.textContent) {
      const errorText = visibleErrorText(errorMessage);
      addErrorToSummary(errorMessage.id, errorText, `#${prefix}-lookupPostcode`);
    }
  };

  const performPostcodeLookup = async (
    postcode: string,
    select: HTMLSelectElement,
    selectContainer: HTMLDivElement | null,
    button: HTMLButtonElement,
    errorMessage: HTMLParagraphElement | null,
    input: HTMLInputElement | null,
    enterManuallyDetails: HTMLDetailsElement | null,
    addressesFoundFlag: HTMLInputElement | null,
    prefix: string
  ) => {
    button.disabled = true;
    hideError(errorMessage, input);

    // Remove any previous "no addresses found" error from summary
    if (errorMessage?.id) {
      removeErrorFromSummary(errorMessage.id);
    }

    try {
      const resp = await fetch(`/api/postcode-lookup?postcode=${encodeURIComponent(postcode)}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });
      if (!resp.ok) {
        throw new Error('Lookup failed');
      }
      const json = (await resp.json()) as { addresses?: Record<string, string>[] };
      const addresses = json.addresses || [];

      if (addresses.length === 0) {
        handleNoAddresses(
          errorMessage,
          input,
          select,
          selectContainer,
          enterManuallyDetails,
          addressesFoundFlag,
          prefix
        );
      } else {
        // Keep the "Enter manually" Details component visible when addresses are found
        if (enterManuallyDetails) {
          enterManuallyDetails.style.display = '';
        }
        populateOptions(select, selectContainer, addresses);
        // Mark that addresses were found
        if (addressesFoundFlag) {
          addressesFoundFlag.value = 'true';
        }
      }
    } catch {
      handleNoAddresses(errorMessage, input, select, selectContainer, enterManuallyDetails, addressesFoundFlag, prefix);
    } finally {
      button.disabled = false;
    }
  };

  // Initialize all containers: ensure error messages are hidden on load
  containers.forEach(container => {
    const { lookupErrorMessage, errorMessage } = getParts(container);
    hideError(lookupErrorMessage, null);
    hideError(errorMessage, null);
  });

  // Early return if no components found
  if (!containers.length) {
    return;
  }

  // Use event delegation to avoid multiple handlers (works for 0, 1, or many components)
  if (postcodeLookupDelegatedBound) {
    return;
  }
  postcodeLookupDelegatedBound = true;

  document.addEventListener('click', async evt => {
    const target = evt.target as Element | null;
    if (!target) {
      return;
    }
    const btn = target.closest('button[id$="-findAddressBtn"]') as HTMLButtonElement;
    if (!btn) {
      return;
    }
    const container = btn.closest('[data-address-component]') as HTMLElement;
    if (!container) {
      return;
    }
    const {
      prefix,
      postcodeInput,
      select,
      selectContainer,
      lookupErrorMessage,
      errorMessage,
      enterManuallyDetails,
      postcodeFormGroup,
      addressesFoundFlag,
    } = getParts(container);
    if (!postcodeInput || !select) {
      return;
    }

    const value = postcodeInput.value?.trim();
    if (!value) {
      // Show blank field validation error
      showError(lookupErrorMessage, postcodeInput);
      hideError(errorMessage, null);
      if (postcodeFormGroup) {
        postcodeFormGroup.classList.add('govuk-form-group--error');
      }

      // Add error to error summary
      if (lookupErrorMessage?.textContent) {
        const errorText = visibleErrorText(lookupErrorMessage);
        addErrorToSummary(`${prefix}-lookup-postcode-error`, errorText, `#${prefix}-lookupPostcode`);
      }

      const errorSummary = getErrorSummary();
      if (errorSummary) {
        errorSummary.hidden = false;
        errorSummary.focus();
        errorSummary.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }

      postcodeInput.focus();
      return;
    }
    // Hide blank field error before lookup
    hideError(lookupErrorMessage, postcodeInput);
    if (postcodeFormGroup) {
      postcodeFormGroup.classList.remove('govuk-form-group--error');
    }

    // Remove error from error summary
    removeErrorFromSummary(`${prefix}-lookup-postcode-error`);

    await performPostcodeLookup(
      value,
      select,
      selectContainer,
      btn,
      errorMessage,
      postcodeInput,
      enterManuallyDetails,
      addressesFoundFlag,
      prefix
    );
  });

  document.addEventListener('input', evt => {
    const target = evt.target as Element | null;
    if (!target) {
      return;
    }
    const input = target.closest('input[id$="-lookupPostcode"]') as HTMLInputElement;
    if (!input) {
      return;
    }
    const container = input.closest('[data-address-component]') as HTMLElement;
    if (!container) {
      return;
    }
    const { prefix, lookupErrorMessage } = getParts(container);
    hideError(lookupErrorMessage, input);

    // Remove error from error summary when user starts typing
    removeErrorFromSummary(`${prefix}-lookup-postcode-error`);
    const { errorMessage } = getParts(container);
    if (errorMessage?.id) {
      removeErrorFromSummary(errorMessage.id);
    }
  });

  document.addEventListener('change', evt => {
    const target = evt.target as Element | null;
    if (!target) {
      return;
    }
    const select = target.closest('select[id$="-selectedAddress"]') as HTMLSelectElement;
    if (!select) {
      return;
    }
    const container = select.closest('[data-address-component]') as HTMLElement;
    if (!container) {
      return;
    }
    handleSelectionChange(container, select);
  });

  // Handle form submission validation for dropdown
  document.addEventListener('submit', (evt: Event) => {
    const form = evt.target as HTMLFormElement | null;
    if (!form) {
      return;
    }
    // Make a claim's Save for later leaves an unchosen address unanswered, so the choice must not stop it there.
    const submitter = (evt as SubmitEvent).submitter as HTMLButtonElement | null | undefined;
    if (
      submitter?.name === 'action' &&
      submitter.value === 'saveForLater' &&
      window.location.pathname.includes('/make-a-claim/')
    ) {
      return;
    }

    // Find all address components within this form
    const addressComponents = Array.from(form.querySelectorAll<HTMLElement>('[data-address-component]'));

    for (const container of addressComponents) {
      const { prefix, addressesFoundFlag, select, selectContainer, selectErrorMessage, selectFormGroup } =
        getParts(container);

      // Check if addresses were found and dropdown is visible
      if (addressesFoundFlag?.value === 'true' && select && !selectContainer?.hidden && !select.hidden) {
        // Check if no address is selected
        const selectedValue = select.value;
        if (!selectedValue) {
          // Prevent form submission
          evt.preventDefault();

          // Show dropdown error
          showError(selectErrorMessage, select);
          if (selectFormGroup) {
            selectFormGroup.classList.add('govuk-form-group--error');
          }

          // Add error to error summary
          if (selectErrorMessage?.textContent) {
            const errorText = visibleErrorText(selectErrorMessage);
            addErrorToSummary(`${prefix}-selectedAddress-error`, errorText, `#${prefix}-selectedAddress`);
          }

          // Focus on the error summary (GOV.UK pattern)
          const errorSummary = getErrorSummary();
          if (errorSummary) {
            errorSummary.focus();
            errorSummary.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }

          return;
        }
      }
    }
  });
}
