// The editor's tokens (design 11.2): the scan matches the core library, and mapping keeps ranges exact.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fc from 'fast-check';
import { samples, toMarkdown } from '@roundtrip/core';
import { EditorState } from '@codemirror/state';
import { canonicalDoc, realisticDoc } from '../../core/test/arbitraries.ts';
import { findTokens, tokenField } from '../src/tokens.ts';

const runs = Number(process.env['FC_RUNS'] ?? 300);
const numRuns = Number.isFinite(runs) && runs > 0 ? runs : 300;

describe('the token scan', () => {
  test('matches the tokens the core library writes, for generated documents', () => {
    fc.assert(
      fc.property(fc.oneof(canonicalDoc, realisticDoc), (doc) => {
        const rendered = toMarkdown(doc);
        if (!rendered.ok) return;
        const want = rendered.locked.map((p) => ({ id: p.id, block: p.block, from: p.start, to: p.end })).sort((a, b) => a.from - b.from);
        const got = findTokens(rendered.markdown).map((t) => ({ id: t.id, block: t.block, from: t.from, to: t.to }));
        assert.deepEqual(got, want, rendered.markdown);
      }),
      { numRuns },
    );
  });

  test('gives readable labels and previews for every sample', () => {
    for (const sample of Object.values(samples)) {
      const rendered = toMarkdown(sample.document);
      assert.ok(rendered.ok);
      const locked = rendered.locked;
      for (const token of findTokens(rendered.markdown)) {
        const part: (typeof locked)[number] | undefined = locked.find((p) => p.id === token.id);
        assert.ok(part, token.id);
        assert.equal(token.label, part.label, token.id);
      }
    }
    const [card] = findTokens('1. Step\n\n   ```locked:image/1\n   shot.png\n   caption: the error\n   ```\n');
    assert.deepEqual([card?.label, card?.preview], ['shot.png', ['caption: the error']]);
  });

  test('ignores look-alikes', () => {
    for (const md of ['`[x](locked:mention/1)`\n', '```\n[x](locked:mention/1)\n```\n', '\\[x](locked:mention/1)\n', '[x](locked:mention/0)\n']) {
      assert.deepEqual(findTokens(md), [], md);
    }
  });
});

describe('mapping', () => {
  test('ranges stay exact through typing before, between and after tokens', () => {
    const rendered = toMarkdown(samples['everything']?.document);
    assert.ok(rendered.ok);
    let state = EditorState.create({ doc: rendered.markdown, extensions: [tokenField] });
    const positions = [0, 40, rendered.markdown.length, Math.floor(rendered.markdown.length / 2)];
    for (const pos of positions) {
      const tokens = state.field(tokenField);
      const inside = tokens.some((t) => pos > t.from && pos < t.to);
      if (inside) continue;
      state = state.update({ changes: { from: pos, insert: 'typed ' } }).state;
      const mapped = state.field(tokenField).map((t) => [t.id, t.from, t.to]);
      const scanned = findTokens(state.doc.toString()).map((t) => [t.id, t.from, t.to]);
      assert.deepEqual(mapped, scanned, `after typing at ${pos}`);
    }
  });

  test('a token whose inside changes is dropped until the next scan', () => {
    let state = EditorState.create({ doc: 'Hi [@Ana](locked:mention/1) there\n', extensions: [tokenField] });
    assert.equal(state.field(tokenField).length, 1);
    state = state.update({ changes: { from: 5, insert: 'x' } }).state;
    assert.equal(state.field(tokenField).length, 0);
  });
});
