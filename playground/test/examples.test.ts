// The example edits (design 6, requirements 6 and 10.2): every example on every sample, checked
// against the guard itself. Nothing here scripts a verdict.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkEdit, findTokens, samples, toMarkdown } from '@roundtrip/core';
import { EXAMPLES, NO_TOKENS, SENTENCE, applied, type Change } from '../src/examples.ts';

function markdownOf(doc: unknown): { markdown: string; fingerprint: string } {
  const rendered = toMarkdown(doc);
  assert.ok(rendered.ok, 'the sample renders');
  return { markdown: rendered.markdown, fingerprint: rendered.fingerprint };
}

/** The editor's rule (editor/src/protect.ts): a change may cover whole tokens, but not part of one. */
function cutsToken(text: string, change: Change): boolean {
  for (const token of findTokens(text)) {
    if (change.to <= token.start || change.from >= token.end) continue;
    if (change.from === change.to) return true;
    if (change.from <= token.start && change.to >= token.end) continue;
    return true;
  }
  return false;
}

describe('example edits on every sample', () => {
  for (const [key, sample] of Object.entries(samples)) {
    const { markdown, fingerprint } = markdownOf(sample.document);
    const hasTokens = findTokens(markdown).length > 0;
    for (const example of EXAMPLES) {
      test(`${key}: ${example.title}`, () => {
        const plan = example.plan(markdown);
        if (example.needsToken && !hasTokens) {
          assert.deepEqual(plan, { ok: false, reason: NO_TOKENS });
          return;
        }
        assert.ok(plan.ok, plan.ok ? '' : plan.reason);
        const sorted = [...plan.changes].sort((a, b) => a.from - b.from);
        for (let i = 1; i < sorted.length; i++) assert.ok((sorted[i] as Change).from >= (sorted[i - 1] as Change).to, 'the changes do not overlap');
        for (const change of plan.changes) assert.equal(cutsToken(markdown, change), false, `the change at ${change.from} covers whole tokens only`);
        const verdict = checkEdit({ current: sample.document, markdown: applied(markdown, plan.changes), baseFingerprint: fingerprint });
        if (example.expect === 'allowed') {
          assert.equal(verdict.status, 'allowed', JSON.stringify(verdict.status === 'refused' ? verdict.reasons : verdict.status));
        } else {
          assert.equal(verdict.status, 'refused');
          if (verdict.status === 'refused') {
            const codes = verdict.reasons.map((r) => r.code);
            assert.ok(codes.includes(example.expect), `${codes.join(', ')} includes ${example.expect}`);
          }
        }
      });
    }
  }
});

describe('example edits in particular', () => {
  const image = markdownOf(samples['imageInList']?.document);

  test('removing a locked part takes the image of the #311 case, with its lines', () => {
    const plan = EXAMPLES.find((e) => e.id === 'remove-token')?.plan(image.markdown);
    assert.ok(plan?.ok);
    const after = applied(image.markdown, plan.changes);
    assert.ok(!after.includes('locked:image/1'));
    assert.ok(!/\n[ \t]*\n3\./.test(after), 'no blank line is left in the list');
    assert.match(plan.summary, /login-error\.png/);
  });

  test('moving a locked part takes the image out of its list item, and the guard allows it', () => {
    const plan = EXAMPLES.find((e) => e.id === 'move-token')?.plan(image.markdown);
    assert.ok(plan?.ok);
    const after = applied(image.markdown, plan.changes);
    assert.ok(after.endsWith('```locked:image/1\nlogin-error.png\n```\n'), after);
  });

  test('adding a sentence to an empty description gives just that sentence', () => {
    const plan = EXAMPLES.find((e) => e.id === 'add-sentence')?.plan('');
    assert.ok(plan?.ok);
    assert.equal(applied('', plan.changes), `${SENTENCE}\n`);
    const empty = markdownOf(null);
    const verdict = checkEdit({ current: null, markdown: applied('', plan.changes), baseFingerprint: empty.fingerprint });
    assert.equal(verdict.status, 'allowed');
  });

  test('an inline token is moved into a paragraph of its own, without leaving a double space', () => {
    const mention = markdownOf(samples['mention']?.document);
    const plan = EXAMPLES.find((e) => e.id === 'move-token')?.plan(mention.markdown);
    assert.ok(plan?.ok);
    const after = applied(mention.markdown, plan.changes);
    assert.ok(after.startsWith('Assigned to for review.'), after);
    assert.ok(after.endsWith('\n\n[@Alex Example](locked:mention/1)\n'), after);
  });

  test('changes at the same place apply insertion first, as in CodeMirror', () => {
    assert.equal(applied('abcdef', [{ from: 2, to: 2, insert: 'X' }, { from: 2, to: 4, insert: 'Y' }]), 'abXYef');
  });
});
