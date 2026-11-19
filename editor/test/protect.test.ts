// Protection (design 5.3): each row of the table, run as CodeMirror transactions in Node.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { history, redo, undo } from '@codemirror/commands';
import { EditorSelection, EditorState, type Transaction, type TransactionSpec } from '@codemirror/state';
import { blockTokenIntact, blockedEdit, continuation, protectTokens } from '../src/protect.ts';
import { findTokens, setTokens, tokenField } from '../src/tokens.ts';

const TEXT = 'Ask [@Ana Example](locked:mention/1) today.\n\n```locked:image/1\nshot.png\n```\n';
const INLINE_FROM = TEXT.indexOf('[@Ana');
const INLINE_TO = TEXT.indexOf('today') - 1;
const BLOCK_FROM = TEXT.indexOf('```locked');
const BLOCK_TO = TEXT.lastIndexOf('```') + 3;

function start(): EditorState {
  return EditorState.create({ doc: TEXT, extensions: [protectTokens(), history()] });
}

function apply(state: EditorState, spec: TransactionSpec): { state: EditorState; blocked: boolean } {
  const tr: Transaction = state.update(spec);
  return { state: tr.state, blocked: tr.effects.some((e) => e.is(blockedEdit)) };
}

describe('protection', () => {
  test('finds both tokens', () => {
    assert.deepEqual(start().field(tokenField).map((t) => [t.id, t.from, t.to]), [
      ['mention/1', INLINE_FROM, INLINE_TO],
      ['image/1', BLOCK_FROM, BLOCK_TO],
    ]);
  });

  test('typing inside a token is blocked', () => {
    const { state, blocked } = apply(start(), { changes: { from: INLINE_FROM + 3, insert: 'x' }, userEvent: 'input.type' });
    assert.equal(blocked, true);
    assert.equal(state.doc.toString(), TEXT);
  });

  test('deleting part of a token is blocked', () => {
    for (const [from, to] of [[INLINE_FROM + 2, INLINE_FROM + 5], [INLINE_TO - 3, INLINE_TO + 2], [BLOCK_FROM + 5, BLOCK_FROM + 8]] as const) {
      const { state, blocked } = apply(start(), { changes: { from, to }, userEvent: 'delete' });
      assert.equal(blocked, true, `${from}-${to}`);
      assert.equal(state.doc.toString(), TEXT);
    }
  });

  test('deleting or replacing whole tokens is allowed, and undo brings them back', () => {
    let { state, blocked } = apply(start(), { changes: { from: INLINE_FROM, to: INLINE_TO }, userEvent: 'delete.cut' });
    assert.equal(blocked, false);
    assert.equal(state.doc.toString(), TEXT.slice(0, INLINE_FROM) + TEXT.slice(INLINE_TO));
    ({ state, blocked } = apply(state, { changes: { from: 0, to: state.doc.length, insert: 'all new' }, userEvent: 'input.paste' }));
    assert.equal(blocked, false);
    let view = { state, dispatch: (tr: Transaction) => (view.state = tr.state) } as { state: EditorState; dispatch: (tr: Transaction) => void };
    undo(view);
    undo(view);
    assert.equal(view.state.doc.toString(), TEXT);
    redo(view);
    assert.equal(view.state.doc.toString(), TEXT.slice(0, INLINE_FROM) + TEXT.slice(INLINE_TO));
  });

  test('typing at a token\'s edges is allowed', () => {
    for (const pos of [INLINE_FROM, INLINE_TO, BLOCK_FROM, BLOCK_TO]) {
      const { blocked } = apply(start(), { changes: { from: pos, insert: 'x' }, userEvent: 'input.type' });
      assert.equal(blocked, false, String(pos));
    }
  });

  test('pasting text that holds a token is allowed, and the next scan finds the copy', () => {
    const { state, blocked } = apply(start(), { changes: { from: 0, insert: '[@Ana Example](locked:mention/1) ' }, userEvent: 'input.paste' });
    assert.equal(blocked, false);
    assert.equal(state.field(tokenField).length, 2, 'mapping keeps the two known tokens');
    const scanned = state.update({ effects: setTokens.of({ tokens: findTokens(state.doc.toString()), length: state.doc.length }) }).state;
    assert.equal(scanned.field(tokenField).length, 3, 'the scan adds the pasted copy');
  });

  test('a scan of an older text is ignored', () => {
    const state = start();
    const stale = findTokens('[@Ana Example](locked:mention/1)');
    const next = state.update({ effects: setTokens.of({ tokens: stale, length: 5 }) }).state;
    assert.equal(next.field(tokenField).length, 2);
  });

  test('moving the selection is never blocked', () => {
    const { blocked } = apply(start(), { selection: EditorSelection.cursor(INLINE_FROM + 4) });
    assert.equal(blocked, false);
  });
});

describe('block tokens keep their own lines', () => {
  const list = '1. Step one\n2. Step two\n\n   ```locked:image/1\n   shot.png\n   ```\n';
  const quote = 'Before\n\n> ```locked:panel/1\n> info panel\n> ```\n';

  function edit(text: string, spec: (state: EditorState) => TransactionSpec): { text: string; blocked: boolean; state: EditorState } {
    const state = EditorState.create({ doc: text, extensions: [protectTokens(), history()] });
    const tr = state.update(spec(state));
    return { text: tr.state.doc.toString(), blocked: tr.effects.some((e) => e.is(blockedEdit)), state: tr.state };
  }

  test('typing right after a card goes onto its own line, inside the same list item', () => {
    const end = list.indexOf('```\n', list.indexOf('shot.png')) + 3;
    const { text, blocked, state } = edit(list, () => ({ changes: { from: end, insert: 'x' }, userEvent: 'input.type' }));
    assert.equal(blocked, false);
    assert.equal(text, '1. Step one\n2. Step two\n\n   ```locked:image/1\n   shot.png\n   ```\n   x\n');
    assert.equal(state.selection.main.head, text.indexOf('   x') + 4, 'the cursor is after the typed text');
    assert.equal(state.field(tokenField).length, 1, 'the card is still found');
  });

  test('typing right before a card goes onto its own line, and the card stays in the quote', () => {
    const from = quote.indexOf('```locked');
    const { text, blocked } = edit(quote, () => ({ changes: { from, insert: 'Note' }, userEvent: 'input.type' }));
    assert.equal(blocked, false);
    assert.equal(text, 'Before\n\n> Note\n> ```locked:panel/1\n> info panel\n> ```\n');
  });

  test('pasting at a card\'s edge works the same way', () => {
    const end = quote.lastIndexOf('```') + 3;
    const { text } = edit(quote, () => ({ changes: { from: end, insert: 'Pasted' }, userEvent: 'input.paste' }));
    assert.equal(text, 'Before\n\n> ```locked:panel/1\n> info panel\n> ```\n> Pasted\n');
  });

  test('Enter at a card\'s edge is left as it is', () => {
    const end = list.indexOf('```\n', list.indexOf('shot.png')) + 3;
    const { text, blocked } = edit(list, () => ({ changes: { from: end, insert: '\n   ' }, userEvent: 'input' }));
    assert.equal(blocked, false);
    assert.equal(text, `${list.slice(0, end)}\n   ${list.slice(end)}`);
  });

  test('deleting the line break before a card is blocked, because it would join text to the fence', () => {
    const text = 'Intro\n```locked:panel/1\ninfo panel\n```\n';
    const breakAt = text.indexOf('\n');
    const { blocked, text: after } = edit(text, () => ({ changes: { from: breakAt, to: breakAt + 1 }, userEvent: 'delete.backward' }));
    assert.equal(blocked, true);
    assert.equal(after, text);
  });

  test('deleting a whole card with its line is allowed, and undo brings it back', () => {
    const text = 'Intro\n\n```locked:panel/1\ninfo panel\n```\n\nOutro\n';
    const from = text.indexOf('```locked');
    const to = text.lastIndexOf('```') + 4;
    const { blocked, text: after, state } = edit(text, () => ({ changes: { from, to }, userEvent: 'delete.cut' }));
    assert.equal(blocked, false);
    assert.equal(after, 'Intro\n\n\nOutro\n');
    const view = { state, dispatch: (tr: Transaction) => (view.state = tr.state) } as { state: EditorState; dispatch: (tr: Transaction) => void };
    undo(view);
    assert.equal(view.state.doc.toString(), text);
  });

  test('typing next to an inline chip is never moved', () => {
    const { text } = edit(TEXT, () => ({ changes: { from: INLINE_TO, insert: 'x' }, userEvent: 'input.type' }));
    assert.equal(text, `${TEXT.slice(0, INLINE_TO)}x${TEXT.slice(INLINE_TO)}`);
  });
});

describe('the continuation prefix', () => {
  test('list markers become spaces, quote markers stay', () => {
    assert.equal(continuation('   '), '   ');
    assert.equal(continuation('> '), '> ');
    assert.equal(continuation('- '), '  ');
    assert.equal(continuation('12. '), '    ');
    assert.equal(continuation('> 1. '), '>    ');
    assert.equal(continuation(''), '');
  });

  test('a card is whole only with its fence lines to itself', () => {
    const doc = EditorState.create({ doc: 'a```locked:panel/1\nx\n```' }).doc;
    assert.equal(blockTokenIntact(doc, { id: 'panel/1', kind: 'panel', block: true, label: 'x', preview: [], from: 1, to: doc.length, line: 1 }), false);
  });
});
