// Checks on every input where it enters the app (design 4.3, requirement 6.5).

import type { IssueRef } from './jira.ts';
import { parseVersion, type Version } from './version.ts';

export type Checked<T> = { ok: true; value: T } | { ok: false; input: string; message: string };

const KEY = /^[A-Za-z][A-Za-z0-9_]{0,254}-[1-9][0-9]{0,17}$/;
const ID = /^[1-9][0-9]{0,17}$/;

/** The core library's limit on Markdown. */
export const MAX_MARKDOWN = 70_000;

function fail<T>(input: string, message: string): Checked<T> {
  return { ok: false, input, message };
}

function shown(value: string): string {
  return value.length > 40 ? `${value.slice(0, 37)}...` : value;
}

export function checkIssue(value: unknown): Checked<IssueRef> {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return { ok: true, value: { kind: 'id', value: String(value) } };
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return fail('issue', "Give the issue's key, such as PROJ-123, or its numeric ID.");
  }
  const trimmed = value.trim();
  if (ID.test(trimmed)) return { ok: true, value: { kind: 'id', value: trimmed } };
  if (KEY.test(trimmed)) return { ok: true, value: { kind: 'key', value: trimmed.toUpperCase() } };
  return fail('issue', `"${shown(trimmed)}" isn't an issue key, such as PROJ-123, or a numeric issue ID.`);
}

export function checkIssueId(value: unknown): Checked<IssueRef> {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text === 'string' && ID.test(text)) return { ok: true, value: { kind: 'id', value: text } };
  return fail('issue', 'Open this from an issue in Jira.');
}

export function checkMarkdown(value: unknown): Checked<string> {
  if (typeof value !== 'string') return fail('markdown', 'The Markdown must be text.');
  if (value.length > MAX_MARKDOWN) {
    return fail('markdown', `The Markdown is ${value.length} characters long; the limit is ${MAX_MARKDOWN}.`);
  }
  return { ok: true, value };
}

export function checkVersion(value: unknown): Checked<Version> {
  if (typeof value !== 'string') {
    return fail('version', 'Pass the version that "Read description as Markdown" returned, unchanged.');
  }
  const parsed = parseVersion(value.trim());
  if (!parsed) {
    return fail('version', 'This isn\'t a version from "Read description as Markdown". Read the issue again, and pass its version unchanged.');
  }
  return { ok: true, value: parsed };
}

/** true or false. The strings "true" and "false" too, in case a client sends booleans as text. */
export function checkDryRun(value: unknown): Checked<boolean> {
  if (value === true || value === false) return { ok: true, value };
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === 'true') return { ok: true, value: true };
    if (text === 'false') return { ok: true, value: false };
  }
  return fail('dryRun', 'Set dryRun to true to preview the change without saving, or to false to save it.');
}
