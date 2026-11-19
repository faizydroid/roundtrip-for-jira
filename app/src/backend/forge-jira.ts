// The JiraClient for Forge: every call runs as the user, through asUser() (requirements 6.1 and 6.3).
// Paths are built only with route, which escapes each value (requirement 6.5).
// This is the only file in the app that talks to Jira.

import api, { NeedsAuthenticationError, route, type APIResponse, type RequestInit, type Route } from '@forge/api';
import type { Doc } from '@roundtrip/core';
import {
  ConsentRequired,
  descriptionBody,
  jiraReason,
  type Change,
  type IssueData,
  type JiraClient,
  type JiraFailure,
  type JiraResult,
} from './jira.ts';

type Sent = { ok: true; response: APIResponse } | JiraFailure;

function isConsentError(error: unknown): boolean {
  if (error instanceof NeedsAuthenticationError) return true;
  if (error === null || typeof error !== 'object') return false;
  const e = error as { name?: unknown; code?: unknown; message?: unknown };
  return (
    e.name === 'NEEDS_AUTHENTICATION_ERR' ||
    e.code === 'NEEDS_AUTHENTICATION_ERR' ||
    (typeof e.message === 'string' && e.message.includes('NEEDS_AUTHENTICATION_ERR'))
  );
}

/** One call, cut off at its deadline. `signal` stops the request; the timer covers a client that ignores it. */
async function send(path: Route, init: RequestInit, deadline: number): Promise<Sent> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve('timeout');
    }, Math.max(1, deadline - Date.now()));
  });
  try {
    const response = await Promise.race([api.asUser().requestJira(path, { ...init, signal: controller.signal }), timedOut]);
    if (response === 'timeout') return { ok: false, kind: 'timeout' };
    return { ok: true, response };
  } catch (error) {
    if (isConsentError(error)) throw new ConsentRequired(error);
    if (controller.signal.aborted) return { ok: false, kind: 'timeout' };
    return { ok: false, kind: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function jiraTime(response: APIResponse): number | null {
  const header = response.headers.get('date');
  const time = header ? Date.parse(header) : Number.NaN;
  return Number.isFinite(time) ? time : null;
}

async function failure(response: APIResponse): Promise<JiraFailure> {
  const status = response.status;
  if (status === 404) return { ok: false, kind: 'not-found', status };
  if (status === 401 || status === 403) return { ok: false, kind: 'forbidden', status };
  if (status === 429 || status >= 500) {
    const seconds = Number(response.headers.get('retry-after'));
    return Number.isFinite(seconds) && seconds >= 0
      ? { ok: false, kind: 'busy', status, retryAfterMs: seconds * 1_000 }
      : { ok: false, kind: 'busy', status };
  }
  let jiraMessage: string | undefined;
  try {
    jiraMessage = jiraReason(await response.json());
  } catch {
    jiraMessage = undefined;
  }
  return jiraMessage === undefined ? { ok: false, kind: 'rejected', status } : { ok: false, kind: 'rejected', status, jiraMessage };
}

async function json(response: APIResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/** Jira writes offsets as +0000; Date.parse wants +00:00. */
function parseTime(value: unknown): number {
  if (typeof value !== 'string') return Number.NaN;
  return Date.parse(value.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
}

const JSON_HEADERS = { Accept: 'application/json' };

export const forgeJira: JiraClient = {
  async getIssue(ref, deadline): Promise<JiraResult<IssueData>> {
    const sent = await send(route`/rest/api/3/issue/${ref.value}?fields=summary,description`, { headers: JSON_HEADERS }, deadline);
    if (!sent.ok) return sent;
    if (!sent.response.ok) return failure(sent.response);
    const body = (await json(sent.response)) as { id?: unknown; key?: unknown; fields?: { summary?: unknown; description?: unknown } } | null;
    const id = text(body?.id);
    if (body === null || id === '') return { ok: false, kind: 'rejected', status: sent.response.status };
    return {
      ok: true,
      value: { id, key: text(body.key), summary: text(body.fields?.summary), description: body.fields?.description ?? null },
      jiraTime: jiraTime(sent.response),
    };
  },

  async canEdit(issueId, deadline): Promise<JiraResult<boolean>> {
    const sent = await send(route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=EDIT_ISSUES`, { headers: JSON_HEADERS }, deadline);
    if (!sent.ok) return sent;
    if (!sent.response.ok) return failure(sent.response);
    const body = (await json(sent.response)) as { permissions?: { EDIT_ISSUES?: { havePermission?: unknown } } } | null;
    return { ok: true, value: body?.permissions?.EDIT_ISSUES?.havePermission === true, jiraTime: jiraTime(sent.response) };
  },

  async putDescription(issueId, doc: Doc, deadline): Promise<JiraResult<null>> {
    const sent = await send(
      route`/rest/api/3/issue/${issueId}`,
      { method: 'PUT', headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(descriptionBody(doc)) },
      deadline,
    );
    if (!sent.ok) return sent;
    if (!sent.response.ok) return failure(sent.response);
    return { ok: true, value: null, jiraTime: jiraTime(sent.response) };
  },

  async recentChanges(issueId, count, deadline): Promise<JiraResult<Change[]>> {
    const first = await send(route`/rest/api/3/issue/${issueId}/changelog?maxResults=1`, { headers: JSON_HEADERS }, deadline);
    if (!first.ok) return first;
    if (!first.response.ok) return failure(first.response);
    const total = Number((await json(first.response) as { total?: unknown } | null)?.total ?? 0);
    const startAt = Math.max(0, (Number.isFinite(total) ? total : 0) - count);
    const page = await send(route`/rest/api/3/issue/${issueId}/changelog?startAt=${startAt}&maxResults=${count}`, { headers: JSON_HEADERS }, deadline);
    if (!page.ok) return page;
    if (!page.response.ok) return failure(page.response);
    const body = (await json(page.response)) as { values?: unknown } | null;
    const values = Array.isArray(body?.values) ? body.values : [];
    const changes: Change[] = [];
    for (const entry of values as Array<{ author?: { accountId?: unknown; displayName?: unknown }; created?: unknown; items?: unknown }>) {
      const created = parseTime(entry.created);
      if (!Number.isFinite(created)) continue;
      const items = Array.isArray(entry.items) ? (entry.items as Array<{ fieldId?: unknown; field?: unknown }>) : [];
      changes.push({
        accountId: typeof entry.author?.accountId === 'string' ? entry.author.accountId : null,
        authorName: text(entry.author?.displayName),
        created,
        fields: items.map((item) => text(item.fieldId) || text(item.field)).filter((name) => name !== ''),
      });
    }
    return { ok: true, value: changes, jiraTime: jiraTime(page.response) };
  },
};
