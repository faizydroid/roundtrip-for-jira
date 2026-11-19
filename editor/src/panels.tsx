// The panels the dialog and the playground share: the verdict, problems, the diff and locked parts.

import type { FoldedItem, Reason, Stats } from '@roundtrip/core';
import type { LiveVerdict } from './live-check.ts';
import { locatable } from './problems.ts';
import type { TokenRange } from './tokens.ts';
import { kindName } from './widgets.ts';

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "1 block changed, 4 locked parts kept." */
export function countsText(stats: Stats): string {
  const parts: string[] = [];
  if (stats.blocksChanged > 0) parts.push(`${plural(stats.blocksChanged, 'block')} changed`);
  if (stats.blocksAdded > 0) parts.push(`${plural(stats.blocksAdded, 'block')} added`);
  if (stats.blocksRemoved > 0) parts.push(`${plural(stats.blocksRemoved, 'block')} removed`);
  parts.push(`${plural(stats.lockedKept, 'locked part')} kept`);
  return `${parts.join(', ')}.`;
}

export interface VerdictProps {
  verdict: LiveVerdict | null;
  /** Shown while the first check runs. */
  checking?: boolean;
  onSelectReason?(reason: Reason): void;
}

/** The verdict, as a callout that a screen reader announces when it changes (design 5.6). */
export function VerdictPanel({ verdict, checking, onSelectReason }: VerdictProps) {
  let tone: 'success' | 'info' | 'warning' = 'info';
  let title = 'Checking';
  let body: React.ReactNode = 'Comparing your text with the description.';
  if (verdict && !checking) {
    if (verdict.status === 'allowed') {
      tone = 'success';
      title = 'Ready to save';
      body = verdict.stats ? countsText(verdict.stats) : '';
    } else if (verdict.status === 'no-change') {
      title = 'No changes yet';
      body = 'Edit the text, and the changes will show here.';
    } else {
      tone = 'warning';
      title = `Can't save yet: ${plural(verdict.reasons.length, 'problem')}`;
      body = (
        <ul className="rt-verdict-list">
          {verdict.reasons.slice(0, 3).map((reason, i) => (
            // A missing token's line is in the original text, and its message already says so.
            <li key={i}>
              {locatable(reason) && onSelectReason ? (
                <>
                  <button type="button" className="rt-link-button" onClick={() => onSelectReason(reason)}>
                    Line {reason.line}
                  </button>
                  {': '}
                </>
              ) : locatable(reason) ? (
                <span>Line {reason.line}: </span>
              ) : null}
              {reason.message}
            </li>
          ))}
          {verdict.reasons.length > 3 ? <li>and {plural(verdict.reasons.length - 3, 'more problem')}, under Problems.</li> : null}
        </ul>
      );
    }
  }
  return (
    <section className={`rt-verdict rt-verdict-${tone}`} aria-live="polite" aria-atomic="true">
      <span className="rt-verdict-icon" aria-hidden="true">
        {tone === 'success' ? '✓' : tone === 'warning' ? '!' : 'i'}
      </span>
      <div>
        <div className="rt-verdict-title">{title}</div>
        <div className="rt-verdict-body">{body}</div>
      </div>
    </section>
  );
}

export interface DiffViewProps {
  items: readonly FoldedItem[];
  /** Shown when there's nothing to compare. */
  empty?: string;
}

/** The folded diff: each changed line with its sign, color and line numbers (requirement 3.7). */
export function DiffView({ items, empty }: DiffViewProps) {
  if (items.length === 0 || items.every((item) => item.kind === 'skip')) {
    return <p className="rt-muted">{empty ?? 'No changes.'}</p>;
  }
  return (
    <div className="rt-diff" role="table" aria-label="Changes">
      {items.map((item, i) => {
        if (item.kind === 'skip') {
          return (
            <div key={i} className="rt-diff-skip" role="row">
              <span role="cell">{plural(item.count, 'unchanged line')}</span>
            </div>
          );
        }
        const sign = item.op === 'insert' ? '+' : item.op === 'delete' ? '−' : ' ';
        const label = item.op === 'insert' ? 'Added' : item.op === 'delete' ? 'Removed' : 'Unchanged';
        return (
          <div key={i} className={`rt-diff-line rt-diff-${item.op}`} role="row">
            <span className="rt-diff-num" role="cell">
              {item.oldLine ?? ''}
            </span>
            <span className="rt-diff-num" role="cell">
              {item.newLine ?? ''}
            </span>
            <span className="rt-diff-sign" role="cell" aria-label={label}>
              {sign}
            </span>
            <span className="rt-diff-text" role="cell">
              {item.text === '' ? ' ' : item.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export interface ProblemListProps {
  reasons: readonly Reason[];
  onSelect?(reason: Reason): void;
}

/** Every reason, each one a button that moves the cursor to its place (requirement 12.5). */
export function ProblemList({ reasons, onSelect }: ProblemListProps) {
  if (reasons.length === 0) return <p className="rt-muted">No problems.</p>;
  return (
    <ul className="rt-list">
      {reasons.map((reason, i) => {
        // A missing token's message names its line in the original, so only the others show a line here.
        const where = locatable(reason) ? `Line ${reason.line}` : '';
        const content = (
          <>
            <span className="rt-list-meta">
              {where}
              {where ? ' · ' : ''}
              <code>{reason.code}</code>
            </span>
            <span>{reason.message}</span>
          </>
        );
        const canJump = onSelect && locatable(reason);
        return (
          <li key={i}>
            {canJump ? (
              <button type="button" className="rt-list-button" onClick={() => onSelect(reason)}>
                {content}
              </button>
            ) : (
              <div className="rt-list-item">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export interface LockedListProps {
  tokens: readonly Pick<TokenRange, 'id' | 'kind' | 'label'>[];
  /** The line of each token in the current text, by ID. */
  lines?: ReadonlyMap<string, number>;
  onSelect?(id: string): void;
}

/** The locked parts, each one a button that moves the cursor to it (requirement 2.2). */
export function LockedList({ tokens, lines, onSelect }: LockedListProps) {
  if (tokens.length === 0) return <p className="rt-muted">This description has no locked parts.</p>;
  return (
    <ul className="rt-list">
      {tokens.map((token) => {
        const line = lines?.get(token.id);
        const content = (
          <>
            <span className="rt-list-meta">
              {kindName(token.kind)}
              {line !== undefined ? ` · line ${line}` : ''} · <code>{token.id}</code>
            </span>
            <span>{token.label.trim() === '' ? kindName(token.kind) : token.label}</span>
          </>
        );
        return (
          <li key={token.id}>
            {onSelect ? (
              <button type="button" className="rt-list-button" onClick={() => onSelect(token.id)}>
                {content}
              </button>
            ) : (
              <div className="rt-list-item">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
