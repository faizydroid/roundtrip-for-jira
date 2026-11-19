// The app's logic: reading a description, and checking and saving an edit (design 4.4 and 4.5).
// No Forge imports here, so the tests run it against test/fake-jira.ts.

import { checkEdit, foldDiff, toMarkdown, type Doc } from '@roundtrip/core';
import { Timer, type Budget, type Clock } from './budget.ts';
import { otherChanges, describeChange } from './history.ts';
import { ConsentRequired, type IssueData, type IssueRef, type JiraClient, type JiraFailure, type JiraResult } from './jira.ts';
import {
  MESSAGES,
  countsText,
  errorResult,
  jiraRejected,
  reasonsOut,
  refusedText,
  type IssueView,
  type ReadResult,
  type SaveResult,
} from './outcomes.ts';
import { compareReadback } from './readback.ts';
import { makeVersion, type Version } from './version.ts';

export interface Deps {
  jira: JiraClient;
  clock: Clock;
  budget: Budget;
}

export interface SaveRequest {
  ref: IssueRef;
  markdown: string;
  version: Version;
  dryRun: boolean;
  /** The current user's account ID, from the Forge context. */
  accountId: string | null;
}

/** A result plus the number of retries, for the log line. */
export interface Counted<T> {
  result: T;
  retries: number;
}

/** Leaves room to finish after the read-back and the history check. */
const AFTER_WRITE_MIN_MS = 500;

/** Reads once more after HTTP 429, a 5xx answer or a network error, if there's time (design 4.8). */
async function readWithRetry<T>(
  deps: Deps,
  timer: Timer,
  call: () => Promise<JiraResult<T>>,
  reserveMs: number,
): Promise<Counted<JiraResult<T>>> {
  const first = await call();
  if (first.ok || (first.kind !== 'busy' && first.kind !== 'network')) return { result: first, retries: 0 };
  const wait = first.retryAfterMs ?? 1_000;
  if (!timer.fits(wait + deps.budget.read + reserveMs)) return { result: first, retries: 0 };
  await deps.clock.sleep(wait);
  return { result: await call(), retries: 1 };
}

function readFailure(failure: JiraFailure, saving: boolean): { code: string; message: string } {
  switch (failure.kind) {
    case 'not-found':
    case 'forbidden':
    case 'rejected':
      return { code: 'NOT_FOUND', message: MESSAGES.NOT_FOUND };
    case 'timeout':
      return { code: 'TOO_SLOW', message: saving ? MESSAGES.TOO_SLOW_SAVE : MESSAGES.TOO_SLOW_READ };
    case 'busy':
    case 'network':
      return { code: 'JIRA_BUSY', message: saving ? MESSAGES.JIRA_BUSY_SAVE : MESSAGES.JIRA_BUSY_READ };
  }
}

function writeFailure(failure: JiraFailure): SaveResult {
  switch (failure.kind) {
    case 'forbidden':
      return errorResult('NO_PERMISSION', MESSAGES.NO_PERMISSION);
    case 'not-found':
      return errorResult('NOT_FOUND', MESSAGES.NOT_FOUND);
    case 'rejected':
      return errorResult('JIRA_REJECTED', jiraRejected(failure.jiraMessage));
    case 'busy':
      // 429 means Jira didn't take the request. A 5xx answer might come after the write landed.
      return failure.status === 429
        ? errorResult('JIRA_BUSY', MESSAGES.JIRA_BUSY_SAVE)
        : errorResult('WRITE_UNCERTAIN', MESSAGES.WRITE_UNCERTAIN);
    case 'timeout':
    case 'network':
      return errorResult('WRITE_UNCERTAIN', MESSAGES.WRITE_UNCERTAIN);
  }
}

/** The description as the app shows it, or the core library's reason if it can't. */
export function toIssueView(issue: IssueData, canEdit: boolean): ReadResult {
  const rendered = toMarkdown(issue.description ?? null);
  if (!rendered.ok) {
    return {
      ok: false,
      code: rendered.error.code,
      message: `Roundtrip can't show this description as Markdown. ${rendered.error.message}`,
    };
  }
  return {
    ok: true,
    issue: {
      id: issue.id,
      key: issue.key,
      summary: issue.summary,
      canEdit,
      markdown: rendered.markdown,
      adf: issue.description ?? null,
      fingerprint: rendered.fingerprint,
      version: makeVersion(issue.id, rendered.fingerprint),
      locked: rendered.locked,
    },
  };
}

/** Reads an issue's description as Markdown, and whether the user may edit it (requirements 2 and 4). */
export async function readIssue(deps: Deps, ref: IssueRef): Promise<Counted<ReadResult>> {
  const timer = new Timer(deps.clock, deps.budget.total);
  try {
    const read = await readWithRetry(deps, timer, () => deps.jira.getIssue(ref, timer.deadline(deps.budget.read)), 0);
    if (!read.result.ok) return { result: { ok: false, ...readFailure(read.result, false) }, retries: read.retries };
    const issue = read.result.value;
    // If the permission check itself fails, assume the user may edit: Jira still refuses a write it doesn't allow.
    const permission = timer.fits(500) ? await deps.jira.canEdit(issue.id, timer.deadline(deps.budget.read)) : null;
    const canEdit = permission !== null && permission.ok ? permission.value : true;
    return { result: toIssueView(issue, canEdit), retries: read.retries };
  } catch (error) {
    if (error instanceof ConsentRequired) throw error;
    return { result: { ok: false, code: 'INTERNAL_ERROR', message: MESSAGES.INTERNAL_ERROR_READ }, retries: 0 };
  }
}

/** Checks an edit against a fresh read, and saves it if the guard allows it (requirements 3.3, 5 and 7). */
export async function checkAndSave(deps: Deps, request: SaveRequest): Promise<Counted<SaveResult>> {
  const timer = new Timer(deps.clock, deps.budget.total);
  let retries = 0;
  let writeStarted = false;
  try {
    // 1. Fresh read, keeping time for the write unless this is a dry run.
    const reserve = request.dryRun ? 0 : deps.budget.write;
    const read = await readWithRetry(deps, timer, () => deps.jira.getIssue(request.ref, timer.deadline(deps.budget.read)), reserve);
    retries = read.retries;
    if (!read.result.ok) {
      const failure = readFailure(read.result, true);
      return { result: errorResult(failure.code, failure.message), retries };
    }
    const issue = read.result.value;
    const t0 = read.result.jiraTime ?? deps.clock.now();

    // 2. The version must come from this issue.
    if (issue.id !== request.version.issueId) {
      const reason = {
        code: 'WRONG_ISSUE',
        message: `This version came from a different issue, not ${issue.key}. Read ${issue.key} again, then redo the edit.`,
      };
      return { result: { outcome: 'refused', message: refusedText([reason]), reasons: [reason], warnings: [] }, retries };
    }

    // 3. The guard.
    const verdict = checkEdit({ current: issue.description ?? null, markdown: request.markdown, baseFingerprint: request.version.fingerprint });
    if (verdict.status === 'refused') {
      const reasons = reasonsOut(verdict.reasons);
      const result: SaveResult = { outcome: 'refused', message: refusedText(reasons), reasons, warnings: [] };
      if (verdict.diff) result.diff = foldDiff(verdict.diff);
      return { result, retries };
    }
    if (verdict.status === 'no-change') {
      return {
        result: {
          outcome: 'no-change',
          message: MESSAGES.NO_CHANGE,
          reasons: [],
          counts: verdict.stats,
          version: makeVersion(issue.id, request.version.fingerprint),
          warnings: [],
        },
        retries,
      };
    }
    const diff = foldDiff(verdict.diff);
    if (request.dryRun) {
      return {
        result: { outcome: 'would-save', message: `Ready to save: ${countsText(verdict.stats)}`, reasons: [], counts: verdict.stats, diff, warnings: [] },
        retries,
      };
    }

    // 4. The write: once, and only if its whole time limit fits.
    if (!timer.fits(deps.budget.write)) return { result: errorResult('TOO_SLOW', MESSAGES.TOO_SLOW_SAVE), retries };
    writeStarted = true;
    const put = await deps.jira.putDescription(issue.id, verdict.document as Doc, timer.deadline(deps.budget.write));
    if (!put.ok) return { result: writeFailure(put), retries };

    // 5. Read-back and history, each only if time is left.
    const warnings: string[] = [];
    const result: SaveResult = { outcome: 'saved', message: `Saved: ${countsText(verdict.stats)}`, reasons: [], counts: verdict.stats, diff, warnings };
    if (timer.fits(AFTER_WRITE_MIN_MS)) {
      const back = await deps.jira.getIssue({ kind: 'id', value: issue.id }, timer.deadline(deps.budget.readBack));
      if (back.ok) {
        const report = compareReadback(verdict.document, back.value.description);
        warnings.push(...report.warnings);
        const view = toIssueView(back.value, true);
        if (view.ok) {
          result.stored = view.issue;
          result.version = view.issue.version;
        }
      } else {
        warnings.push("Saved. Roundtrip couldn't read the description back, so it couldn't check what Jira stored. Read the issue again before the next edit.");
      }
    } else {
      warnings.push("Saved. There wasn't time to read the description back and check it. Read the issue again before the next edit.");
    }
    if (timer.fits(AFTER_WRITE_MIN_MS)) {
      const history = await deps.jira.recentChanges(issue.id, 20, timer.deadline(deps.budget.history));
      if (history.ok) {
        for (const change of otherChanges(history.value, t0, request.accountId)) warnings.push(describeChange(change));
      } else {
        warnings.push("Roundtrip couldn't read the issue's history to check for someone else's change at the same moment.");
      }
    } else {
      warnings.push("There wasn't time to check the issue's history for someone else's change at the same moment.");
    }
    return { result, retries };
  } catch (error) {
    if (error instanceof ConsentRequired) throw error;
    return {
      result: writeStarted ? errorResult('WRITE_UNCERTAIN', MESSAGES.WRITE_UNCERTAIN) : errorResult('INTERNAL_ERROR', MESSAGES.INTERNAL_ERROR_SAVE),
      retries,
    };
  }
}
