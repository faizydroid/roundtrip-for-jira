// Times rendering and checking an edit on descriptions of about 32,767 characters of JSON,
// the most Jira allows (requirement 8.6). Run with: npm run bench
//
// Three shapes: the mixed sample repeated, one long paragraph full of formatting changes
// (the worst case for the inline code), and lists nested as deep as the default limit allows.

import { checkEdit, samples, toMarkdown } from '../src/index.ts';

const LIMIT = 32_767;
const unlimited = { limits: { maxResultChars: 10_000_000 } };

function sized(blocks: unknown[]): unknown {
  const content: unknown[] = [];
  for (;;) {
    for (const block of blocks) {
      const next = JSON.stringify({ type: 'doc', version: 1, content: [...content, block] }).length;
      if (next > LIMIT) return { type: 'doc', version: 1, content };
      content.push(block);
    }
  }
}

function time<T>(label: string, runs: number, fn: () => T): { result: T; ms: number } {
  let result = fn();
  const start = performance.now();
  for (let i = 0; i < runs; i++) result = fn();
  const ms = (performance.now() - start) / runs;
  console.log(`  ${label}: ${ms.toFixed(1)} ms (mean of ${runs})`);
  return { result, ms };
}

function run(name: string, doc: unknown, edit: (markdown: string) => string): number {
  console.log(`${name}: ${JSON.stringify(doc).length} characters of JSON`);
  const rendered = time('toMarkdown', 20, () => toMarkdown(doc));
  if (!rendered.result.ok) throw new Error(rendered.result.error.message);
  const { markdown, fingerprint, locked } = rendered.result;
  console.log(`  markdown: ${markdown.length} characters, ${locked.length} tokens`);
  const edited = edit(markdown);
  if (edited === markdown) throw new Error('the benchmark edit changed nothing');
  const checked = time('checkEdit (one word changed)', 20, () =>
    checkEdit({ current: doc, markdown: edited, baseFingerprint: fingerprint }, unlimited),
  );
  console.log(`  verdict: ${checked.result.status}`);
  if (checked.result.status !== 'allowed') throw new Error(`expected an allowed verdict, got ${JSON.stringify(checked.result).slice(0, 300)}`);
  return Math.max(rendered.ms, checked.ms);
}

const everything = samples['everything']?.document.content ?? [];
const mixed = run('mixed sample, repeated', sized(everything), (md) => md.replace('reset the account by hand', 'reset the account manually'));

// One paragraph: words alternating plain, bold, italic and linked, some bold runs ending in a space.
const runs: unknown[] = [];
for (let i = 0; i < 380; i++) {
  const text = `word${i} `;
  switch (i % 4) {
    case 0:
      runs.push({ type: 'text', text });
      break;
    case 1:
      runs.push({ type: 'text', text, marks: [{ type: 'strong' }] });
      break;
    case 2:
      runs.push({ type: 'text', text: `it${i}!`, marks: [{ type: 'em' }] });
      break;
    default:
      runs.push({ type: 'text', text: `l${i}`, marks: [{ type: 'link', attrs: { href: `https://example.com/${i}` } }] });
  }
}
const long = run('one paragraph with 380 formatting changes', sized([{ type: 'paragraph', content: runs }]), (md) =>
  md.replace('word200', 'WORD200'),
);

// Lists nested to a depth of 20, a paragraph in every level.
let nested: unknown = { type: 'paragraph', content: [{ type: 'text', text: 'deepest' }] };
for (let i = 0; i < 20; i++) {
  nested = {
    type: 'bulletList',
    content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: `level ${20 - i}` }] }, nested] }],
  };
}
const deep = run('lists nested 20 deep', { type: 'doc', version: 1, content: [nested] }, (md) => md.replace('deepest', 'deepest!'));

const worst = Math.max(mixed, long, deep);
console.log(`slowest step: ${worst.toFixed(1)} ms (requirement 8.6: under 1000 ms)`);
if (worst >= 1000) process.exitCode = 1;
