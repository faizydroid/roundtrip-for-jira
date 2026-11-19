// Outcomes, error codes and their plain-English messages (design 4.9).

import type { FoldedItem, LockedInfo, Reason, Stats } from '@roundtrip/core';

export type Outcome = 'saved' | 'would-save' | 'no-change' | 'refused' | 'error';

export interface ReasonOut {
  code: string;
  message: string;
  line?: number;
  column?: number;
}

/** A description as the app shows it: the issue, the Markdown, and what a save needs. */
export interface IssueView {
  id: string;
  key: string;
  summary: string;
  canEdit: boolean;
  markdown: string;
  /** The description's ADF, or null when it's empty. The dialog runs the guard on it as the user types. */
  adf: unknown;
  fingerprint: string;
  version: string;
  locked: LockedInfo[];
}

export type ReadResult = { ok: true; issue: IssueView } | { ok: false; code: string; message: string };

export interface SaveResult {
  outcome: Outcome;
  /** For `error`: one of the codes below, or the core library's code. */
  code?: string;
  message: string;
  reasons: ReasonOut[];
  counts?: Stats;
  diff?: FoldedItem[];
  /** After `saved` and `no-change`: the version to use for the next edit. */
  version?: string;
  /** After `saved`: the description as Jira stored it, when the read-back worked. */
  stored?: IssueView;
  warnings: string[];
}

export const MESSAGES = {
  NOT_FOUND: "This issue doesn't exist, or you can't see it.",
  NO_PERMISSION: 'You can view this issue but not edit it.',
  CONSENT_REQUIRED:
    'Roundtrip needs your permission first. Open any issue in Jira, choose ••• then Edit as Markdown, and select Allow access. Then try again.',
  JIRA_BUSY_SAVE: 'Jira is busy, so nothing was saved. Try again in a minute.',
  JIRA_BUSY_READ: 'Jira is busy. Try again in a minute.',
  TOO_SLOW_SAVE: 'Jira is responding slowly, so nothing was saved. Try again.',
  TOO_SLOW_READ: 'Jira is responding slowly. Try again.',
  WRITE_UNCERTAIN: "Roundtrip couldn't confirm whether the save reached Jira. Look at the issue before you save again.",
  INTERNAL_ERROR_SAVE: 'Something went wrong, and nothing was saved.',
  INTERNAL_ERROR_READ: 'Something went wrong while reading the description.',
  NO_CHANGE: 'Nothing to save: the Markdown matches the current description.',
} as const;

export function jiraRejected(jiraMessage: string | undefined): string {
  return jiraMessage
    ? `Jira didn't accept the new description: ${jiraMessage}`
    : "Jira didn't accept the new description, and gave no reason.";
}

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

export function reasonsOut(reasons: readonly Reason[]): ReasonOut[] {
  return reasons.map((reason) => {
    const out: ReasonOut = { code: reason.code, message: reason.message };
    if (reason.line !== undefined) out.line = reason.line;
    if (reason.column !== undefined) out.column = reason.column;
    return out;
  });
}

export function refusedText(reasons: readonly ReasonOut[]): string {
  if (reasons.length === 1) return `Can't save: ${(reasons[0] as ReasonOut).message}`;
  return `Can't save: ${plural(reasons.length, 'problem')}. Each one says how to fix it.`;
}

export function errorResult(code: string, message: string): SaveResult {
  return { outcome: 'error', code, message, reasons: [], warnings: [] };
}
