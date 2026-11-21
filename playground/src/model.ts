// The page's states and transitions (design 3), as plain functions over plain data, with no UI
// imports, so the offline tests check every transition. The page keeps the state in a React reducer.

import { checkEdit, samples, toMarkdown, type FoldedItem, type Reason, type Stats } from '@roundtrip/core';
import { adfChanges } from './adf.ts';

export type DescriptionSource = { kind: 'sample'; key: string } | { kind: 'pasted' };

export interface Description {
  source: DescriptionSource;
  title: string;
  /** The document as it was opened, for Reset. */
  original: unknown;
}

/** The stored document (glossary): what the page holds, as Jira would store it. */
export interface Stored {
  doc: unknown;
  markdown: string;
  fingerprint: string;
}

export interface SaveRecord {
  before: unknown;
  after: unknown;
  stats: Stats;
  /** The folded diff of the document's JSON (design 4). */
  changes: FoldedItem[];
}

export type Outcome = { kind: 'saved'; stats: Stats } | { kind: 'no-change' } | { kind: 'refused'; reasons: Reason[] };

export interface State {
  description: Description;
  stored: Stored;
  /** The editor's text. */
  text: string;
  /** The editor is created again when this changes: after opening a description, and after a save. */
  generation: number;
  /** Saves since the description was opened. */
  saves: number;
  lastSave: SaveRecord | null;
  /** What the last save did. It goes away at the next edit. */
  outcome: Outcome | null;
  /** The last pasted description, kept in memory only, so it can be picked again. */
  pasted: Description | null;
}

export type Action =
  | { type: 'opened'; description: Description; stored: Stored }
  | { type: 'edited'; text: string }
  | { type: 'save' }
  | { type: 'reset' };

export const SAMPLE_KEYS: readonly string[] = Object.keys(samples);
export const FIRST_SAMPLE = 'imageInList';

/** A document as the stored document, or why the core library can't read it (requirement 5.2). */
export function prepare(doc: unknown): { ok: true; stored: Stored } | { ok: false; message: string } {
  const copy = doc === undefined ? null : structuredClone(doc);
  const rendered = toMarkdown(copy);
  if (!rendered.ok) return { ok: false, message: rendered.error.message };
  return { ok: true, stored: { doc: copy, markdown: rendered.markdown, fingerprint: rendered.fingerprint } };
}

export function sampleDescription(key: string): Description | null {
  const sample = samples[key];
  return sample ? { source: { kind: 'sample', key }, title: sample.title, original: sample.document } : null;
}

export function pastedDescription(doc: unknown, issueKey: string | null): Description {
  return { source: { kind: 'pasted' }, title: issueKey ? `Your description (${issueKey})` : 'Your description', original: doc };
}

function opened(state: State | null, description: Description, stored: Stored): State {
  return {
    description,
    stored,
    text: stored.markdown,
    generation: (state?.generation ?? 0) + 1,
    saves: 0,
    lastSave: null,
    outcome: null,
    pasted: description.source.kind === 'pasted' ? description : state?.pasted ?? null,
  };
}

/** The page opens on the #311 case (requirement 2.2). */
export function initialState(): State {
  const description = sampleDescription(FIRST_SAMPLE) ?? pastedDescription(null, null);
  const prepared = prepare(description.original);
  const stored = prepared.ok ? prepared.stored : { doc: null, markdown: '', fingerprint: '' };
  return opened(null, description, stored);
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'opened':
      return opened(state, action.description, action.stored);

    case 'edited':
      if (action.text === state.text && state.outcome === null) return state;
      return { ...state, text: action.text, outcome: null };

    case 'save': {
      // The guard again, on the exact text, against the stored document (requirement 4.2).
      const verdict = checkEdit({ current: state.stored.doc, markdown: state.text, baseFingerprint: state.stored.fingerprint });
      if (verdict.status === 'refused') return { ...state, outcome: { kind: 'refused', reasons: verdict.reasons } };
      if (verdict.status === 'no-change') return { ...state, outcome: { kind: 'no-change' } };
      const prepared = prepare(verdict.document);
      if (!prepared.ok) {
        return { ...state, outcome: { kind: 'refused', reasons: [{ code: 'INTERNAL_ERROR', message: prepared.message }] } };
      }
      return {
        ...state,
        stored: prepared.stored,
        text: prepared.stored.markdown,
        generation: state.generation + 1,
        saves: state.saves + 1,
        lastSave: { before: state.stored.doc, after: prepared.stored.doc, stats: verdict.stats, changes: adfChanges(state.stored.doc, prepared.stored.doc) },
        outcome: { kind: 'saved', stats: verdict.stats },
      };
    }

    case 'reset': {
      const prepared = prepare(state.description.original);
      return prepared.ok ? opened(state, state.description, prepared.stored) : state;
    }
  }
}

/** Whether opening another description or resetting would discard something (requirement 2.5). */
export function hasChanges(state: State): boolean {
  return state.saves > 0 || state.text !== state.stored.markdown;
}

/** Save works only when the live verdict for the exact text allows it (requirement 4.1). */
export function canSave(liveStatus: 'allowed' | 'no-change' | 'refused' | null): boolean {
  return liveStatus === 'allowed';
}
