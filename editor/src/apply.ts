// Changes the page makes to the text for the user, such as the playground's example edits
// (playground design 7). They go through the protection like typing, and one undo reverts them all.

import { isolateHistory } from '@codemirror/commands';
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';

export interface TextChange {
  /** Offsets in the current text, [from, to), with every line break as "\n". */
  from: number;
  to: number;
  insert: string;
}

/**
 * One transaction for `changes`, with the cursor at the end of the last one. Returns null if a change
 * is outside the text, or if two of them overlap.
 */
export function applyChangesSpec(state: EditorState, changes: readonly TextChange[]): TransactionSpec | null {
  if (changes.length === 0) return null;
  const sorted = [...changes].sort((a, b) => a.from - b.from || a.to - b.to);
  let end = 0;
  for (const change of sorted) {
    if (!Number.isInteger(change.from) || !Number.isInteger(change.to)) return null;
    if (change.from < end || change.to < change.from || change.to > state.doc.length) return null;
    end = change.to;
  }
  const set = state.changes(sorted.map((change) => ({ from: change.from, to: change.to, insert: change.insert })));
  const last = sorted[sorted.length - 1] as TextChange;
  return {
    changes: set,
    selection: EditorSelection.cursor(set.mapPos(last.to, 1)),
    scrollIntoView: true,
    userEvent: 'input',
    annotations: isolateHistory.of('full'),
  };
}
