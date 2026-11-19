// Every transition of the dialog's states (design 6.2, 11.3).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IssueView, SaveResult } from '../src/backend/outcomes.ts';
import { canSave, initialState, reduce, type DialogState } from '../static/dialog/src/model.ts';

const issue: IssueView = {
  id: '10042',
  key: 'SCRUM-8',
  summary: 'A test',
  canEdit: true,
  markdown: 'Hello\n',
  adf: null,
  fingerprint: `sha256:${'a'.repeat(64)}`,
  version: `rt1:10042:${'a'.repeat(64)}`,
  locked: [],
};

const result = (outcome: SaveResult['outcome'], extra: Partial<SaveResult> = {}): SaveResult => ({ outcome, message: outcome, reasons: [], warnings: [], ...extra });

function editing(): DialogState {
  return reduce(initialState, { type: 'loaded', result: { ok: true, issue } });
}

function saving(): DialogState {
  return reduce(reduce(editing(), { type: 'edited', text: 'Hello there\n' }), { type: 'save' });
}

describe('loading', () => {
  test('a loaded issue the user can edit opens for editing, with its Markdown', () => {
    const state = editing();
    assert.equal(state.phase, 'editing');
    assert.equal(state.text, 'Hello\n');
    assert.equal(state.generation, 1);
  });

  test('an issue the user can only view opens read-only, saying why', () => {
    const state = reduce(initialState, { type: 'loaded', result: { ok: true, issue: { ...issue, canEdit: false } } });
    assert.equal(state.phase, 'read-only');
    assert.match(state.message, /view this issue but not edit/);
    assert.equal(reduce(state, { type: 'edited', text: 'x' }).phase, 'read-only');
    assert.equal(reduce(state, { type: 'save' }).phase, 'read-only');
  });

  test('a failed load shows why, and Try again loads again', () => {
    const failed = reduce(initialState, { type: 'loaded', result: { ok: false, code: 'NOT_FOUND', message: 'Not found.' } });
    assert.equal(failed.phase, 'load-failed');
    assert.equal(failed.message, 'Not found.');
    assert.equal(reduce(failed, { type: 'load' }).phase, 'loading');
  });
});

describe('saving', () => {
  test('save works only while editing', () => {
    assert.equal(saving().phase, 'saving');
    assert.equal(reduce(initialState, { type: 'save' }).phase, 'loading');
    assert.equal(reduce(saving(), { type: 'save' }).phase, 'saving');
  });

  test('typing during a save is ignored, so the text can\'t change', () => {
    assert.equal(reduce(saving(), { type: 'edited', text: 'changed' }).text, 'Hello there\n');
  });

  test('a clean save closes, a save with warnings stays open', () => {
    assert.equal(reduce(saving(), { type: 'saved', result: result('saved') }).phase, 'saved');
    assert.equal(reduce(saving(), { type: 'saved', result: result('saved', { warnings: ['careful'] }) }).phase, 'saved-with-warnings');
  });

  test('a refusal keeps the text, and editing again clears it', () => {
    const refused = reduce(saving(), { type: 'saved', result: result('refused', { reasons: [{ code: 'TOKEN_MISSING', message: 'gone' }] }) });
    assert.equal(refused.phase, 'refused');
    assert.equal(refused.text, 'Hello there\n');
    assert.equal(reduce(refused, { type: 'edited', text: 'Hello again\n' }).phase, 'editing');
    assert.equal(reduce(refused, { type: 'dismiss' }).phase, 'editing');
  });

  test('a stale description goes to "changed", keeping the text, and reload loads again', () => {
    const changed = reduce(saving(), { type: 'saved', result: result('refused', { reasons: [{ code: 'STALE_BASE', message: 'changed' }] }) });
    assert.equal(changed.phase, 'changed');
    assert.equal(changed.text, 'Hello there\n');
    assert.equal(reduce(changed, { type: 'edited', text: 'x' }).phase, 'changed');
    assert.equal(reduce(changed, { type: 'load' }).phase, 'loading');
  });

  test('an error keeps the text, and a crash says the result is unknown', () => {
    const failed = reduce(saving(), { type: 'saved', result: result('error', { code: 'JIRA_BUSY', message: 'busy' }) });
    assert.equal(failed.phase, 'failed');
    assert.equal(failed.text, 'Hello there\n');
    const crashed = reduce(saving(), { type: 'save-crashed' });
    assert.equal(crashed.phase, 'failed');
    assert.match(crashed.message, /couldn't confirm/);
  });

  test('no change returns to editing', () => {
    assert.equal(reduce(saving(), { type: 'saved', result: result('no-change') }).phase, 'editing');
  });

  test('a late answer after leaving the save is ignored', () => {
    const state = editing();
    assert.equal(reduce(state, { type: 'saved', result: result('saved') }), state);
    assert.equal(reduce(state, { type: 'save-crashed' }), state);
  });
});

test('Save works only while editing, with an allowed live verdict', () => {
  assert.equal(canSave(editing(), 'allowed'), true);
  assert.equal(canSave(editing(), 'refused'), false);
  assert.equal(canSave(editing(), 'no-change'), false);
  assert.equal(canSave(editing(), null), false);
  assert.equal(canSave(saving(), 'allowed'), false);
});
