// Default limits (design section 10). Callers may lower or raise them per call.
//
// Jira stores at most 32,767 characters of ADF JSON in a description. The Markdown of such a
// description is at most about twice as long as its JSON (the worst case is text made only of
// characters that need a backslash, two characters for one), and a paragraph of formatted runs has
// at most about 2,200 emphasis characters (each run costs 30 or more JSON characters). The defaults
// leave a margin above that, and refuse inputs that exist only to burn time.

export interface Limits {
  /** Longest ADF input accepted, as JSON characters. */
  maxAdfChars: number;
  /** Longest Markdown input accepted, in characters. */
  maxMarkdownChars: number;
  /** Deepest nesting of blocks accepted, in ADF and in Markdown. */
  maxDepth: number;
  /** Most tokens one document may have. */
  maxTokens: number;
  /** Longest result the Guard allows, as JSON characters (Jira's description limit). */
  maxResultChars: number;
  /** Diff cost limit for block lists and lines. */
  maxBlockDiffCost: number;
  /** Diff cost limit for the characters of one block. */
  maxInlineDiffCost: number;
  /**
   * Most `*`, `_` and `~` characters in the Markdown of an edit. The Markdown reader's emphasis
   * matching grows quadratically with their number in one paragraph (100,000 characters of
   * "*a*a*a..." took minutes), so edits with more are refused before they are read.
   */
  maxDelimiterChars: number;
  /** The same, within one run of lines between blank lines (a paragraph is never longer than that). */
  maxDelimiterCharsPerBlock: number;
}

export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  maxAdfChars: 65_536,
  maxMarkdownChars: 70_000,
  maxDepth: 48,
  maxTokens: 5_000,
  maxResultChars: 32_767,
  maxBlockDiffCost: 2_000,
  maxInlineDiffCost: 2_000,
  maxDelimiterChars: 6_000,
  maxDelimiterCharsPerBlock: 3_000,
});

export function resolveLimits(partial: Partial<Limits> | undefined): Limits {
  const out: Limits = { ...DEFAULT_LIMITS };
  if (partial) {
    for (const key of Object.keys(DEFAULT_LIMITS) as (keyof Limits)[]) {
      const value = partial[key];
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) out[key] = Math.floor(value);
    }
  }
  return out;
}
