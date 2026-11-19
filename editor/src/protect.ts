// Keeps locked parts whole while the user types (design 5.3, requirement 12.2).
//
// - A change may delete, cut or replace whole tokens, and the guard then decides whether that can be
//   saved. It may not change part of a token.
// - A block token needs its fence lines to itself. Text typed or pasted right at a block token's edge
//   is moved onto its own line, keeping the indentation of the list or quote around it.
// - A change that would join other text to a block token's fence line, such as deleting the line
//   break before it, is blocked.

import { EditorSelection, EditorState, StateEffect, Transaction, type Extension, type Text, type TransactionSpec } from '@codemirror/state';
import { mapTokens, tokenField, type TokenRange } from './tokens.ts';

/** Sent when a change was blocked, so the editor can say why. */
export const blockedEdit = StateEffect.define<null>();

/** Does a change of [from, to) edit inside a token without covering all of it? */
export function cutsToken(tokens: readonly TokenRange[], from: number, to: number): boolean {
  for (const token of tokens) {
    if (to <= token.from || from >= token.to) continue; // outside, or at an edge
    if (from === to) return true; // typing strictly inside
    if (from <= token.from && to >= token.to) continue; // covers the whole token
    return true;
  }
  return false;
}

/** Whether a transaction may go through as far as the insides of tokens go. Undo and redo always may. */
export function allowed(tr: Transaction, tokens: readonly TokenRange[]): boolean {
  if (!tr.docChanged) return true;
  if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) return true;
  let ok = true;
  tr.changes.iterChangedRanges((from, to) => {
    if (ok && cutsToken(tokens, from, to)) ok = false;
  });
  return ok;
}

/** What may come before a block token's opening fence on its line: indentation, quote markers and list markers. */
const FENCE_PREFIX = /^[ \t>\-*+0-9.)]*$/;

/** Whether a block token still has its fence lines to itself. Inline tokens always do. */
export function blockTokenIntact(doc: Text, token: TokenRange): boolean {
  if (!token.block) return true;
  if (token.from < 0 || token.to > doc.length || token.from >= token.to) return false;
  const first = doc.lineAt(token.from);
  const last = doc.lineAt(token.to);
  return FENCE_PREFIX.test(doc.sliceString(first.from, token.from)) && last.to === token.to;
}

/** The prefix that keeps a new line inside the same lists and quotes: list markers become spaces, quote markers stay. */
export function continuation(prefix: string): string {
  return prefix.replace(/[^>\s]/g, ' ');
}

/** The prefix of the line a block token's closing fence is on, before the backticks. */
function closingPrefix(doc: Text, token: TokenRange): string {
  const text = doc.lineAt(token.to).text;
  const tick = text.indexOf('`');
  return tick >= 0 ? text.slice(0, tick) : '';
}

/**
 * A single insertion right at a block token's edge, moved onto its own line so the token stays whole.
 * Returns the new transaction, or null if this transaction isn't one of those.
 */
export function adjustEdgeInsertion(tr: Transaction, tokens: readonly TokenRange[]): TransactionSpec | null {
  if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return null;
  const changes: Array<{ fromA: number; toA: number; inserted: string }> = [];
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    changes.push({ fromA, toA, inserted: inserted.toString() });
  });
  if (changes.length !== 1) return null;
  const change = changes[0] as { fromA: number; toA: number; inserted: string };
  if (change.inserted === '') return null;
  const doc = tr.startState.doc;
  const userEvent = tr.annotation(Transaction.userEvent);
  for (const token of tokens) {
    if (!token.block || !blockTokenIntact(doc, token)) continue;
    if (change.fromA === token.to && !change.inserted.startsWith('\n')) {
      // After the closing fence: start a new line first.
      const insert = `\n${continuation(closingPrefix(doc, token))}${change.inserted}`;
      const spec: TransactionSpec = {
        changes: { from: change.fromA, to: change.toA, insert },
        selection: EditorSelection.cursor(change.fromA + insert.length),
        scrollIntoView: true,
      };
      if (userEvent !== undefined) spec.userEvent = userEvent;
      return spec;
    }
    if (change.toA === token.from && !change.inserted.endsWith('\n')) {
      // Before the opening fence: end the new text's line, and put the fence back in its containers.
      const line = doc.lineAt(token.from);
      const insert = `${change.inserted}\n${continuation(doc.sliceString(line.from, token.from))}`;
      const spec: TransactionSpec = {
        changes: { from: change.fromA, to: change.toA, insert },
        selection: EditorSelection.cursor(change.fromA + change.inserted.length),
        scrollIntoView: true,
      };
      if (userEvent !== undefined) spec.userEvent = userEvent;
      return spec;
    }
  }
  return null;
}

/** Whether a change joins other text to the fence line of a block token that was whole before it. */
export function breaksBlockToken(tr: Transaction, tokens: readonly TokenRange[]): boolean {
  if (!tr.docChanged) return false;
  const whole = tokens.filter((token) => token.block && blockTokenIntact(tr.startState.doc, token));
  if (whole.length === 0) return false;
  // A token the change touched inside was removed or replaced whole, which `allowed` already checked.
  return mapTokens(whole, tr.changes).some((token) => !blockTokenIntact(tr.newDoc, token));
}

/** The protection, as a CodeMirror extension. It brings `tokenField` with it. */
export function protectTokens(): Extension {
  return [
    tokenField,
    EditorState.transactionFilter.of((tr) => {
      if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return tr;
      const tokens = tr.startState.field(tokenField, false) ?? [];
      if (!allowed(tr, tokens)) return { effects: blockedEdit.of(null) };
      const adjusted = adjustEdgeInsertion(tr, tokens);
      if (adjusted) return adjusted;
      if (breaksBlockToken(tr, tokens)) return { effects: blockedEdit.of(null) };
      return tr;
    }),
  ];
}
