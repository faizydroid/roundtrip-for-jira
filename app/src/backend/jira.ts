// The JiraClient interface: the only way the app's logic talks to Jira (design 4.1).
// forge-jira.ts implements it with Forge's asUser(). test/fake-jira.ts implements it in memory.

import type { Doc } from '@roundtrip/core';

export type IssueRef = { kind: 'key'; value: string } | { kind: 'id'; value: string };

export interface IssueData {
  id: string;
  key: string;
  summary: string;
  /** The description as Jira returned it: an ADF document, or null when it's empty. */
  description: unknown;
}

/** One entry of an issue's changelog. */
export interface Change {
  /** The author's account ID, or null if Jira doesn't say. */
  accountId: string | null;
  /** The author's display name, for messages to the user. Never logged. */
  authorName: string;
  /** When the change was made, in milliseconds since 1970, by Jira's clock. */
  created: number;
  /** The fields the change touched, such as "description". */
  fields: string[];
}

export type FailureKind = 'not-found' | 'forbidden' | 'rejected' | 'busy' | 'timeout' | 'network';

export interface JiraFailure {
  ok: false;
  kind: FailureKind;
  status?: number;
  retryAfterMs?: number;
  /** Jira's own reason, from its error body. Shown to the user, never logged. */
  jiraMessage?: string;
}

export type JiraResult<T> = { ok: true; value: T; jiraTime: number | null } | JiraFailure;

export interface JiraClient {
  /** GET /rest/api/3/issue/{key or id}?fields=summary,description */
  getIssue(ref: IssueRef, deadline: number): Promise<JiraResult<IssueData>>;
  /** GET /rest/api/3/mypermissions?issueId={id}&permissions=EDIT_ISSUES */
  canEdit(issueId: string, deadline: number): Promise<JiraResult<boolean>>;
  /** PUT /rest/api/3/issue/{id} with the description field only. */
  putDescription(issueId: string, doc: Doc, deadline: number): Promise<JiraResult<null>>;
  /** The last `count` entries of the issue's changelog, oldest first. */
  recentChanges(issueId: string, count: number, deadline: number): Promise<JiraResult<Change[]>>;
}

/**
 * Thrown when the user hasn't allowed the app to act for them yet. The dialog's resolver
 * throws `original` on, so Forge shows its "Allow access" prompt. The tools turn it into instructions.
 */
export class ConsentRequired extends Error {
  readonly original: unknown;
  constructor(original: unknown) {
    super('The user has not allowed Roundtrip for Jira to act for them yet.');
    this.name = 'ConsentRequired';
    this.original = original;
  }
}

/** The body of the edit request: the description field and nothing else (requirement 3.4). */
export function descriptionBody(doc: Doc): { fields: { description: Doc } } {
  return { fields: { description: doc } };
}

/** Jira's reason from an error body: { errorMessages: [...], errors: { field: message } }. */
export function jiraReason(body: unknown): string | undefined {
  if (body === null || typeof body !== 'object') return undefined;
  const parts: string[] = [];
  const { errorMessages, errors } = body as { errorMessages?: unknown; errors?: unknown };
  if (Array.isArray(errorMessages)) for (const message of errorMessages) if (typeof message === 'string') parts.push(message);
  if (errors !== null && typeof errors === 'object') {
    for (const [field, message] of Object.entries(errors)) if (typeof message === 'string') parts.push(`${field}: ${message}`);
  }
  const text = parts.join(' ').trim();
  return text === '' ? undefined : text.slice(0, 300);
}
