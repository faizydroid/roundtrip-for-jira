// Public API of @roundtrip/core (design section 2).

import { analyze, checkEdit, type CheckOptions, type Reason, type Stats, type Verdict } from './guard.ts';
import { diffText, foldDiff, lineDiff as diffWithCost, type DiffLine, type FoldedItem } from './diff.ts';
import { resolveLimits, DEFAULT_LIMITS, type Limits } from './limits.ts';
import type { Doc } from './model.ts';
import { readMarkdown, type Problem } from './parse.ts';
import { loadDocument, fingerprintOf, renderDocument, type LockedInfo } from './render.ts';

export { checkEdit, DEFAULT_LIMITS, diffText, foldDiff };
export type { CheckOptions, DiffLine, Doc, FoldedItem, Limits, LockedInfo, Problem, Reason, Stats, Verdict };
export { samples, type Sample } from './samples/index.ts';

/** Line diff between two texts, as the guard computes it for verdicts. */
export function lineDiff(oldText: string, newText: string): DiffLine[] {
  return diffWithCost(oldText, newText, DEFAULT_LIMITS.maxBlockDiffCost);
}

export interface Options {
  limits?: Partial<Limits>;
}

export type MarkdownResult =
  | { ok: true; markdown: string; locked: LockedInfo[]; fingerprint: string }
  | { ok: false; error: Problem };

/** ADF to Markdown, with a token for every locked node (requirements 1 and 2). */
export function toMarkdown(adf: unknown, options?: Options): MarkdownResult {
  try {
    const rendered = renderDocument(adf, resolveLimits(options?.limits));
    if (!rendered.ok) return { ok: false, error: rendered.problem };
    const { markdown, locked, fingerprint } = rendered.value;
    return { ok: true, markdown, locked, fingerprint };
  } catch {
    return { ok: false, error: { code: 'INTERNAL_ERROR', message: 'The description couldn\'t be turned into Markdown.' } };
  }
}

export interface AdfOptions extends Options {
  /** Keep the base document's JSON for the parts the edit didn't change (default true). */
  keepUnchanged?: boolean;
}

export type AdfResult = { ok: true; document: Doc; problems: [] } | { ok: false; problems: Problem[] };

/** Markdown back to ADF, against the document it was rendered from (requirement 3). */
export function toAdf(markdown: string, base: unknown, options?: AdfOptions): AdfResult {
  try {
    if (typeof markdown !== 'string') return { ok: false, problems: [{ code: 'INPUT_INVALID', message: 'The Markdown must be a string.' }] };
    const limits = resolveLimits(options?.limits);
    const rendered = renderDocument(base, limits);
    if (!rendered.ok) return { ok: false, problems: [rendered.problem] };
    const analysis = analyze(rendered.value, markdown, limits, options?.keepUnchanged !== false);
    if (analysis.problems.length > 0 || !analysis.document) return { ok: false, problems: analysis.problems };
    return { ok: true, document: analysis.document, problems: [] };
  } catch {
    return { ok: false, problems: [{ code: 'INTERNAL_ERROR', message: 'The Markdown couldn\'t be turned into ADF.' }] };
  }
}

/** A token found in Markdown, as the guard reads it. */
export interface FoundToken {
  /** Like "mention/1". */
  id: string;
  kind: string;
  block: boolean;
  /** The label (inline) or the preview (block), as read. */
  text: string;
  /** Character offsets in the Markdown, after CRLF and CR are turned into LF. */
  start: number;
  end: number;
  line: number;
}

/**
 * Every token in some Markdown, found with the same parser the guard uses. For editors that show
 * tokens as chips. It never fails: Markdown it can't read gives an empty list.
 */
export function findTokens(markdown: string, options?: Options): FoundToken[] {
  try {
    if (typeof markdown !== 'string') return [];
    const limits = resolveLimits(options?.limits);
    if (markdown.length > limits.maxMarkdownChars) return [];
    const parsed = readMarkdown(markdown, limits.maxDepth);
    return parsed.tokens
      .map((token) => ({
        id: token.id,
        kind: token.kind,
        block: token.block,
        text: token.text,
        start: token.position.start,
        end: token.position.end,
        line: token.position.line,
      }))
      .sort((a, b) => a.start - b.start);
  } catch {
    return [];
  }
}

/** The fingerprint of a document, or null if it isn't a valid ADF document. */
export function fingerprint(adf: unknown, options?: Options): string | null {
  try {
    const loaded = loadDocument(adf, resolveLimits(options?.limits));
    return loaded.ok ? fingerprintOf(loaded.doc) : null;
  } catch {
    return null;
  }
}
