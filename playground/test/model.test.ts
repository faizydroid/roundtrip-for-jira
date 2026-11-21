// The page's states and transitions (design 3, requirements 2, 4 and 10.1).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { samples, toMarkdown } from '@roundtrip/core';
import { FIRST_SAMPLE, SAMPLE_KEYS, canSave, hasChanges, initialState, pastedDescription, prepare, reduce, sampleDescription, type State } from '../src/model.ts';

function open(state: State, key: string): State {
  const description = sampleDescription(key);
  assert.ok(description, key);
  const prepared = prepare(description.original);
  assert.ok(prepared.ok, key);
  return reduce(state, { type: 'opened', description, stored: prepared.stored });
}

describe('opening', () => {
  test('the page opens on the #311 case, with no changes', () => {
    const state = initialState();
    assert.equal(FIRST_SAMPLE, 'imageInList');
    assert.deepEqual(state.description.source, { kind: 'sample', key: 'imageInList' });
    assert.ok(state.text.includes('```locked:image/1'));
    assert.equal(hasChanges(state), false);
    assert.equal(SAMPLE_KEYS.length, 13);
  });

  test('every sample opens, as its own Markdown, in a new editor', () => {
    let state = initialState();
    for (const key of SAMPLE_KEYS) {
      const before = state.generation;
      state = open(state, key);
      const rendered = toMarkdown(samples[key]?.document);
      assert.ok(rendered.ok);
      assert.equal(state.text, rendered.markdown, key);
      assert.equal(state.generation, before + 1);
      assert.equal(state.saves, 0);
    }
  });

  test("the stored document is the page's own copy, so saves never change the samples", () => {
    const state = initialState();
    assert.notEqual(state.stored.doc, samples['imageInList']?.document);
    assert.deepEqual(state.stored.doc, samples['imageInList']?.document);
  });

  test("a document the core library can't read isn't opened, and says why", () => {
    const prepared = prepare({ type: 'doc', version: 2, content: [] });
    assert.equal(prepared.ok, false);
    assert.ok(!prepared.ok && prepared.message.length > 0);
  });

  test('a pasted description is kept, in memory, so it can be picked again', () => {
    const doc = samples['mention']?.document;
    const prepared = prepare(doc);
    assert.ok(prepared.ok);
    let state = reduce(initialState(), { type: 'opened', description: pastedDescription(doc, 'DEMO-7'), stored: prepared.stored });
    assert.equal(state.description.title, 'Your description (DEMO-7)');
    state = open(state, 'panel');
    assert.equal(state.pasted?.title, 'Your description (DEMO-7)');
  });
});

describe('editing and saving', () => {
  const edited = (state: State) => state.text.replace('Nothing else happens.', 'Nothing else happens. Added.');

  test('an edit counts as a change, and clears what the last save said', () => {
    let state = initialState();
    state = reduce(state, { type: 'edited', text: edited(state) });
    assert.equal(hasChanges(state), true);
    state = reduce(state, { type: 'save' });
    assert.equal(state.outcome?.kind, 'saved');
    state = reduce(state, { type: 'edited', text: `${state.text}More.\n` });
    assert.equal(state.outcome, null);
  });

  test('a save replaces the stored document with the guard\'s, and the next edit starts from it', () => {
    let state = initialState();
    const before = state.stored.doc;
    state = reduce(state, { type: 'edited', text: edited(state) });
    const generation = state.generation;
    state = reduce(state, { type: 'save' });
    assert.equal(state.outcome?.kind, 'saved');
    assert.equal(state.saves, 1);
    assert.equal(state.generation, generation + 1, 'a new editor, with the saved text');
    assert.ok(state.text.includes('Nothing else happens. Added.'));
    assert.equal(state.lastSave?.before, before);
    assert.deepEqual(state.lastSave?.after, state.stored.doc);
    // The list item with the image keeps its exact JSON.
    const list = (state.stored.doc as { content: Array<{ content: unknown[] }> }).content[1];
    const original = (samples['imageInList']?.document as unknown as { content: Array<{ content: unknown[] }> }).content[1];
    assert.deepEqual(list?.content[1], original?.content[1]);
    assert.equal(hasChanges(state), true, 'a save counts as a change until Reset');
  });

  test('a refused save keeps the text exactly as typed, and the stored document', () => {
    let state = initialState();
    const text = state.text.replace(/ *```locked:image\/1\n[^`]*```\n/, '');
    state = reduce(state, { type: 'edited', text });
    const stored = state.stored;
    state = reduce(state, { type: 'save' });
    assert.equal(state.outcome?.kind, 'refused');
    assert.ok(state.outcome?.kind === 'refused' && state.outcome.reasons.some((r) => r.code === 'TOKEN_MISSING'));
    assert.equal(state.text, text);
    assert.equal(state.stored, stored);
    assert.equal(state.saves, 0);
  });

  test('saving with no change says so, and changes nothing', () => {
    const state = reduce(initialState(), { type: 'save' });
    assert.deepEqual(state.outcome, { kind: 'no-change' });
    assert.equal(state.saves, 0);
  });

  test('Reset goes back to the description as it was opened, after edits and saves', () => {
    let state = initialState();
    state = reduce(state, { type: 'edited', text: edited(state) });
    state = reduce(state, { type: 'save' });
    state = reduce(state, { type: 'reset' });
    assert.equal(hasChanges(state), false);
    assert.equal(state.saves, 0);
    assert.deepEqual(state.stored.doc, samples['imageInList']?.document);
  });

  test('Save works only when the live verdict allows it', () => {
    assert.equal(canSave('allowed'), true);
    for (const status of ['no-change', 'refused', null] as const) assert.equal(canSave(status), false);
  });
});
