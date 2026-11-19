// The entry points' logic: input checks, consent, the tools' answers and the logs (design 4.3, 4.10, 7).

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { samples, type Doc } from '@roundtrip/core';
import { DIALOG_BUDGET, TOOL_BUDGET } from '../src/backend/budget.ts';
import {
  accountIdFrom,
  handleLoad,
  handleReadTool,
  handleSave,
  handleUpdateTool,
  type HandlerDeps,
  type LogLine,
} from '../src/backend/handlers.ts';
import { MESSAGES } from '../src/backend/outcomes.ts';
import { FakeClock, FakeJira } from './fake-jira.ts';

const DOC = samples['imageInList']?.document as Doc;
const SUMMARY = 'Login fails with an expired password';

let jira: FakeJira;
let logs: LogLine[];
let dialogDeps: HandlerDeps;
let toolDeps: HandlerDeps;
const dialogContext = { accountId: 'user-1', extension: { issue: { id: '10042', key: 'SCRUM-8' } } };
const toolContext = { principal: { accountId: 'user-1' } };

beforeEach(() => {
  const clock = new FakeClock();
  jira = new FakeJira(clock);
  jira.add({ id: '10042', key: 'SCRUM-8', summary: SUMMARY, description: DOC });
  logs = [];
  dialogDeps = { jira, clock, budget: DIALOG_BUDGET, log: (line) => logs.push(line) };
  toolDeps = { ...dialogDeps, budget: TOOL_BUDGET };
});

describe('the dialog', () => {
  test('load reads the issue from the Forge context', async () => {
    const result = await handleLoad(dialogDeps, dialogContext);
    assert.ok(result.ok);
    assert.equal(result.issue.key, 'SCRUM-8');
  });

  test('load without an issue in the context makes no Jira call', async () => {
    const result = await handleLoad(dialogDeps, { accountId: 'user-1' });
    assert.equal(result.ok, false);
    assert.equal(jira.calls.length, 0);
  });

  test('save writes the edit for the issue in the context, and ignores an issue in the payload', async () => {
    const loaded = await handleLoad(dialogDeps, dialogContext);
    assert.ok(loaded.ok);
    const markdown = loaded.issue.markdown.replace('Open the login page.', 'Open the sign-in page.');
    const result = await handleSave(dialogDeps, dialogContext, { markdown, version: loaded.issue.version, issue: 'OTHER-1' });
    assert.equal(result.outcome, 'saved', JSON.stringify(result));
    assert.equal(jira.puts[0]?.issueId, '10042');
  });

  test('missing consent is thrown on unchanged, so Forge can show "Allow access"', async () => {
    jira.script('getIssue', { consent: true });
    await assert.rejects(handleLoad(dialogDeps, dialogContext), /NEEDS_AUTHENTICATION_ERR/);
    const loaded = await handleLoad(dialogDeps, dialogContext);
    assert.ok(loaded.ok);
    jira.script('getIssue', { consent: true });
    await assert.rejects(handleSave(dialogDeps, dialogContext, { markdown: loaded.issue.markdown, version: loaded.issue.version }), /NEEDS_AUTHENTICATION_ERR/);
  });

  test('a bad save payload is refused before any Jira call', async () => {
    for (const payload of [null, {}, { markdown: 1, version: 'rt1:1:00' }, { markdown: 'x', version: 'nope' }, { markdown: 'x'.repeat(70_001), version: 'x' }]) {
      const result = await handleSave(dialogDeps, dialogContext, payload);
      assert.equal(result.code, 'INPUT_INVALID', JSON.stringify(payload).slice(0, 80));
    }
    assert.equal(jira.calls.length, 0);
  });
});

describe('the read tool', () => {
  test('answers with the issue, version, Markdown, locked parts and the editing rule', async () => {
    const answer = (await handleReadTool(toolDeps, { issue: 'scrum-8' }, toolContext)) as Record<string, unknown>;
    assert.deepEqual(answer['issue'], { key: 'SCRUM-8', id: '10042', summary: SUMMARY });
    assert.equal(answer['canEdit'], true);
    assert.match(String(answer['version']), /^rt1:10042:[0-9a-f]{64}$/);
    assert.ok(String(answer['markdown']).includes('```locked:image/1'));
    assert.deepEqual(answer['lockedParts'], [{ id: 'image/1', kind: 'image', label: 'login-error.png', line: 6 }]);
    assert.ok(String(answer['howToEdit']).includes('dryRun true'));
  });

  test('an issue that is not a key or an ID is refused without calling Jira', async () => {
    for (const issue of [undefined, '', 'SCRUM', '../etc', 'SCRUM-8/../../x', -4, 'SCRUM-0']) {
      const answer = (await handleReadTool(toolDeps, { issue }, toolContext)) as Record<string, unknown>;
      assert.equal(answer['code'], 'INPUT_INVALID', String(issue));
      assert.equal(answer['input'], 'issue');
    }
    assert.equal(jira.calls.length, 0);
  });

  test('missing consent becomes instructions', async () => {
    jira.script('getIssue', { consent: true });
    const answer = (await handleReadTool(toolDeps, { issue: 'SCRUM-8' }, toolContext)) as Record<string, unknown>;
    assert.deepEqual(answer, { outcome: 'error', code: 'CONSENT_REQUIRED', message: MESSAGES.CONSENT_REQUIRED });
  });
});

describe('the update tool', () => {
  async function read(): Promise<{ markdown: string; version: string }> {
    const answer = (await handleReadTool(toolDeps, { issue: 'SCRUM-8' }, toolContext)) as { markdown: string; version: string };
    return answer;
  }

  test('a dry run previews the change as text, and writes nothing', async () => {
    const { markdown, version } = await read();
    const edited = markdown.replace('Nothing else happens.', 'The page reloads.');
    const answer = (await handleUpdateTool(toolDeps, { issue: 'SCRUM-8', markdown: edited, version, dryRun: true }, toolContext)) as Record<string, unknown>;
    assert.equal(answer['outcome'], 'would-save');
    assert.ok(String(answer['diff']).includes('+ 3. The page reloads.'), String(answer['diff']));
    assert.ok(String(answer['diff']).includes('- 3. Nothing else happens.'));
    assert.equal(jira.puts.length, 0);
  });

  test('dryRun false saves, and returns the version for the next edit', async () => {
    const { markdown, version } = await read();
    const edited = markdown.replace('Nothing else happens.', 'The page reloads.');
    const answer = (await handleUpdateTool(toolDeps, { issue: 'SCRUM-8', markdown: edited, version, dryRun: 'false' }, toolContext)) as Record<string, unknown>;
    assert.equal(answer['outcome'], 'saved');
    assert.match(String(answer['version']), /^rt1:10042:/);
    assert.notEqual(answer['version'], version);
    assert.equal(jira.puts.length, 1);
  });

  test('a missing or unclear dryRun is refused without reading or writing', async () => {
    const { markdown, version } = await read();
    const calls = jira.calls.length;
    for (const dryRun of [undefined, null, 'yes', 1, 0, 'TRUE ish']) {
      const answer = (await handleUpdateTool(toolDeps, { issue: 'SCRUM-8', markdown, version, dryRun }, toolContext)) as Record<string, unknown>;
      assert.equal(answer['code'], 'INPUT_INVALID');
      assert.equal(answer['input'], 'dryRun');
    }
    assert.equal(jira.calls.length, calls);
  });

  test('each bad input is named', async () => {
    const { markdown, version } = await read();
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ markdown, version, dryRun: true }, 'issue'],
      [{ issue: 'SCRUM-8', version, dryRun: true }, 'markdown'],
      [{ issue: 'SCRUM-8', markdown, version: 'rt1:10042:abc', dryRun: true }, 'version'],
    ];
    for (const [payload, input] of cases) {
      const answer = (await handleUpdateTool(toolDeps, payload, toolContext)) as Record<string, unknown>;
      assert.equal(answer['input'], input);
    }
  });

  test('a refusal lists each reason with its code and line', async () => {
    const { markdown, version } = await read();
    const edited = markdown.replace('```locked:image/1', '```locked:image/7');
    const answer = (await handleUpdateTool(toolDeps, { issue: 'SCRUM-8', markdown: edited, version, dryRun: true }, toolContext)) as {
      outcome: string;
      reasons: Array<{ code: string; line?: number }>;
    };
    assert.equal(answer.outcome, 'refused');
    assert.ok(answer.reasons.some((r) => r.code === 'TOKEN_UNKNOWN' && typeof r.line === 'number'));
    assert.ok(answer.reasons.some((r) => r.code === 'TOKEN_MISSING'));
  });
});

describe('logs', () => {
  test('log lines hold the operation, outcome and time, and never content, keys, IDs or names', async () => {
    const loaded = await handleLoad(dialogDeps, dialogContext);
    assert.ok(loaded.ok);
    const edited = loaded.issue.markdown.replace('Open the login page.', 'Open the sign-in page.');
    await handleSave(dialogDeps, dialogContext, { markdown: edited, version: loaded.issue.version });
    await handleReadTool(toolDeps, { issue: 'SCRUM-8' }, toolContext);
    await handleUpdateTool(toolDeps, { issue: 'SCRUM-8', markdown: 'x', version: loaded.issue.version, dryRun: true }, toolContext);
    assert.equal(logs.length, 4);
    const text = JSON.stringify(logs);
    for (const secret of ['SCRUM-8', '10042', SUMMARY, 'sign-in', 'login-error', 'user-1', 'Alex', 'rt1:']) {
      assert.ok(!text.includes(secret), `the logs contain ${secret}`);
    }
    for (const line of logs) assert.deepEqual(Object.keys(line).sort(), ['ms', 'op', 'outcome', 'retries']);
  });
});

test('the account ID comes only from the Forge context', () => {
  assert.equal(accountIdFrom({ accountId: 'a-1' }), 'a-1');
  assert.equal(accountIdFrom({ principal: { accountId: 'a-2' } }), 'a-2');
  assert.equal(accountIdFrom({}), null);
  assert.equal(accountIdFrom(undefined), null);
});
