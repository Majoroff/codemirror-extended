/**
 * System - CodeMirror Extended
 * CodeMirror 6 extension loaded through Joomla's customExtensions mechanism.
 */

import { EditorView, keymap } from 'codemirror';

const getOptions = () => (
  window.Joomla && typeof window.Joomla.getOptions === 'function'
    ? window.Joomla.getOptions('codemirrorextended', {})
    : {}
);

const getHost = (view) => view.dom.closest('joomla-editor-codemirror');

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

const selectedLineStarts = (state) => {
  const starts = new Set();

  state.selection.ranges.forEach((range) => {
    let end = range.to;

    if (end > range.from && end === state.doc.lineAt(end).from) {
      end -= 1;
    }

    let line = state.doc.lineAt(range.from);

    while (line.from <= end) {
      starts.add(line.from);

      if (line.to >= state.doc.length) {
        break;
      }

      line = state.doc.lineAt(line.to + 1);
    }
  });

  return [...starts].sort((a, b) => a - b);
};

const indentSelection = (view) => {
  const options = getOptions();
  const host = getHost(view);

  if (isExcludedHost(host) || !options.enableTab || view.state.readOnly) {
    return false;
  }

  const indentSize = [2, 4, 8].includes(Number(options.indentSize))
    ? Number(options.indentSize)
    : 4;
  const indentWithTabs = Boolean(options.indentWithTabs);
  const hasSelection = view.state.selection.ranges.some((range) => !range.empty);
  const changes = [];

  if (hasSelection) {
    const unit = indentWithTabs ? '\t' : ' '.repeat(indentSize);

    selectedLineStarts(view.state).forEach((from) => {
      changes.push({ from, insert: unit });
    });
  } else {
    const positions = new Set();

    view.state.selection.ranges.forEach((range) => {
      positions.add(range.from);
    });

    [...positions].sort((a, b) => a - b).forEach((from) => {
      const line = view.state.doc.lineAt(from);
      const column = from - line.from;
      const width = indentWithTabs ? 1 : indentSize - (column % indentSize || 0);
      const insert = indentWithTabs ? '\t' : ' '.repeat(width || indentSize);

      changes.push({ from, insert });
    });
  }

  if (changes.length) {
    view.dispatch({ changes, userEvent: 'input.indent' });
  }

  return true;
};

const unindentSelection = (view) => {
  const options = getOptions();
  const host = getHost(view);

  if (isExcludedHost(host) || !options.enableTab || view.state.readOnly) {
    return false;
  }

  const indentSize = [2, 4, 8].includes(Number(options.indentSize))
    ? Number(options.indentSize)
    : 4;
  const changes = [];

  selectedLineStarts(view.state).forEach((from) => {
    const line = view.state.doc.lineAt(from);

    if (line.text.startsWith('\t')) {
      changes.push({ from, to: from + 1, insert: '' });
      return;
    }

    const match = line.text.match(/^ +/);

    if (match) {
      const count = Math.min(match[0].length, indentSize);
      changes.push({ from, to: from + count, insert: '' });
    }
  });

  if (changes.length) {
    view.dispatch({ changes, userEvent: 'delete.indent' });
  }

  return true;
};

const requestSave = (view) => {
  const options = getOptions();

  if (!options.enableSaveShortcut) {
    return false;
  }

  const host = getHost(view);

  if (!host || isExcludedHost(host)) {
    return false;
  }

  if (
    window.CodeMirrorExtended
    && typeof window.CodeMirrorExtended.requestSave === 'function'
  ) {
    window.CodeMirrorExtended.requestSave(host, 'shortcut');
  } else {
    host.dispatchEvent(new CustomEvent('codemirrorextended:save', {
      bubbles: true,
      cancelable: true,
      detail: {
        editorId: host.querySelector('textarea')?.id || '',
        value: view.state.doc.toString(),
        view,
        source: 'shortcut',
      },
    }));
  }

  return true;
};

const notifyChange = EditorView.updateListener.of((update) => {
  if (!update.docChanged) {
    return;
  }

  const host = getHost(update.view);

  if (!host || isExcludedHost(host)) {
    return;
  }

  if (
    window.CodeMirrorExtended
    && typeof window.CodeMirrorExtended.handleChange === 'function'
  ) {
    window.CodeMirrorExtended.handleChange(host, update.view);
    return;
  }

  host.dispatchEvent(new CustomEvent('codemirrorextended:change', {
    bubbles: true,
    detail: {
      editorId: host.querySelector('textarea')?.id || '',
      value: update.state.doc.toString(),
      view: update.view,
    },
  }));
});

export const codeMirrorExtended = () => {
  const options = getOptions();
  const bindings = [];

  if (options.enableTab) {
    bindings.push(
      { key: 'Tab', run: indentSelection },
      { key: 'Shift-Tab', run: unindentSelection },
    );
  }

  if (options.enableSaveShortcut) {
    bindings.push({ key: 'Mod-s', run: requestSave, preventDefault: true });
  }

  return [
    keymap.of(bindings),
    notifyChange,
  ];
};
