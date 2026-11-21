// The editor (Requirement 12): CodeMirror in a React component, with tokens shown as chips and cards,
// protected from accidental changes, and problems marked at their lines.

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown as markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import { lintGutter } from '@codemirror/lint';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder as placeholderText } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { Reason } from '@roundtrip/core';
import { applyChangesSpec, type TextChange } from './apply.ts';
import { debounce } from './live-check.ts';
import { diagnosticsFor, offsetOf } from './problems.ts';
import { blockedEdit, protectTokens } from './protect.ts';
import { findTokens, setTokens, tokenField, type TokenRange } from './tokens.ts';
import { setChipsShown, tokenWidgets } from './widgets.ts';

export interface EditorHandle {
  /** Moves the cursor to a 1-based line and column, and focuses the editor (requirement 12.5). */
  goTo(line: number, column?: number): void;
  /** Moves the cursor to a token by its ID, such as "image/1". */
  goToToken(id: string): void;
  focus(): void;
  /**
   * Makes changes to the text as one undo step, through the same protection as typing.
   * Returns false if they didn't go through (playground design 7).
   */
  applyChanges(changes: readonly TextChange[]): boolean;
}

export interface EditorProps {
  /** The text the editor starts with. Later changes to this prop are ignored: the editor owns its text. */
  initialText: string;
  onChange(text: string): void;
  /** The latest verdict's reasons, marked in the text. */
  reasons?: readonly Reason[];
  readOnly?: boolean;
  /** Show tokens as chips and cards (true) or as their Markdown (false). */
  chips?: boolean;
  /** Called when a change was blocked because it would have changed part of a locked part. */
  onBlocked?(): void;
  /** Called with the tokens found in the text: once at the start, then after each rescan. */
  onTokens?(tokens: readonly TokenRange[]): void;
  /** The accessible name of the text area. */
  label?: string;
  placeholder?: string;
}

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700', color: 'var(--rt-heading)' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: 'var(--rt-link)' },
  { tag: tags.url, color: 'var(--rt-link)' },
  { tag: tags.monospace, color: 'var(--rt-code)' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.list, tags.quote], color: 'var(--rt-syntax)' },
]);

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(props, ref) {
  const host = useRef<HTMLDivElement | null>(null);
  const view = useRef<EditorView | null>(null);
  const readOnly = useRef(new Compartment());
  const callbacks = useRef(props);
  callbacks.current = props;

  useEffect(() => {
    if (!host.current) return undefined;
    const rescan = debounce((v: EditorView) => {
      const text = v.state.doc.toString();
      const tokens = findTokens(text);
      v.dispatch({ effects: setTokens.of({ tokens, length: text.length }) });
      callbacks.current.onTokens?.(tokens);
    }, 150);
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: props.initialText,
        extensions: [
          lineNumbers(),
          lintGutter(),
          history(),
          // No Tab binding, so Tab moves the focus out of the editor (requirement 12.7).
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdownLanguage(),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          protectTokens(),
          tokenWidgets(),
          readOnly.current.of([EditorState.readOnly.of(Boolean(props.readOnly)), EditorView.editable.of(!props.readOnly)]),
          EditorView.contentAttributes.of({ 'aria-label': props.label ?? 'Description as Markdown', 'aria-multiline': 'true', spellcheck: 'false' }),
          placeholderText(props.placeholder ?? 'This description is empty.'),
          EditorView.updateListener.of((update) => {
            if (update.transactions.some((tr) => tr.effects.some((e) => e.is(blockedEdit)))) callbacks.current.onBlocked?.();
            if (update.docChanged) {
              callbacks.current.onChange(update.state.doc.toString());
              rescan.call(update.view);
            }
          }),
        ],
      }),
    });
    view.current = editor;
    callbacks.current.onTokens?.(editor.state.field(tokenField));
    return () => {
      rescan.cancel();
      editor.destroy();
      view.current = null;
    };
    // The editor is created once. Its text is its own after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: setChipsShown.of(props.chips !== false) });
  }, [props.chips]);

  useEffect(() => {
    view.current?.dispatch({
      effects: readOnly.current.reconfigure([EditorState.readOnly.of(Boolean(props.readOnly)), EditorView.editable.of(!props.readOnly)]),
    });
  }, [props.readOnly]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch(setDiagnostics(v.state, diagnosticsFor(v.state.doc, props.reasons ?? [])));
  }, [props.reasons]);

  useImperativeHandle(ref, () => ({
    goTo(line, column = 1) {
      const v = view.current;
      if (!v) return;
      const pos = offsetOf(v.state.doc, line, column);
      v.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true });
      v.focus();
    },
    goToToken(id) {
      const v = view.current;
      if (!v) return;
      const token = v.state.field(tokenField).find((t) => t.id === id);
      if (!token) return;
      v.dispatch({ selection: EditorSelection.cursor(token.from), scrollIntoView: true });
      v.focus();
    },
    focus() {
      view.current?.focus();
    },
    applyChanges(changes) {
      const v = view.current;
      if (!v || v.state.readOnly) return false;
      const spec = applyChangesSpec(v.state, changes);
      if (!spec) return false;
      const before = v.state.doc;
      v.dispatch(spec);
      v.focus();
      // The protection replaces a blocked change with no change, so the text is the same object.
      return v.state.doc !== before;
    },
  }));

  return <div className="rt-editor" ref={host} />;
});
