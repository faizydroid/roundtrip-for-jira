// An in-memory Jira for the offline tests (design 11.1): issues, permissions, a changelog and a clock,
// with a scripted step for each failure.

import type { Doc } from '@roundtrip/core';
import type { Budget, Clock } from '../src/backend/budget.ts';
import {
  ConsentRequired,
  type Change,
  type IssueData,
  type IssueRef,
  type JiraClient,
  type JiraFailure,
  type JiraResult,
} from '../src/backend/jira.ts';

export function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export class FakeClock implements Clock {
  time = Date.UTC(2026, 10, 20, 10, 0, 0);
  now(): number {
    return this.time;
  }
  async sleep(ms: number): Promise<void> {
    this.time += ms;
  }
}

export type Method = 'getIssue' | 'canEdit' | 'putDescription' | 'recentChanges';
export type Step = { fail: JiraFailure } | { delay: number } | { consent: true };

export interface FakeIssue {
  id: string;
  key: string;
  summary: string;
  description: unknown;
  canEdit: boolean;
  visible: boolean;
}

export class FakeJira implements JiraClient {
  readonly clock: FakeClock;
  readonly issues = new Map<string, FakeIssue>();
  readonly changelog = new Map<string, Change[]>();
  readonly calls: Method[] = [];
  /** Every write attempt, including the ones that fail. */
  readonly puts: Array<{ issueId: string; doc: Doc }> = [];
  readonly steps = new Map<Method, Step[]>();
  latency = 40;
  user = { accountId: 'user-1', name: 'Alex Example' };
  /** What Jira stores for a written description. By default, exactly what was sent. */
  store: (doc: Doc) => unknown = (doc) => clone(doc);
  /** Runs just before a write lands, for example to add someone else's change. */
  beforeWrite: ((issueId: string) => void) | undefined = undefined;

  constructor(clock: FakeClock) {
    this.clock = clock;
  }

  add(issue: { id: string; key: string; description: unknown; summary?: string; canEdit?: boolean; visible?: boolean }): FakeIssue {
    const stored: FakeIssue = {
      id: issue.id,
      key: issue.key,
      summary: issue.summary ?? 'A test issue',
      description: clone(issue.description),
      canEdit: issue.canEdit ?? true,
      visible: issue.visible ?? true,
    };
    this.issues.set(issue.id, stored);
    return stored;
  }

  script(method: Method, ...steps: Step[]): void {
    this.steps.set(method, [...(this.steps.get(method) ?? []), ...steps]);
  }

  addChange(issueId: string, accountId: string | null, authorName: string, created = this.clock.now(), fields = ['description']): void {
    const list = this.changelog.get(issueId) ?? [];
    list.push({ accountId, authorName, created, fields });
    this.changelog.set(issueId, list);
  }

  count(method: Method): number {
    return this.calls.filter((call) => call === method).length;
  }

  private async begin(method: Method, deadline: number): Promise<JiraFailure | null> {
    this.calls.push(method);
    const step = this.steps.get(method)?.shift();
    if (step && 'consent' in step) throw new ConsentRequired(new Error('NEEDS_AUTHENTICATION_ERR: allow access first'));
    const latency = step && 'delay' in step ? step.delay : this.latency;
    if (this.clock.now() + latency > deadline) {
      this.clock.time = Math.max(this.clock.time, deadline);
      return { ok: false, kind: 'timeout' };
    }
    this.clock.time += latency;
    return step && 'fail' in step ? step.fail : null;
  }

  private find(ref: IssueRef): FakeIssue | undefined {
    if (ref.kind === 'id') return this.issues.get(ref.value);
    for (const issue of this.issues.values()) if (issue.key === ref.value) return issue;
    return undefined;
  }

  async getIssue(ref: IssueRef, deadline: number): Promise<JiraResult<IssueData>> {
    const failed = await this.begin('getIssue', deadline);
    if (failed) return failed;
    const issue = this.find(ref);
    if (!issue || !issue.visible) return { ok: false, kind: 'not-found', status: 404 };
    return {
      ok: true,
      value: { id: issue.id, key: issue.key, summary: issue.summary, description: clone(issue.description) },
      jiraTime: this.clock.now(),
    };
  }

  async canEdit(issueId: string, deadline: number): Promise<JiraResult<boolean>> {
    const failed = await this.begin('canEdit', deadline);
    if (failed) return failed;
    const issue = this.issues.get(issueId);
    return { ok: true, value: Boolean(issue && issue.visible && issue.canEdit), jiraTime: this.clock.now() };
  }

  async putDescription(issueId: string, doc: Doc, deadline: number): Promise<JiraResult<null>> {
    const failed = await this.begin('putDescription', deadline);
    this.puts.push({ issueId, doc: clone(doc) });
    if (failed) return failed;
    const issue = this.issues.get(issueId);
    if (!issue || !issue.visible) return { ok: false, kind: 'not-found', status: 404 };
    if (!issue.canEdit) return { ok: false, kind: 'forbidden', status: 403 };
    this.beforeWrite?.(issueId);
    issue.description = this.store(clone(doc));
    this.addChange(issueId, this.user.accountId, this.user.name);
    return { ok: true, value: null, jiraTime: this.clock.now() };
  }

  async recentChanges(issueId: string, count: number, deadline: number): Promise<JiraResult<Change[]>> {
    const failed = await this.begin('recentChanges', deadline);
    if (failed) return failed;
    const list = this.changelog.get(issueId) ?? [];
    return { ok: true, value: clone(list.slice(-count)), jiraTime: this.clock.now() };
  }
}

/** A budget for tests that need a tight one. */
export function budget(overrides: Partial<Budget>): Budget {
  return { total: 20_000, read: 6_000, write: 8_000, readBack: 3_000, history: 3_000, ...overrides };
}
