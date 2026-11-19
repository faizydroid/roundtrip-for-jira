// The tokens in the editor's text (design 5.2).
//
// Tokens are found with the core library's own Markdown parser, so the editor sees exactly what the
// guard sees. Reading takes up to about 70 ms at Jira's size limit, so it isn't done on every keystroke:
// between scans, the known ranges are mapped through each change, which keeps them exact for any edit
// that the protection lets through. A scan runs shortly after the user stops typing.
//
// What the editor finds only affects how text is shown and protected. The guard decides every
// verdict (requirement 12.9).

import { findTokens as coreFindTokens } from '@roundtrip/core';
import { StateEffect, StateField, type ChangeDesc, type Text } from '@codemirror/state';

export interface TokenRange {
  /** Like "mention/1". */
  id: string;
  /** Like "mention". */
  kind: string;
  block: boolean;
  /** For an inline token, its label. For a block token, the first preview line. */
  label: string;
  /** The rest of a block token's preview, for its card. */
  preview: string[];
  /** Offsets in the text: [from, to). */
  from: number;
  to: number;
  /** The 1-based line the token starts on, as of the last scan. */
  line: number;
}

/** Every token in the text, in order. */
export function findTokens(text: string): TokenRange[] {
  return coreFindTokens(text).map((token) => {
    if (!token.block) {
      return { id: token.id, kind: token.kind, block: false, label: token.text, preview: [], from: token.start, to: token.end, line: token.line };
    }
    const lines = token.text.split('\n');
    return {
      id: token.id,
      kind: token.kind,
      block: true,
      label: lines[0] ?? '',
      preview: lines.slice(1),
      from: token.start,
      to: token.end,
      line: token.line,
    };
  });
}

/** Moves token ranges through a change. A token that the change touched inside is dropped until the next scan. */
export function mapTokens(tokens: readonly TokenRange[], changes: ChangeDesc): TokenRange[] {
  const out: TokenRange[] = [];
  for (const token of tokens) {
    let touched = false;
    changes.iterChangedRanges((fromA, toA) => {
      if (fromA < token.to && toA > token.from) touched = true;
    });
    if (touched) continue;
    const from = changes.mapPos(token.from, 1);
    const to = changes.mapPos(token.to, -1);
    if (to > from) out.push({ ...token, from, to });
  }
  return out;
}

/** Replaces the known tokens with a fresh scan of the given text. */
export const setTokens = StateEffect.define<{ tokens: readonly TokenRange[]; length: number }>();

/** The tokens in the current text: mapped through each change, and replaced by each scan. */
export const tokenField = StateField.define<readonly TokenRange[]>({
  create: (state) => findTokens(state.doc.toString()),
  update: (tokens, tr) => {
    let next = tr.docChanged ? mapTokens(tokens, tr.changes) : tokens;
    for (const effect of tr.effects) {
      // A scan of an older text is ignored. The next scan replaces it.
      if (effect.is(setTokens) && effect.value.length === tr.newDoc.length) next = effect.value.tokens;
    }
    return next;
  },
});

/** The token at a position, if any. */
export function tokenAt(tokens: readonly TokenRange[], pos: number): TokenRange | undefined {
  return tokens.find((token) => pos >= token.from && pos < token.to);
}

/** The line and column (both 1-based) of an offset. */
export function lineColumn(doc: Text, pos: number): { line: number; column: number } {
  const line = doc.lineAt(Math.max(0, Math.min(pos, doc.length)));
  return { line: line.number, column: pos - line.from + 1 };
}
