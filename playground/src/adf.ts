// The ADF tab (design 4, requirement 4.3): the stored document as text, and what a save changed in it.

import { foldDiff, lineDiff, type FoldedItem, type Stats } from '@roundtrip/core';

/** The document as indented JSON. An empty description is null. */
export function adfText(doc: unknown): string {
  return JSON.stringify(doc ?? null, null, 2);
}

const KEY_ORDER = ['type', 'text', 'attrs', 'content', 'marks'];

function rank(key: string): number {
  const at = KEY_ORDER.indexOf(key);
  return at === -1 ? KEY_ORDER.length : at;
}

/**
 * The same JSON with each object's keys in a fixed order. A rebuilt block may write its keys in
 * another order than Jira did, which means nothing in JSON, so the diff compares this form.
 * Null-prototype objects keep a "__proto__" key as an ordinary key.
 */
export function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(record).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))) out[key] = ordered(record[key]);
  return out;
}

/**
 * The changed lines of the JSON, with 2 lines around each change, from the core library's own diff,
 * with keys in a fixed order. A block the edit didn't touch keeps its exact JSON, so it isn't among
 * the changed lines.
 */
export function adfChanges(before: unknown, after: unknown): FoldedItem[] {
  return foldDiff(lineDiff(JSON.stringify(ordered(before ?? null), null, 2), JSON.stringify(ordered(after ?? null), null, 2)), 2);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "1 block changed, 1 block kept exactly, 1 locked part kept." */
export function saveSummary(stats: Stats): string {
  const parts: string[] = [];
  if (stats.blocksChanged > 0) parts.push(`${plural(stats.blocksChanged, 'block')} changed`);
  if (stats.blocksAdded > 0) parts.push(`${plural(stats.blocksAdded, 'block')} added`);
  if (stats.blocksRemoved > 0) parts.push(`${plural(stats.blocksRemoved, 'block')} removed`);
  if (stats.blocksKept > 0) parts.push(`${plural(stats.blocksKept, 'block')} kept exactly`);
  if (stats.lockedKept > 0) parts.push(`${plural(stats.lockedKept, 'locked part')} kept`);
  return parts.length === 0 ? 'Nothing changed.' : `${parts.join(', ')}.`;
}
