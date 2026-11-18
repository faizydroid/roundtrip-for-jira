// Property-based tests (requirement 10, design section 12).

import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import fc from 'fast-check';
import { checkEdit, toAdf, toMarkdown } from '../src/index.ts';
import { resolveLimits } from '../src/limits.ts';
import { renderDocument } from '../src/render.ts';
import { canonicalDoc, realisticDoc, type Doc } from './arbitraries.ts';
import { fcParams, validateAdf } from './helpers.ts';

function render(doc: unknown): { markdown: string; fingerprint: string; locked: Array<{ id: string; block: boolean; start: number; end: number; line: number }> } {
  const result = toMarkdown(doc);
  if (!result.ok) throw new Error(`render failed: ${result.error.message}`);
  return result;
}

function codes(verdict: ReturnType<typeof checkEdit>): string[] {
  return verdict.status === 'refused' ? verdict.reasons.map((r) => r.code) : [];
}

const hasUnknownType = (doc: Doc): boolean => JSON.stringify(doc).includes('"futureBlock"');

let selfCheckLocks = 0;
let blocksRendered = 0;
after(() => {
  console.log(`self-check locks: ${selfCheckLocks} of ${blocksRendered} top-level blocks in canonical documents`);
});

describe('properties', () => {
  test('generated documents are valid ADF (unknown node types excluded on purpose)', () => {
    fc.assert(
      fc.property(fc.oneof(canonicalDoc, realisticDoc), (doc) => {
        if (hasUnknownType(doc)) return true;
        const result = validateAdf(doc);
        assert.ok(result.valid, result.errors);
        return true;
      }),
      fcParams(),
    );
  });

  test('no edit: the Parser returns the same document and the Guard says no-change', () => {
    fc.assert(
      fc.property(fc.oneof(canonicalDoc, realisticDoc), (doc) => {
        const { markdown, fingerprint } = render(doc);
        const back = toAdf(markdown, doc);
        assert.ok(back.ok, JSON.stringify(back));
        assert.deepEqual(back.document, doc);
        const verdict = checkEdit({ current: doc, markdown, baseFingerprint: fingerprint });
        assert.equal(verdict.status, 'no-change', JSON.stringify(verdict));
        assert.equal(render(doc).markdown, markdown, 'rendering is deterministic');
      }),
      fcParams(),
    );
  });

  test('canonical documents rebuild from the Markdown alone, apart from looking up tokens', () => {
    const limits = resolveLimits(undefined);
    fc.assert(
      fc.property(canonicalDoc, (doc) => {
        const rendered = renderDocument(doc, limits);
        assert.ok(rendered.ok);
        if (rendered.ok) {
          selfCheckLocks += rendered.value.selfCheckLocks;
          blocksRendered += doc.content.length;
          // The only blocks the library gives up on are paragraphs that are just line breaks.
          const allowed = countBreakOnlyParagraphs(doc.content);
          assert.ok(rendered.value.selfCheckLocks <= allowed, `${rendered.value.selfCheckLocks} locks for ${allowed} break-only paragraphs\n${rendered.value.markdown}`);
        }
        const { markdown } = render(doc);
        const back = toAdf(markdown, doc, { keepUnchanged: false });
        assert.ok(back.ok, JSON.stringify(back));
        assert.deepEqual(back.document, doc);
      }),
      fcParams(),
    );
  });

  test('every edit that touches a token is refused with the matching code', () => {
    const edit = fc.constantFrom('delete', 'change', 'duplicate', 'unknown', 'format', 'move');
    fc.assert(
      fc.property(realisticDoc, edit, fc.nat(), fc.nat(), (doc, kind, pick, offset) => {
        const { markdown, fingerprint, locked } = render(doc);
        fc.pre(locked.length > 0 || kind === 'unknown');
        const token = locked[pick % Math.max(1, locked.length)];
        let edited = markdown;
        let expected: string[] = [];
        switch (kind) {
          case 'delete':
            if (!token) return;
            edited = markdown.slice(0, token.start) + markdown.slice(token.end);
            expected = ['TOKEN_MISSING'];
            break;
          case 'change': {
            if (!token) return;
            // Candidate positions are the characters that belong to the token. The indentation that a
            // list item puts in front of a block token's later lines doesn't: damaging it only moves the
            // line out of the list item, which ends the code block with the same ID and preview.
            const candidates: number[] = [];
            let lineIsIndent = false;
            for (let k = token.start; k < token.end; k++) {
              const ch = markdown[k] as string;
              if (ch === '\n') {
                lineIsIndent = token.block;
                candidates.push(k);
                continue;
              }
              if (lineIsIndent && (ch === ' ' || ch === '\t')) continue;
              lineIsIndent = false;
              candidates.push(k);
            }
            const at = candidates[offset % candidates.length] as number;
            const original = markdown[at] as string;
            const replacement = original === 'Q' ? 'Z' : 'Q';
            edited = markdown.slice(0, at) + replacement + markdown.slice(at + 1);
            expected = ['TOKEN_CHANGED', 'TOKEN_MISSING', 'TOKEN_UNKNOWN', 'TOKEN_MALFORMED'];
            break;
          }
          case 'duplicate': {
            if (!token) return;
            fc.pre(!token.block);
            const text = markdown.slice(token.start, token.end);
            edited = markdown.slice(0, token.end) + text + markdown.slice(token.end);
            expected = ['TOKEN_DUPLICATE'];
            break;
          }
          case 'unknown':
            edited = `${markdown}\nSee [x](locked:mention/999).\n`;
            expected = ['TOKEN_UNKNOWN'];
            break;
          case 'format': {
            if (!token) return;
            fc.pre(!token.block);
            const text = markdown.slice(token.start, token.end);
            edited = `${markdown.slice(0, token.start)} **${text}** ${markdown.slice(token.end)}`;
            expected = ['TOKEN_FORMATTED'];
            break;
          }
          case 'move': {
            // A top-level block token that Jira doesn't allow inside a list item goes into one.
            const movable = locked.filter(
              (l) => l.block && /^(panel|expand|table|card|decisions|layout)\//.test(l.id) && (l.start === 0 || markdown[l.start - 1] === '\n') && !/^ /.test(markdown.slice(l.start, l.start + 1)),
            );
            fc.pre(movable.length > 0);
            const target = movable[pick % movable.length] as (typeof movable)[number];
            const text = markdown.slice(target.start, target.end);
            const without = markdown.slice(0, target.start) + markdown.slice(target.end);
            edited = `${without.trimEnd()}\n\n- moved\n\n  ${text.split('\n').join('\n  ')}\n`;
            expected = ['TOKEN_PLACEMENT'];
            break;
          }
        }
        const verdict = checkEdit({ current: doc, markdown: edited, baseFingerprint: fingerprint });
        assert.equal(verdict.status, 'refused', `${kind}: ${JSON.stringify(verdict)}\n${edited}`);
        const got = codes(verdict);
        assert.ok(expected.some((code) => got.includes(code)), `${kind}: expected one of ${expected.join(', ')}, got ${got.join(', ')}`);
      }),
      fcParams(),
    );
  });

  test('a text-only edit is allowed, and keeps locked nodes, unedited blocks, carried attributes and untouched formatting', () => {
    let allowed = 0;
    fc.assert(
      fc.property(realisticDoc, fc.nat(), fc.constantFrom(' edited', ' and more', '!'), (doc, pick, suffix) => {
        const targets = doc.content
          .map((b, i) => ({ b, i }))
          .filter(({ b }) => b['type'] === 'paragraph' && Array.isArray(b['content']) && (b['content'] as unknown[]).length > 0 && !b['marks']);
        fc.pre(targets.length > 0);
        const { i } = targets[pick % targets.length] as { i: number };
        const before = render(doc);
        const lines = before.markdown.split('\n');
        const edited = editParagraph(doc, i, suffix);
        const after = render(edited);
        // Only edits of editable text: every token must be written exactly as before. A paragraph the
        // self-check locked (Markdown can't express it) shows as a block token, and editing it is refused.
        const tokenTexts = (r: typeof before): string[] => r.locked.map((l) => r.markdown.slice(l.start, l.end));
        fc.pre(JSON.stringify(tokenTexts(after)) === JSON.stringify(tokenTexts(before)));
        const verdict = checkEdit({ current: doc, markdown: after.markdown, baseFingerprint: before.fingerprint });
        assert.ok(verdict.status === 'allowed' || verdict.status === 'no-change', `${JSON.stringify(verdict)}\n${lines.join('\n')}`);
        if (verdict.status !== 'allowed') return;
        allowed++;
        // Unedited blocks: the same JSON, exactly.
        for (let k = 0; k < doc.content.length; k++) {
          if (k !== i) assert.deepEqual(verdict.document.content[k], doc.content[k]);
        }
        // The edited block: the original with the suffix added. Its localId and every character's
        // formatting (including bold on a trailing space) stay. Adjacent text with equal formatting is joined.
        assert.deepEqual(joinText(verdict.document.content[i]), joinText(edited.content[i]), `edited block\n${lines.join('\n')}`);
        // What the Guard allows is valid ADF, so Jira's own schema would accept it.
        if (!hasUnknownType(doc)) {
          const schema = validateAdf(verdict.document);
          assert.ok(schema.valid, schema.errors);
        }
        // The result reads as the edit (requirement 6.6).
        const plain = toAdf(after.markdown, doc, { keepUnchanged: false });
        assert.ok(plain.ok);
        if (plain.ok) assert.equal(verdict.markdown, render(plain.document).markdown);
      }),
      fcParams(),
    );
    const runs = fcParams().numRuns ?? 300;
    assert.ok(allowed >= runs / 10, `only ${allowed} of ${runs} edits reached the allowed check`);
  });

  test('the self-check rarely locks canonical blocks, and only for paragraphs that are just line breaks', () => {
    const limits = resolveLimits(undefined);
    let blocks = 0;
    let locks = 0;
    let allowedLocks = 0;
    for (const doc of fc.sample(canonicalDoc, { numRuns: 600, seed: 20261119 })) {
      const rendered = renderDocument(doc, limits);
      assert.ok(rendered.ok);
      if (!rendered.ok) continue;
      blocks += doc.content.length;
      locks += rendered.value.selfCheckLocks;
      allowedLocks += countBreakOnlyParagraphs(doc.content);
    }
    console.log(`canonical blocks: ${blocks}; self-check locks: ${locks}; paragraphs that are only line breaks: ${allowedLocks}`);
    assert.ok(locks <= allowedLocks, `${locks} locks, but only ${allowedLocks} paragraphs are just line breaks`);
    assert.ok(locks / blocks < 0.03, `lock rate ${(locks / blocks).toFixed(3)} is too high`);
  });

  test('Markdown written by hand: what is allowed is valid ADF that survives a round trip, and nothing fails inside', () => {
    const snippets = [
      '# Heading', '### Heading with *emphasis*', 'Plain text.', 'Text with **bold**, *italic*, ~~gone~~ and `code`.',
      '[link](https://example.com "title") and <https://example.com>', 'line one\\\nline two', 'trailing break<br>',
      '- item one\n- item two\n  - nested', '* star bullet\n+ plus bullet', '1. first\n2. second', '3. starts at three',
      '> quoted\n> text', '> - list in quote', '```js\nconst a = 1;\n```', '~~~\ntilde fence\n~~~', '    indented code',
      '---', '***', 'Setext heading\n===', '&amp; &#35; \\* \\_ \\`', '<br>', '-', '1.', '>', '- a\n\n  b',
      '**bold *and italic* text**', '***both***', '_under_ and __double__', 'snake_case_name and 2*3*4',
      '| a | b |\n| - | - |', '![image](https://example.com/a.png)', '<div>html</div>', '- [ ] task', '[ref]: https://example.com',
      '[x](javascript:alert(1))', 'text  \nwith two-space break', '  - odd indent', '10) ten', 'a\\', '`` ` ``', '\\# not a heading',
    ];
    const markdown = fc
      .array(fc.tuple(fc.constantFrom(...snippets), fc.constantFrom('\n\n', '\n')), { minLength: 1, maxLength: 8 })
      .map((parts) => `${parts.map(([text, sep]) => text + sep).join('')}`);
    const empty = toMarkdown(null);
    assert.ok(empty.ok);
    const fp = empty.ok ? empty.fingerprint : '';
    let allowedCount = 0;
    fc.assert(
      fc.property(markdown, (text) => {
        const verdict = checkEdit({ current: null, markdown: text, baseFingerprint: fp });
        if (verdict.status === 'refused') {
          const bad = verdict.reasons.filter((r) => r.code.startsWith('INTERNAL'));
          assert.deepEqual(bad, [], `${JSON.stringify(text)}`);
          return;
        }
        if (verdict.status !== 'allowed') return;
        allowedCount++;
        const schema = validateAdf(verdict.document);
        assert.ok(schema.valid, `${JSON.stringify(text)}\n${schema.errors}`);
        const written = render(verdict.document);
        const again = toAdf(written.markdown, verdict.document, { keepUnchanged: false });
        assert.ok(again.ok, JSON.stringify(text));
        if (again.ok) assert.deepEqual(again.document, verdict.document, `${JSON.stringify(text)} -> ${JSON.stringify(written.markdown)}`);
        assert.equal(checkEdit({ current: verdict.document, markdown: written.markdown, baseFingerprint: written.fingerprint }).status, 'no-change');
      }),
      fcParams(),
    );
    const runs = fcParams().numRuns ?? 300;
    assert.ok(allowedCount >= runs / 5, `only ${allowedCount} of ${runs} inputs were allowed`);
  });

  test('random JSON and random strings never make the library throw', () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.string(), (value, text) => {
        const md = toMarkdown(value);
        assert.equal(typeof md.ok, 'boolean');
        const verdict = checkEdit({ current: value, markdown: text, baseFingerprint: md.ok ? md.fingerprint : '' });
        assert.ok(['allowed', 'no-change', 'refused'].includes(verdict.status));
        const back = toAdf(text, null);
        assert.equal(typeof back.ok, 'boolean');
      }),
      fcParams(),
    );
  });
});

/** Appends a suffix to the last plain text of paragraph `index`, or adds a text node. */
function editParagraph(doc: Doc, index: number, suffix: string): Doc {
  const copy = JSON.parse(JSON.stringify(doc)) as Doc;
  const paragraph = copy.content[index] as Record<string, unknown>;
  const content = paragraph['content'] as Array<Record<string, unknown>>;
  const last = content[content.length - 1];
  if (last && last['type'] === 'text' && !last['marks']) last['text'] = `${last['text'] as string}${suffix}`;
  else content.push({ type: 'text', text: suffix });
  return copy;
}

/** Joins adjacent text nodes that have the same marks, as Jira's editor does on save. */
function joinText(node: unknown): unknown {
  if (Array.isArray(node)) {
    const out: unknown[] = [];
    for (const item of node.map(joinText)) {
      const prev = out[out.length - 1] as Record<string, unknown> | undefined;
      const cur = item as Record<string, unknown>;
      if (
        prev && prev['type'] === 'text' && cur['type'] === 'text' &&
        JSON.stringify(prev['marks'] ?? null) === JSON.stringify(cur['marks'] ?? null)
      ) {
        out[out.length - 1] = { ...prev, text: `${prev['text'] as string}${cur['text'] as string}` };
      } else {
        out.push(item);
      }
    }
    return out;
  }
  if (node !== null && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) out[key] = key === 'content' ? joinText(value) : value;
    return out;
  }
  return node;
}

/** Paragraphs whose only content is hard breaks. The design locks these on purpose. */
function countBreakOnlyParagraphs(nodes: unknown): number {
  if (!Array.isArray(nodes)) return 0;
  let n = 0;
  for (const raw of nodes) {
    const node = raw as Record<string, unknown>;
    const content = node['content'];
    if (node['type'] === 'paragraph' && Array.isArray(content) && content.length > 0 && content.every((c) => (c as Record<string, unknown>)['type'] === 'hardBreak')) n++;
    else n += countBreakOnlyParagraphs(content);
  }
  return n;
}
