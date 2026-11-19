// The "Edit as Markdown" dialog (design 6): the editor on the left; the verdict, tabs and buttons on the right.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { invoke, showFlag, view } from '@forge/bridge';
import {
  DiffView,
  Editor,
  LockedList,
  ProblemList,
  VerdictPanel,
  debounce,
  liveVerdict,
  type EditorHandle,
  type LiveVerdict,
  type TokenRange,
} from '@roundtrip/editor';
import type { Reason } from '@roundtrip/core';
import type { ReadResult, SaveResult } from '../../../src/backend/outcomes.ts';
import { canSave, initialState, reduce } from './model.ts';

type Tab = 'changes' | 'locked' | 'problems';

export function Dialog() {
  const [state, dispatch] = useReducer(reduce, initialState);
  const [verdict, setVerdict] = useState<LiveVerdict | null>(null);
  const [tokens, setTokens] = useState<TokenRange[]>([]);
  const [checking, setChecking] = useState(false);
  const [chips, setChips] = useState(true);
  const [tab, setTab] = useState<Tab>('changes');
  const [blockedNote, setBlockedNote] = useState(false);
  const editor = useRef<EditorHandle | null>(null);

  const load = useCallback(async () => {
    dispatch({ type: 'load' });
    setVerdict(null);
    try {
      const result = (await invoke('load')) as ReadResult;
      dispatch({ type: 'loaded', result });
    } catch {
      // A failed first load can be the "Allow access" prompt. After allowing, Try again loads (design 6.4).
      dispatch({ type: 'loaded', result: { ok: false, code: 'LOAD_FAILED', message: "Roundtrip couldn't read the description. If Jira asked you to allow access, allow it, then select Try again." } });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The live check (design 5.7): 200 ms after the last keystroke. Near Jira's size limit the guard
  // itself takes about 100 ms in Chromium, so the verdict lands well within the 1 second of
  // requirement 3.2. The list of locked parts comes from the editor's own scan (onTokens), so the
  // Markdown isn't read twice.
  const runCheck = useMemo(
    () =>
      debounce((adf: unknown, fingerprint: string, text: string) => {
        setVerdict(liveVerdict(adf, fingerprint, text));
        setChecking(false);
      }, 200),
    [],
  );
  useEffect(() => () => runCheck.cancel(), [runCheck]);

  useEffect(() => {
    if (!state.issue || state.phase === 'loading') return;
    setChecking(true);
    runCheck.call(state.issue.adf, state.issue.fingerprint, state.text);
  }, [state.text, state.issue, state.phase, runCheck]);

  const onChange = useCallback((text: string) => {
    setBlockedNote(false);
    dispatch({ type: 'edited', text });
  }, []);

  const onBlocked = useCallback(() => {
    setBlockedNote(true);
  }, []);

  const onTokens = useCallback((found: readonly TokenRange[]) => {
    setTokens([...found]);
  }, []);

  const save = useCallback(async () => {
    if (!state.issue) return;
    dispatch({ type: 'save' });
    try {
      const result = (await invoke('save', { markdown: state.text, version: state.issue.version })) as SaveResult;
      dispatch({ type: 'saved', result });
      if (result.outcome === 'saved' && result.warnings.length === 0) {
        showFlag({ id: `roundtrip-saved-${Date.now()}`, title: 'Description saved', type: 'success', appearance: 'success', isAutoDismiss: true });
        try {
          await view.refresh();
        } catch {
          // Some hosts can't refresh. The issue updates when it's reloaded.
        }
        await view.close();
      }
    } catch {
      dispatch({ type: 'save-crashed' });
    }
  }, [state.issue, state.text]);

  const done = useCallback(async () => {
    try {
      await view.refresh();
    } catch {
      // As above.
    }
    await view.close();
  }, []);

  const goToReason = useCallback((reason: Reason) => {
    if (reason.line !== undefined) editor.current?.goTo(reason.line, reason.column ?? 1);
  }, []);

  const tokenLines = useMemo(() => new Map(tokens.map((t) => [t.id, t.line])), [tokens]);

  // A save's answer shows in place of the live verdict until the user edits again.
  const shownReasons: readonly Reason[] =
    (state.phase === 'refused' || state.phase === 'changed') && state.save ? state.save.reasons : verdict?.reasons ?? [];
  const problemCount = shownReasons.length;
  const saveEnabled = canSave(state, checking ? null : verdict?.status ?? null);

  if (state.phase === 'loading' && !state.issue) {
    return (
      <div className="rt-dialog rt-dialog-center" role="status">
        <span className="rt-spinner" aria-hidden="true" />
        <span>Reading the description</span>
      </div>
    );
  }

  if (state.phase === 'load-failed' || !state.issue) {
    return (
      <div className="rt-dialog rt-dialog-center">
        <div className="rt-message rt-message-warning" role="alert">
          <strong>Couldn't open the description</strong>
          <p>{state.message}</p>
        </div>
        <div className="rt-buttons">
          <button type="button" className="rt-button" onClick={() => void view.close()}>
            Close
          </button>
          <button type="button" className="rt-button rt-button-primary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const issue = state.issue;
  const readOnly = state.phase !== 'editing' && state.phase !== 'refused' && state.phase !== 'failed';

  return (
    <div className="rt-dialog">
      <header className="rt-header">
        <div className="rt-title">
          <h1>Edit description as Markdown</h1>
          <span className="rt-key">{issue.key}</span>
        </div>
        <label className="rt-toggle">
          <input type="checkbox" checked={!chips} onChange={(e) => setChips(!e.target.checked)} />
          <span>Show tokens as text</span>
        </label>
      </header>
      <p className="rt-hint">
        {state.phase === 'read-only'
          ? state.message
          : 'Locked parts show as chips. You can move them, but not change them.'}
        {blockedNote ? <span className="rt-hint-note"> Locked parts move as a whole: select all of one to cut or delete it.</span> : null}
      </p>

      <div className="rt-body">
        <div className="rt-editor-pane">
          <Editor
            key={state.generation}
            ref={editor}
            initialText={state.text}
            onChange={onChange}
            onBlocked={onBlocked}
            onTokens={onTokens}
            reasons={shownReasons}
            readOnly={readOnly || state.phase === 'read-only'}
            chips={chips}
            label={`Description of ${issue.key} as Markdown`}
          />
        </div>

        <div className="rt-side">
          {state.phase === 'changed' ? (
            <div className="rt-message rt-message-warning" role="alert">
              <strong>The description changed after you opened this dialog</strong>
              <p>Your text is still here. Copy it, then reload to edit the new version.</p>
              <button type="button" className="rt-button" onClick={() => void load()}>
                Reload
              </button>
            </div>
          ) : state.phase === 'failed' ? (
            <div className="rt-message rt-message-warning" role="alert">
              <strong>Not saved</strong>
              <p>{state.message}</p>
            </div>
          ) : state.phase === 'saved-with-warnings' && state.save ? (
            <div className="rt-message rt-message-warning" role="alert">
              <strong>{state.save.message}</strong>
              <ul>
                {state.save.warnings.map((warning, i) => (
                  <li key={i}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : state.phase === 'refused' && state.save ? (
            <VerdictPanel verdict={{ status: 'refused', reasons: state.save.reasons, stats: null, diff: state.save.diff ?? [] }} onSelectReason={goToReason} />
          ) : state.phase === 'read-only' ? null : (
            <VerdictPanel verdict={verdict} checking={checking && verdict === null} onSelectReason={goToReason} />
          )}

          <div className="rt-tabs" role="tablist" aria-label="Details">
            <button type="button" role="tab" aria-selected={tab === 'changes'} className="rt-tab" onClick={() => setTab('changes')}>
              Changes
            </button>
            <button type="button" role="tab" aria-selected={tab === 'locked'} className="rt-tab" onClick={() => setTab('locked')}>
              Locked parts ({tokens.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'problems'} className="rt-tab" onClick={() => setTab('problems')}>
              Problems ({problemCount})
            </button>
          </div>
          <div className="rt-tab-panel" role="tabpanel">
            {tab === 'changes' ? (
              <DiffView items={(state.phase === 'saved-with-warnings' ? state.save?.diff : verdict?.diff) ?? []} empty="No changes yet." />
            ) : tab === 'locked' ? (
              <LockedList tokens={tokens} lines={tokenLines} onSelect={(id) => editor.current?.goToToken(id)} />
            ) : (
              <ProblemList reasons={shownReasons} onSelect={goToReason} />
            )}
          </div>

          <div className="rt-buttons">
            {state.phase === 'saved-with-warnings' ? (
              <button type="button" className="rt-button rt-button-primary" onClick={() => void done()}>
                Done
              </button>
            ) : (
              <>
                <button type="button" className="rt-button" onClick={() => void view.close()}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="rt-button rt-button-primary"
                  disabled={!saveEnabled}
                  aria-disabled={!saveEnabled}
                  onClick={() => void save()}
                >
                  {state.phase === 'saving' ? <span className="rt-spinner rt-spinner-small" aria-hidden="true" /> : null}
                  {state.phase === 'saving' ? 'Saving' : 'Save'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
