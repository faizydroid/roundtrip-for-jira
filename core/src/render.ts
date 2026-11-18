// ADF to Markdown, with tokens for locked nodes and a self-check that locks any block
// that wouldn't read back (design section 6).

import { buildPlain, type BuildContext, type TokenEntry } from './build.ts';
import { matchPairs } from './diff.ts';
import { codeSpan, escapeText, infoString, linkDestination, linkTitle } from './escape.ts';
import {
  cleanMarks,
  effectiveUnits,
  hasMark,
  markKey,
  markSetKey,
  markType,
  nodesToUnits,
  sortMarks,
  textUnits,
  atomUnit,
  unitsToNodes,
  type Unit,
} from './inline.ts';
import { canonicalJson, cloneJson, isObject, jsonEqual, type Json } from './json.ts';
import type { Limits } from './limits.ts';
import {
  MARK_RANK,
  attr,
  blockKind,
  checkShape,
  contentOf,
  emptyDoc,
  inlineKind,
  isEmptyParagraph,
  isSubsetBlock,
  isSubsetHardBreak,
  isSubsetText,
  marksOf,
  textOf,
  textRunKind,
  typeOf,
  unsupportedMarkKey,
  type Doc,
  type Mark,
  type Node,
} from './model.ts';
import { positionOf, readMarkdown, type Problem } from './parse.ts';
import type { Container } from './schema.ts';
import { sha256Hex } from './sha256.ts';
import { blockPreview, inlineLabel, oneLine, runLabel } from './text.ts';

export interface LockedInfo {
  id: string;
  kind: string;
  label: string;
  block: boolean;
  line: number;
  start: number;
  end: number;
}

export interface Rendered {
  markdown: string;
  locked: LockedInfo[];
  fingerprint: string;
  doc: Doc;
  table: Map<string, TokenEntry>;
  tokenOfNode: WeakMap<object, TokenEntry>;
  /** The IR of `markdown`, with the same block structure as `doc`. */
  baseIr: Node[];
  /** Blocks the self-check locked. */
  selfCheckLocks: number;
}

export type RenderOutcome = { ok: true; value: Rendered } | { ok: false; problem: Problem };

export function fingerprintOf(doc: Json): string {
  return `sha256:${sha256Hex(canonicalJson(doc))}`;
}

/** Validates and copies an input document. `null` is an empty description. */
export function loadDocument(input: unknown, limits: Limits): { ok: true; doc: Doc } | { ok: false; problem: Problem } {
  if (input === null) return { ok: true, doc: emptyDoc() };
  let size = 0;
  try {
    size = (JSON.stringify(input) ?? '').length;
  } catch {
    return { ok: false, problem: { code: 'INPUT_INVALID', message: "The description isn't valid JSON." } };
  }
  if (size > limits.maxAdfChars) {
    return {
      ok: false,
      problem: { code: 'LIMIT_EXCEEDED', message: `The description is ${size} characters of JSON; the limit is ${limits.maxAdfChars}.` },
    };
  }
  const cloned = cloneJson(input, limits.maxDepth * 4 + 8);
  if (!cloned.ok) return { ok: false, problem: { code: 'INPUT_INVALID', message: `The description isn't valid ADF: ${cloned.reason}.` } };
  const doc = cloned.value;
  if (!isObject(doc) || doc['type'] !== 'doc' || doc['version'] !== 1 || !Array.isArray(doc['content'])) {
    return {
      ok: false,
      problem: { code: 'INPUT_INVALID', message: 'The description isn\'t an ADF document (type "doc", version 1, a content array).' },
    };
  }
  const content = doc['content'] as Json[];
  for (let i = 0; i < content.length; i++) {
    const problem = checkShape(content[i] as Json, `content[${i}]`, 1, limits.maxDepth);
    if (problem) return { ok: false, problem: { code: 'INPUT_INVALID', message: `The description isn't valid ADF: ${problem}.` } };
  }
  return { ok: true, doc: doc as Doc };
}

class State {
  readonly counters = new Map<string, number>();
  readonly table = new Map<string, TokenEntry>();
  readonly tokenOfNode = new WeakMap<object, TokenEntry>();
  readonly lockedBlocks = new WeakSet<object>();
  readonly forced: ReadonlySet<string>;
  constructor(forced: ReadonlySet<string>) {
    this.forced = forced;
  }

  token(kind: string, block: boolean, nodes: Node[], text: string, container: Container): TokenEntry {
    const n = (this.counters.get(kind) ?? 0) + 1;
    this.counters.set(kind, n);
    const entry: TokenEntry = { id: `${kind}/${n}`, kind, block, nodes, text, container };
    this.table.set(entry.id, entry);
    if (nodes[0]) this.tokenOfNode.set(nodes[0], entry);
    return entry;
  }
}

/**
 * The self-check renders, reads the Markdown back, and locks every block that doesn't come back
 * the same. Locking one block can change how its neighbours read, so this repeats, but every pass
 * locks all the failing blocks at once, and after MAX_PASSES it locks every top-level block, which
 * always reads back. That keeps the running time to a small multiple of one render (requirement 9.4).
 */
const MAX_PASSES = 6;

/** Locked blocks that aren't inside another locked block. */
function countLocks(forced: ReadonlySet<string>): number {
  let n = 0;
  for (const path of forced) {
    let inside = false;
    for (let cut = path.lastIndexOf('.'); cut > 0; cut = path.lastIndexOf('.', cut - 1)) {
      if (forced.has(path.slice(0, cut))) {
        inside = true;
        break;
      }
    }
    if (!inside) n++;
  }
  return n;
}

/** The top-level blocks that the problems found in the read-back fall in, or null if they can't be placed. */
function blocksWithProblems(blocks: readonly Node[], problems: readonly Problem[], count: number): string[] | null {
  if (blocks.length !== count || problems.length === 0) return null;
  const starts: number[] = [];
  for (const block of blocks) {
    const p = positionOf(block);
    if (!p) return null;
    starts.push(p.line);
  }
  const paths = new Set<string>();
  for (const problem of problems) {
    if (problem.line === undefined) return null;
    let k = 0;
    while (k + 1 < starts.length && (starts[k + 1] as number) <= problem.line) k++;
    paths.add(String(k));
  }
  return [...paths];
}

export function renderDocument(input: unknown, limits: Limits): RenderOutcome {
  const loaded = loadDocument(input, limits);
  if (!loaded.ok) return loaded;
  const doc = loaded.doc;
  const forced = new Set<string>();
  for (let pass = 0; pass <= MAX_PASSES + 1; pass++) {
    const state = new State(forced);
    const body = renderChildren(doc.content, 'doc', '', state);
    const markdown = body === '' ? '' : `${body}\n`;
    if (state.table.size > limits.maxTokens) {
      return { ok: false, problem: { code: 'LIMIT_EXCEEDED', message: `The description has more than ${limits.maxTokens} locked parts.` } };
    }
    const parsed = readMarkdown(markdown, limits.maxDepth + 4);
    const ctx: BuildContext = {
      table: state.table,
      tokenOfNode: state.tokenOfNode,
      limits,
      problems: [],
      formattingLost: [],
    };
    const plain = buildPlain(parsed.blocks, ctx);
    const failing: string[] = [];
    compareChildren(doc.content, plain, '', null, state, failing);
    if (failing.length === 0 && parsed.problems.length === 0) {
      const locked: LockedInfo[] = [];
      const seen = new Set<string>();
      for (const use of parsed.tokens) {
        const entry = state.table.get(use.id);
        if (!entry || seen.has(use.id)) continue;
        seen.add(use.id);
        locked.push({
          id: use.id,
          kind: entry.kind,
          label: entry.block ? oneLine(entry.text.split('\n')[0] ?? '') || entry.kind : entry.text,
          block: entry.block,
          line: use.position.line,
          start: use.position.start,
          end: use.position.end,
        });
      }
      return {
        ok: true,
        value: {
          markdown,
          locked,
          fingerprint: fingerprintOf(doc),
          doc,
          table: state.table,
          tokenOfNode: state.tokenOfNode,
          baseIr: parsed.blocks,
          selfCheckLocks: countLocks(forced),
        },
      };
    }
    // Lock what failed. If the Markdown has problems the comparison can't place, lock the top-level blocks
    // those problems fall in, or all of them if that can't be worked out. The same when the passes run out.
    const all = doc.content.map((_, i) => String(i));
    let targets: string[];
    if (pass >= MAX_PASSES) targets = all;
    else if (failing.length > 0) targets = failing;
    else targets = blocksWithProblems(parsed.blocks, parsed.problems, doc.content.length) ?? all;
    let progress = false;
    for (const path of targets) {
      if (!forced.has(path)) {
        forced.add(path);
        progress = true;
      }
    }
    if (!progress) break;
  }
  return { ok: false, problem: { code: 'INTERNAL_ERROR', message: 'The description couldn\'t be written as Markdown that reads back exactly.' } };
}



// ---------------------------------------------------------------------------------------------
// Blocks

function renderable(node: Node): boolean {
  return isSubsetBlock(node);
}

function isRenderedList(node: Node, path: string, state: State): boolean {
  const type = typeOf(node);
  return (type === 'bulletList' || type === 'orderedList') && renderable(node) && !state.forced.has(path);
}

function bareItem(item: Node, path: string, state: State): boolean {
  const children = contentOf(item);
  const only = children[0];
  return children.length === 1 && only !== undefined && isEmptyParagraph(only) && isSubsetBlock(only) && !state.forced.has(`${path}.0`);
}

function renderChildren(children: readonly Node[], container: Container, prefix: string, state: State): string {
  let out = '';
  let prevListType = '';
  let prevVariant = false;
  let prevPlainParagraph = false;
  for (let i = 0; i < children.length; i++) {
    const node = children[i] as Node;
    const path = `${prefix}${i}`;
    const type = typeOf(node);
    const list = isRenderedList(node, path, state);
    const variant: boolean = list && prevListType === type ? !prevVariant : false;
    const md = renderBlock(node, container, path, state, variant);
    if (i > 0) {
      const firstItem = contentOf(node)[0];
      const tight =
        container === 'listItem' &&
        prevPlainParagraph &&
        list &&
        (type === 'bulletList' || (attr(node, 'order') ?? 1) === 1) &&
        firstItem !== undefined &&
        !bareItem(firstItem, `${path}.0`, state);
      out += tight ? '\n' : '\n\n';
    }
    out += md;
    prevListType = list ? type : '';
    prevVariant = variant;
    // A paragraph that is only line breaks is written as "<br>", which starts an HTML block that runs
    // to the next blank line. A list written right under it would be swallowed, so it needs the blank line.
    prevPlainParagraph = type === 'paragraph' && renderable(node) && !state.forced.has(path) && !md.startsWith('<br>');
  }
  return out;
}

function indentLines(text: string, first: string, rest: string): string {
  return text
    .split('\n')
    .map((line, i) => (i === 0 ? first + line : line === '' ? '' : rest + line))
    .join('\n');
}

function renderBlock(node: Node, container: Container, path: string, state: State, variant: boolean): string {
  if (state.forced.has(path) || !renderable(node)) return blockToken(node, container, state);
  switch (typeOf(node)) {
    case 'paragraph':
      if (isEmptyParagraph(node)) return '<br>';
      return renderInline(contentOf(node), false, container, state);
    case 'heading': {
      const level = attr(node, 'level') as number;
      const content = contentOf(node);
      const hashes = '#'.repeat(level);
      return content.length === 0 ? hashes : `${hashes} ${renderInline(content, true, container, state)}`;
    }
    case 'bulletList':
    case 'orderedList':
      return renderList(node, path, state, variant);
    case 'blockquote':
      return renderChildren(contentOf(node), 'blockquote', `${path}.`, state)
        .split('\n')
        .map((line) => (line === '' ? '>' : `> ${line}`))
        .join('\n');
    case 'codeBlock':
      return renderCode(node);
    case 'rule':
      return '---';
    default:
      return blockToken(node, container, state);
  }
}

function longestRun(text: string, ch: string): number {
  let longest = 0;
  let run = 0;
  for (const c of text) {
    run = c === ch ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

function blockToken(node: Node, container: Container, state: State): string {
  const preview = blockPreview(node);
  const entry = state.token(blockKind(node), true, [node], preview, container);
  state.lockedBlocks.add(node);
  const fence = '`'.repeat(Math.max(3, longestRun(preview, '`') + 1));
  return preview === '' ? `${fence}locked:${entry.id}\n${fence}` : `${fence}locked:${entry.id}\n${preview}\n${fence}`;
}

function renderList(node: Node, path: string, state: State, variant: boolean): string {
  const ordered = typeOf(node) === 'orderedList';
  const start = ordered ? ((attr(node, 'order') as number | null | undefined) ?? 1) : 0;
  const items = contentOf(node);
  const lines: string[] = [];
  items.forEach((item, k) => {
    const marker = ordered ? `${start + k}${variant ? ')' : '.'}` : variant ? '*' : '-';
    const itemPath = `${path}.${k}`;
    if (bareItem(item, itemPath, state)) {
      lines.push(marker);
      return;
    }
    const body = renderChildren(contentOf(item), 'listItem', `${itemPath}.`, state);
    lines.push(indentLines(body, `${marker} `, ' '.repeat(marker.length + 1)));
  });
  return lines.join('\n');
}

function renderCode(node: Node): string {
  const text = contentOf(node)
    .map((child) => textOf(child))
    .join('');
  const languageValue = attr(node, 'language');
  const language = typeof languageValue === 'string' ? languageValue : '';
  const fenceChar = language.includes('`') ? '~' : '`';
  const fence = fenceChar.repeat(Math.max(3, longestRun(text, fenceChar) + 1));
  return `${fence}${infoString(language)}\n${text === '' ? '' : `${text}\n`}${fence}`;
}

// ---------------------------------------------------------------------------------------------
// Inline

type Item = { kind: 'text'; text: string; marks: Mark[] } | { kind: 'break' } | { kind: 'token'; md: string };

function inlineToken(nodes: Node[], container: Container, state: State): string {
  const first = nodes[0] as Node;
  const isRun = typeOf(first) === 'text';
  const kind = isRun ? textRunKind(marksOf(first)) : inlineKind(first);
  const label = isRun ? runLabel(nodes.map((n) => textOf(n)).join('')) : inlineLabel(first);
  const entry = state.token(kind, false, nodes, label, container);
  return `[${escapeText(label, { lineStart: false, lineEnd: false, headingEnd: false })}](locked:${entry.id})`;
}

function renderInline(content: readonly Node[], heading: boolean, container: Container, state: State): string {
  // 1. Classify: subset text, hard breaks, and tokens (adjacent locked text with the same marks share one).
  const units: Unit[] = [];
  let i = 0;
  while (i < content.length) {
    const node = content[i] as Node;
    if (isSubsetText(node)) {
      units.push(...textUnits(textOf(node), cleanMarks(marksOf(node))));
      i++;
    } else if (isSubsetHardBreak(node)) {
      units.push(atomUnit('break', [node]));
      i++;
    } else if (typeOf(node) === 'text') {
      const key = unsupportedMarkKey(node);
      let j = i + 1;
      while (j < content.length) {
        const next = content[j] as Node;
        if (typeOf(next) !== 'text' || isSubsetText(next) || unsupportedMarkKey(next) !== key) break;
        j++;
      }
      units.push(atomUnit(inlineToken(content.slice(i, j) as Node[], container, state), []));
      i = j;
    } else {
      units.push(atomUnit(inlineToken([node], container, state), []));
      i++;
    }
  }
  // 2. Effective formatting, then back into items.
  const items: Item[] = [];
  for (const node of unitsToItems(effectiveUnits(units))) items.push(node);
  return emitInline(items, heading);
}

function unitsToItems(units: readonly Unit[]): Item[] {
  const items: Item[] = [];
  let i = 0;
  while (i < units.length) {
    const u = units[i] as Unit;
    if (u.kind === 'atom') {
      items.push(u.key === 'break' ? { kind: 'break' } : { kind: 'token', md: u.key });
      i++;
      continue;
    }
    const key = markSetKey(u.marks);
    let text = '';
    while (i < units.length) {
      const v = units[i] as Unit;
      if (v.kind !== 'char' || markSetKey(v.marks) !== key) break;
      text += v.ch;
      i++;
    }
    items.push({ kind: 'text', text, marks: u.marks });
  }
  return items;
}

function opener(mark: Mark): string {
  switch (markType(mark)) {
    case 'link':
      return '[';
    case 'strong':
      return '**';
    case 'em':
      return '*';
    case 'strike':
      return '~~';
    default:
      return '';
  }
}

function closer(mark: Mark): string {
  switch (markType(mark)) {
    case 'link': {
      const href = attr(mark, 'href');
      const title = attr(mark, 'title');
      const dest = linkDestination(typeof href === 'string' ? href : '');
      return typeof title === 'string' ? `](${dest} ${linkTitle(title)})` : `](${dest})`;
    }
    case 'strong':
      return '**';
    case 'em':
      return '*';
    case 'strike':
      return '~~';
    default:
      return '';
  }
}

/** One piece of a paragraph's Markdown. Emphasis and strikethrough pieces carry their delimiter character. */
interface Piece {
  kind: 'text' | 'code' | 'token' | 'break' | 'open' | 'close';
  md: string;
  delim?: '*' | '~';
}

function delimOf(mark: Mark): '*' | '~' | undefined {
  const type = markType(mark);
  if (type === 'strong' || type === 'em') return '*';
  if (type === 'strike') return '~';
  return undefined;
}

function openPiece(mark: Mark): Piece {
  const delim = delimOf(mark);
  return delim ? { kind: 'open', md: opener(mark), delim } : { kind: 'open', md: opener(mark) };
}

function closePiece(mark: Mark): Piece {
  const delim = delimOf(mark);
  return delim ? { kind: 'close', md: closer(mark), delim } : { kind: 'close', md: closer(mark) };
}

function emitInline(items: readonly Item[], heading: boolean): string {
  // The marks of each item, without `code` (a code span carries its own delimiters).
  const sets: Mark[][] = items.map((item) => (item.kind === 'text' ? item.marks.filter((m) => markType(m) !== 'code') : []));
  // For each item and mark: the last item of the consecutive run that carries the mark.
  const runEnd: Array<Map<string, number>> = items.map(() => new Map<string, number>());
  for (let k = items.length - 1; k >= 0; k--) {
    for (const mark of sets[k] as Mark[]) {
      const key = markKey(mark);
      const following = k + 1 < items.length ? (runEnd[k + 1] as Map<string, number>).get(key) : undefined;
      (runEnd[k] as Map<string, number>).set(key, following ?? k);
    }
  }
  const pieces: Piece[] = [];
  const open: Mark[] = [];
  const closeTo = (depth: number): void => {
    while (open.length > depth) pieces.push(closePiece(open.pop() as Mark));
  };
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx] as Item;
    if (item.kind === 'break') {
      closeTo(0);
      pieces.push({ kind: 'break', md: heading || idx === items.length - 1 ? '<br>' : '\\\n' });
      continue;
    }
    if (item.kind === 'token') {
      closeTo(0);
      pieces.push({ kind: 'token', md: item.md });
      continue;
    }
    // Keep the marks that are still wanted, close the rest, then open what is missing.
    // Marks that last longest open first, so they stay open across later items.
    const want = sets[idx] as Mark[];
    const wanted = new Set(want.map(markKey));
    let keep = 0;
    while (keep < open.length && wanted.has(markKey(open[keep] as Mark))) keep++;
    closeTo(keep);
    const kept = new Set(open.map(markKey));
    const ends = runEnd[idx] as Map<string, number>;
    const toOpen = want
      .filter((m) => !kept.has(markKey(m)))
      .sort(
        (a, b) =>
          (ends.get(markKey(b)) ?? 0) - (ends.get(markKey(a)) ?? 0) ||
          (MARK_RANK[markType(a)] ?? 9) - (MARK_RANK[markType(b)] ?? 9),
      );
    for (const mark of toOpen) {
      pieces.push(openPiece(mark));
      open.push(mark);
    }
    const next = items[idx + 1];
    const last = pieces[pieces.length - 1];
    const lineStart = last === undefined || last.kind === 'break';
    const lineEnd = (next === undefined || next.kind === 'break') && open.length === 0;
    if (hasMark(item.marks, 'code')) {
      pieces.push({ kind: 'code', md: codeSpan(item.text) });
    } else {
      pieces.push({
        kind: 'text',
        md: escapeText(item.text, { lineStart, lineEnd, headingEnd: heading && next === undefined && open.length === 0 }),
      });
    }
  }
  closeTo(0);
  fixFlanking(pieces);
  return pieces.map((p) => p.md).join('');
}

// CommonMark lets a delimiter run open or close emphasis only if it is left- or right-flanking,
// which depends on the characters around the run. Where the formatted text starts or ends with
// punctuation and a letter touches the run from outside, the letter is written as a character
// reference, which counts as punctuation, so the run works as intended.

const MD_WHITESPACE = /^\s$/u;
const MD_PUNCTUATION = /^[\p{P}\p{S}]$/u;

/**
 * W: whitespace or a line edge. P: punctuation or a symbol. L: anything else.
 * A: a symbol outside the BMP (an emoji). The CommonMark spec calls it punctuation, but micromark
 * reads it one UTF-16 code unit at a time and sees a letter. A decides both ways, so the output
 * works in either reading.
 */
type Side = 'W' | 'P' | 'L' | 'A';

function sideOf(ch: string | undefined): Side {
  if (ch === undefined || MD_WHITESPACE.test(ch)) return 'W';
  if (!MD_PUNCTUATION.test(ch)) return 'L';
  return ch.length === 1 ? 'P' : 'A';
}

function firstChar(text: string): string | undefined {
  const cp = text.codePointAt(0);
  return cp === undefined ? undefined : String.fromCodePoint(cp);
}

function lastChar(text: string): string | undefined {
  if (text === '') return undefined;
  const tail = text.charCodeAt(text.length - 1);
  if (tail >= 0xdc00 && tail <= 0xdfff && text.length >= 2) {
    const head = text.charCodeAt(text.length - 2);
    if (head >= 0xd800 && head <= 0xdbff) return text.slice(-2);
  }
  return text.slice(-1);
}

function toReference(ch: string): string {
  return `&#${ch.codePointAt(0) ?? 0};`;
}

/** Writes the first or last character of a text piece as a numeric reference. Returns false if it can't. */
function convertEdge(piece: Piece | undefined, edge: 'first' | 'last'): boolean {
  if (!piece || piece.kind !== 'text') return false;
  const ch = edge === 'first' ? firstChar(piece.md) : lastChar(piece.md);
  if (ch === undefined || (sideOf(ch) !== 'L' && sideOf(ch) !== 'A')) return false;
  piece.md = edge === 'first' ? toReference(ch) + piece.md.slice(ch.length) : piece.md.slice(0, piece.md.length - ch.length) + toReference(ch);
  return true;
}

/**
 * A run of delimiters (the pieces that write the same `*` or `~`, side by side) works only if
 * CommonMark sees it as left-flanking to open and right-flanking to close, which depends on the
 * characters around it. A character reference counts as punctuation, so writing a neighbouring
 * letter as one fixes a run without changing the text. Each fix can change a neighbouring run,
 * so this repeats until nothing changes. Every fix turns a letter into punctuation.
 */
function fixFlanking(pieces: Piece[]): void {
  // A fixed number of rounds keeps the time bounded. If a chain of fixes is longer than that, the
  // self-check finds the paragraph that still doesn't read back and locks it.
  for (let round = 0; round < 12; round++) {
    let changed = false;
    let k = 0;
    while (k < pieces.length) {
      const first = pieces[k] as Piece;
      if (first.delim === undefined) {
        k++;
        continue;
      }
      let end = k;
      while (end + 1 < pieces.length && (pieces[end + 1] as Piece).delim === first.delim) end++;
      const wantOpen = pieces.slice(k, end + 1).some((p) => p.kind === 'open');
      const wantClose = pieces.slice(k, end + 1).some((p) => p.kind === 'close');
      const before = pieces[k - 1];
      const after = pieces[end + 1];
      const prev = sideOf(before ? lastChar(before.md) : undefined);
      const next = sideOf(after ? firstChar(after.md) : undefined);
      // Left-flanking opens, right-flanking closes. Checked with an emoji as a letter and as punctuation.
      const works = (p: Side, n: Side): { open: boolean; close: boolean } => ({
        open: n !== 'W' && (n !== 'P' || p === 'W' || p === 'P'),
        close: p !== 'W' && (p !== 'P' || n === 'W' || n === 'P'),
      });
      const readings = (['P', 'L'] as const).map((as) =>
        works(prev === 'A' ? as : prev, next === 'A' ? as : next),
      );
      const openOk = !wantOpen || readings.every((r) => r.open);
      const closeOk = !wantClose || readings.every((r) => r.close);
      if (!openOk && convertEdge(before, 'last')) changed = true;
      if (!closeOk && convertEdge(after, 'first')) changed = true;
      k = end + 1;
    }
    if (!changed) break;
  }
  // A "!" right before something that starts with "[" would make an image.
  for (let i = 0; i + 1 < pieces.length; i++) {
    const piece = pieces[i] as Piece;
    const next = pieces[i + 1] as Piece;
    if (piece.kind === 'text' && piece.md.endsWith('!') && !piece.md.endsWith('\\!') && next.md.startsWith('[')) {
      piece.md = `${piece.md.slice(0, -1)}\\!`;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The self-check: compare the original blocks with what the Markdown reads back as.

function canonicalInline(nodes: readonly Node[], effective: boolean): string {
  let units = nodesToUnits(nodes, (node) => {
    if (isSubsetHardBreak(node)) return { key: 'hardBreak', take: 1 };
    if (typeOf(node) === 'text' && isSubsetText(node)) return null;
    return { key: `node:${canonicalJson(node)}`, take: 1 };
  }).map((u): Unit => (u.kind === 'char' ? { kind: 'char', ch: u.ch, marks: cleanMarks(u.marks) } : u));
  units = units.map((u): Unit => (u.kind === 'atom' && u.key === 'hardBreak' ? atomUnit('hardBreak', [{ type: 'hardBreak' }]) : u));
  if (effective) units = effectiveUnits(units);
  return canonicalJson(unitsToNodes(units, true));
}

/** Does the read-back block read the same as the original? */
function sameBlock(base: Node, plain: Node, state: State): boolean {
  const found: string[] = [];
  compareNode(base, plain, '', state, found);
  return found.length === 0;
}

/** Adds the path of every block that doesn't read back the same to `out`. */
function compareChildren(
  base: readonly Node[],
  plain: readonly Node[],
  prefix: string,
  containerPath: string | null,
  state: State,
  out: string[],
): void {
  if (base.length === plain.length) {
    for (let i = 0; i < base.length; i++) compareNode(base[i] as Node, plain[i] as Node, `${prefix}${i}`, state, out);
    return;
  }
  // The counts differ, so the read-back isn't lined up with the original.
  if (containerPath !== null) {
    out.push(containerPath);
    return;
  }
  if (base.length === 0) {
    out.push('');
    return;
  }
  const pairs = matchPairs(base, plain, (a, b) => sameBlock(a, b, state), 4_000);
  if (pairs === null || pairs.length >= base.length) {
    // Can't tell which block is responsible, so lock them all.
    for (let i = 0; i < base.length; i++) out.push(`${prefix}${i}`);
    return;
  }
  const matched = new Set(pairs.map(([i]) => i));
  for (let i = 0; i < base.length; i++) if (!matched.has(i)) out.push(`${prefix}${i}`);
}

function compareNode(base: Node, plain: Node, path: string, state: State, out: string[]): void {
  if (state.lockedBlocks.has(base)) {
    if (!jsonEqual(base, plain)) out.push(path);
    return;
  }
  const type = typeOf(base);
  if (type !== typeOf(plain)) {
    out.push(path);
    return;
  }
  switch (type) {
    case 'paragraph':
    case 'heading':
      if (type === 'heading' && attr(base, 'level') !== attr(plain, 'level')) out.push(path);
      else if (canonicalInline(contentOf(base), true) !== canonicalInline(contentOf(plain), false)) out.push(path);
      return;
    case 'codeBlock': {
      const text = (n: Node): string => contentOf(n).map((c) => textOf(c)).join('');
      const lang = (n: Node): string => {
        const value = attr(n, 'language');
        return typeof value === 'string' ? value : '';
      };
      if (text(base) !== text(plain) || lang(base) !== lang(plain)) out.push(path);
      return;
    }
    case 'rule':
      return;
    case 'bulletList':
    case 'orderedList': {
      if (type === 'orderedList' && ((attr(base, 'order') as number | null | undefined) ?? 1) !== ((attr(plain, 'order') as number | undefined) ?? 1)) {
        out.push(path);
        return;
      }
      const items = contentOf(base);
      const plainItems = contentOf(plain);
      if (items.length !== plainItems.length) {
        out.push(path);
        return;
      }
      for (let k = 0; k < items.length; k++) {
        compareChildren(contentOf(items[k] as Node), contentOf(plainItems[k] as Node), `${path}.${k}.`, path, state, out);
      }
      return;
    }
    case 'blockquote':
      compareChildren(contentOf(base), contentOf(plain), `${path}.`, path, state, out);
      return;
    default:
      out.push(path);
  }
}
