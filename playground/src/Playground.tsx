// The playground (design 2): the description picker and the paste panel; the editor and the example
// edits on the left; the verdict, Save and four tabs on the right; then why this exists.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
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
import { samples, type Reason } from '@roundtrip/core';
import { adfText, saveSummary } from './adf.ts';
import { builtWithKiro, links, reasons, sameCode, type Claim, type Links, type Source } from './content.ts';
import { EXAMPLES, NO_TOKENS, type Example } from './examples.ts';
import { SAMPLE_KEYS, canSave, hasChanges, initialState, pastedDescription, prepare, reduce, sampleDescription, type Description, type SaveRecord } from './model.ts';
import { readPasted } from './paste.ts';

type Tab = 'changes' | 'locked' | 'problems' | 'adf';
const TABS: readonly Tab[] = ['changes', 'locked', 'problems', 'adf'];
const DISCARD = 'Discard your changes to this description?';
const REPO: Links | null = __REPO_URL__ ? links(__REPO_URL__) : null;

function SourceLink({ source }: { source: Source }) {
  if (source.href) {
    return (
      <a href={source.href} target="_blank" rel="noopener noreferrer">
        {source.label}
      </a>
    );
  }
  return (
    <span>
      {source.label}
      {source.path ? (
        <>
          {' '}
          (<code>{source.path}</code> in the repo)
        </>
      ) : null}
    </span>
  );
}

/** A claim's sources, after its text (requirement 9.3). */
function Sources({ claim }: { claim: Claim }) {
  return (
    <span className="pg-sources">
      {claim.sources.map((source, i) => (
        <span key={i}>
          {i > 0 ? ' · ' : ''}
          <SourceLink source={source} />
        </span>
      ))}
    </span>
  );
}

function AdfPanel({ stored, lastSave }: { stored: unknown; lastSave: SaveRecord | null }) {
  if (!lastSave) {
    return (
      <div className="pg-adf">
        <p className="pg-muted">Save an edit to see what changes in Jira's own format. This is the stored document now:</p>
        <pre className="pg-json">{adfText(stored)}</pre>
      </div>
    );
  }
  return (
    <div className="pg-adf">
      <h3>What the Jira app would write</h3>
      <p>{saveSummary(lastSave.stats)} Jira would get this document as the issue's description, through its REST API.</p>
      <DiffView items={lastSave.changes} empty="No changes." />
      <p className="pg-muted pg-adf-note">The changes list each object's keys in a fixed order, so keys that only moved don't show as changes.</p>
      <h3>The whole document</h3>
      <pre className="pg-json">{adfText(stored)}</pre>
    </div>
  );
}

export function Playground() {
  const [state, dispatch] = useReducer(reduce, undefined, initialState);
  const [verdict, setVerdict] = useState<LiveVerdict | null>(null);
  const [checking, setChecking] = useState(true);
  const [tokens, setTokens] = useState<TokenRange[]>([]);
  const [chips, setChips] = useState(true);
  const [tab, setTab] = useState<Tab>('changes');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const editor = useRef<EditorHandle | null>(null);
  const savedMessage = useRef<HTMLElement | null>(null);
  const pasteBox = useRef<HTMLTextAreaElement | null>(null);

  // The live check: 200 ms after the last keystroke, against the stored document (requirement 3.2).
  const runCheck = useMemo(
    () =>
      debounce((doc: unknown, fingerprint: string, text: string) => {
        setVerdict(liveVerdict(doc, fingerprint, text));
        setChecking(false);
      }, 200),
    [],
  );
  useEffect(() => () => runCheck.cancel(), [runCheck]);
  useEffect(() => {
    setChecking(true);
    runCheck.call(state.stored.doc, state.stored.fingerprint, state.text);
  }, [state.text, state.stored, runCheck]);

  // After a save, show what the Jira app would write, and move the focus to what happened (4.3).
  useEffect(() => {
    if (state.saves === 0) return;
    setTab('adf');
    savedMessage.current?.focus();
  }, [state.saves]);

  useEffect(() => {
    if (pasteOpen) pasteBox.current?.focus();
  }, [pasteOpen]);

  const open = useCallback((description: Description): string | null => {
    const prepared = prepare(description.original);
    if (!prepared.ok) return prepared.message;
    dispatch({ type: 'opened', description, stored: prepared.stored });
    setVerdict(null);
    setNote('');
    setTab('changes');
    return null;
  }, []);

  const mayDiscard = useCallback(() => !hasChanges(state) || window.confirm(DISCARD), [state]);

  const pick = (value: string) => {
    const description = value === 'pasted' ? state.pasted : sampleDescription(value);
    if (!description || !mayDiscard()) return;
    open(description);
  };

  const openPasted = () => {
    const read = readPasted(pasteText);
    if (!read.ok) {
      setPasteError(read.message);
      return;
    }
    if (!mayDiscard()) return;
    const error = open(pastedDescription(read.doc, read.issueKey));
    if (error) {
      setPasteError(error);
      return;
    }
    setPasteError(null);
    setPasteText('');
    setPasteOpen(false);
  };

  const reset = () => {
    if (!mayDiscard()) return;
    dispatch({ type: 'reset' });
    setVerdict(null);
    setNote('');
  };

  const onChange = useCallback((text: string) => {
    setNote('');
    dispatch({ type: 'edited', text });
  }, []);

  const onBlocked = useCallback(() => {
    setNote('Locked parts move as a whole: select all of one to cut or delete it.');
  }, []);

  const onTokens = useCallback((found: readonly TokenRange[]) => {
    setTokens([...found]);
  }, []);

  // An example is an ordinary change to the text, through the editor's protection (requirement 6.3).
  const tryExample = (example: Example) => {
    const plan = example.plan(state.text);
    if (!plan.ok) {
      setNote(plan.reason);
      return;
    }
    const done = editor.current?.applyChanges(plan.changes) ?? false;
    setNote(done ? `${plan.summary} Undo takes it back.` : "The editor's protection stopped this change.");
  };

  const goToReason = useCallback((reason: Reason) => {
    if (reason.line !== undefined) editor.current?.goTo(reason.line, reason.column ?? 1);
  }, []);

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.indexOf(tab);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault();
    const target = TABS[next] as Tab;
    setTab(target);
    document.getElementById(`pg-tab-${target}`)?.focus();
  };

  const tokenLines = useMemo(() => new Map(tokens.map((t) => [t.id, t.line])), [tokens]);
  const shownReasons: readonly Reason[] = state.outcome?.kind === 'refused' ? state.outcome.reasons : verdict?.reasons ?? [];
  const saveEnabled = canSave(checking ? null : verdict?.status ?? null);
  const changed = hasChanges(state);
  const source = state.description.source;
  const selected = source.kind === 'sample' ? source.key : 'pasted';
  const about = source.kind === 'sample' ? samples[source.key]?.description ?? '' : "Pasted in this tab. It isn't sent anywhere or stored.";
  const intro = sameCode(REPO);
  const kiro = builtWithKiro(REPO);
  const tabLabel: Record<Tab, string> = {
    changes: 'Changes',
    locked: `Locked parts (${tokens.length})`,
    problems: `Problems (${shownReasons.length})`,
    adf: 'ADF',
  };

  return (
    <div className="pg">
      <header className="pg-header">
        <div className="pg-brand">
          <img src="./favicon.svg" alt="" width={32} height={32} />
          <h1>Roundtrip for Jira</h1>
          <span className="pg-badge">Playground</span>
        </div>
        <p className="pg-lede">
          Edit a Jira description as plain Markdown without losing images, panels or mentions. {intro.text} <Sources claim={intro} />
        </p>
        <nav className="pg-nav" aria-label="About Roundtrip">
          <a href="#why">Why this exists</a>
          {REPO ? (
            <a href={REPO.repo} target="_blank" rel="noopener noreferrer">
              Source code
            </a>
          ) : null}
          {REPO ? (
            <a href={REPO.install} target="_blank" rel="noopener noreferrer">
              Install in Jira
            </a>
          ) : null}
        </nav>
      </header>

      <main>
        <div className="pg-toolbar">
          <div className="pg-field">
            <label htmlFor="pg-description">Description</label>
            <select id="pg-description" value={selected} onChange={(e) => pick(e.target.value)}>
              {SAMPLE_KEYS.map((key) => (
                <option key={key} value={key}>
                  {samples[key]?.title ?? key}
                </option>
              ))}
              {state.pasted ? <option value="pasted">{state.pasted.title}</option> : null}
            </select>
          </div>
          <button
            type="button"
            className="pg-button"
            aria-expanded={pasteOpen}
            aria-controls="pg-paste"
            onClick={() => {
              setPasteOpen(!pasteOpen);
              setPasteError(null);
            }}
          >
            Paste your own
          </button>
          <button type="button" className="pg-button" disabled={!changed} onClick={reset}>
            Reset
          </button>
          <label className="pg-toggle">
            <input type="checkbox" checked={!chips} onChange={(e) => setChips(!e.target.checked)} />
            <span>Show tokens as text</span>
          </label>
        </div>
        <p className="pg-about">{about}</p>

        <section id="pg-paste" className="pg-paste" aria-labelledby="pg-paste-title" hidden={!pasteOpen}>
          <h2 id="pg-paste-title">Paste your own description</h2>
          <p className="pg-privacy">Your text stays in this browser tab. It isn't sent anywhere or stored.</p>
          <ol className="pg-steps">
            <li>
              In Jira, note the issue's key, such as <code>PROJ-123</code>.
            </li>
            <li>
              In the same browser, open <code>https://your-site.atlassian.net/rest/api/3/issue/PROJ-123?fields=description</code>, with your site and
              key.
            </li>
            <li>Copy the whole page, and paste it below. A description's ADF on its own works too.</li>
          </ol>
          <label htmlFor="pg-paste-box">Description JSON</label>
          <textarea
            id="pg-paste-box"
            ref={pasteBox}
            value={pasteText}
            rows={8}
            spellCheck={false}
            onChange={(e) => {
              setPasteText(e.target.value);
              setPasteError(null);
            }}
          />
          {pasteError ? (
            <p className="pg-error" role="alert">
              {pasteError}
            </p>
          ) : null}
          <div className="pg-buttons">
            <button type="button" className="pg-button" onClick={() => setPasteOpen(false)}>
              Cancel
            </button>
            <button type="button" className="pg-button pg-button-primary" onClick={openPasted}>
              Open
            </button>
          </div>
        </section>

        <div className="pg-main">
          <div className="pg-left">
            <p className="pg-hint">Locked parts show as chips. You can move them, but not change them.</p>
            <div className="pg-editor">
              <Editor
                key={state.generation}
                ref={editor}
                initialText={state.text}
                onChange={onChange}
                onBlocked={onBlocked}
                onTokens={onTokens}
                reasons={shownReasons}
                chips={chips}
                label={`${state.description.title}, as Markdown`}
              />
            </div>

            <section className="pg-examples" aria-labelledby="pg-examples-title">
              <h2 id="pg-examples-title">Try an example</h2>
              <p className="pg-muted">
                An agent's Markdown doesn't pass through this editor, so it can drop or change a locked part. These edits show what the guard does then.
              </p>
              <div className="pg-groups">
                {(['saves', 'refused'] as const).map((group) => (
                  <div key={group} className="pg-group" role="group" aria-labelledby={`pg-group-${group}`}>
                    <h3 id={`pg-group-${group}`}>{group === 'saves' ? 'Edits that save' : 'Edits the guard refuses'}</h3>
                    <ul className="pg-example-list">
                      {EXAMPLES.filter((example) => example.group === group).map((example) => {
                        const unavailable = example.needsToken && tokens.length === 0;
                        return (
                          <li key={example.id}>
                            <button
                              type="button"
                              className="pg-button"
                              disabled={unavailable}
                              aria-describedby={`pg-help-${example.id}`}
                              onClick={() => tryExample(example)}
                            >
                              {example.title}
                            </button>
                            <span className="pg-example-help" id={`pg-help-${example.id}`}>
                              {unavailable ? NO_TOKENS : example.help}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="pg-note" role="status">
                {note}
              </p>
            </section>
          </div>

          <div className="pg-side">
            {state.outcome?.kind === 'saved' ? (
              <section className="rt-verdict rt-verdict-success pg-saved" role="status" tabIndex={-1} ref={savedMessage}>
                <span className="rt-verdict-icon" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <div className="rt-verdict-title">Saved in this page</div>
                  <div className="rt-verdict-body">{saveSummary(state.outcome.stats)} The ADF tab shows what the Jira app would write.</div>
                </div>
              </section>
            ) : state.outcome?.kind === 'refused' ? (
              <VerdictPanel verdict={{ status: 'refused', reasons: state.outcome.reasons, stats: null, diff: [] }} onSelectReason={goToReason} />
            ) : (
              <VerdictPanel verdict={verdict} checking={checking && verdict === null} onSelectReason={goToReason} />
            )}

            <div className="pg-save">
              <button type="button" className="pg-button pg-button-primary" disabled={!saveEnabled} onClick={() => dispatch({ type: 'save' })}>
                Save
              </button>
              <span className="pg-muted">Saves stay in this page. Nothing is sent to Jira or anywhere else.</span>
            </div>

            <div className="pg-tabs" role="tablist" aria-label="Details" onKeyDown={onTabKey}>
              {TABS.map((t) => (
                <button
                  key={t}
                  id={`pg-tab-${t}`}
                  type="button"
                  role="tab"
                  className="pg-tab"
                  aria-selected={tab === t}
                  aria-controls="pg-tabpanel"
                  tabIndex={tab === t ? 0 : -1}
                  onClick={() => setTab(t)}
                >
                  {tabLabel[t]}
                </button>
              ))}
            </div>
            <div className="pg-tabpanel" id="pg-tabpanel" role="tabpanel" aria-labelledby={`pg-tab-${tab}`} tabIndex={0}>
              {tab === 'changes' ? (
                <DiffView items={verdict?.diff ?? []} empty="No changes yet." />
              ) : tab === 'locked' ? (
                <LockedList tokens={tokens} lines={tokenLines} onSelect={(id) => editor.current?.goToToken(id)} />
              ) : tab === 'problems' ? (
                <ProblemList reasons={shownReasons} onSelect={goToReason} />
              ) : (
                <AdfPanel stored={state.stored.doc} lastSave={state.lastSave} />
              )}
            </div>
          </div>
        </div>

        <section id="why" className="pg-why" aria-labelledby="pg-why-title">
          <h2 id="pg-why-title">Why this exists</h2>
          <ul>
            {reasons(REPO).map((claim) => (
              <li key={claim.id}>
                {claim.text} <Sources claim={claim} />
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="pg-footer">
        <p>
          {kiro.text} <Sources claim={kiro} />
        </p>
        <p>Roundtrip for Jira isn't made or endorsed by Atlassian. Jira is a trademark of Atlassian. The code is under the MIT license.</p>
      </footer>
    </div>
  );
}
