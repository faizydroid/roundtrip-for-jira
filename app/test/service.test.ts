// The service against the fake Jira: every case in design section 11.1.

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { fingerprint, samples, type Doc } from '@roundtrip/core';
import { DIALOG_BUDGET } from '../src/backend/budget.ts';
import { ConsentRequired, descriptionBody } from '../src/backend/jira.ts';
import { MESSAGES } from '../src/backend/outcomes.ts';
import { checkAndSave, readIssue, type Deps, type SaveRequest } from '../src/backend/service.ts';
import { makeVersion, parseVersion } from '../src/backend/version.ts';
import { FakeClock, FakeJira, budget, clone } from './fake-jira.ts';

const DOC = samples['imageInList']?.document as Doc;
const OTHER = samples['mention']?.document as Doc;

let clock: FakeClock;
let jira: FakeJira;
let deps: Deps;

beforeEach(() => {
  clock = new FakeClock();
  jira = new FakeJira(clock);
  jira.add({ id: '10042', key: 'SCRUM-8', summary: 'Login fails with an expired password', description: DOC });
  jira.add({ id: '10043', key: 'SCRUM-9', summary: 'Another issue', description: OTHER });
  deps = { jira, clock, budget: DIALOG_BUDGET };
});

async function open(id = '10042'): Promise<{ markdown: string; version: string }> {
  const { result } = await readIssue(deps, { kind: 'id', value: id });
  assert.ok(result.ok, JSON.stringify(result));
  return { markdown: result.issue.markdown, version: result.issue.version };
}

function request(markdown: string, version: string, overrides: Partial<SaveRequest> = {}): SaveRequest {
  const parsed = parseVersion(version);
  assert.ok(parsed);
  return { ref: { kind: 'id', value: '10042' }, markdown, version: parsed, dryRun: false, accountId: 'user-1', ...overrides };
}

const edit = (markdown: string): string => {
  const edited = markdown.replace('Open the login page.', 'Open the sign-in page.');
  assert.notEqual(edited, markdown);
  return edited;
};

describe('reading', () => {
  test('returns the Markdown, locked parts, version and edit permission', async () => {
    const { result } = await readIssue(deps, { kind: 'key', value: 'SCRUM-8' });
    assert.ok(result.ok);
    assert.equal(result.issue.key, 'SCRUM-8');
    assert.equal(result.issue.canEdit, true);
    assert.deepEqual(result.issue.locked.map((p) => p.id), ['image/1']);
    assert.equal(result.issue.version, makeVersion('10042', fingerprint(DOC) as string));
    assert.deepEqual(result.issue.adf, DOC);
  });

  test('a user who can view but not edit gets canEdit false', async () => {
    (jira.issues.get('10042') as { canEdit: boolean }).canEdit = false;
    const { result } = await readIssue(deps, { kind: 'id', value: '10042' });
    assert.ok(result.ok);
    assert.equal(result.issue.canEdit, false);
  });

  test('an empty description is an empty text', async () => {
    jira.add({ id: '10050', key: 'SCRUM-20', description: null });
    const { result } = await readIssue(deps, { kind: 'id', value: '10050' });
    assert.ok(result.ok);
    assert.equal(result.issue.markdown, '');
  });

  test('not found and forbidden give the same message', async () => {
    const missing = await readIssue(deps, { kind: 'key', value: 'NOPE-1' });
    jira.script('getIssue', { fail: { ok: false, kind: 'forbidden', status: 403 } });
    const forbidden = await readIssue(deps, { kind: 'id', value: '10042' });
    assert.deepEqual(missing.result, { ok: false, code: 'NOT_FOUND', message: MESSAGES.NOT_FOUND });
    assert.deepEqual(forbidden.result, missing.result);
  });

  test('a description the core library can\'t read is an error with its reason', async () => {
    jira.add({ id: '10051', key: 'SCRUM-21', description: { type: 'doc', version: 2, content: [] } });
    const { result } = await readIssue(deps, { kind: 'id', value: '10051' });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'INPUT_INVALID');
  });
});

describe('checking and saving', () => {
  test('an allowed edit is saved, with only the description sent, and a clean read-back', async () => {
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved', JSON.stringify(result));
    assert.equal(jira.puts.length, 1);
    assert.deepEqual(Object.keys(descriptionBody(jira.puts[0]?.doc as Doc)), ['fields']);
    assert.deepEqual(Object.keys(descriptionBody(jira.puts[0]?.doc as Doc).fields), ['description']);
    assert.deepEqual(result.warnings, []);
    const stored = jira.issues.get('10042')?.description;
    assert.equal(result.version, makeVersion('10042', fingerprint(stored) as string));
    assert.equal(result.stored?.markdown, edit(markdown));
    // The image inside the list item is kept exactly.
    const list = (stored as Doc).content[1] as { content: Array<{ content: unknown[] }> };
    assert.deepEqual(list.content[1]?.content[1], (DOC.content[1] as { content: Array<{ content: unknown[] }> }).content[1]?.content[1]);
  });

  test('no change writes nothing', async () => {
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(markdown, version));
    assert.equal(result.outcome, 'no-change');
    assert.equal(result.version, version);
    assert.equal(jira.puts.length, 0);
  });

  test('removing a locked part is refused, and nothing is written', async () => {
    const { markdown, version } = await open();
    const edited = markdown.replace(/ *```locked:image\/1\n[\s\S]*?```\n/, '');
    assert.notEqual(edited, markdown);
    const { result } = await checkAndSave(deps, request(edited, version));
    assert.equal(result.outcome, 'refused');
    assert.ok(result.reasons.some((r) => r.code === 'TOKEN_MISSING'), JSON.stringify(result.reasons));
    assert.ok(result.diff && result.diff.length > 0);
    assert.equal(jira.puts.length, 0);
  });

  test('a dry run the guard allows writes nothing, and returns the diff and counts', async () => {
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(edit(markdown), version, { dryRun: true }));
    assert.equal(result.outcome, 'would-save');
    assert.equal(result.counts?.blocksChanged, 1);
    assert.ok(result.diff?.some((item) => item.kind === 'line' && item.op === 'insert'));
    assert.equal(jira.puts.length, 0);
  });

  test('a stale version is refused, and nothing is written', async () => {
    const { markdown, version } = await open();
    const issue = jira.issues.get('10042');
    assert.ok(issue);
    const changed = clone(DOC);
    (changed.content[0] as { content: Array<{ text: string }> }).content[0] = { text: 'Steps to reproduce, updated:', type: 'text' } as never;
    issue.description = changed;
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'refused');
    assert.deepEqual(result.reasons.map((r) => r.code), ['STALE_BASE']);
    assert.equal(jira.puts.length, 0);
  });

  test('a version from another issue is refused, and nothing is written', async () => {
    const other = await open('10043');
    const { result } = await checkAndSave(deps, request(other.markdown, other.version));
    assert.equal(result.outcome, 'refused');
    assert.deepEqual(result.reasons.map((r) => r.code), ['WRONG_ISSUE']);
    assert.ok(result.reasons[0]?.message.includes('SCRUM-8'));
    assert.equal(jira.puts.length, 0);
  });

  test('a read-back that only adds localId gives no warning, and the version is the stored one', async () => {
    jira.store = (doc) => {
      const copy = clone(doc);
      for (const block of copy.content) (block as { attrs?: Record<string, unknown> }).attrs = { ...((block as { attrs?: Record<string, unknown> }).attrs ?? {}), localId: 'jira-added-1' };
      return copy;
    };
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved');
    assert.deepEqual(result.warnings, []);
    assert.equal(result.version, makeVersion('10042', fingerprint(jira.issues.get('10042')?.description) as string));
    assert.notEqual(result.version, makeVersion('10042', fingerprint(jira.puts[0]?.doc) as string));
  });

  test('a read-back without a locked part warns, naming the part', async () => {
    jira.store = (doc) => {
      const copy = clone(doc);
      const list = copy.content[1] as { content: Array<{ content: unknown[] }> };
      list.content[1] = { ...list.content[1], content: [list.content[1]?.content[0]] } as never;
      return copy;
    };
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved');
    assert.ok(result.warnings[0]?.includes('didn\'t keep the image "login-error.png"'), JSON.stringify(result.warnings));
  });

  test("someone else's change in the window is reported, by name", async () => {
    jira.beforeWrite = (issueId) => jira.addChange(issueId, 'user-2', 'Sam Other');
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved');
    assert.equal(result.warnings.length, 1, JSON.stringify(result.warnings));
    assert.ok(result.warnings[0]?.startsWith('Sam Other also changed the description'));
  });

  test("the user's own earlier change, before the fresh read, isn't reported", async () => {
    jira.addChange('10042', 'user-1', 'Alex Example', clock.now() - 10 * 60_000);
    jira.addChange('10042', 'user-2', 'Sam Other', clock.now() - 5 * 60_000);
    const { markdown, version } = await open();
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved');
    assert.deepEqual(result.warnings, []);
  });

  test('403 on the write is NO_PERMISSION', async () => {
    const { markdown, version } = await open();
    (jira.issues.get('10042') as { canEdit: boolean }).canEdit = false;
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'error');
    assert.equal(result.code, 'NO_PERMISSION');
    assert.deepEqual(jira.issues.get('10042')?.description, DOC);
  });

  test('404 and a forbidden read are NOT_FOUND, with one message', async () => {
    const { markdown, version } = await open();
    const missing = await checkAndSave(deps, request(markdown, version, { ref: { kind: 'key', value: 'NOPE-1' } }));
    jira.script('getIssue', { fail: { ok: false, kind: 'forbidden', status: 403 } });
    const forbidden = await checkAndSave(deps, request(markdown, version));
    assert.equal(missing.result.code, 'NOT_FOUND');
    assert.equal(forbidden.result.code, 'NOT_FOUND');
    assert.equal(missing.result.message, forbidden.result.message);
  });

  test('missing consent is thrown to the caller', async () => {
    const { markdown, version } = await open();
    jira.script('getIssue', { consent: true });
    await assert.rejects(checkAndSave(deps, request(edit(markdown), version)), ConsentRequired);
    jira.script('getIssue', { consent: true });
    await assert.rejects(readIssue(deps, { kind: 'id', value: '10042' }), ConsentRequired);
  });

  test('429 with Retry-After on the read is retried once, then saves', async () => {
    const { markdown, version } = await open();
    const before = jira.count('getIssue');
    jira.script('getIssue', { fail: { ok: false, kind: 'busy', status: 429, retryAfterMs: 1_000 } });
    const { result, retries } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved', JSON.stringify(result));
    assert.equal(retries, 1);
    assert.equal(jira.count('getIssue') - before, 3, 'the failed read, the retry and the read-back');
  });

  test('503 twice is JIRA_BUSY, and nothing is written', async () => {
    const { markdown, version } = await open();
    const busy = { fail: { ok: false as const, kind: 'busy' as const, status: 503 } };
    jira.script('getIssue', busy, busy);
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.code, 'JIRA_BUSY');
    assert.equal(jira.puts.length, 0);
  });

  test('a slow read that leaves no time to write is TOO_SLOW, and nothing is written', async () => {
    const { markdown, version } = await open();
    deps = { ...deps, budget: budget({ total: 10_000, read: 6_000, write: 8_000 }) };
    jira.script('getIssue', { delay: 5_000 });
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.code, 'TOO_SLOW');
    assert.equal(jira.puts.length, 0);
  });

  test('a write that times out is WRITE_UNCERTAIN, after exactly one write', async () => {
    const { markdown, version } = await open();
    jira.script('putDescription', { delay: 999_999 });
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.code, 'WRITE_UNCERTAIN');
    assert.equal(result.message, MESSAGES.WRITE_UNCERTAIN);
    assert.equal(jira.puts.length, 1);
  });

  test('a 5xx answer to the write is WRITE_UNCERTAIN, and 429 is JIRA_BUSY', async () => {
    const { markdown, version } = await open();
    jira.script('putDescription', { fail: { ok: false, kind: 'busy', status: 502 } });
    assert.equal((await checkAndSave(deps, request(edit(markdown), version))).result.code, 'WRITE_UNCERTAIN');
    jira.script('putDescription', { fail: { ok: false, kind: 'busy', status: 429 } });
    assert.equal((await checkAndSave(deps, request(edit(markdown), version))).result.code, 'JIRA_BUSY');
  });

  test("400 on the write is JIRA_REJECTED, with Jira's reason", async () => {
    const { markdown, version } = await open();
    jira.script('putDescription', { fail: { ok: false, kind: 'rejected', status: 400, jiraMessage: 'CONTENT_LIMIT_EXCEEDED' } });
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.code, 'JIRA_REJECTED');
    assert.ok(result.message.includes('CONTENT_LIMIT_EXCEEDED'));
  });

  test('a read-back that fails still reports the save, with a warning and no version', async () => {
    const { markdown, version } = await open();
    const original = jira.getIssue.bind(jira);
    let reads = 0;
    jira.getIssue = async (ref, deadline) => {
      reads++;
      if (reads === 2) return { ok: false, kind: 'busy', status: 503 };
      return original(ref, deadline);
    };
    const { result } = await checkAndSave(deps, request(edit(markdown), version));
    assert.equal(result.outcome, 'saved');
    assert.equal(result.version, undefined);
    assert.ok(result.warnings.some((w) => w.includes("couldn't read the description back")));
  });
});
