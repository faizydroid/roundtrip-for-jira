// Problems from the verdict, marked in the text (design 5.4, requirement 12.4).

import type { Reason } from '@roundtrip/core';
import type { Text } from '@codemirror/state';
import type { Diagnostic } from '@codemirror/lint';

/** Reasons that point into the edited text. A missing token points to the original, so it's only in the list. */
export function locatable(reason: Reason): boolean {
  return reason.line !== undefined && reason.code !== 'TOKEN_MISSING';
}

/** The offset of a 1-based line and column, clamped to the text. */
export function offsetOf(doc: Text, line: number, column = 1): number {
  const number = Math.max(1, Math.min(line, doc.lines));
  const target = doc.line(number);
  return Math.min(target.to, target.from + Math.max(0, column - 1));
}

/** One diagnostic per reason that has a place in the text, from its column to the end of that line. */
export function diagnosticsFor(doc: Text, reasons: readonly Reason[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const reason of reasons) {
    if (!locatable(reason)) continue;
    const from = offsetOf(doc, reason.line as number, reason.column ?? 1);
    const end = doc.lineAt(from).to;
    out.push({ from, to: Math.max(from, end), severity: 'error', message: reason.message, source: reason.code });
  }
  return out;
}
