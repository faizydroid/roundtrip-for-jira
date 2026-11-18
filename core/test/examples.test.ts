import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkEdit, fingerprint, samples, toAdf, toMarkdown, type Verdict } from '../src/index.ts';
import { validateAdf } from './helpers.ts';

function md(doc: unknown): { markdown: string; fingerprint: string } {
  const result = toMarkdown(doc);
  if (!result.ok) throw new Error(result.error.message);
  return { markdown: result.markdown, fingerprint: result.fingerprint };
}

function check(doc: unknown, markdown: string): Verdict {
  return checkEdit({ current: doc, markdown, baseFingerprint: md(doc).fingerprint });
}

function codes(verdict: Verdict): string[] {
  return verdict.status === 'refused' ? verdict.reasons.map((r) => r.code) : [];
}

describe('samples', () => {
  for (const [name, sample] of Object.entries(samples)) {
    test(`${name}: valid ADF, and unchanged after a round trip`, () => {
      const schema = validateAdf(sample.document);
      assert.ok(schema.valid, schema.errors);
      const { markdown } = md(sample.document);
      const back = toAdf(markdown, sample.document);
      assert.ok(back.ok, JSON.stringify(back));
      assert.deepEqual(back.document, sample.document);
      assert.equal(check(sample.document, markdown).status, 'no-change');
    });
  }
});

describe('the #311 case', () => {
  const image = {
    type: 'mediaSingle',
    attrs: { layout: 'center' },
    content: [
      {
        type: 'media',
        attrs: { type: 'file', id: '00000000-0000-4000-8000-00000000b001', collection: '', width: 480, height: 200, alt: 'screenshot.png' },
      },
    ],
  };
  const item = (value: string): unknown => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] });
  const doc = {
    type: 'doc',
    version: 1,
    content: [{ type: 'orderedList', attrs: { order: 1 }, content: [item('Open the page'), item('Sign in')] }, image],
  };

  test('the image is a block token after the list', () => {
    assert.equal(md(doc).markdown, '1. Open the page\n2. Sign in\n\n```locked:image/1\nscreenshot.png\n```\n');
  });

  test('moving the image token into a list item is allowed, and the image is kept exactly', () => {
    const edited = '1. Open the page\n2. Sign in\n\n   ```locked:image/1\n   screenshot.png\n   ```\n';
    const verdict = check(doc, edited);
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict));
    if (verdict.status !== 'allowed') return;
    assert.equal(verdict.document.content.length, 1);
    const list = verdict.document.content[0] as { content: Array<{ content: unknown[] }> };
    assert.deepEqual(list.content[1]?.content[1], image);
  });

  test('deleting the image token is refused', () => {
    assert.deepEqual(codes(check(doc, '1. Open the page\n2. Sign in\n')), ['TOKEN_MISSING']);
  });
});

describe('guard rules', () => {
  const doc = samples['everything']?.document;
  assert.ok(doc);

  test('a stale fingerprint is refused', () => {
    const verdict = checkEdit({ current: doc, markdown: md(doc).markdown, baseFingerprint: 'sha256:0000' });
    assert.deepEqual(codes(verdict), ['STALE_BASE']);
  });

  test('a text edit is allowed and keeps every locked node', () => {
    const { markdown } = md(doc);
    const edited = markdown.replace('reset the account by hand', 'reset the account manually');
    const verdict = check(doc, edited);
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict));
    if (verdict.status !== 'allowed') return;
    assert.equal(verdict.stats.blocksChanged, 1);
    assert.deepEqual(verdict.document.content.slice(0, -1), doc.content.slice(0, -1));
  });

  test('changing a token label is refused', () => {
    const edited = md(doc).markdown.replace('[@Alex Example](locked:mention/1)', '[@Sam Example](locked:mention/1)');
    assert.deepEqual(codes(check(doc, edited)), ['TOKEN_CHANGED']);
  });

  test('a duplicated token is refused', () => {
    const edited = md(doc).markdown.replace('[@Alex Example](locked:mention/1)', '[@Alex Example](locked:mention/1) [@Alex Example](locked:mention/1)');
    assert.ok(codes(check(doc, edited)).includes('TOKEN_DUPLICATE'));
  });

  test('an unknown token is refused', () => {
    const edited = `${md(doc).markdown}\nSee [x](locked:mention/99).\n`;
    assert.ok(codes(check(doc, edited)).includes('TOKEN_UNKNOWN'));
  });

  test('formatting a token is refused', () => {
    const edited = md(doc).markdown.replace('[@Alex Example](locked:mention/1)', '**[@Alex Example](locked:mention/1)**');
    assert.ok(codes(check(doc, edited)).includes('TOKEN_FORMATTED'));
  });

  test('a panel moved into a list item is refused', () => {
    const { markdown } = md(doc);
    const panel = /```locked:panel\/1\n[\s\S]*?\n```/.exec(markdown)?.[0] ?? '';
    const edited = `${markdown.replace(`${panel}\n\n`, '')}\n- item\n\n  ${panel.split('\n').join('\n  ')}\n`;
    assert.ok(codes(check(doc, edited)).includes('TOKEN_PLACEMENT'), JSON.stringify(check(doc, edited)));
  });

  test('Markdown outside the subset is refused', () => {
    const base = { type: 'doc', version: 1, content: [] };
    for (const [markdown, code] of [
      ['| a | b |\n| - | - |\n| 1 | 2 |\n', 'UNSUPPORTED_MARKDOWN'],
      ['![x](https://example.com/a.png)\n', 'UNSUPPORTED_MARKDOWN'],
      ['<div>x</div>\n', 'UNSUPPORTED_MARKDOWN'],
      ['- [ ] task\n', 'UNSUPPORTED_MARKDOWN'],
      ['[a]: https://example.com\n', 'UNSUPPORTED_MARKDOWN'],
      ['- # heading in a list\n', 'INVALID_STRUCTURE'],
      ['> # heading in a quote\n', 'INVALID_STRUCTURE'],
      ['**`code`**\n', 'INVALID_STRUCTURE'],
      ['[x](javascript:alert(1))\n', 'LINK_SCHEME'],
    ] as const) {
      assert.ok(codes(check(base, markdown)).includes(code), `${markdown} -> ${JSON.stringify(check(base, markdown))}`);
    }
  });

  test('new http, https, mailto, tel and relative links are allowed', () => {
    const base = { type: 'doc', version: 1, content: [] };
    const verdict = check(base, '[a](https://example.com) [b](mailto:a@example.com) [c](tel:+100) [d](/browse/X-1)\n');
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict));
  });

  test('the size limit refuses a result above 32,767 characters of JSON', () => {
    const base = { type: 'doc', version: 1, content: [] };
    const verdict = check(base, `${'word '.repeat(7000)}\n`);
    assert.deepEqual(codes(verdict), ['TOO_LARGE']);
  });

  test('an empty description is null, and writing into it is allowed', () => {
    const { markdown, fingerprint: fp } = md(null);
    assert.equal(markdown, '');
    assert.equal(fp, fingerprint({ type: 'doc', version: 1, content: [] }));
    const verdict = checkEdit({ current: null, markdown: 'Hello **world**\n', baseFingerprint: fp });
    assert.equal(verdict.status, 'allowed');
  });
});

describe('keeping what the edit did not change', () => {
  const doc = {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        attrs: { localId: 'p-0001' },
        content: [
          { type: 'text', text: 'Note: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: 'deploy today' },
        ],
      },
      { type: 'paragraph', attrs: { localId: 'p-0002' }, content: [{ type: 'text', text: 'Second' }] },
    ],
  };

  test('bold on a trailing space is written as bold before the space', () => {
    assert.equal(md(doc).markdown, '**Note:** deploy today\n\nSecond\n');
  });

  test('editing the text keeps the bold space, the localId, and the other paragraph exactly', () => {
    const verdict = check(doc, '**Note:** deploy tomorrow\n\nSecond\n');
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict));
    if (verdict.status !== 'allowed') return;
    assert.deepEqual(verdict.document.content[0], {
      type: 'paragraph',
      attrs: { localId: 'p-0001' },
      content: [
        { type: 'text', text: 'Note: ', marks: [{ type: 'strong' }] },
        { type: 'text', text: 'deploy tomorrow' },
      ],
    });
    assert.deepEqual(verdict.document.content[1], doc.content[1]);
  });

  test('moving a paragraph keeps its JSON', () => {
    const verdict = check(doc, 'Second\n\n**Note:** deploy today\n');
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict));
    if (verdict.status !== 'allowed') return;
    assert.deepEqual(verdict.document.content, [doc.content[1], doc.content[0]]);
  });

  test('Markdown that only differs in style reads as no change', () => {
    const list = { type: 'doc', version: 1, content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] }] }] };
    assert.equal(check(list, '* a\r\n').status, 'no-change');
  });
});

describe('the self-check locks only what it has to', () => {
  const text = (value: string): unknown => ({ type: 'paragraph', content: [{ type: 'text', text: value }] });
  const breakOnly = { type: 'paragraph', content: [{ type: 'hardBreak' }] };
  const bullets = (...items: unknown[][]): unknown => ({ type: 'bulletList', content: items.map((content) => ({ type: 'listItem', content })) });

  test('a paragraph that is only a line break is locked, and the list under it stays Markdown', () => {
    // Regression: "<br>" starts an HTML block, which swallowed a list written right under it.
    const doc = { type: 'doc', version: 1, content: [bullets([breakOnly, bullets([text('b')])], [text('c')])] };
    const result = toMarkdown(doc);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.deepEqual(result.locked.map((l) => l.id), ['paragraph/1']);
    assert.match(result.markdown, /^- ```locked:paragraph\/1/);
    assert.match(result.markdown, /\n {2}- b\n/);
    assert.match(result.markdown, /\n- c\n$/);
    assert.equal(check(doc, result.markdown).status, 'no-change');
  });

  test('one locked paragraph does not lock the blocks around it', () => {
    const doc = { type: 'doc', version: 1, content: [text('before'), breakOnly, text('after'), bullets([text('x')])] };
    const result = toMarkdown(doc);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.deepEqual(result.locked.map((l) => l.id), ['paragraph/1']);
    assert.ok(result.markdown.startsWith('before\n\n```locked:paragraph/1'));
    assert.ok(result.markdown.endsWith('after\n\n- x\n'));
  });
});

describe('formatting that can\'t be kept', () => {
  test('a big rewrite of a paragraph with hidden formatting is refused, not simplified', () => {
    const doc = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Note: ', marks: [{ type: 'strong' }] },
            { type: 'text', text: 'x'.repeat(3000) },
          ],
        },
      ],
    };
    const verdict = check(doc, `**Note:** ${'y'.repeat(3000)}\n`);
    assert.deepEqual(codes(verdict), ['FORMATTING_NOT_KEPT'], JSON.stringify(verdict).slice(0, 400));
  });

  test('the same paragraph with a small edit keeps the bold space', () => {
    const doc = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Note: ', marks: [{ type: 'strong' }] },
            { type: 'text', text: 'x'.repeat(3000) },
          ],
        },
      ],
    };
    const verdict = check(doc, `**Note:** ${'x'.repeat(2999)}z\n`);
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict).slice(0, 400));
    if (verdict.status !== 'allowed') return;
    const content = (verdict.document.content[0] as { content: Array<{ text: string; marks?: unknown }> }).content;
    assert.equal(content[0]?.text, 'Note: ');
    assert.deepEqual(content[0]?.marks, [{ type: 'strong' }]);
  });
});

describe('limits', () => {
  test('an ADF document over the size limit is refused with no Markdown', () => {
    const big = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(300_001) }] }] };
    const result = toMarkdown(big);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, 'LIMIT_EXCEEDED');
  });

  test('Markdown over the size limit is refused', () => {
    const base = { type: 'doc', version: 1, content: [] };
    assert.deepEqual(codes(check(base, `${'a'.repeat(200_001)}\n`)), ['LIMIT_EXCEEDED']);
  });

  test('more tokens than the limit is refused', () => {
    const mention = { type: 'mention', attrs: { id: 'u', text: '@A' } };
    const doc = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: Array.from({ length: 60 }, () => mention) }] };
    const result = toMarkdown(doc, { limits: { maxTokens: 50 } });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, 'LIMIT_EXCEEDED');
  });

  // Inputs that make naive Markdown or diff code blow up. The bound is generous: it is there to catch a
  // blowup (minutes), not to measure speed. Timings are printed for the check record.
  const MARKDOWN_ATTACKS: Array<[string, string]> = [
    ['alternating emphasis delimiters, 100,000 characters', '*a'.repeat(50_000)],
    ['alternating underscores inside words', '_a'.repeat(35_000)],
    ['underscore emphasis, 17,000 of them', '_a_ '.repeat(17_000)],
    ['mixed delimiters', '*_a~'.repeat(25_000)],
    ['escaped backslash before each delimiter', '\\\\*a'.repeat(4_000)],
    ['unmatched brackets', '['.repeat(60_000)],
    ['one long backtick run', '`'.repeat(60_000)],
    ['links, 8,000 of them', '[a](b) '.repeat(8_000)],
    ['bold, 8,000 runs', '**a** '.repeat(8_000)],
    ['a list of 15,000 items', '- a\n'.repeat(15_000)],
    ['23,000 paragraphs', 'a\n\n'.repeat(23_000)],
    ['many tilde runs', '~~a~'.repeat(16_000)],
    ['unclosed angle brackets and ampersands', '<a &#'.repeat(13_000)],
    ['just under the limit: 1,400 emphasis pairs', '*a'.repeat(1_400)],
    ['just under the limit: 1,400 underscore pairs', '_a'.repeat(1_400)],
  ];

  test('Markdown built to be slow gets an answer in a few seconds (requirement 9.4)', () => {
    const base = { type: 'doc', version: 1, content: [] };
    const fp = md(base).fingerprint;
    for (const [name, markdown] of MARKDOWN_ATTACKS) {
      const start = performance.now();
      const verdict = checkEdit({ current: base, markdown, baseFingerprint: fp });
      const ms = performance.now() - start;
      console.log(`  adversarial Markdown, ${name}: ${verdict.status}${verdict.status === 'refused' ? ` (${verdict.reasons[0]?.code})` : ''} in ${ms.toFixed(0)} ms`);
      assert.ok(ms < 10_000, `${name} took ${ms.toFixed(0)} ms`);
    }
  });

  test('too many emphasis characters are refused before they are read', () => {
    const base = { type: 'doc', version: 1, content: [] };
    const fp = md(base).fingerprint;
    for (const markdown of ['*a'.repeat(3_001), '_a '.repeat(3_001), '\\\\*a'.repeat(3_001), `${'*a'.repeat(2_000)}\n\n${'*a'.repeat(2_000)}\n\n${'*a'.repeat(2_100)}`]) {
      const verdict = checkEdit({ current: base, markdown, baseFingerprint: fp });
      assert.deepEqual(codes(verdict), ['LIMIT_EXCEEDED'], markdown.slice(0, 20));
    }
  });

  test('escaped delimiters are plain text and are not counted', () => {
    const base = { type: 'doc', version: 1, content: [] };
    const verdict = checkEdit({ current: base, markdown: `${'\\*'.repeat(8_000)}\n`, baseFingerprint: md(base).fingerprint });
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict).slice(0, 300));
  });

  test('underscores inside words are not counted as emphasis characters', () => {
    const base = { type: 'doc', version: 1, content: [] };
    const start = performance.now();
    const verdict = checkEdit({ current: base, markdown: `${'ab_cd_ef '.repeat(2_000)}\n`, baseFingerprint: md(base).fingerprint });
    assert.equal(verdict.status, 'allowed', JSON.stringify(verdict).slice(0, 300));
    assert.ok(performance.now() - start < 10_000);
    // The same underscores at the edge of words are emphasis characters, and there are too many of them.
    assert.deepEqual(codes(checkEdit({ current: base, markdown: `${'_ab_ '.repeat(2_000)}\n`, baseFingerprint: md(base).fingerprint })), ['LIMIT_EXCEEDED']);
  });

  test('descriptions Jira can hold are not refused for their emphasis characters', () => {
    // 540 runs alternate bold and italic: about 32,000 characters of Jira's format, near its limit.
    const runs = Array.from({ length: 540 }, (_, i) => ({ type: 'text', text: `w${i}!`, marks: [{ type: i % 2 ? 'strong' : 'em' }] }));
    const doc = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: runs }] };
    assert.ok(JSON.stringify(doc).length < 32_767);
    const rendered = toMarkdown(doc);
    assert.ok(rendered.ok);
    if (!rendered.ok) return;
    assert.equal(rendered.locked.length, 0, 'the paragraph should be written as Markdown, not locked');
    assert.equal(check(doc, rendered.markdown).status, 'no-change');
  });

  test('ADF built to be slow gets an answer in a few seconds (requirement 9.4)', () => {
    const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'a' }] };
    const mention = { type: 'mention', attrs: { id: 'u', text: '@A' } };
    const run = (i: number): unknown => ({ type: 'text', text: `w${i}!`, marks: [{ type: i % 2 ? 'strong' : 'em' }] });
    const cases: Array<[string, unknown, boolean]> = [
      ['1,000 paragraphs', { type: 'doc', version: 1, content: Array.from({ length: 1_000 }, () => paragraph) }, true],
      ['1,200 mentions in one paragraph', { type: 'doc', version: 1, content: [{ type: 'paragraph', content: Array.from({ length: 1_200 }, () => mention) }] }, true],
      ['1,000 formatted runs in one paragraph', { type: 'doc', version: 1, content: [{ type: 'paragraph', content: Array.from({ length: 1_000 }, (_, i) => run(i)) }] }, true],
      ['4,000 paragraphs, over the size limit', { type: 'doc', version: 1, content: Array.from({ length: 4_000 }, () => paragraph) }, false],
      ['10,000 formatted runs, over the size limit', { type: 'doc', version: 1, content: [{ type: 'paragraph', content: Array.from({ length: 10_000 }, (_, i) => run(i)) }] }, false],
    ];
    for (const [name, doc, fits] of cases) {
      const start = performance.now();
      const rendered = toMarkdown(doc);
      const verdict = rendered.ok ? check(doc, rendered.markdown) : null;
      const ms = performance.now() - start;
      console.log(`  adversarial ADF, ${name}: ${rendered.ok ? `rendered, ${verdict?.status}` : rendered.error.code} in ${ms.toFixed(0)} ms`);
      assert.ok(ms < 10_000, `${name} took ${ms.toFixed(0)} ms`);
      assert.equal(rendered.ok, fits, name);
      // Unedited, the description reads as no change, even when it is bigger than Jira would accept.
      if (fits) assert.equal(verdict?.status, 'no-change', name);
    }
  });

  test('the limits can be raised', () => {
    const mention = { type: 'mention', attrs: { id: 'u', text: '@A' } };
    const doc = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: Array.from({ length: 60 }, () => mention) }] };
    assert.equal(toMarkdown(doc, { limits: { maxTokens: 100 } }).ok, true);
  });
});

describe('untrusted input', () => {
  test('bad documents come back as errors, not exceptions', () => {
    for (const value of [undefined, 1, 'doc', [], {}, { type: 'doc' }, { type: 'doc', version: 2, content: [] }, { type: 'doc', version: 1, content: [1] }]) {
      const result = toMarkdown(value);
      assert.equal(result.ok, false, JSON.stringify(value));
    }
  });

  test('__proto__ keys stay plain data', () => {
    const doc = JSON.parse('{"type":"doc","version":1,"content":[{"type":"paragraph","attrs":{"__proto__":{"polluted":true}},"content":[{"type":"text","text":"x"}]}]}');
    const { markdown } = md(doc);
    const verdict = check(doc, markdown);
    assert.equal(verdict.status, 'no-change');
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  });

  test('very deep nesting is refused, not a crash', () => {
    let node: unknown = { type: 'paragraph', content: [{ type: 'text', text: 'x' }] };
    for (let i = 0; i < 200; i++) node = { type: 'blockquote', content: [node] };
    assert.equal(toMarkdown({ type: 'doc', version: 1, content: [node] }).ok, false);
    const deepMarkdown = `${'> '.repeat(500)}x\n`;
    assert.equal(check({ type: 'doc', version: 1, content: [] }, deepMarkdown).status, 'refused');
  });
});
