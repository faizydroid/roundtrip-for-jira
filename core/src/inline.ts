// Inline content as units (one per character, one per atom), effective formatting,
// and the per-character merge that keeps formatting the edit didn't touch (design 6 and 8).

import { canonicalJson, copyJson } from './json.ts';
import { INEXACT_MARKS, MARK_RANK, marksOf, textOf, typeOf, type Mark, type Node } from './model.ts';

export type Unit =
  | { kind: 'char'; ch: string; marks: Mark[] }
  | { kind: 'atom'; key: string; nodes: Node[] };

// The same set the Markdown reader (micromark) treats as whitespace when it decides
// whether an emphasis delimiter can open or close.
const WHITESPACE = /^\s$/u;

export function isWhitespace(ch: string): boolean {
  return WHITESPACE.test(ch);
}

export function markType(mark: Mark): string {
  return typeof mark['type'] === 'string' ? (mark['type'] as string) : '';
}

/** Identity of one mark, including its attributes (two links to different pages differ). */
export function markKey(mark: Mark): string {
  return markIdentity(mark);
}

/** A mark without an empty attrs object, so equal marks compare equal. */
function markIdentity(mark: Mark): string {
  const attrs = mark['attrs'];
  if (attrs && typeof attrs === 'object' && !Array.isArray(attrs) && Object.keys(attrs).length === 0) {
    return canonicalJson({ type: mark['type'] ?? null });
  }
  return canonicalJson(mark);
}

/** Marks with empty attrs objects dropped, for comparing and writing. */
export function cleanMarks(marks: readonly Mark[]): Mark[] {
  return marks.map((mark) => {
    const attrs = mark['attrs'];
    if (attrs && typeof attrs === 'object' && !Array.isArray(attrs) && Object.keys(attrs).length === 0) {
      return { type: mark['type'] ?? '' };
    }
    return mark;
  });
}

export function markSetKey(marks: readonly Mark[]): string {
  return marks.map(markIdentity).sort().join('|');
}

export function sortMarks(marks: readonly Mark[]): Mark[] {
  return [...marks].sort((a, b) => (MARK_RANK[markType(a)] ?? 9) - (MARK_RANK[markType(b)] ?? 9));
}

export function hasMark(marks: readonly Mark[], type: string): boolean {
  return marks.some((m) => markType(m) === type);
}

/** Splits text nodes into character units. Other nodes go through `atomOf`, which groups them into atoms. */
export function textUnits(text: string, marks: Mark[]): Unit[] {
  const units: Unit[] = [];
  for (const ch of text) units.push({ kind: 'char', ch, marks });
  return units;
}

export function atomUnit(key: string, nodes: Node[]): Unit {
  return { kind: 'atom', key, nodes };
}

export function unitsEqual(a: Unit, b: Unit): boolean {
  if (a.kind === 'atom' || b.kind === 'atom') return a.kind === 'atom' && b.kind === 'atom' && a.key === b.key;
  return a.ch === b.ch && markSetKey(a.marks) === markSetKey(b.marks);
}

/**
 * Effective formatting: a whitespace character keeps strong, em or strike only when the nearest
 * non-whitespace characters on both sides, between the same atoms, also have that mark.
 */
export function effectiveUnits(units: readonly Unit[]): Unit[] {
  const out: Unit[] = units.map((u) => (u.kind === 'char' ? { kind: 'char', ch: u.ch, marks: u.marks } : u));
  let start = 0;
  while (start < out.length) {
    let end = start;
    while (end < out.length && (out[end] as Unit).kind === 'char') end++;
    normalizeSegment(out, start, end);
    start = end + 1;
  }
  return out;
}

function normalizeSegment(units: Unit[], start: number, end: number): void {
  if (end - start === 0) return;
  const prev: number[] = new Array(end - start).fill(-1);
  const next: number[] = new Array(end - start).fill(-1);
  let last = -1;
  for (let i = start; i < end; i++) {
    prev[i - start] = last;
    const u = units[i] as Unit;
    if (u.kind === 'char' && !isWhitespace(u.ch)) last = i;
  }
  last = -1;
  for (let i = end - 1; i >= start; i--) {
    next[i - start] = last;
    const u = units[i] as Unit;
    if (u.kind === 'char' && !isWhitespace(u.ch)) last = i;
  }
  for (let i = start; i < end; i++) {
    const u = units[i] as Unit;
    if (u.kind !== 'char' || !isWhitespace(u.ch)) continue;
    const p = prev[i - start] as number;
    const n = next[i - start] as number;
    const keep = (type: string): boolean =>
      p >= 0 && n >= 0 && hasMark((units[p] as { marks: Mark[] }).marks, type) && hasMark((units[n] as { marks: Mark[] }).marks, type);
    const marks = u.marks.filter((m) => !INEXACT_MARKS.has(markType(m)) || keep(markType(m)));
    if (marks.length !== u.marks.length) units[i] = { kind: 'char', ch: u.ch, marks };
  }
}

/** Joins units back into inline nodes. Consecutive characters with the same marks become one text node. */
export function unitsToNodes(units: readonly Unit[], sort: boolean): Node[] {
  const out: Node[] = [];
  let i = 0;
  while (i < units.length) {
    const u = units[i] as Unit;
    if (u.kind === 'atom') {
      for (const node of u.nodes) out.push(copyJson(node));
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
    const node: Node = { type: 'text', text };
    if (u.marks.length > 0) node['marks'] = (sort ? sortMarks(u.marks) : u.marks).map((m) => copyJson(m));
    out.push(node);
  }
  return out;
}

/**
 * Units of inline nodes. `atomOf` returns null for a text node to split into characters,
 * or the atom's key and how many nodes it covers (a locked text run can cover several).
 */
export function nodesToUnits(
  nodes: readonly Node[],
  atomOf: (node: Node, index: number) => { key: string; take: number } | null,
): Unit[] {
  const units: Unit[] = [];
  let i = 0;
  while (i < nodes.length) {
    const node = nodes[i] as Node;
    const atom = atomOf(node, i);
    if (atom === null && typeOf(node) === 'text') {
      for (const u of textUnits(textOf(node), marksOf(node))) units.push(u);
      i++;
      continue;
    }
    const take = Math.max(1, atom ? atom.take : 1);
    units.push(atomUnit(atom ? atom.key : `node:${typeOf(node)}`, nodes.slice(i, i + take) as Node[]));
    i += take;
  }
  return units;
}
