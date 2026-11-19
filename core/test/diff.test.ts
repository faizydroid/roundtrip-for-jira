import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { diffText, foldDiff, lineDiff, type DiffLine } from '../src/index.ts';

const lines = (n: number, prefix = 'line'): string => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`).join('\n') + '\n';

describe('foldDiff', () => {
  test('keeps 2 unchanged lines around a change and folds the rest', () => {
    const before = lines(20);
    const after = before.replace('line 10\n', 'line ten\n');
    const folded = foldDiff(lineDiff(before, after));
    assert.deepEqual(folded[0], { kind: 'skip', count: 7 });
    assert.deepEqual(folded.slice(1, 3).map((i) => (i.kind === 'line' ? i.text : '')), ['line 8', 'line 9']);
    assert.deepEqual(folded.slice(3, 5).map((i) => (i.kind === 'line' ? `${i.op}:${i.text}` : '')), ['delete:line 10', 'insert:line ten']);
    assert.deepEqual(folded[folded.length - 1], { kind: 'skip', count: 8 });
  });

  test('a single unchanged line between two kept regions is shown, not folded', () => {
    const before = lines(7);
    const after = before.replace('line 1\n', 'line one\n').replace('line 7\n', 'line seven\n');
    const folded = foldDiff(lineDiff(before, after));
    assert.ok(folded.every((i) => i.kind === 'line'), JSON.stringify(folded));
  });

  test('no change folds to one skip, and an empty diff to nothing', () => {
    assert.deepEqual(foldDiff(lineDiff('a\nb\nc\n', 'a\nb\nc\n')), [{ kind: 'skip', count: 3 }]);
    assert.deepEqual(foldDiff([]), []);
  });

  test('keeps the line numbers of each line', () => {
    const folded = foldDiff(lineDiff('a\nb\n', 'a\nc\n'));
    assert.deepEqual(folded, [
      { kind: 'line', op: 'equal', text: 'a', oldLine: 1, newLine: 1 },
      { kind: 'line', op: 'delete', text: 'b', oldLine: 2 },
      { kind: 'line', op: 'insert', text: 'c', newLine: 2 },
    ]);
  });
});

describe('diffText', () => {
  test('writes signs and folds', () => {
    const diff: DiffLine[] = [
      ...Array.from({ length: 5 }, (_, i): DiffLine => ({ op: 'equal', text: `x${i}`, oldLine: i + 1, newLine: i + 1 })),
      { op: 'delete', text: 'old', oldLine: 6 },
      { op: 'insert', text: 'new', newLine: 6 },
    ];
    assert.equal(diffText(foldDiff(diff)), '@@ 3 unchanged lines @@\n  x3\n  x4\n- old\n+ new\n');
  });

  test('says "line" for a fold of one... which foldDiff never makes, but diffText still handles', () => {
    assert.equal(diffText([{ kind: 'skip', count: 1 }]), '@@ 1 unchanged line @@\n');
    assert.equal(diffText([]), '');
  });
});

describe('findTokens', async () => {
  const { findTokens, samples, toMarkdown } = await import('../src/index.ts');
  const fc = (await import('fast-check')).default;
  const { canonicalDoc, realisticDoc } = await import('./arbitraries.ts');

  test('finds exactly the tokens toMarkdown reports, at the same offsets', () => {
    fc.assert(
      fc.property(fc.oneof(canonicalDoc, realisticDoc), (doc) => {
        const rendered = toMarkdown(doc);
        if (!rendered.ok) return;
        const want = rendered.locked.map((p) => [p.id, p.block, p.start, p.end]).sort((a, b) => (a[2] as number) - (b[2] as number));
        const got = findTokens(rendered.markdown).map((t) => [t.id, t.block, t.start, t.end]);
        assert.deepEqual(got, want, rendered.markdown);
      }),
      { numRuns: Number(process.env['FC_RUNS'] ?? 300) },
    );
  });

  test('works on every sample, and on Markdown it can\'t read', () => {
    for (const sample of Object.values(samples)) {
      const rendered = toMarkdown(sample.document);
      assert.ok(rendered.ok);
      assert.equal(findTokens(rendered.markdown).length, rendered.locked.length);
    }
    assert.deepEqual(findTokens(''), []);
    assert.deepEqual(findTokens(`${'> '.repeat(500)}x`), []);
    assert.deepEqual(findTokens(1 as unknown as string), []);
  });
});
