// fast-check generators for ADF documents (design section 12).
// `canonical` documents use only the forms the Parser itself produces; `realistic` ones add
// carried attributes, split text nodes, bold on edge spaces and other shapes Jira emits.

import fc from 'fast-check';
import { MARK_RANK } from '../src/model.ts';

type Node = Record<string, unknown>;
export type Doc = { type: 'doc'; version: 1; content: Node[] };

const WORDS = ['alpha', 'beta', 'Login', 'fails', 'x', 'y2', 'über', '日本語', 'مرحبا', 'é', '🚀', 'a_b', 'C#', 'e.g.', '3.5', 'it\'s'];
const HOSTILE = [
  '*', '**', '_', '`', '``', '```', '~', '~~', '~~~', '[', ']', '[x](locked:mention/1)', '```locked:panel/1', '<br>',
  '<div>', '&amp;', '&#32;', '&copy;', '\\', '|', '!', '![', '#', '# ', '- ', '+ ', '1. ', '2) ', '> ', '=', '===',
  '---', '    ', '\t', '\u00a0', '"', '(', ')', ':', 'http://example.com', '<https://example.com>', '{', '}', '^',
];

const word = fc.constantFrom(...WORDS);
const hostile = fc.constantFrom(...HOSTILE);

/** Any text: words, Markdown syntax, token look-alikes, spaces. Never empty, no newlines. */
export const anyText = fc
  .array(
    fc.oneof(
      { weight: 4, arbitrary: word },
      { weight: 3, arbitrary: hostile },
      { weight: 2, arbitrary: fc.constant(' ') },
      { weight: 1, arbitrary: fc.string({ minLength: 1, maxLength: 3 }) },
    ),
    { minLength: 1, maxLength: 6 },
  )
  .map((parts) => parts.join(''))
  .filter((t) => t.length > 0 && !/[\n\r\u0000]/.test(t));

/** Text with no whitespace at either end, for bold, italic and strikethrough in canonical documents. */
const tightText = anyText.map((t) => t.replace(/^[\s\u00a0]+|[\s\u00a0]+$/gu, '')).filter((t) => t.length > 0);

const href = fc.constantFrom('https://example.com', 'https://example.com/a(b)', 'https://example.com/?a=1&b=2', 'mailto:a@example.com', '/browse/X-1');

type MarkSet = Node[];
const markSets: fc.Arbitrary<MarkSet> = fc.oneof(
  { weight: 5, arbitrary: fc.constant<MarkSet>([]) },
  { weight: 2, arbitrary: fc.constant<MarkSet>([{ type: 'strong' }]) },
  { weight: 2, arbitrary: fc.constant<MarkSet>([{ type: 'em' }]) },
  { weight: 1, arbitrary: fc.constant<MarkSet>([{ type: 'strike' }]) },
  { weight: 1, arbitrary: fc.constant<MarkSet>([{ type: 'em' }, { type: 'strong' }]) },
  { weight: 2, arbitrary: fc.constant<MarkSet>([{ type: 'code' }]) },
  { weight: 1, arbitrary: href.map((h): MarkSet => [{ type: 'link', attrs: { href: h } }]) },
  { weight: 1, arbitrary: href.map((h): MarkSet => [{ type: 'link', attrs: { href: h } }, { type: 'strong' }]) },
  { weight: 1, arbitrary: href.map((h): MarkSet => [{ type: 'link', attrs: { href: h } }, { type: 'code' }]) },
);

/** The Parser's canonical mark order (outermost first). */
const RANK: Readonly<Record<string, number>> = MARK_RANK;
const markKey = (marks: MarkSet): string =>
  marks
    .map((m) => JSON.stringify(m))
    .sort()
    .join('|');

function segmentText(marks: MarkSet): fc.Arbitrary<string> {
  const inexact = marks.some((m) => m['type'] === 'strong' || m['type'] === 'em' || m['type'] === 'strike');
  return inexact ? tightText : anyText;
}

const textNode: fc.Arbitrary<Node> = markSets.chain((marks) =>
  segmentText(marks).map((text) => (marks.length > 0 ? { type: 'text', text, marks } : { type: 'text', text })),
);

const mention = fc.constantFrom('@Alex Example', '@Sam', '@Ana [ops]').map((text) => ({
  type: 'mention',
  attrs: { id: '712020:00000000-0000-4000-8000-000000000001', text },
}));
const emoji = fc.constantFrom(':rocket:', ':smile:', ':+1:').map((shortName) => ({ type: 'emoji', attrs: { shortName } }));
const status = fc.constantFrom('IN REVIEW', 'DONE', '*bold*').map((text) => ({ type: 'status', attrs: { text, color: 'blue' } }));
const date = fc.integer({ min: 0, max: 4_102_444_800_000 }).map((ms) => ({ type: 'date', attrs: { timestamp: String(ms) } }));
const card = fc.constantFrom('https://example.com/spec', 'https://example.com/a)b').map((url) => ({ type: 'inlineCard', attrs: { url } }));
const lockedRun = fc
  .tuple(anyText, fc.constantFrom<Node[]>([{ type: 'underline' }], [{ type: 'textColor', attrs: { color: '#ff0000' } }], [{ type: 'subsup', attrs: { type: 'sup' } }]))
  .map(([text, marks]) => ({ type: 'text', text, marks }));
const hardBreak = fc.constant({ type: 'hardBreak' });

const inlineNode: fc.Arbitrary<Node> = fc.oneof(
  { weight: 10, arbitrary: textNode },
  { weight: 1, arbitrary: mention },
  { weight: 1, arbitrary: emoji },
  { weight: 1, arbitrary: status },
  { weight: 1, arbitrary: date },
  { weight: 1, arbitrary: card },
  { weight: 1, arbitrary: lockedRun },
  { weight: 1, arbitrary: hardBreak },
);

/** Joins adjacent text with the same subset marks, sorts marks, as the Parser does. */
function normalizeInline(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const node of nodes) {
    if (node['type'] === 'text') {
      const marks = [...((node['marks'] as MarkSet | undefined) ?? [])].sort(
        (a, b) => (RANK[a['type'] as string] ?? 9) - (RANK[b['type'] as string] ?? 9),
      );
      const subset = marks.every((m) => (m['type'] as string) in RANK);
      const prev = out[out.length - 1];
      if (subset && prev && prev['type'] === 'text' && markKey((prev['marks'] as MarkSet | undefined) ?? []) === markKey(marks)) {
        const prevSubset = ((prev['marks'] as MarkSet | undefined) ?? []).every((m) => (m['type'] as string) in RANK);
        if (prevSubset) {
          prev['text'] = `${prev['text'] as string}${node['text'] as string}`;
          continue;
        }
      }
      out.push(marks.length > 0 ? { type: 'text', text: node['text'], marks } : { type: 'text', text: node['text'] });
    } else {
      out.push(node);
    }
  }
  return out;
}

const inlineContent = fc.array(inlineNode, { minLength: 0, maxLength: 6 }).map(normalizeInline);

const paragraph = inlineContent.map((content) => ({ type: 'paragraph', content }));
const heading = fc.tuple(fc.integer({ min: 1, max: 6 }), inlineContent).map(([level, content]) => ({ type: 'heading', attrs: { level }, content }));
const codeText = fc
  .array(fc.constantFrom('let a = 1;', '```', '~~~', '    indented', '`x`', '', 'a\tb', '# not a heading', '<br>'), { minLength: 0, maxLength: 4 })
  .map((lines) => lines.join('\n'));
const codeBlock = fc.tuple(fc.constantFrom('', 'js', 'python', 'plain text', 'c++'), codeText).map(([language, text]) => {
  const node: Node = { type: 'codeBlock' };
  if (language !== '') node['attrs'] = { language };
  node['content'] = text === '' ? [] : [{ type: 'text', text }];
  return node;
});
const rule = fc.constant({ type: 'rule' });

const media = fc.constantFrom('screenshot.png', 'log [1].txt', '').map((alt) => {
  const attrs: Node = { type: 'file', id: '00000000-0000-4000-8000-00000000c001', collection: '' };
  if (alt) attrs['alt'] = alt;
  return { type: 'mediaSingle', attrs: { layout: 'center' }, content: [{ type: 'media', attrs }] };
});
const panel = fc
  .tuple(fc.constantFrom('info', 'note', 'warning', 'error', 'success'), fc.array(paragraph, { minLength: 1, maxLength: 2 }))
  .map(([panelType, content]) => ({ type: 'panel', attrs: { panelType }, content }));
const tableCell = anyText.map((text) => ({ type: 'tableCell', attrs: {}, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }));
const table = fc
  .array(fc.array(tableCell, { minLength: 2, maxLength: 2 }), { minLength: 1, maxLength: 3 })
  .map((rows) => ({ type: 'table', attrs: { isNumberColumnEnabled: false, layout: 'default' }, content: rows.map((cells) => ({ type: 'tableRow', content: cells })) }));
const expand = fc.tuple(anyText, paragraph).map(([title, p]) => ({ type: 'expand', attrs: { title }, content: [p] }));
const taskList = fc.array(fc.tuple(anyText, fc.boolean()), { minLength: 1, maxLength: 3 }).map((items) => ({
  type: 'taskList',
  attrs: { localId: 'tl-1' },
  content: items.map(([text, done], i) => ({ type: 'taskItem', attrs: { localId: `ti-${i}`, state: done ? 'DONE' : 'TODO' }, content: [{ type: 'text', text }] })),
}));
const blockCard = fc.constant({ type: 'blockCard', attrs: { url: 'https://example.com/board' } });

function list(depth: number): fc.Arbitrary<Node> {
  const itemChildren = depth <= 0
    ? fc.tuple(paragraph).map((c) => c as Node[])
    : fc.tuple(paragraph, fc.array(fc.oneof({ weight: 3, arbitrary: list(depth - 1) }, { weight: 1, arbitrary: codeBlock }, { weight: 1, arbitrary: media }, { weight: 1, arbitrary: paragraph }), { maxLength: 2 }))
        .map(([first, rest]) => [first, ...rest]);
  const items = fc.array(itemChildren.map((content) => ({ type: 'listItem', content })), { minLength: 1, maxLength: 3 });
  return fc.oneof(
    items.map((content) => ({ type: 'bulletList', content })),
    fc.tuple(fc.integer({ min: 0, max: 20 }), items).map(([order, content]) => ({ type: 'orderedList', attrs: { order }, content })),
  );
}

const blockquote = fc
  .array(fc.oneof({ weight: 3, arbitrary: paragraph }, { weight: 1, arbitrary: list(0) }, { weight: 1, arbitrary: codeBlock }), { minLength: 1, maxLength: 3 })
  .map((content) => ({ type: 'blockquote', content }));

const unknownBlock = fc.constant({ type: 'futureBlock', attrs: { level: 'x' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'future' }] }] });

const block: fc.Arbitrary<Node> = fc.oneof(
  { weight: 8, arbitrary: paragraph },
  { weight: 2, arbitrary: heading },
  { weight: 3, arbitrary: list(2) },
  { weight: 2, arbitrary: blockquote },
  { weight: 2, arbitrary: codeBlock },
  { weight: 1, arbitrary: rule },
  { weight: 1, arbitrary: media },
  { weight: 1, arbitrary: panel },
  { weight: 1, arbitrary: table },
  { weight: 1, arbitrary: expand },
  { weight: 1, arbitrary: taskList },
  { weight: 1, arbitrary: blockCard },
);

/** Documents in the forms the Parser itself produces. */
export const canonicalDoc: fc.Arbitrary<Doc> = fc.array(block, { minLength: 0, maxLength: 8 }).map((content) => ({ type: 'doc', version: 1, content }));

// ---------------------------------------------------------------------------------------------
// Realistic documents: canonical plus the shapes Jira emits.

let localIds = 0;

interface Rng {
  nextInt(min: number, max: number): number;
}

/** A small deterministic generator (mulberry32), so a fast-check seed replays the same document. */
function rngFrom(seed: number): Rng {
  let state = seed >>> 0;
  return {
    nextInt(min: number, max: number): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return min + Math.floor(r * (max - min + 1));
    },
  };
}

function realistic(node: Node, rng: Rng): Node {
  const type = node['type'];
  const out: Node = { ...node };
  if (['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'codeBlock', 'rule'].includes(type as string) && rng.nextInt(0, 2) === 0) {
    out['attrs'] = { ...((node['attrs'] as Node | undefined) ?? {}), localId: `00000000-0000-4000-8000-${String(++localIds).padStart(12, '0')}` };
  }
  if (type === 'orderedList' && (node['attrs'] as Node | undefined)?.['order'] === 1 && rng.nextInt(0, 1) === 0) {
    const attrs = { ...((out['attrs'] as Node | undefined) ?? {}) };
    delete attrs['order'];
    if (Object.keys(attrs).length === 0) delete out['attrs'];
    else out['attrs'] = attrs;
  }
  if ((type === 'paragraph' || type === 'heading') && Array.isArray(node['content'])) {
    const content: Node[] = [];
    for (const child of node['content'] as Node[]) {
      const marks = child['marks'] as MarkSet | undefined;
      const text = child['text'];
      if (child['type'] === 'text' && typeof text === 'string' && marks?.some((m) => m['type'] === 'strong') && rng.nextInt(0, 2) === 0) {
        // Bold that covers a trailing space, as Jira's editor can produce.
        content.push({ type: 'text', text: `${text} `, marks });
        continue;
      }
      if (child['type'] === 'text' && typeof text === 'string' && text.length > 1 && rng.nextInt(0, 3) === 0) {
        const cut = 1 + rng.nextInt(0, text.length - 2);
        const left = Array.from(text).slice(0, cut).join('');
        const right = Array.from(text).slice(cut).join('');
        if (left && right) {
          content.push({ ...child, text: left }, { ...child, text: right });
          continue;
        }
      }
      if (child['type'] === 'hardBreak' && rng.nextInt(0, 1) === 0) {
        content.push({ type: 'hardBreak', attrs: { text: '\n' } });
        continue;
      }
      content.push(child);
    }
    out['content'] = content;
    if (content.length === 0 && type === 'paragraph' && rng.nextInt(0, 1) === 0) delete out['content'];
  } else if (Array.isArray(node['content']) && type !== 'codeBlock' && !['panel', 'table', 'expand', 'taskList', 'mediaSingle', 'futureBlock'].includes(type as string)) {
    out['content'] = (node['content'] as Node[]).map((child) => realistic(child, rng));
  }
  return out;
}

const realisticBlock = fc.oneof({ weight: 12, arbitrary: block }, { weight: 1, arbitrary: unknownBlock });

export const realisticDoc: fc.Arbitrary<Doc> = fc
  .tuple(fc.array(realisticBlock, { minLength: 0, maxLength: 8 }), fc.integer())
  .map(([content, seed]) => {
    const rng = rngFrom(seed);
    localIds = 0;
    return { type: 'doc', version: 1, content: content.map((b) => realistic(b, rng)) };
  });
