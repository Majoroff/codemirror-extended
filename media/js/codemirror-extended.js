/**
 * System - CodeMirror Extended
 * Extended toolbar, dirty-state tracking and generic Ajax save adapter.
 */

const rawOptions = (
  window.Joomla && typeof window.Joomla.getOptions === 'function'
    ? window.Joomla.getOptions('codemirrorextended', {})
    : {}
);
const options = rawOptions && typeof rawOptions === 'object' ? rawOptions : {};

const strings = options.strings || {};
const optionEnabled = (name, defaultValue = true) => (
  Object.prototype.hasOwnProperty.call(options, name)
    ? Boolean(options[name])
    : defaultValue
);
const states = new WeakMap();
const hosts = new Set();
const waitingForView = new WeakSet();

const text = (key, fallback) => strings[key] || fallback;

const isExcludedHost = (host) => {
  if (!(host instanceof Element)) {
    return true;
  }

  if (host.matches(
    '[data-codemirrorextended="0"],'
    + '[data-codemirrorextended="off"],'
    + '[data-codemirrorextended="false"],'
    + '.codemirrorextended-exclude'
  )) {
    return true;
  }

  return Boolean(host.closest(
    '.modal,'
    + '[role="dialog"],'
    + '[data-codemirrorextended="0"],'
    + '[data-codemirrorextended="off"],'
    + '[data-codemirrorextended="false"],'
    + '.codemirrorextended-exclude'
  ));
};

const cleanExcludedHost = (host) => {
  host.querySelector(':scope > .codemirrorextended-toolbar')?.remove();
  states.delete(host);
  hosts.delete(host);
  waitingForView.delete(host);
  host.classList.remove(
    'codemirrorextended',
    'codemirrorextended-wrap-enabled',
    'codemirrorextended-no-wrap',
    'codemirrorextended-template-file-editor',
    'codemirrorextended-is-dirty',
  );
};

const getView = (host, state = states.get(host)) => state?.view || host?.instance || null;

const getValue = (host, state = states.get(host)) => {
  const view = getView(host, state);

  if (view?.state?.doc) {
    return view.state.doc.toString();
  }

  return state?.textarea?.value || '';
};

const setStatus = (host, type, message = '') => {
  const state = states.get(host);

  if (!state) {
    return;
  }

  state.statusType = type;

  if (!state.status) {
    return;
  }

  const labels = {
    saved: text('saved', 'Saved'),
    modified: text('modified', 'Modified'),
    saving: text('saving', 'Saving…'),
    error: text('saveError', 'Save error'),
  };

  state.status.textContent = message || labels[type] || '';
  state.status.className = `codemirrorextended-status codemirrorextended-status--${type}`;
};

const setDirty = (host, dirty) => {
  const state = states.get(host);

  if (!state || !optionEnabled('trackChanges')) {
    return;
  }

  state.dirty = Boolean(dirty);
  host.classList.toggle('codemirrorextended-is-dirty', state.dirty);

  if (!state.saving) {
    setStatus(host, state.dirty ? 'modified' : 'saved');
  }
};

const markSaving = (host, message = '') => {
  const state = states.get(host);

  if (!state) {
    return;
  }

  state.saving = true;
  setStatus(host, 'saving', message);

  if (state.saveButton) {
    state.saveButton.disabled = true;
  }
};

const markSaved = (host, value = null, message = '') => {
  const state = states.get(host);

  if (!state) {
    return;
  }

  const currentValue = value === null ? getValue(host, state) : String(value);

  state.baseline = currentValue;
  state.saving = false;
  state.dirty = false;

  if (state.textarea) {
    state.textarea.value = currentValue;
  }

  host.classList.remove('codemirrorextended-is-dirty');
  setStatus(host, 'saved', message);

  if (state.saveButton) {
    state.saveButton.disabled = false;
  }
};

const markError = (host, message = '') => {
  const state = states.get(host);

  if (!state) {
    return;
  }

  state.saving = false;
  setStatus(host, 'error', message);

  if (state.saveButton) {
    state.saveButton.disabled = false;
  }
};

const parseJsonAttribute = (element, name) => {
  const raw = element?.getAttribute(name);

  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    console.warn(`Invalid JSON in ${name}`, error);
    return {};
  }
};

const getAjaxConfig = (host, textarea) => {
  const url = host.dataset.codemirrorextendedAjaxUrl || textarea?.dataset.codemirrorextendedAjaxUrl || '';

  if (!url) {
    return null;
  }

  return {
    url,
    method: host.dataset.codemirrorextendedAjaxMethod || textarea?.dataset.codemirrorextendedAjaxMethod || 'POST',
    contentKey: host.dataset.codemirrorextendedContentKey || textarea?.dataset.codemirrorextendedContentKey || 'content',
    extra: {
      ...parseJsonAttribute(textarea, 'data-codemirrorextended-ajax-extra'),
      ...parseJsonAttribute(host, 'data-codemirrorextended-ajax-extra'),
    },
  };
};

const extractResponseMessage = (payload, fallback = '') => {
  if (!payload || typeof payload !== 'object') {
    return fallback;
  }

  if (typeof payload.message === 'string' && payload.message) {
    return payload.message;
  }

  if (payload.data && typeof payload.data.message === 'string') {
    return payload.data.message;
  }

  return fallback;
};

const saveWithAjax = async (host, ajaxConfig, value) => {
  const state = states.get(host);

  if (!state) {
    return;
  }

  markSaving(host);

  const body = new FormData();
  body.append(ajaxConfig.contentKey, value);
  body.append('editor_id', state.textarea?.id || '');

  Object.entries(ajaxConfig.extra).forEach(([key, extraValue]) => {
    if (extraValue !== null && typeof extraValue !== 'undefined') {
      body.append(key, String(extraValue));
    }
  });

  const token = window.Joomla && typeof window.Joomla.getOptions === 'function'
    ? window.Joomla.getOptions('csrf.token', '')
    : '';

  if (token && !body.has(token)) {
    body.append(token, '1');
  }

  try {
    const response = await fetch(ajaxConfig.url, {
      method: ajaxConfig.method,
      body,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });

    const raw = await response.text();
    let payload = null;

    if (raw) {
      try {
        payload = JSON.parse(raw);
      } catch (error) {
        throw new Error(raw.slice(0, 300));
      }
    }

    const failed = !response.ok
      || (payload && payload.success === false)
      || (payload && payload.data && payload.data.success === false);

    if (failed) {
      throw new Error(extractResponseMessage(payload, response.statusText));
    }

    markSaved(host, value);

    host.dispatchEvent(new CustomEvent('codemirrorextended:saved', {
      bubbles: true,
      detail: {
        editorId: state.textarea?.id || '',
        value,
        response: payload,
        view: getView(host, state),
      },
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    markError(host, message);

    host.dispatchEvent(new CustomEvent('codemirrorextended:save-error', {
      bubbles: true,
      detail: {
        editorId: state.textarea?.id || '',
        value,
        error,
        view: getView(host, state),
      },
    }));
  }
};

const getTaskFromElement = (element) => {
  if (!(element instanceof Element)) {
    return '';
  }

  const candidates = [
    element,
    element.closest('joomla-toolbar-button'),
    element.querySelector?.('[data-submit-task], [task], [data-task], [onclick*="submitbutton"]'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const directTask = candidate.dataset?.submitTask
      || candidate.getAttribute?.('data-submit-task')
      || candidate.getAttribute?.('task')
      || candidate.getAttribute?.('data-task');

    if (directTask) {
      return String(directTask).trim();
    }

    const onclick = candidate.getAttribute?.('onclick') || '';
    const match = onclick.match(/(?:Joomla\.)?submitbutton\(\s*['\"]([^'\"]+)['\"]/i)
      || onclick.match(/(?:Joomla\.)?submitform\(\s*['\"]([^'\"]+)['\"]/i);

    if (match?.[1]) {
      return match[1];
    }
  }

  return '';
};

const findStandardSaveButton = () => {
  const selectors = [
    '#toolbar-apply button',
    '#toolbar-apply joomla-toolbar-button',
    'joomla-toolbar-button[task$=".apply"]',
    '[data-submit-task$=".apply"]',
    '[task$=".apply"]',
    '[data-task$=".apply"]',
    '#toolbar-save button',
    '#toolbar-save joomla-toolbar-button',
    'joomla-toolbar-button[task$=".save"]',
    '[data-submit-task$=".save"]',
    '[task$=".save"]',
    '[data-task$=".save"]',
    '[onclick*="submitbutton"][onclick*=".apply"]',
    '[onclick*="submitbutton"][onclick*=".save"]',
  ];

  for (const selector of selectors) {
    const control = document.querySelector(selector);
    const button = control?.matches?.('button, input')
      ? control
      : control?.querySelector?.('button, input[type="button"], input[type="submit"]') || control;

    if (button && !button.disabled) {
      return button;
    }
  }

  return null;
};

const getButtonTask = (button) => getTaskFromElement(button);

const findStandardForm = (host, state) => {
  const textarea = state?.textarea || host?.querySelector?.('textarea');
  const candidates = [
    textarea?.form,
    textarea?.closest?.('form'),
    host?.closest?.('form'),
    document.getElementById('adminForm'),
    document.forms?.adminForm,
    document.querySelector('form[name="adminForm"]'),
    document.querySelector('form.form-validate'),
  ];

  return candidates.find((candidate) => candidate instanceof HTMLFormElement) || null;
};

const inferTaskFromPage = (button, form) => {
  const buttonTask = getButtonTask(button);

  if (buttonTask) {
    return buttonTask;
  }

  const taskElements = document.querySelectorAll(
    '[data-submit-task], [task], [data-task], [onclick*="submitbutton"], [onclick*="submitform"]'
  );
  const tasks = Array.from(taskElements)
    .map((element) => getTaskFromElement(element))
    .filter(Boolean);

  const applyTask = tasks.find((task) => /(?:^|\.)apply$/i.test(task));

  if (applyTask) {
    return applyTask;
  }

  const saveTask = tasks.find((task) => /(?:^|\.)save$/i.test(task));

  if (saveTask) {
    return saveTask;
  }

  const prefixedTask = tasks.find((task) => task.includes('.'));

  if (prefixedTask) {
    return `${prefixedTask.slice(0, prefixedTask.lastIndexOf('.'))}.apply`;
  }

  const hiddenTask = form?.querySelector?.('input[name="task"]')?.value?.trim();

  if (hiddenTask) {
    return hiddenTask;
  }

  try {
    const actionUrl = new URL(form?.action || window.location.href, window.location.href);
    return actionUrl.searchParams.get('task') || '';
  } catch (error) {
    return '';
  }
};

const syncEditorsInForm = (form) => {
  form.querySelectorAll('joomla-editor-codemirror').forEach((editorHost) => {
    const editorState = states.get(editorHost);
    const textarea = editorState?.textarea || editorHost.querySelector('textarea');

    if (textarea) {
      textarea.value = getValue(editorHost, editorState);
    }
  });
};

const findResponseForm = (documentNode, form) => {
  if (form.id) {
    const byId = documentNode.getElementById(form.id);

    if (byId instanceof HTMLFormElement) {
      return byId;
    }
  }

  if (form.name) {
    const byName = Array.from(documentNode.forms).find((candidate) => candidate.name === form.name);

    if (byName) {
      return byName;
    }
  }

  return null;
};

const syncHiddenFormFields = (form, responseForm) => {
  if (!responseForm) {
    return;
  }

  responseForm.querySelectorAll('input[type="hidden"][name]').forEach((source) => {
    if (source.name === 'task') {
      return;
    }

    let target = Array.from(form.elements).find((element) => (
      element instanceof HTMLInputElement
      && element.type === 'hidden'
      && element.name === source.name
    ));

    if (!target) {
      target = document.createElement('input');
      target.type = 'hidden';
      target.name = source.name;
      form.appendChild(target);
    }

    target.value = source.value;
  });

  if (responseForm.action) {
    form.action = responseForm.action;
  }
};

const isIgnoredResponseMessage = (element) => {
  if (!(element instanceof Element)) {
    return true;
  }

  // Joomla includes a JavaScript warning inside <noscript> on every backend
  // page. DOMParser can expose its nested alert as a normal element, so it
  // must never be treated as the result of an Ajax save request.
  return Boolean(element.closest('noscript, script, template'));
};

const stripNoscriptBlocks = (html) => String(html || '').replace(
  /<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi,
  ''
);

const getHtmlAlert = (documentNode, type) => {
  const selectors = type === 'error'
    ? [
      'joomla-alert[type="danger"]',
      'joomla-alert[type="error"]',
      '.alert-danger',
      '.alert-error',
    ]
    : [
      'joomla-alert[type="success"]',
      '.alert-success',
    ];

  for (const selector of selectors) {
    const alerts = documentNode.querySelectorAll(selector);

    for (const alert of alerts) {
      if (isIgnoredResponseMessage(alert)) {
        continue;
      }

      const message = alert.textContent?.replace(/\s+/g, ' ').trim();

      if (message) {
        return message;
      }
    }
  }

  return '';
};

const saveStandardFormWithAjax = async (host, value) => {
  const state = states.get(host);
  const form = findStandardForm(host, state);
  const button = findStandardSaveButton();
  const task = inferTaskFromPage(button, form);

  if (!state || !form || !task) {
    markError(host, text('noSaveHandler', 'No save handler was found.'));
    return;
  }

  if (window.document.formvalidator && typeof window.document.formvalidator.isValid === 'function') {
    if (!window.document.formvalidator.isValid(form)) {
      return;
    }
  } else if (typeof form.checkValidity === 'function' && !form.checkValidity()) {
    form.reportValidity?.();
    return;
  }

  syncEditorsInForm(form);
  markSaving(host);

  const body = new FormData(form);
  body.set('task', task);

  if (button?.name) {
    body.set(button.name, button.value || '1');
  }

  try {
    const response = await fetch(form.action || window.location.href, {
      method: (form.method || 'POST').toUpperCase(),
      body,
      credentials: 'same-origin',
      redirect: 'follow',
      headers: {
        Accept: 'text/html, application/json;q=0.9, */*;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });

    const raw = await response.text();
    const contentType = response.headers.get('content-type') || '';

    if (!response.ok) {
      throw new Error(response.statusText || `HTTP ${response.status}`);
    }

    if (contentType.includes('application/json')) {
      const payload = raw ? JSON.parse(raw) : null;
      const failed = payload && (
        payload.success === false
        || (payload.data && payload.data.success === false)
      );

      if (failed) {
        throw new Error(extractResponseMessage(payload, text('saveError', 'Save error')));
      }
    } else if (raw) {
      const responseHtml = stripNoscriptBlocks(raw);
      const responseDocument = new DOMParser().parseFromString(responseHtml, 'text/html');
      const errorMessage = getHtmlAlert(responseDocument, 'error');

      if (errorMessage) {
        throw new Error(errorMessage);
      }

      syncHiddenFormFields(form, findResponseForm(responseDocument, form));
    }

    markSaved(host, value);

    host.dispatchEvent(new CustomEvent('codemirrorextended:saved', {
      bubbles: true,
      detail: {
        editorId: state.textarea?.id || '',
        value,
        responseUrl: response.url,
        view: getView(host, state),
      },
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    markError(host, message);

    host.dispatchEvent(new CustomEvent('codemirrorextended:save-error', {
      bubbles: true,
      detail: {
        editorId: state.textarea?.id || '',
        value,
        error,
        view: getView(host, state),
      },
    }));
  }
};

const requestSave = (host, source = 'button') => {
  if (isExcludedHost(host)) {
    return;
  }

  const state = states.get(host);

  if (!state || state.saving) {
    return;
  }

  const view = getView(host, state);
  const value = getValue(host, state);

  if (state.textarea) {
    state.textarea.value = value;
  }

  const event = new CustomEvent('codemirrorextended:save', {
    bubbles: true,
    cancelable: true,
    detail: {
      editorId: state.textarea?.id || '',
      value,
      view,
      textarea: state.textarea,
      source,
      markSaving: (message = '') => markSaving(host, message),
      markSaved: (savedValue = value, message = '') => markSaved(host, savedValue, message),
      markError: (message = '') => markError(host, message),
    },
  });

  const shouldContinue = host.dispatchEvent(event);

  if (!shouldContinue) {
    return;
  }

  const ajaxConfig = getAjaxConfig(host, state.textarea);

  if (ajaxConfig) {
    saveWithAjax(host, ajaxConfig, value);
    return;
  }

  if (optionEnabled('fallbackStandardSave')) {
    saveStandardFormWithAjax(host, value);
    return;
  }

  markError(host, text('noSaveHandler', 'No save handler was found.'));
};

const handleChange = (host, view) => {
  if (isExcludedHost(host)) {
    return;
  }

  if (!states.has(host)) {
    initializeHost(host);
  }

  const state = states.get(host);

  if (!state) {
    return;
  }

  if (view) {
    state.view = view;
  }

  const value = getValue(host, state);

  if (state.textarea) {
    state.textarea.value = value;
  }

  state.saving = false;
  setDirty(host, value !== state.baseline);

  host.dispatchEvent(new CustomEvent('codemirrorextended:change', {
    bubbles: true,
    detail: {
      editorId: state.textarea?.id || '',
      value,
      view: state.view,
      dirty: state.dirty,
    },
  }));
};

const goToLine = (host, requestedLine) => {
  const state = states.get(host);
  const view = getView(host, state);
  const input = state?.goToLineInput || null;

  if (!state || !view?.state?.doc) {
    return false;
  }

  const totalLines = view.state.doc.lines;
  const lineNumber = Number.parseInt(String(requestedLine), 10);

  if (input) {
    input.max = String(totalLines);
    input.setCustomValidity('');
  }

  if (!Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > totalLines) {
    if (input) {
      input.setCustomValidity(`1–${totalLines}`);
      input.reportValidity();
      input.focus();
      input.select();
    }

    return false;
  }

  const line = view.state.doc.line(lineNumber);
  const firstCodeCharacter = line.text.search(/\S/);
  const anchor = line.from + (firstCodeCharacter >= 0 ? firstCodeCharacter : 0);

  view.dispatch({
    selection: { anchor },
    scrollIntoView: true,
  });
  view.focus();

  if (input) {
    input.value = String(lineNumber);
  }

  return true;
};

const updateGoToLineLimit = (host, state = states.get(host)) => {
  const view = getView(host, state);

  if (state?.goToLineInput && view?.state?.doc) {
    state.goToLineInput.max = String(view.state.doc.lines);
    state.goToLineInput.setCustomValidity('');
  }
};

const getDirectToolbar = (host) => {
  for (const child of host.children) {
    if (child.classList?.contains('codemirrorextended-toolbar')) {
      return child;
    }
  }

  return null;
};

const bindToolbar = (host, state, toolbar) => {
  if (!toolbar) {
    return;
  }

  const saveButton = toolbar.querySelector('.codemirrorextended-save');
  const wrapCheckbox = toolbar.querySelector('.codemirrorextended-wrap-input, .codemirrorextended-wrap input[type="checkbox"]');
  const goToLineInput = toolbar.querySelector('.codemirrorextended-goto-input');
  const goToLineButton = toolbar.querySelector('.codemirrorextended-goto-button');
  const status = toolbar.querySelector('.codemirrorextended-status');

  if (saveButton && saveButton.dataset.codemirrorextendedBound !== '1') {
    saveButton.dataset.codemirrorextendedBound = '1';
    saveButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      requestSave(host, 'button');
    });
  }

  if (wrapCheckbox && wrapCheckbox.dataset.codemirrorextendedBound !== '1') {
    wrapCheckbox.dataset.codemirrorextendedBound = '1';
    wrapCheckbox.addEventListener('change', () => {
      host.classList.toggle('codemirrorextended-no-wrap', !wrapCheckbox.checked);
      host.classList.toggle('codemirrorextended-wrap-enabled', wrapCheckbox.checked);
    });
  }

  const runGoToLine = () => {
    if (!goToLineInput) {
      return;
    }

    goToLine(host, goToLineInput.value);
  };

  if (goToLineButton && goToLineButton.dataset.codemirrorextendedBound !== '1') {
    goToLineButton.dataset.codemirrorextendedBound = '1';
    goToLineButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      runGoToLine();
    });
  }

  if (goToLineInput && goToLineInput.dataset.codemirrorextendedBound !== '1') {
    goToLineInput.dataset.codemirrorextendedBound = '1';
    goToLineInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        runGoToLine();
      }
    });
    goToLineInput.addEventListener('input', () => {
      goToLineInput.setCustomValidity('');
    });
  }

  state.toolbar = toolbar;
  state.saveButton = saveButton;
  state.wrapCheckbox = wrapCheckbox;
  state.goToLineInput = goToLineInput;
  state.goToLineButton = goToLineButton;
  state.status = status;
  updateGoToLineLimit(host, state);

  const wrappingEnabled = wrapCheckbox ? wrapCheckbox.checked : options.lineWrapping !== false;
  host.classList.toggle('codemirrorextended-no-wrap', !wrappingEnabled);
  host.classList.toggle('codemirrorextended-wrap-enabled', wrappingEnabled);
};

const createToolbar = (host, state) => {
  const existingToolbar = getDirectToolbar(host);

  if (existingToolbar) {
    bindToolbar(host, state, existingToolbar);
    return;
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'codemirrorextended-toolbar';
  toolbar.dataset.codemirrorextendedToolbar = '1';

  const left = document.createElement('div');
  left.className = 'codemirrorextended-toolbar__group';

  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.className = 'btn btn-sm btn-primary codemirrorextended-save';
  saveButton.textContent = text('save', 'Save');
  left.appendChild(saveButton);

  const wrapLabel = document.createElement('label');
  wrapLabel.className = 'codemirrorextended-wrap';

  const wrapCheckbox = document.createElement('input');
  wrapCheckbox.type = 'checkbox';
  wrapCheckbox.className = 'form-check-input codemirrorextended-wrap-input';
  wrapCheckbox.checked = options.lineWrapping !== false;

  const wrapText = document.createElement('span');
  wrapText.textContent = text('wrapLines', 'Wrap lines');

  wrapLabel.append(wrapCheckbox, wrapText);
  left.appendChild(wrapLabel);

  const indent = document.createElement('span');
  indent.className = 'codemirrorextended-indent-info';
  indent.textContent = options.indentWithTabs
    ? text('indentTabs', 'Tab: tab character')
    : text('indentSpaces', `Tab: ${options.indentSize || 4} spaces`);
  left.appendChild(indent);

  if (optionEnabled('enableGoToLine')) {
    const goToLine = document.createElement('span');
    goToLine.className = 'codemirrorextended-goto';

    const goToLineInput = document.createElement('input');
    goToLineInput.type = 'number';
    goToLineInput.min = '1';
    goToLineInput.step = '1';
    goToLineInput.inputMode = 'numeric';
    goToLineInput.className = 'form-control form-control-sm codemirrorextended-goto-input';
    goToLineInput.placeholder = text('goToLineLabel', 'Line');
    goToLineInput.setAttribute('aria-label', text('goToLineLabel', 'Line'));

    const goToLineButton = document.createElement('button');
    goToLineButton.type = 'button';
    goToLineButton.className = 'btn btn-sm btn-secondary codemirrorextended-goto-button';
    goToLineButton.textContent = text('goToLineButton', 'Go');

    goToLine.append(goToLineInput, goToLineButton);
    left.appendChild(goToLine);
  }

  const status = document.createElement('span');
  status.className = 'codemirrorextended-status codemirrorextended-status--saved';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = text('saved', 'Saved');

  toolbar.append(left, status);
  host.insertBefore(toolbar, host.firstChild);
  bindToolbar(host, state, toolbar);
};

const attachView = (host, view) => {
  if (!host || !view || isExcludedHost(host)) {
    return;
  }

  if (!states.has(host)) {
    initializeHost(host);
  }

  const state = states.get(host);

  if (!state) {
    return;
  }

  const previousValue = state.baseline;
  state.view = view;
  state.baseline = view.state.doc.toString();

  if (state.textarea) {
    state.textarea.value = state.baseline;
  }

  updateGoToLineLimit(host, state);

  if (state.dirty && previousValue !== state.baseline) {
    setDirty(host, false);
  }
};

const waitForEditorView = (host) => {
  if (waitingForView.has(host)) {
    return;
  }

  waitingForView.add(host);

  const check = () => {
    if (!host.isConnected) {
      waitingForView.delete(host);
      return;
    }

    if (host.instance) {
      attachView(host, host.instance);
      waitingForView.delete(host);
      return;
    }

    window.setTimeout(check, 50);
  };

  check();
};

function initializeHost(host) {
  if (!(host instanceof Element)) {
    return;
  }

  if (isExcludedHost(host)) {
    cleanExcludedHost(host);
    return;
  }

  if (states.has(host)) {
    if (!states.get(host)?.view) {
      waitForEditorView(host);
    }
    return;
  }

  const textarea = host.querySelector('textarea');
  const state = {
    view: host.instance || null,
    textarea,
    baseline: host.instance?.state?.doc?.toString() ?? textarea?.value ?? '',
    dirty: false,
    saving: false,
    toolbar: null,
    saveButton: null,
    wrapCheckbox: null,
    goToLineInput: null,
    goToLineButton: null,
    status: null,
    statusType: 'saved',
  };

  states.set(host, state);
  hosts.add(host);
  host.classList.add('codemirrorextended');

  // The toolbar is deliberately rendered before CodeMirror exposes its
  // EditorView. This keeps it reliable in hidden tabs and editors which
  // are initialised later by Joomla. Modal editors are excluded above.
  if (options.showToolbar !== false) {
    createToolbar(host, state);
  }

  if (textarea?.form) {
    textarea.form.addEventListener('submit', () => {
      textarea.value = getValue(host, state);
      state.saving = true;
    });
  }

  host.addEventListener('codemirrorextended:saved', (event) => {
    if (event.target !== host) {
      return;
    }

    markSaved(host, event.detail?.value ?? null, event.detail?.message ?? '');
  });

  host.addEventListener('codemirrorextended:save-error', (event) => {
    if (event.target !== host) {
      return;
    }

    const message = event.detail?.message
      || (event.detail?.error instanceof Error ? event.detail.error.message : '');
    markError(host, message);
  });

  if (state.view) {
    attachView(host, state.view);
  } else {
    waitForEditorView(host);
  }
}

const scan = (root = document) => {
  if (root instanceof Element && root.matches('joomla-editor-codemirror')) {
    initializeHost(root);
  }

  root.querySelectorAll?.('joomla-editor-codemirror').forEach((host) => initializeHost(host));
};

window.CodeMirrorExtended = {
  requestSave,
  handleChange,
  registerView: attachView,
  initializeHost,
  markSaving,
  markSaved,
  markError,
  goToLine,
  saveWithAjax: (host, config, value = null) => {
    const state = states.get(host);

    if (!state) {
      return Promise.resolve();
    }

    return saveWithAjax(host, config, value ?? getValue(host, state));
  },
  getState: (host) => states.get(host) || null,
};

const observer = new MutationObserver((mutations) => {
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (node instanceof Element) {
        scan(node);
      }
    });
  });
});

const start = () => {
  scan(document);
  observer.observe(document.documentElement, { childList: true, subtree: true });
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}

window.addEventListener('beforeunload', (event) => {
  if (!optionEnabled('warnUnsaved') || !optionEnabled('trackChanges')) {
    return;
  }

  const hasUnsavedChanges = [...hosts].some((host) => {
    const state = states.get(host);
    return state && state.dirty && !state.saving;
  });

  if (!hasUnsavedChanges) {
    return;
  }

  event.preventDefault();
  event.returnValue = text('unsavedWarning', 'There are unsaved changes.');
});
