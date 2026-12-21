(() => {
  const widgets = new WeakMap();
  const allWidgets = new Set();
  let activeWidget = null;
  let nextWidgetId = 0;

  const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const selectedIndexDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  const disabledDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'disabled');
  const optionSelectedDescriptor = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'selected');
  let optionSelectionIntercepted = false;

  function optionMeta(option, kind) {
    const parts = option.textContent.trim().split(/\s·\s/);
    const hasMetadata = option.dataset.dropdownName || option.dataset.dropdownEmail || option.dataset.dropdownId;
    if (!hasMetadata && kind !== 'wallet' && kind !== 'customer') return null;

    const wallet = kind === 'wallet';
    const name = option.dataset.dropdownName || (wallet && parts.length > 2 ? parts[1] : parts[0]) || option.textContent.trim();
    const email = option.dataset.dropdownEmail || (wallet && parts.length > 2 ? parts[2] : parts[1]) || '';
    const id = option.dataset.dropdownId || (wallet ? parts.slice(3).join(' · ') : parts.slice(2).join(' · '));
    return {
      name,
      email,
      id,
      prefix: option.dataset.dropdownPrefix || (wallet ? 'USD' : '')
    };
  }

  function shortId(value) {
    const id = String(value || '');
    return id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
  }

  function makeTextElement(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  function availableOptions(widget) {
    return Array.from(widget.select.options).filter(option => option.value !== '');
  }

  function isSearchable(widget) {
    return ['wallet', 'customer'].includes(widget.select.dataset.dropdownKind)
      || availableOptions(widget).length > 8;
  }

  function selectedMeta(widget) {
    const option = widget.select.selectedOptions[0];
    if (!option || option.value === '') return null;
    return { option, meta: optionMeta(option, widget.select.dataset.dropdownKind) };
  }

  function updateLabel(widget) {
    const selected = selectedMeta(widget);
    if (!selected) {
      const placeholder = Array.from(widget.select.options).find(option => option.value === '');
      widget.main.textContent = placeholder?.textContent.trim() || `Choose ${widget.labelText.toLowerCase()}…`;
      widget.email.textContent = '';
      widget.id.textContent = '';
      widget.trigger.title = widget.main.textContent;
    } else if (selected.meta) {
      const { meta } = selected;
      widget.main.textContent = [meta.prefix, meta.name].filter(Boolean).join(' · ');
      widget.email.textContent = meta.email;
      widget.id.textContent = shortId(meta.id);
      widget.trigger.title = selected.option.textContent.trim();
    } else {
      widget.main.textContent = selected.option.textContent.trim();
      widget.email.textContent = '';
      widget.id.textContent = '';
      widget.trigger.title = widget.main.textContent;
    }

    widget.searchable = isSearchable(widget);
    widget.searchWrap.hidden = !widget.searchable;
    widget.trigger.disabled = widget.select.matches(':disabled');
    widget.trigger.setAttribute('aria-disabled', String(widget.trigger.disabled));
    widget.trigger.setAttribute('aria-required', String(widget.required));
    widget.trigger.setAttribute('aria-invalid', String(widget.invalid));
    if (widget.trigger.disabled && !widget.popup.hidden) close(widget);
    if (!widget.popup.hidden) render(widget);
  }

  function render(widget) {
    const query = widget.searchable ? widget.search.value.trim().toLocaleLowerCase() : '';
    const options = availableOptions(widget).filter(option => {
      const meta = optionMeta(option, widget.select.dataset.dropdownKind);
      return !query || [
        option.textContent,
        meta?.name,
        meta?.email,
        meta?.id,
        meta?.prefix
      ].filter(Boolean).join(' ').toLocaleLowerCase().includes(query);
    });

    widget.listbox.replaceChildren();
    widget.noResults.hidden = options.length > 0;
    if (!options.length) {
      widget.noResults.textContent = 'No results';
      widget.activeIndex = -1;
      widget.trigger.removeAttribute('aria-activedescendant');
      widget.search.removeAttribute('aria-activedescendant');
      return;
    }

    options.forEach((option, index) => {
      const item = document.createElement('div');
      item.className = 'dropdown-option';
      item.id = `${widget.id}-option-${index}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.value === widget.select.value));
      item.setAttribute('aria-disabled', String(option.matches(':disabled')));
      item.dataset.value = option.value;
      item.title = option.textContent.trim();
      const meta = optionMeta(option, widget.select.dataset.dropdownKind);

      if (meta) {
        const copy = document.createElement('span');
        copy.className = 'dropdown-option-copy';
        const name = makeTextElement('strong', 'dropdown-option-name', [meta.prefix, meta.name].filter(Boolean).join(' · '));
        const email = makeTextElement('span', 'dropdown-option-email', meta.email);
        copy.append(name, email);
        item.appendChild(copy);
        if (meta.id) item.appendChild(makeTextElement('span', 'dropdown-option-id', shortId(meta.id)));
      } else {
        item.appendChild(makeTextElement('span', 'dropdown-option-label', option.textContent.trim()));
      }

      item.addEventListener('pointerdown', event => event.preventDefault());
      item.addEventListener('click', () => {
        if (option.matches(':disabled') || widget.select.matches(':disabled')) return;
        choose(widget, option.value);
      });
      widget.listbox.appendChild(item);
    });

    widget.activeIndex = -1;
    widget.trigger.removeAttribute('aria-activedescendant');
    widget.search.removeAttribute('aria-activedescendant');
  }

  function position(widget) {
    if (widget.popup.hidden) return;
    const rect = widget.trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const margin = 8;
    const width = Math.min(rect.width, Math.max(0, viewportWidth - margin * 2));
    const left = Math.min(Math.max(margin, rect.left), viewportWidth - margin - width);
    const maxHeight = Math.min(320, viewportHeight * 0.5);
    const roomBelow = viewportHeight - rect.bottom - margin;
    const roomAbove = rect.top - margin;
    const opensUp = roomBelow < Math.min(maxHeight, 180) && roomAbove > roomBelow;
    const availableHeight = Math.max(0, Math.min(maxHeight, opensUp ? roomAbove : roomBelow));

    widget.popup.classList.toggle('dropdown-opens-up', opensUp);
    widget.popup.style.left = `${left}px`;
    widget.popup.style.width = `${width}px`;
    widget.popup.style.maxHeight = `${availableHeight}px`;
    widget.popup.style.top = opensUp ? 'auto' : `${rect.bottom + 6}px`;
    widget.popup.style.bottom = opensUp ? `${Math.max(margin, viewportHeight - rect.top + 6)}px` : 'auto';
  }

  function close(widget, returnFocus = false) {
    widget.popup.hidden = true;
    widget.trigger.setAttribute('aria-expanded', 'false');
    widget.trigger.removeAttribute('aria-activedescendant');
    widget.search.removeAttribute('aria-activedescendant');
    widget.search.value = '';
    widget.activeIndex = -1;
    if (activeWidget === widget) activeWidget = null;
    if (returnFocus) widget.trigger.focus();
  }

  function open(widget) {
    if (widget.trigger.disabled) return;
    if (activeWidget && activeWidget !== widget) close(activeWidget);
    activeWidget = widget;
    widget.search.value = '';
    widget.popup.hidden = false;
    widget.trigger.setAttribute('aria-expanded', 'true');
    render(widget);
    position(widget);
    if (isSearchable(widget)) widget.search.focus();
    else widget.trigger.focus();
  }

  function choose(widget, value) {
    widget.select.value = value;
    widget.invalid = false;
    widget.error.hidden = true;
    close(widget, true);
    widget.select.dispatchEvent(new Event('input', { bubbles: true }));
    widget.select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function activeOptions(widget) {
    return Array.from(widget.listbox.querySelectorAll('[role="option"]:not([aria-disabled="true"])'));
  }

  function setActive(widget, index, focusTarget) {
    const options = activeOptions(widget);
    if (!options.length) return;
    widget.activeIndex = (index + options.length) % options.length;
    options.forEach((option, optionIndex) => option.classList.toggle('is-active', optionIndex === widget.activeIndex));
    focusTarget.setAttribute('aria-activedescendant', options[widget.activeIndex].id);
    options[widget.activeIndex].scrollIntoView({ block: 'nearest' });
  }

  function focusAdjacent(widget, backwards) {
    const selector = 'a[href],button:not(:disabled),input:not(:disabled):not([type="hidden"]),select:not(.admin-dropdown-native):not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
    const focusable = Array.from(document.querySelectorAll(selector))
      .filter(element => element !== widget.select && element.getClientRects().length && !element.closest('[hidden]'));
    const index = focusable.indexOf(widget.trigger);
    return focusable[index + (backwards ? -1 : 1)] || null;
  }

  function handleKeydown(widget, event, focusTarget) {
    if (event.key === 'Escape') {
      if (!widget.popup.hidden) {
        event.preventDefault();
        event.stopPropagation();
        close(widget, true);
      }
      return;
    }
    if (event.key === 'Tab') {
      close(widget);
      if (focusTarget === widget.search) {
        const next = focusAdjacent(widget, event.shiftKey);
        if (next) {
          event.preventDefault();
          next.focus();
        }
      }
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (widget.popup.hidden) open(widget);
      const options = activeOptions(widget);
      if (!options.length) return;
      const nextIndex = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : widget.activeIndex < 0
            ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
            : widget.activeIndex + (event.key === 'ArrowDown' ? 1 : -1);
      setActive(widget, nextIndex, isSearchable(widget) ? widget.search : focusTarget);
      return;
    }
    if (event.key === 'Enter') {
      if (widget.popup.hidden) {
        event.preventDefault();
        open(widget);
        return;
      }
      event.preventDefault();
      const options = activeOptions(widget);
      const option = options[widget.activeIndex] || (isSearchable(widget) && options.length === 1 ? options[0] : null);
      if (option) choose(widget, option.dataset.value);
      return;
    }
    if ((event.key === ' ' || event.key === 'Spacebar') && focusTarget === widget.trigger) {
      event.preventDefault();
      if (widget.popup.hidden) open(widget);
    }
  }

  function interceptProperty(select, property, descriptor, widget) {
    if (!descriptor?.get || !descriptor?.set || !descriptor.configurable) return;
    Object.defineProperty(select, property, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get() {
        return descriptor.get.call(this);
      },
      set(value) {
        descriptor.set.call(this, value);
        updateLabel(widget);
      }
    });
  }

  function interceptOptionSelection() {
    if (optionSelectionIntercepted || !optionSelectedDescriptor?.get || !optionSelectedDescriptor?.set || !optionSelectedDescriptor.configurable) return;
    Object.defineProperty(HTMLOptionElement.prototype, 'selected', {
      configurable: true,
      enumerable: optionSelectedDescriptor.enumerable,
      get() {
        return optionSelectedDescriptor.get.call(this);
      },
      set(value) {
        optionSelectedDescriptor.set.call(this, value);
        const ownerSelect = this.closest('select');
        const ownerWidget = ownerSelect && widgets.get(ownerSelect);
        if (ownerWidget) updateLabel(ownerWidget);
      }
    });
    optionSelectionIntercepted = true;
  }

  function upgrade(select) {
    if (!(select instanceof HTMLSelectElement) || widgets.has(select)) return;
    const label = select.labels?.[0] || null;
    const id = select.id || `admin-dropdown-${++nextWidgetId}`;
    if (!select.id) select.id = id;
    const labelText = label?.textContent.trim() || select.getAttribute('aria-label') || 'Select an option';
    const kind = select.dataset.dropdownKind || (/wallet/i.test(id) ? 'wallet' : /customer|user/i.test(id) ? 'customer' : '');
    if (kind && !select.dataset.dropdownKind) select.dataset.dropdownKind = kind;
    const required = select.required;
    const wrapper = document.createElement('div');
    const trigger = document.createElement('button');
    const triggerCopy = document.createElement('span');
    const main = makeTextElement('strong', 'dropdown-trigger-name', '');
    const email = makeTextElement('span', 'dropdown-trigger-email', '');
    const short = makeTextElement('span', 'dropdown-trigger-id', '');
    const caret = document.createElement('span');
    const searchWrap = document.createElement('div');
    const search = document.createElement('input');
    const popup = document.createElement('div');
    const listbox = document.createElement('div');
    const noResults = document.createElement('div');
    const error = document.createElement('div');

    wrapper.className = 'admin-dropdown';
    wrapper.dataset.dropdownKind = kind;
    trigger.className = 'admin-dropdown-trigger';
    trigger.type = 'button';
    trigger.id = `${id}-dropdown-trigger`;
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-required', String(required));
    main.id = `${id}-dropdown-value`;
    triggerCopy.className = 'admin-dropdown-trigger-copy';
    triggerCopy.append(main, email, short);
    caret.className = 'admin-dropdown-caret';
    caret.setAttribute('aria-hidden', 'true');
    trigger.append(triggerCopy, caret);
    popup.className = 'admin-dropdown-popup';
    popup.id = `${id}-dropdown-popup`;
    popup.hidden = true;
    searchWrap.className = 'admin-dropdown-search-wrap';
    search.type = 'search';
    search.className = 'admin-dropdown-search';
    search.id = `${id}-dropdown-search`;
    search.placeholder = 'Search name, email or ID';
    search.setAttribute('aria-label', `Search ${labelText.toLowerCase()}`);
    search.setAttribute('aria-controls', `${id}-dropdown-listbox`);
    search.autocomplete = 'off';
    search.tabIndex = -1;
    searchWrap.appendChild(search);
    listbox.className = 'admin-dropdown-list';
    listbox.id = `${id}-dropdown-listbox`;
    listbox.setAttribute('role', 'listbox');
    listbox.setAttribute('aria-label', labelText);
    noResults.className = 'admin-dropdown-no-results';
    noResults.setAttribute('role', 'status');
    noResults.hidden = true;
    noResults.textContent = 'No results';
    popup.append(searchWrap, listbox, noResults);
    error.className = 'admin-dropdown-error';
    error.id = `${id}-dropdown-error`;
    error.hidden = true;
    error.setAttribute('role', 'alert');
    error.textContent = 'Please choose an option.';
    trigger.setAttribute('aria-controls', listbox.id);
    trigger.setAttribute('aria-labelledby', label ? `${label.id || `${id}-dropdown-label`} ${main.id}` : main.id);
    trigger.setAttribute('aria-describedby', error.id);

    if (label) {
      if (!label.id) label.id = `${id}-dropdown-label`;
      trigger.setAttribute('aria-labelledby', `${label.id} ${main.id}`);
      label.htmlFor = trigger.id;
    } else {
      trigger.setAttribute('aria-label', labelText);
    }

    const widget = {
      kind,
      labelText,
      required,
      invalid: false,
      activeIndex: -1,
      select,
      wrapper,
      trigger,
      main,
      email,
      id: `${id}-dropdown`,
      search,
      searchWrap,
      popup,
      listbox,
      noResults,
      error
    };

    select.classList.add('admin-dropdown-native');
    select.required = false;
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.parentNode.insertBefore(wrapper, select);
    wrapper.appendChild(select);
    wrapper.appendChild(trigger);
    document.body.appendChild(popup);
    wrapper.appendChild(error);
    widgets.set(select, widget);
    allWidgets.add(widget);

    interceptProperty(select, 'value', valueDescriptor, widget);
    interceptProperty(select, 'selectedIndex', selectedIndexDescriptor, widget);
    interceptProperty(select, 'disabled', disabledDescriptor, widget);
    interceptOptionSelection();

    const optionsObserver = new MutationObserver(() => updateLabel(widget));
    optionsObserver.observe(select, {
      attributes: true,
      attributeFilter: ['disabled', 'value', 'label', 'selected', 'data-dropdown-kind', 'data-dropdown-name', 'data-dropdown-email', 'data-dropdown-id', 'data-dropdown-prefix'],
      childList: true,
      characterData: true,
      subtree: true
    });

    select.addEventListener('input', () => { widget.invalid = false; error.hidden = true; updateLabel(widget); });
    select.addEventListener('change', () => { widget.invalid = false; error.hidden = true; updateLabel(widget); });
    select.form?.addEventListener('reset', () => {
      widget.invalid = false;
      error.hidden = true;
      window.setTimeout(() => updateLabel(widget), 0);
    });
    if (required && select.form) {
      select.form.addEventListener('submit', event => {
        if (select.value || select.matches(':disabled')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        widget.invalid = true;
        error.hidden = false;
        trigger.setAttribute('aria-invalid', 'true');
        trigger.focus();
      }, true);
    }

    trigger.addEventListener('click', () => {
      if (popup.hidden) open(widget);
      else close(widget);
    });
    trigger.addEventListener('keydown', event => handleKeydown(widget, event, trigger));
    search.addEventListener('input', () => render(widget));
    search.addEventListener('keydown', event => handleKeydown(widget, event, search));

    updateLabel(widget);
  }

  function scan(root) {
    if (root instanceof HTMLSelectElement) upgrade(root);
    if (root.querySelectorAll) root.querySelectorAll('select').forEach(upgrade);
  }

  const addedSelectObserver = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') {
        record.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) scan(node);
        });
      } else if (record.type === 'attributes' && record.attributeName === 'disabled') {
        allWidgets.forEach(widget => {
          if (record.target === widget.select || record.target.contains?.(widget.select)) updateLabel(widget);
        });
      }
    }
  });

  document.addEventListener('pointerdown', event => {
    if (activeWidget && !activeWidget.wrapper.contains(event.target) && !activeWidget.popup.contains(event.target)) {
      close(activeWidget);
    }
  }, true);
  document.addEventListener('scroll', () => {
    if (activeWidget) position(activeWidget);
  }, true);
  window.addEventListener('resize', () => {
    if (activeWidget) position(activeWidget);
  });
  window.visualViewport?.addEventListener('resize', () => {
    if (activeWidget) position(activeWidget);
  });

  scan(document);
  addedSelectObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['disabled'],
    childList: true,
    subtree: true
  });
})();
