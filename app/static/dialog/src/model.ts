// The dialog's states and transitions (design 6.2), as a plain reducer with no UI imports,
// so the offline tests check every transition.

import type { IssueView, ReadResult, SaveResult } from '../../../src/backend/outcomes.ts';

export type Phase = 'loading' | 'load-failed' | 'read-only' | 'editing' | 'saving' | 'refused' | 'changed' | 'failed' | 'saved' | 'saved-with-warnings';

export interface DialogState {
  phase: Phase;
  /** The issue as loaded. Its ADF is what the live check compares against. */
  issue: IssueView | null;
  /** The user's text. Kept through every refusal and failure (requirement 3.6). */
  text: string;
  /** Why loading failed, or what the last save said. */
  message: string;
  /** The last save's answer. */
  save: SaveResult | null;
  /** The editor is created again when this changes: after a load or a reload. */
  generation: number;
}

export type Action =
  | { type: 'load' }
  | { type: 'loaded'; result: ReadResult }
  | { type: 'edited'; text: string }
  | { type: 'save' }
  | { type: 'saved'; result: SaveResult }
  | { type: 'save-crashed' }
  | { type: 'dismiss' };

export const initialState: DialogState = { phase: 'loading', issue: null, text: '', message: '', save: null, generation: 0 };

export function reduce(state: DialogState, action: Action): DialogState {
  switch (action.type) {
    case 'load':
      return { ...state, phase: 'loading', message: '', save: null };

    case 'loaded': {
      if (!action.result.ok) return { ...state, phase: 'load-failed', issue: null, message: action.result.message };
      const issue = action.result.issue;
      return {
        phase: issue.canEdit ? 'editing' : 'read-only',
        issue,
        text: issue.markdown,
        message: issue.canEdit ? '' : 'You can view this issue but not edit it.',
        save: null,
        generation: state.generation + 1,
      };
    }

    case 'edited':
      if (state.phase !== 'editing' && state.phase !== 'refused' && state.phase !== 'failed') return state;
      return { ...state, text: action.text, phase: 'editing' };

    case 'save':
      if (state.phase !== 'editing') return state;
      return { ...state, phase: 'saving', message: '' };

    case 'saved': {
      if (state.phase !== 'saving') return state;
      const result = action.result;
      if (result.outcome === 'saved') {
        return { ...state, phase: result.warnings.length > 0 ? 'saved-with-warnings' : 'saved', save: result, message: result.message };
      }
      if (result.outcome === 'no-change') return { ...state, phase: 'editing', save: result, message: result.message };
      if (result.outcome === 'refused') {
        const stale = result.reasons.some((reason) => reason.code === 'STALE_BASE');
        return { ...state, phase: stale ? 'changed' : 'refused', save: result, message: result.message };
      }
      return { ...state, phase: 'failed', save: result, message: result.message };
    }

    case 'save-crashed':
      if (state.phase !== 'saving') return state;
      return {
        ...state,
        phase: 'failed',
        message: "Roundtrip couldn't confirm whether the save reached Jira. Look at the issue before you save again.",
      };

    case 'dismiss':
      if (state.phase === 'refused' || state.phase === 'failed') return { ...state, phase: 'editing' };
      return state;
  }
}

/** Whether Save works: only while editing, and only when the live verdict allows it (requirement 3.1). */
export function canSave(state: DialogState, liveStatus: 'allowed' | 'no-change' | 'refused' | null): boolean {
  return state.phase === 'editing' && liveStatus === 'allowed';
}
