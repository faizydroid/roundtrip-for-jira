// Changes the page makes for the user (playground design 7), run as CodeMirror transactions in Node.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { history, undo } from '@codemirror/commands';
import { EditorState, type Transaction } from '@codemirror/state';
import { applyChangesSpec } from '../src/apply.ts';
import { blockedEdit, protectTokens } from '../src/protect.ts';

const TEXT = 'Ask [@Ana Example](locked:mention/1) today.\n\n- Step one\n\n  ```locked:image/1\n  shot.png\n  ```\n';
const MENTION = '[@Ana Example](locked:mention/1)';
const INLINE_FROM = TEXT.indexOf(MENTION);
const INLINE_TO = INLINE_FROM + MENTION.length;
const BLOCK_LINE = TEXT.indexOf('  ```locked');
const BLOCK_END = TEXT.lastIndexOf('```') + 4;

function start(): EditorState {
  return EditorState.create({ doc: TEXT, extensions: [protectTokens(), history()] });
}

function run(state: EditorState, changes: Parameters<typeof applyChangesSpec>[1]): { state: EditorState; blocked: boolean } {
  const spec = applyChangesSpec(state, changes);
  assert.ok(spec, 'the changes are valid');
  const tr: Transaction = state.update(spec);
  return { state: tr.state, blocked: tr.effects.some((e) => e.is(blockedEdit)) };
}

function undoOnce(state: EditorState): EditorState {
  const target = { state, dispatch: (tr: Transaction) => (target.state = tr.state) };
  undo(target);
  return target.state;
}

describe('applying changes', () => {
  test('several changes go through as one step: a block token moved out of its list to the end', () => {
    const moved = '\n```locked:image/1\nshot.png\n```\n';
    const { state, blocked } = run(start(), [
      { from: TEXT.length, to: TEXT.length, insert: moved },
      { from: BLOCK_LINE - 1, to: BLOCK_END, insert: '' },
    ]);
    assert.equal(blocked, false);
    assert.equal(state.doc.toString(), `${TEXT.slice(0, BLOCK_LINE - 1)}${moved}`);
    assert.equal(state.selection.main.head, state.doc.length, 'the cursor is at the end of the last change');
    assert.equal(undoOnce(state).doc.toString(), TEXT, 'one undo reverts both changes');
  });

  test('a change that covers a whole token goes through, even though it changes the token', () => {
    const changed = MENTION.replace('Example]', 'Example (edited)]');
    const { state, blocked } = run(start(), [{ from: INLINE_FROM, to: INLINE_TO, insert: changed }]);
    assert.equal(blocked, false);
    assert.ok(state.doc.toString().startsWith(`Ask ${changed} today.`));
  });

  test('a change inside a token is blocked, as when typing', () => {
    const { state, blocked } = run(start(), [{ from: INLINE_FROM + 3, to: INLINE_FROM + 5, insert: 'xx' }]);
    assert.equal(blocked, true);
    assert.equal(state.doc.toString(), TEXT);
  });

  test('the changes are one undo step of their own, apart from typing before them', () => {
    let state = start().update({ changes: { from: 0, insert: 'Please ' }, userEvent: 'input.type' }).state;
    ({ state } = run(state, [{ from: state.doc.length, to: state.doc.length, insert: '\nChecked.\n' }]));
    state = undoOnce(state);
    assert.equal(state.doc.toString(), `Please ${TEXT}`);
  });

  test('changes outside the text, overlapping or empty are refused', () => {
    const state = start();
    assert.equal(applyChangesSpec(state, []), null);
    assert.equal(applyChangesSpec(state, [{ from: 0, to: TEXT.length + 1, insert: '' }]), null);
    assert.equal(applyChangesSpec(state, [{ from: 5, to: 2, insert: '' }]), null);
    assert.equal(
      applyChangesSpec(state, [
        { from: 0, to: 6, insert: 'a' },
        { from: 4, to: 8, insert: 'b' },
      ]),
      null,
    );
  });
});
