// Compares what the app sent with what Jira stored (design 4.6, requirement 7.2).

import { foldDiff, lineDiff, toMarkdown, type FoldedItem, type LockedInfo } from '@roundtrip/core';

/**
 * Attributes Jira adds to the nodes it stores. Ignored when comparing. The list grows only from
 * measurements on a real site, and each addition gets a test.
 */
export const JIRA_ADDED_ATTRS: readonly string[] = ['localId'];

/** A deep copy without the attributes Jira adds. An `attrs` object left empty is dropped. */
export function withoutAddedAttrs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutAddedAttrs);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'attrs' && item !== null && typeof item === 'object' && !Array.isArray(item)) {
      const attrs: Record<string, unknown> = {};
      for (const [name, attr] of Object.entries(item)) {
        if (!JIRA_ADDED_ATTRS.includes(name)) attrs[name] = withoutAddedAttrs(attr);
      }
      if (Object.keys(attrs).length > 0) out[key] = attrs;
      continue;
    }
    out[key] = withoutAddedAttrs(item);
  }
  return out;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
}

export interface ReadbackReport {
  same: boolean;
  warnings: string[];
  /** The Markdown diff from what was sent to what Jira stored, when they differ. */
  diff?: FoldedItem[];
}

function lockedKey(part: LockedInfo): string {
  return `${part.kind}\u0000${part.label}`;
}

export function compareReadback(sent: unknown, stored: unknown): ReadbackReport {
  if (canonical(withoutAddedAttrs(sent)) === canonical(withoutAddedAttrs(stored ?? null))) {
    return { same: true, warnings: [] };
  }
  const warnings: string[] = [];
  const before = toMarkdown(sent);
  const after = toMarkdown(stored ?? null);
  if (!before.ok || !after.ok) {
    warnings.push("The save happened, but Jira stored a description that Roundtrip can't read back as Markdown. Check the issue.");
    return { same: false, warnings };
  }
  // Locked parts Jira didn't keep come first, because they're the loss that matters.
  const remaining = new Map<string, number>();
  for (const part of after.locked) remaining.set(lockedKey(part), (remaining.get(lockedKey(part)) ?? 0) + 1);
  for (const part of before.locked) {
    const left = remaining.get(lockedKey(part)) ?? 0;
    if (left > 0) {
      remaining.set(lockedKey(part), left - 1);
      continue;
    }
    warnings.push(
      `The save happened, but Jira didn't keep the ${part.kind} "${part.label}". The previous description is in the issue's history.`,
    );
  }
  if (before.markdown !== after.markdown) {
    warnings.push('The save happened, but Jira stored something different from what was sent. The changes below show the difference.');
    return { same: false, warnings, diff: foldDiff(lineDiff(before.markdown, after.markdown)) };
  }
  if (warnings.length === 0) {
    warnings.push("The save happened. Jira changed some hidden details, such as attributes, that the Markdown doesn't show.");
  }
  return { same: false, warnings };
}
