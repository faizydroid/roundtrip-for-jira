// ADF access helpers, and the rules for what the library converts itself (the subset)
// and what it locks (design sections 3 and 4).

import { canonicalJson, hasOwn, isObject, type Json, type JsonObject } from './json.ts';

export type Node = JsonObject;
export type Mark = JsonObject;

export interface Doc extends JsonObject {
  type: 'doc';
  version: 1;
  content: Node[];
}

export function emptyDoc(): Doc {
  return { type: 'doc', version: 1, content: [] };
}

export function typeOf(node: Node): string {
  const t = node['type'];
  return typeof t === 'string' ? t : '';
}

export function contentOf(node: Node): Node[] {
  const c = hasOwn(node, 'content') ? node['content'] : undefined;
  return Array.isArray(c) ? (c.filter((item) => isObject(item)) as Node[]) : [];
}

export function attrsOf(node: Node | Mark): JsonObject {
  const a = hasOwn(node, 'attrs') ? node['attrs'] : undefined;
  return isObject(a) ? (a as JsonObject) : {};
}

export function marksOf(node: Node): Mark[] {
  const m = hasOwn(node, 'marks') ? node['marks'] : undefined;
  return Array.isArray(m) ? (m.filter((item) => isObject(item)) as Mark[]) : [];
}

export function textOf(node: Node): string {
  const t = hasOwn(node, 'text') ? node['text'] : undefined;
  return typeof t === 'string' ? t : '';
}

export function attr(node: Node | Mark, key: string): Json | undefined {
  const a = attrsOf(node);
  return hasOwn(a, key) ? a[key] : undefined;
}

/** Checks the shape every node must have: an object with a string type, content and marks arrays of objects. */
export function checkShape(value: Json, path: string, depth: number, maxDepth: number): string | null {
  if (!isObject(value)) return `${path} isn't an object`;
  const node = value as JsonObject;
  if (typeof node['type'] !== 'string' || node['type'] === '') return `${path} has no type`;
  if (depth > maxDepth) return `the document is nested more than ${maxDepth} levels deep (at ${path})`;
  if (hasOwn(node, 'content')) {
    const c = node['content'];
    if (!Array.isArray(c)) return `${path}.content isn't an array`;
    for (let i = 0; i < c.length; i++) {
      const problem = checkShape(c[i] as Json, `${path}.content[${i}]`, depth + 1, maxDepth);
      if (problem) return problem;
    }
  }
  if (hasOwn(node, 'marks')) {
    const m = node['marks'];
    if (!Array.isArray(m)) return `${path}.marks isn't an array`;
    for (let i = 0; i < m.length; i++) {
      const mark = m[i];
      if (!isObject(mark) || typeof mark['type'] !== 'string') return `${path}.marks[${i}] has no type`;
    }
  }
  if (hasOwn(node, 'text') && typeof node['text'] !== 'string') return `${path}.text isn't a string`;
  return null;
}

// ---------------------------------------------------------------------------------------------
// The subset

/** Attributes the Markdown doesn't show but the Parser keeps on edited blocks. */
export const CARRIED_ATTRS: Readonly<Record<string, readonly string[]>> = {
  paragraph: ['localId'],
  heading: ['localId'],
  bulletList: ['localId'],
  orderedList: ['localId'],
  listItem: ['localId'],
  blockquote: ['localId'],
  codeBlock: ['localId', 'uniqueId', 'wrap', 'hideLineNumbers'],
  rule: ['localId'],
  hardBreak: ['localId', 'text'],
};

/** Attributes the Markdown shows. */
const SHOWN_ATTRS: Readonly<Record<string, readonly string[]>> = {
  heading: ['level'],
  orderedList: ['order'],
  codeBlock: ['language'],
};

export const SUBSET_MARKS = new Set(['strong', 'em', 'strike', 'code', 'link']);
export const INEXACT_MARKS = new Set(['strong', 'em', 'strike']);

/** Marks are written and compared in this order (outermost first). */
export const MARK_RANK: Readonly<Record<string, number>> = { link: 0, strike: 1, strong: 2, em: 3, code: 4 };

function onlyKeys(object: JsonObject, allowed: readonly string[]): boolean {
  for (const key of Object.keys(object)) if (!allowed.includes(key)) return false;
  return true;
}

function noMarks(node: Node): boolean {
  if (!hasOwn(node, 'marks')) return true;
  const m = node['marks'];
  return Array.isArray(m) && m.length === 0;
}

function attrsAllowed(node: Node): boolean {
  if (!hasOwn(node, 'attrs')) return true;
  const a = node['attrs'];
  if (!isObject(a)) return false;
  const type = typeOf(node);
  const allowed = [...(CARRIED_ATTRS[type] ?? []), ...(SHOWN_ATTRS[type] ?? [])];
  return onlyKeys(a as JsonObject, allowed);
}

function isWholeNumber(value: Json | undefined, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Is this a valid subset mark (alone)? */
export function isSubsetMark(mark: Mark): boolean {
  const type = typeof mark['type'] === 'string' ? (mark['type'] as string) : '';
  if (!SUBSET_MARKS.has(type)) return false;
  if (type === 'link') {
    if (!onlyKeys(mark, ['type', 'attrs'])) return false;
    const a = mark['attrs'];
    if (!isObject(a)) return false;
    if (!onlyKeys(a as JsonObject, ['href', 'title'])) return false;
    if (typeof a['href'] !== 'string') return false;
    if (hasOwn(a, 'title') && typeof a['title'] !== 'string') return false;
    return true;
  }
  if (!onlyKeys(mark, ['type', 'attrs'])) return false;
  if (hasOwn(mark, 'attrs')) {
    const a = mark['attrs'];
    if (!isObject(a) || Object.keys(a).length > 0) return false;
  }
  return true;
}

/** A text node whose marks the Markdown can show. */
export function isSubsetText(node: Node): boolean {
  if (typeOf(node) !== 'text') return false;
  if (!onlyKeys(node, ['type', 'text', 'marks'])) return false;
  if (textOf(node) === '') return false;
  const marks = marksOf(node);
  const seen = new Set<string>();
  for (const mark of marks) {
    if (!isSubsetMark(mark)) return false;
    const t = mark['type'] as string;
    if (seen.has(t)) return false;
    seen.add(t);
  }
  if (seen.has('code')) {
    for (const t of seen) if (t !== 'code' && t !== 'link') return false;
  }
  return true;
}

export function isSubsetHardBreak(node: Node): boolean {
  if (typeOf(node) !== 'hardBreak') return false;
  if (!onlyKeys(node, ['type', 'attrs'])) return false;
  if (!attrsAllowed(node)) return false;
  const text = attr(node, 'text');
  return text === undefined || text === '\n';
}

/** Block-level check of a node's own fields. Children are classified separately. */
export function isSubsetBlock(node: Node): boolean {
  const type = typeOf(node);
  switch (type) {
    case 'paragraph':
      return onlyKeys(node, ['type', 'attrs', 'content', 'marks']) && noMarks(node) && attrsAllowed(node);
    case 'heading':
      return (
        onlyKeys(node, ['type', 'attrs', 'content', 'marks']) &&
        noMarks(node) &&
        attrsAllowed(node) &&
        isWholeNumber(attr(node, 'level'), 1, 6)
      );
    case 'bulletList':
    case 'orderedList': {
      if (!onlyKeys(node, ['type', 'attrs', 'content', 'marks']) || !noMarks(node) || !attrsAllowed(node)) return false;
      if (type === 'orderedList') {
        const order = attr(node, 'order');
        if (order !== undefined && order !== null && !isWholeNumber(order, 0, 999_999_999)) return false;
      }
      const items = node['content'];
      if (!Array.isArray(items) || items.length === 0) return false;
      for (const item of items) {
        if (!isObject(item)) return false;
        const li = item as Node;
        if (typeOf(li) !== 'listItem') return false;
        if (!onlyKeys(li, ['type', 'attrs', 'content', 'marks']) || !noMarks(li) || !attrsAllowed(li)) return false;
        if (contentOf(li).length === 0) return false;
      }
      return true;
    }
    case 'blockquote':
      return (
        onlyKeys(node, ['type', 'attrs', 'content', 'marks']) &&
        noMarks(node) &&
        attrsAllowed(node) &&
        contentOf(node).length > 0
      );
    case 'codeBlock': {
      if (!onlyKeys(node, ['type', 'attrs', 'content', 'marks']) || !noMarks(node) || !attrsAllowed(node)) return false;
      const language = attr(node, 'language');
      if (language !== undefined && language !== null && typeof language !== 'string') return false;
      for (const child of contentOf(node)) {
        if (typeOf(child) !== 'text' || !onlyKeys(child, ['type', 'text', 'marks']) || !noMarks(child)) return false;
        if (textOf(child) === '') return false;
      }
      return true;
    }
    case 'rule':
      return onlyKeys(node, ['type', 'attrs', 'marks']) && noMarks(node) && attrsAllowed(node);
    default:
      return false;
  }
}

export function isEmptyParagraph(node: Node): boolean {
  return typeOf(node) === 'paragraph' && contentOf(node).length === 0;
}

// ---------------------------------------------------------------------------------------------
// Token kinds

const BLOCK_KINDS: Readonly<Record<string, string>> = {
  mediaSingle: 'image',
  mediaGroup: 'files',
  panel: 'panel',
  expand: 'expand',
  nestedExpand: 'expand',
  table: 'table',
  taskList: 'tasks',
  decisionList: 'decisions',
  blockCard: 'card',
  embedCard: 'embed',
  extension: 'extension',
  bodiedExtension: 'extension',
  multiBodiedExtension: 'extension',
  layoutSection: 'layout',
  syncBlock: 'sync',
  bodiedSyncBlock: 'sync',
  paragraph: 'paragraph',
  heading: 'heading',
  bulletList: 'list',
  orderedList: 'list',
  blockquote: 'quote',
  codeBlock: 'code',
  rule: 'rule',
};

const INLINE_KINDS: Readonly<Record<string, string>> = {
  mention: 'mention',
  emoji: 'emoji',
  status: 'status',
  date: 'date',
  inlineCard: 'card',
  mediaInline: 'file',
  placeholder: 'placeholder',
  inlineExtension: 'extension',
  hardBreak: 'break',
};

export function blockKind(node: Node): string {
  return BLOCK_KINDS[typeOf(node)] ?? 'block';
}

export function inlineKind(node: Node): string {
  return INLINE_KINDS[typeOf(node)] ?? 'node';
}

/** Kind for a run of text with marks the Markdown can't show. */
export function textRunKind(marks: Mark[]): string {
  const kinds = new Set<string>();
  for (const mark of marks) {
    if (isSubsetMark(mark)) continue;
    const t = typeof mark['type'] === 'string' ? (mark['type'] as string) : '';
    if (t === 'underline') kinds.add('underline');
    else if (t === 'textColor') kinds.add('color');
    else if (t === 'backgroundColor') kinds.add('highlight');
    else if (t === 'subsup') kinds.add(attr(mark, 'type') === 'sup' ? 'sup' : 'sub');
    else if (t === 'annotation') kinds.add('comment');
    else kinds.add('format');
  }
  if (kinds.size === 1) return [...kinds][0] as string;
  return 'format';
}

/** The marks of a text node that the Markdown can't show, as a comparable key. */
export function unsupportedMarkKey(node: Node): string {
  const marks = marksOf(node).filter((m) => !isSubsetMark(m));
  if (marks.length === 0) return `invalid:${canonicalJson(marksOf(node))}`;
  return marks.map((m) => canonicalJson(m)).sort().join('|');
}
