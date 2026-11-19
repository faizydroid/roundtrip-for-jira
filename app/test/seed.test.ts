// The test-issue script's checks (design 12): configuration, the request body and the issue type.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samples, type Doc } from '@roundtrip/core';
import { issueBody, pickIssueType, readConfig } from '../scripts/seed-test-issues.ts';

const GOOD = {
  ROUNDTRIP_SITE: 'https://Example.atlassian.net/jira/',
  ROUNDTRIP_EMAIL: 'owner@example.com',
  ROUNDTRIP_API_TOKEN: 'not-a-real-token',
  ROUNDTRIP_PROJECT: 'scrum',
};

test('a full configuration is read and normalized', () => {
  const read = readConfig(GOOD);
  assert.ok(read.ok);
  assert.equal(read.config.host, 'example.atlassian.net');
  assert.equal(read.config.project, 'SCRUM');
});

test('missing variables are named, and the token is never echoed', () => {
  const read = readConfig({ ...GOOD, ROUNDTRIP_API_TOKEN: '', ROUNDTRIP_EMAIL: undefined });
  assert.equal(read.ok, false);
  if (read.ok) return;
  assert.match(read.problems[0] ?? '', /ROUNDTRIP_EMAIL, ROUNDTRIP_API_TOKEN/);
  const bad = readConfig({ ...GOOD, ROUNDTRIP_SITE: 'evil.example.com' });
  assert.equal(bad.ok, false);
  assert.ok(!JSON.stringify(bad).includes('not-a-real-token'));
});

test('the token is sent only to an atlassian.net site', () => {
  for (const site of ['example.com', 'atlassian.net', 'x.atlassian.net.evil.com', 'http://1.2.3.4']) {
    assert.equal(readConfig({ ...GOOD, ROUNDTRIP_SITE: site }).ok, false, site);
  }
});

test('the body creates an issue with the sample as its description', () => {
  const sample = samples['imageInList'];
  assert.ok(sample);
  assert.deepEqual(issueBody('SCRUM', '10001', sample.title, sample.document as Doc), {
    fields: {
      project: { key: 'SCRUM' },
      issuetype: { id: '10001' },
      summary: 'Roundtrip sample: Image inside a list item',
      description: sample.document,
    },
  });
});

test('the issue type is Task when there is one, else the first type that is not a subtask', () => {
  assert.deepEqual(pickIssueType([{ id: '1', name: 'Story' }, { id: '2', name: 'Task' }]), { id: '2', name: 'Task' });
  assert.deepEqual(pickIssueType([{ id: '3', name: 'Subtask', subtask: true }, { id: '4', name: 'Bug' }]), { id: '4', name: 'Bug' });
  assert.equal(pickIssueType([{ id: '5', name: 'Subtask', subtask: true }]), null);
});
