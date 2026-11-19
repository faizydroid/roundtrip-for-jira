// Versions, input checks, the read-back comparison, the history check and the timer.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { samples, type Doc } from '@roundtrip/core';
import { Timer } from '../src/backend/budget.ts';
import { otherChanges } from '../src/backend/history.ts';
import { checkDryRun, checkIssue, checkMarkdown, checkVersion } from '../src/backend/inputs.ts';
import { compareReadback, withoutAddedAttrs } from '../src/backend/readback.ts';
import { makeVersion, parseVersion } from '../src/backend/version.ts';
import { FakeClock, clone } from './fake-jira.ts';

const HEX = 'a'.repeat(64);

describe('versions', () => {
  test('round trip', () => {
    const version = makeVersion('10042', `sha256:${HEX}`);
    assert.equal(version, `rt1:10042:${HEX}`);
    assert.deepEqual(parseVersion(version), { issueId: '10042', fingerprint: `sha256:${HEX}` });
  });
  test('anything else is not a version', () => {
    for (const bad of ['', 'rt1:10042', `rt2:10042:${HEX}`, `rt1:0:${HEX}`, `rt1:10042:${'A'.repeat(64)}`, `rt1:10042:${HEX}x`, ` rt1:1:${HEX}`]) {
      assert.equal(parseVersion(bad), null, bad);
    }
  });
});

describe('inputs', () => {
  test('issue keys are uppercased, IDs are kept', () => {
    assert.deepEqual(checkIssue(' scrum-8 '), { ok: true, value: { kind: 'key', value: 'SCRUM-8' } });
    assert.deepEqual(checkIssue('10042'), { ok: true, value: { kind: 'id', value: '10042' } });
    assert.deepEqual(checkIssue(10042), { ok: true, value: { kind: 'id', value: '10042' } });
    assert.equal(checkIssue('SCRUM-8?fields=x').ok, false);
    assert.equal(checkIssue('A'.repeat(300) + '-1').ok, false);
  });
  test('Markdown up to the limit', () => {
    assert.equal(checkMarkdown('x'.repeat(70_000)).ok, true);
    assert.equal(checkMarkdown('x'.repeat(70_001)).ok, false);
    assert.equal(checkMarkdown(undefined).ok, false);
  });
  test('dryRun: booleans, and the words true and false', () => {
    assert.deepEqual(checkDryRun(true), { ok: true, value: true });
    assert.deepEqual(checkDryRun(' False '), { ok: true, value: false });
    for (const bad of [undefined, null, 0, 1, 'yes', '']) assert.equal(checkDryRun(bad).ok, false);
  });
  test('versions are trimmed and checked', () => {
    assert.equal(checkVersion(` rt1:5:${HEX} `).ok, true);
    assert.equal(checkVersion(5).ok, false);
  });
});

describe('read-back', () => {
  const doc = samples['everything']?.document as Doc;

  test('localId that Jira adds is ignored, and only that', () => {
    const stored = clone(doc);
    for (const block of stored.content) (block as { attrs?: Record<string, unknown> }).attrs = { ...((block as { attrs?: Record<string, unknown> }).attrs ?? {}), localId: 'x' };
    assert.equal(compareReadback(doc, stored).same, true);
    assert.deepEqual(withoutAddedAttrs({ type: 'p', attrs: { localId: 'x' } }), { type: 'p' });
    assert.deepEqual(withoutAddedAttrs({ type: 'p', attrs: { level: 2, localId: 'x' } }), { type: 'p', attrs: { level: 2 } });
  });

  test('a changed paragraph is reported with a diff', () => {
    const stored = clone(doc);
    const last = stored.content[stored.content.length - 1] as { content: Array<{ text?: string }> };
    (last.content[0] as { text: string }).text = 'Notes, changed by Jira: ';
    const report = compareReadback(doc, stored);
    assert.equal(report.same, false);
    assert.ok(report.diff && report.diff.some((item) => item.kind === 'line' && item.op === 'insert'));
  });

  test('a hidden change, with the same Markdown, is reported as a hidden change', () => {
    const stored = clone(doc);
    (stored.content[1] as { content: Array<{ attrs?: Record<string, unknown> }> }).content[1] = {
      type: 'mention',
      attrs: { id: '712020:00000000-0000-4000-8000-000000000001', text: '@Alex Example', accessLevel: 'CONTAINER' },
    } as never;
    const report = compareReadback(doc, stored);
    assert.equal(report.same, false);
    assert.ok(report.warnings[0]?.includes('hidden details'), JSON.stringify(report));
  });
});

describe('history', () => {
  const at = 1_000_000;
  const change = (accountId: string | null, created: number, fields = ['description']) => ({ accountId, authorName: accountId ?? '', created, fields });

  test('drops the user\'s own latest write, old changes and other fields', () => {
    const changes = [change('u2', at - 5_000), change('u1', at + 100), change('u3', at + 50, ['summary']), change('u2', at + 200)];
    assert.deepEqual(otherChanges(changes, at, 'u1').map((c) => c.accountId), ['u2']);
  });

  test('a change by another person just inside the one-second margin counts', () => {
    assert.equal(otherChanges([change('u2', at - 900), change('u1', at + 10)], at, 'u1').length, 1);
  });

  test('without a known user, the latest change is taken as the app\'s own', () => {
    assert.deepEqual(otherChanges([change('u2', at + 1), change('u3', at + 2)], at, null).map((c) => c.accountId), ['u2']);
  });
});

test('the timer caps each call at its own limit and at the end of the request', () => {
  const clock = new FakeClock();
  const timer = new Timer(clock, 10_000);
  assert.equal(timer.deadline(3_000), clock.now() + 3_000);
  clock.time += 8_000;
  assert.equal(timer.deadline(3_000), clock.now() + 2_000);
  assert.equal(timer.fits(2_000), true);
  assert.equal(timer.fits(2_001), false);
});

test("the app never uses asApp(): every Jira call runs as the user (requirement 6.3)", () => {
  const root = new URL('../src/', import.meta.url);
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  walk(root.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  assert.ok(files.length >= 10);
  for (const file of files) assert.ok(!readFileSync(file, 'utf8').includes('asApp'), file);
});
