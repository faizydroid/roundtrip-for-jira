// IR to ADF. Plain mode builds everything from the Markdown. Reconciled mode keeps the base
// document's JSON for what the edit didn't change (design section 8).

import { matchPairs } from './diff.ts';
import {
  effectiveUnits,
  hasMark,
  isWhitespace,
  markSetKey,
  nodesToUnits,
  unitsEqual,
  unitsToNodes,
  type Unit,
} from './inline.ts';
import { canonicalJson, copyJson, hasOwn, type JsonObject } from './json.ts';
import type { Limits } from './limits.ts';
import {
  CARRIED_ATTRS,
  INEXACT_MARKS,
  attr,
  attrsOf,
  contentOf,
  isSubsetHardBreak,
  isSubsetText,
  typeOf,
  type Mark,
  type Node,
} from './model.ts';
import { isPlaceholder, positionOf, type Problem } from './parse.ts';
import { allowedIn, containerName, type Container } from './schema.ts';

export interface TokenEntry {
  id: string;
  kind: string;
  block: boolean;
  /** The locked node, or the adjacent text nodes of one locked run. */
  nodes: Node[];
  /** The label (inline) or preview (block). */
  text: string;
  /** The kind of container the node sat in. */
  container: Container;
}

export interface BuildContext {
  table: Map<string, TokenEntry>;
  /** The first node of each token, by identity, for splitting base content into units. */
  tokenOfNode: WeakMap<object, TokenEntry>;
  limits: Limits;
  problems: Problem[];
  /** Blocks whose formatting couldn't be kept (requirement 6.5). */
  formattingLost: Node[];
}

function key(ir: Node): string {
  return canonicalJson(ir);
}

// ---------------------------------------------------------------------------------------------
// Plain mode

export function buildPlain(blocks: readonly Node[], ctx: BuildContext): Node[] {
  return plainChildren(blocks, 'doc', ctx);
}

function plainChildren(blocks: readonly Node[], container: Container, ctx: BuildContext): Node[] {
  const out: Node[] = [];
  for (const ir of blocks) {
    for (const node of plainBlock(ir, ctx)) {
      checkPlacement(node, ir, container, ctx);
      out.push(node);
    }
  }
  return out;
}

function resolveToken(ir: Node, ctx: BuildContext): Node[] {
  const entry = ctx.table.get(ir['id'] as string);
  if (!entry || entry.block !== (ir['block'] === true)) return [];
  return entry.nodes.map((n) => copyJson(n));
}

function plainBlock(ir: Node, ctx: BuildContext): Node[] {
  if (isPlaceholder(ir)) return resolveToken(ir, ctx);
  const type = typeOf(ir);
  switch (type) {
    case 'paragraph':
    case 'heading': {
      const node: Node = { type };
      if (hasOwn(ir, 'attrs')) node['attrs'] = copyJson(ir['attrs'] as JsonObject);
      node['content'] = plainInline(contentOf(ir), ctx);
      return [node];
    }
    case 'bulletList':
    case 'orderedList': {
      const node: Node = { type };
      if (hasOwn(ir, 'attrs')) node['attrs'] = copyJson(ir['attrs'] as JsonObject);
      node['content'] = contentOf(ir).map((item) => ({
        type: 'listItem',
        content: plainChildren(contentOf(item), 'listItem', ctx),
      }));
      return [node];
    }
    case 'blockquote':
      return [{ type, content: plainChildren(contentOf(ir), 'blockquote', ctx) }];
    default:
      return [copyJson(ir)];
  }
}

function irUnits(nodes: readonly Node[]): Unit[] {
  return nodesToUnits(nodes, (node) => {
    if (isPlaceholder(node)) return { key: `$token:${node['id'] as string}`, take: 1 };
    if (typeOf(node) === 'hardBreak') return { key: 'hardBreak', take: 1 };
    return null;
  });
}

/** Resolves token atoms to their locked nodes and hard breaks to plain hard breaks. */
function resolveUnits(units: Unit[], ctx: BuildContext): Unit[] {
  return units.map((u) => {
    if (u.kind !== 'atom') return u;
    if (u.key === 'hardBreak') return { kind: 'atom', key: u.key, nodes: [{ type: 'hardBreak' }] };
    if (u.key.startsWith('$token:')) {
      const entry = ctx.table.get(u.key.slice(7));
      const nodes = entry && !entry.block ? entry.nodes : [];
      return { kind: 'atom', key: u.key, nodes };
    }
    return u;
  });
}

function plainInline(nodes: readonly Node[], ctx: BuildContext): Node[] {
  return unitsToNodes(resolveUnits(irUnits(nodes), ctx), true);
}

// ---------------------------------------------------------------------------------------------
// Reconciled mode

export function buildReconciled(newBlocks: readonly Node[], base: readonly Node[], baseIr: readonly Node[], ctx: BuildContext): Node[] {
  return reconcile(base, baseIr, newBlocks, 'doc', ctx);
}

type Slot = Container | 'list';

function reconcile(base: readonly Node[], baseIr: readonly Node[], newIr: readonly Node[], slot: Slot, ctx: BuildContext): Node[] {
  const bKeys = baseIr.map(key);
  const nKeys = newIr.map(key);
  const pairs = matchPairs(bKeys, nKeys, (x, y) => x === y, ctx.limits.maxBlockDiffCost) ?? [];
  const result: Array<Node[] | undefined> = new Array(newIr.length);
  const usedBase = new Set<number>();
  // 1. Unchanged blocks keep the base JSON.
  for (const [i, j] of pairs) {
    if (i < base.length) {
      result[j] = [copyJson(base[i] as Node)];
      usedBase.add(i);
    }
  }
  // 2. Moved blocks keep the base JSON too.
  const pool = new Map<string, number[]>();
  for (let i = 0; i < baseIr.length && i < base.length; i++) {
    if (usedBase.has(i)) continue;
    const list = pool.get(bKeys[i] as string) ?? [];
    list.push(i);
    pool.set(bKeys[i] as string, list);
  }
  for (let j = 0; j < newIr.length; j++) {
    if (result[j]) continue;
    const list = pool.get(nKeys[j] as string);
    if (list && list.length > 0) {
      const i = list.shift() as number;
      usedBase.add(i);
      result[j] = [copyJson(base[i] as Node)];
    }
  }
  // 3. Changed blocks: pair the rest by type within each gap between unchanged blocks.
  const anchors: Array<[number, number]> = [[-1, -1], ...pairs, [base.length, newIr.length]];
  for (let a = 0; a + 1 < anchors.length; a++) {
    const [i0, j0] = anchors[a] as [number, number];
    const [i1, j1] = anchors[a + 1] as [number, number];
    for (let j = j0 + 1; j < j1; j++) {
      if (result[j]) continue;
      const ir = newIr[j] as Node;
      if (isPlaceholder(ir)) continue;
      for (let i = i0 + 1; i < i1 && i < base.length; i++) {
        if (usedBase.has(i)) continue;
        const b = base[i] as Node;
        const bir = baseIr[i] as Node;
        if (isPlaceholder(bir) || typeOf(b) !== typeOf(ir) || typeOf(bir) !== typeOf(ir)) continue;
        usedBase.add(i);
        result[j] = [rebuild(ir, b, bir, ctx)];
        break;
      }
    }
  }
  // 4. Everything else is new.
  const out: Node[] = [];
  for (let j = 0; j < newIr.length; j++) {
    const ir = newIr[j] as Node;
    let nodes = result[j];
    if (!nodes) {
      nodes = slot === 'list' ? [plainItem(ir, ctx)] : plainBlock(ir, ctx);
      if (slot !== 'list') for (const node of nodes) checkPlacement(node, ir, slot, ctx);
    }
    out.push(...nodes);
  }
  return out;
}

function plainItem(ir: Node, ctx: BuildContext): Node {
  return { type: 'listItem', content: plainChildren(contentOf(ir), 'listItem', ctx) };
}

function carriedAttrs(base: Node): JsonObject {
  const out: JsonObject = {};
  const allowed = CARRIED_ATTRS[typeOf(base)] ?? [];
  const attrs = attrsOf(base);
  for (const name of allowed) if (hasOwn(attrs, name)) out[name] = copyJson(attrs[name] ?? null);
  return out;
}

function withAttrs(node: Node, attrs: JsonObject, base: Node): Node {
  if (Object.keys(attrs).length > 0 || hasOwn(base, 'attrs')) node['attrs'] = attrs;
  return node;
}

function rebuild(ir: Node, base: Node, baseIr: Node, ctx: BuildContext): Node {
  const type = typeOf(ir);
  const attrs = carriedAttrs(base);
  switch (type) {
    case 'paragraph':
    case 'heading': {
      if (type === 'heading') attrs['level'] = attr(ir, 'level') ?? 1;
      const merged = mergeInline(contentOf(base), contentOf(baseIr), contentOf(ir), ctx);
      if (merged === null) {
        ctx.formattingLost.push(ir);
        return withAttrs({ type, content: plainInline(contentOf(ir), ctx) }, attrs, base);
      }
      return withAttrs({ type, content: merged }, attrs, base);
    }
    case 'bulletList':
    case 'orderedList': {
      if (type === 'orderedList') {
        const order = attr(ir, 'order') ?? 1;
        const baseOrder = attr(base, 'order');
        if (order === (baseOrder ?? 1)) {
          if (baseOrder !== undefined) attrs['order'] = copyJson(baseOrder);
        } else {
          attrs['order'] = order;
        }
      }
      const items = reconcile(contentOf(base), contentOf(baseIr), contentOf(ir), 'list', ctx);
      return withAttrs({ type, content: items }, attrs, base);
    }
    case 'listItem':
      return withAttrs({ type, content: reconcile(contentOf(base), contentOf(baseIr), contentOf(ir), 'listItem', ctx) }, attrs, base);
    case 'blockquote':
      return withAttrs(
        { type, content: reconcile(contentOf(base), contentOf(baseIr), contentOf(ir), 'blockquote', ctx) },
        attrs,
        base,
      );
    case 'codeBlock': {
      const language = attr(ir, 'language');
      const baseLanguage = attr(base, 'language');
      const effective = typeof baseLanguage === 'string' && baseLanguage !== '' ? baseLanguage : undefined;
      if (language === effective) {
        if (baseLanguage !== undefined) attrs['language'] = copyJson(baseLanguage);
      } else if (typeof language === 'string') {
        attrs['language'] = language;
      }
      return withAttrs({ type, content: contentOf(ir).map((c) => copyJson(c)) }, attrs, base);
    }
    default:
      return copyJson(base);
  }
}

// ---------------------------------------------------------------------------------------------
// The inline merge (requirement 6.4)

function baseUnits(nodes: readonly Node[], ctx: BuildContext): Unit[] {
  return nodesToUnits(nodes, (node) => {
    const entry = ctx.tokenOfNode.get(node);
    if (entry && !entry.block) return { key: `$token:${entry.id}`, take: entry.nodes.length };
    if (isSubsetHardBreak(node)) return { key: 'hardBreak', take: 1 };
    if (isSubsetText(node)) return null;
    return { key: `node:${typeOf(node)}`, take: 1 };
  });
}

function hasHiddenDetail(b: readonly Unit[], n: readonly Unit[]): boolean {
  for (let i = 0; i < b.length; i++) {
    const x = b[i] as Unit;
    const y = n[i] as Unit;
    if (x.kind === 'char' && y.kind === 'char' && markSetKey(x.marks) !== markSetKey(y.marks)) return true;
    if (x.kind === 'atom' && x.key === 'hardBreak' && canonicalJson(x.nodes[0]) !== '{"type":"hardBreak"}') return true;
  }
  return false;
}

function aligned(b: readonly Unit[], n: readonly Unit[]): boolean {
  if (b.length !== n.length) return false;
  for (let i = 0; i < b.length; i++) {
    const x = b[i] as Unit;
    const y = n[i] as Unit;
    if (x.kind !== y.kind) return false;
    if (x.kind === 'char' && y.kind === 'char' && x.ch !== y.ch) return false;
    if (x.kind === 'atom' && y.kind === 'atom' && x.key !== y.key) return false;
  }
  return true;
}

function marksAt(units: readonly Unit[], index: number): Mark[] {
  const u = units[index];
  return u !== undefined && u.kind === 'char' ? u.marks : [];
}

function neighbours(units: readonly Unit[]): { prev: number[]; next: number[] } {
  const prev: number[] = new Array(units.length).fill(-1);
  const next: number[] = new Array(units.length).fill(-1);
  let last = -1;
  for (let i = 0; i < units.length; i++) {
    const u = units[i] as Unit;
    if (u.kind === 'atom') last = -1;
    prev[i] = last;
    if (u.kind === 'char' && !isWhitespace(u.ch)) last = i;
  }
  last = -1;
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i] as Unit;
    if (u.kind === 'atom') last = -1;
    next[i] = last;
    if (u.kind === 'char' && !isWhitespace(u.ch)) last = i;
  }
  return { prev, next };
}

/** Returns merged inline nodes, or null when the base formatting can't be kept. */
export function mergeInline(base: readonly Node[], baseIr: readonly Node[], edited: readonly Node[], ctx: BuildContext): Node[] | null {
  const b = baseUnits(base, ctx);
  const n = irUnits(baseIr);
  const e = resolveUnits(irUnits(edited), ctx);
  if (!aligned(b, n)) return hasHiddenDetail(b, effectiveUnits(b)) ? null : unitsToNodes(e, true);
  if (!hasHiddenDetail(b, n)) return unitsToNodes(e, true);
  const pairs = matchPairs(n, e, unitsEqual, ctx.limits.maxInlineDiffCost);
  if (pairs === null) return null;
  const merged: Unit[] = e.slice();
  for (const [i, j] of pairs) merged[j] = b[i] as Unit;
  // A kept space takes the edit's formatting where the edit's Markdown sets it explicitly.
  const { prev, next } = neighbours(e);
  for (let j = 0; j < merged.length; j++) {
    const m = merged[j] as Unit;
    const x = e[j] as Unit;
    if (m.kind !== 'char' || x.kind !== 'char' || !isWhitespace(m.ch)) continue;
    if (markSetKey(m.marks) === markSetKey(x.marks)) continue;
    const p = prev[j] as number;
    const q = next[j] as number;
    let conflict = false;
    for (const type of INEXACT_MARKS) {
      const both = p >= 0 && q >= 0 && hasMark(marksAt(e, p), type) && hasMark(marksAt(e, q), type);
      if (both && hasMark(m.marks, type) !== hasMark(x.marks, type)) conflict = true;
    }
    if (conflict) merged[j] = x;
  }
  return unitsToNodes(merged, false);
}

// ---------------------------------------------------------------------------------------------
// Placement (requirements 3.5 and 5.7)

function checkPlacement(node: Node, ir: Node, container: Container, ctx: BuildContext): void {
  const type = typeOf(node);
  let origin: Container | null = null;
  if (isPlaceholder(ir)) origin = ctx.table.get(ir['id'] as string)?.container ?? null;
  if (allowedIn(type, container, origin)) return;
  const p = positionOf(ir);
  const where = containerName(container);
  if (isPlaceholder(ir)) {
    const id = ir['id'] as string;
    ctx.problems.push({
      code: 'TOKEN_PLACEMENT',
      message: `The locked ${ctx.table.get(id)?.kind ?? 'part'} (token ${id}) can't sit in ${where} in Jira. Move it back.`,
      tokenId: id,
      ...(p ? { line: p.line, column: p.column } : {}),
    });
  } else {
    ctx.problems.push({
      code: 'INVALID_STRUCTURE',
      message: `Jira doesn't allow a ${NAMES[type] ?? type} in ${where}. Move it out, or change it to a paragraph.`,
      ...(p ? { line: p.line, column: p.column } : {}),
    });
  }
}

const NAMES: Readonly<Record<string, string>> = {
  heading: 'heading',
  rule: 'horizontal rule',
  blockquote: 'quote',
  codeBlock: 'code block',
  paragraph: 'paragraph',
  bulletList: 'bullet list',
  orderedList: 'numbered list',
};
