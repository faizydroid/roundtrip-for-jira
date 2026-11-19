// What each entry point does, with no Forge imports, so the tests can call it (design 4.10 and 7).
// index.ts wires these to Forge's resolver and to the two action modules.

import { diffText } from '@roundtrip/core';
import type { Clock } from './budget.ts';
import { checkDryRun, checkIssue, checkIssueId, checkMarkdown, checkVersion, type Checked } from './inputs.ts';
import { ConsentRequired } from './jira.ts';
import { MESSAGES, type ReadResult, type SaveResult } from './outcomes.ts';
import { checkAndSave, readIssue, type Deps } from './service.ts';

/** One log line per request: the operation, the outcome code and the time. Never content (requirement 9.1). */
export interface LogLine {
  op: 'load' | 'save' | 'read-tool' | 'update-tool';
  outcome: string;
  ms: number;
  retries: number;
}

export type Logger = (line: LogLine) => void;

export const consoleLogger: Logger = (line) => {
  console.log(JSON.stringify(line));
};

export interface HandlerDeps extends Deps {
  log: Logger;
}

type Context = { accountId?: unknown; principal?: { accountId?: unknown }; extension?: { issue?: { id?: unknown } } };

/** The user's account ID, from the Forge context only (requirement 6.2). */
export function accountIdFrom(context: unknown): string | null {
  const c = (context ?? {}) as Context;
  if (typeof c.accountId === 'string' && c.accountId !== '') return c.accountId;
  if (typeof c.principal?.accountId === 'string' && c.principal.accountId !== '') return c.principal.accountId;
  return null;
}

/** The dialog's issue, from the Forge context, never from the browser. */
export function issueIdFrom(context: unknown): unknown {
  return ((context ?? {}) as Context).extension?.issue?.id;
}

function field(payload: unknown, name: string): unknown {
  if (payload === null || typeof payload !== 'object') return undefined;
  return Object.prototype.hasOwnProperty.call(payload, name) ? (payload as Record<string, unknown>)[name] : undefined;
}

function elapsed(clock: Clock, started: number): number {
  return Math.max(0, Math.round(clock.now() - started));
}

const HOW_TO_EDIT =
  "Keep every token, such as [label](locked:kind/n) or a block fenced with ```locked:kind/n, exactly as written. You can move a token, but only to a place where Jira allows that kind of part. Then call 'Update description from Markdown' with this version and dryRun true, check the result, and call it again with dryRun false to save.";

// ---------------------------------------------------------------------------------------------
// The dialog

export async function handleLoad(deps: HandlerDeps, context: unknown): Promise<ReadResult> {
  const started = deps.clock.now();
  const ref = checkIssueId(issueIdFrom(context));
  if (!ref.ok) {
    deps.log({ op: 'load', outcome: 'INPUT_INVALID', ms: elapsed(deps.clock, started), retries: 0 });
    return { ok: false, code: 'INPUT_INVALID', message: ref.message };
  }
  try {
    const { result, retries } = await readIssue(deps, ref.value);
    deps.log({ op: 'load', outcome: result.ok ? 'loaded' : result.code, ms: elapsed(deps.clock, started), retries });
    return result;
  } catch (error) {
    if (error instanceof ConsentRequired) {
      deps.log({ op: 'load', outcome: 'CONSENT_REQUIRED', ms: elapsed(deps.clock, started), retries: 0 });
      throw error.original;
    }
    deps.log({ op: 'load', outcome: 'INTERNAL_ERROR', ms: elapsed(deps.clock, started), retries: 0 });
    return { ok: false, code: 'INTERNAL_ERROR', message: MESSAGES.INTERNAL_ERROR_READ };
  }
}

export async function handleSave(deps: HandlerDeps, context: unknown, payload: unknown): Promise<SaveResult> {
  const started = deps.clock.now();
  const ref = checkIssueId(issueIdFrom(context));
  const markdown = checkMarkdown(field(payload, 'markdown'));
  const version = checkVersion(field(payload, 'version'));
  const invalid = [ref, markdown, version].find((check) => !check.ok) as Extract<Checked<unknown>, { ok: false }> | undefined;
  if (invalid || !ref.ok || !markdown.ok || !version.ok) {
    deps.log({ op: 'save', outcome: 'INPUT_INVALID', ms: elapsed(deps.clock, started), retries: 0 });
    return { outcome: 'error', code: 'INPUT_INVALID', message: invalid?.message ?? 'The request is not valid.', reasons: [], warnings: [] };
  }
  try {
    const { result, retries } = await checkAndSave(deps, {
      ref: ref.value,
      markdown: markdown.value,
      version: version.value,
      dryRun: false,
      accountId: accountIdFrom(context),
    });
    deps.log({ op: 'save', outcome: result.code ?? result.outcome, ms: elapsed(deps.clock, started), retries });
    return result;
  } catch (error) {
    if (error instanceof ConsentRequired) {
      deps.log({ op: 'save', outcome: 'CONSENT_REQUIRED', ms: elapsed(deps.clock, started), retries: 0 });
      throw error.original;
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// The tools

export interface ToolError {
  outcome: 'error';
  code: string;
  message: string;
  input?: string;
}

function toolError(code: string, message: string, input?: string): ToolError {
  return input === undefined ? { outcome: 'error', code, message } : { outcome: 'error', code, message, input };
}

export async function handleReadTool(deps: HandlerDeps, payload: unknown, _context: unknown): Promise<object> {
  const started = deps.clock.now();
  const ref = checkIssue(field(payload, 'issue'));
  if (!ref.ok) {
    deps.log({ op: 'read-tool', outcome: 'INPUT_INVALID', ms: elapsed(deps.clock, started), retries: 0 });
    return toolError('INPUT_INVALID', ref.message, ref.input);
  }
  try {
    const { result, retries } = await readIssue(deps, ref.value);
    deps.log({ op: 'read-tool', outcome: result.ok ? 'loaded' : result.code, ms: elapsed(deps.clock, started), retries });
    if (!result.ok) return toolError(result.code, result.message);
    const issue = result.issue;
    return {
      issue: { key: issue.key, id: issue.id, summary: issue.summary },
      canEdit: issue.canEdit,
      version: issue.version,
      markdown: issue.markdown,
      lockedParts: issue.locked.map((part) => ({ id: part.id, kind: part.kind, label: part.label, line: part.line })),
      howToEdit: HOW_TO_EDIT,
    };
  } catch (error) {
    if (error instanceof ConsentRequired) {
      deps.log({ op: 'read-tool', outcome: 'CONSENT_REQUIRED', ms: elapsed(deps.clock, started), retries: 0 });
      return toolError('CONSENT_REQUIRED', MESSAGES.CONSENT_REQUIRED);
    }
    deps.log({ op: 'read-tool', outcome: 'INTERNAL_ERROR', ms: elapsed(deps.clock, started), retries: 0 });
    return toolError('INTERNAL_ERROR', MESSAGES.INTERNAL_ERROR_READ);
  }
}

export async function handleUpdateTool(deps: HandlerDeps, payload: unknown, context: unknown): Promise<object> {
  const started = deps.clock.now();
  const ref = checkIssue(field(payload, 'issue'));
  const markdown = checkMarkdown(field(payload, 'markdown'));
  const version = checkVersion(field(payload, 'version'));
  const dryRun = checkDryRun(field(payload, 'dryRun'));
  for (const check of [ref, markdown, version, dryRun] as Checked<unknown>[]) {
    if (!check.ok) {
      deps.log({ op: 'update-tool', outcome: 'INPUT_INVALID', ms: elapsed(deps.clock, started), retries: 0 });
      return toolError('INPUT_INVALID', check.message, check.input);
    }
  }
  if (!ref.ok || !markdown.ok || !version.ok || !dryRun.ok) return toolError('INPUT_INVALID', 'The request is not valid.');
  try {
    const { result, retries } = await checkAndSave(deps, {
      ref: ref.value,
      markdown: markdown.value,
      version: version.value,
      dryRun: dryRun.value,
      accountId: accountIdFrom(context),
    });
    deps.log({ op: 'update-tool', outcome: result.code ?? result.outcome, ms: elapsed(deps.clock, started), retries });
    if (result.outcome === 'error') return toolError(result.code ?? 'INTERNAL_ERROR', result.message);
    const answer: Record<string, unknown> = { outcome: result.outcome, message: result.message, reasons: result.reasons };
    if (result.counts) answer['counts'] = result.counts;
    if (result.diff) answer['diff'] = diffText(result.diff);
    if (result.version) answer['version'] = result.version;
    answer['warnings'] = result.warnings;
    return answer;
  } catch (error) {
    if (error instanceof ConsentRequired) {
      deps.log({ op: 'update-tool', outcome: 'CONSENT_REQUIRED', ms: elapsed(deps.clock, started), retries: 0 });
      return toolError('CONSENT_REQUIRED', MESSAGES.CONSENT_REQUIRED);
    }
    deps.log({ op: 'update-tool', outcome: 'INTERNAL_ERROR', ms: elapsed(deps.clock, started), retries: 0 });
    return toolError('INTERNAL_ERROR', MESSAGES.INTERNAL_ERROR_SAVE);
  }
}
