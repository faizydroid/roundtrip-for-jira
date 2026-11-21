// Reading pasted JSON (design 5, requirement 5).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samples } from '@roundtrip/core';
import { prepare } from '../src/model.ts';
import { MAX_PASTE_CHARS, readPasted } from '../src/paste.ts';

const DOC = samples['mention']?.document;

test('an ADF document is read as it is', () => {
  assert.deepEqual(readPasted(JSON.stringify(DOC)), { ok: true, doc: DOC, issueKey: null });
});

test("Jira's REST API v3 answer gives its description and the issue's key", () => {
  const answer = { expand: 'renderedFields', id: '10042', self: 'https://example.atlassian.net/rest/api/3/issue/10042', key: 'DEMO-7', fields: { description: DOC } };
  assert.deepEqual(readPasted(`\n  ${JSON.stringify(answer, null, 2)}\n`), { ok: true, doc: DOC, issueKey: 'DEMO-7' });
});

test('an empty description from the REST API opens as an empty one', () => {
  assert.deepEqual(readPasted('{"key":"DEMO-8","fields":{"description":null}}'), { ok: true, doc: null, issueKey: 'DEMO-8' });
});

test("a key that isn't an issue key is left out of the title", () => {
  const read = readPasted(JSON.stringify({ key: '<b>x</b>', fields: { description: DOC } }));
  assert.ok(read.ok);
  assert.equal(read.issueKey, null);
});

test('each kind of wrong paste is refused with its own reason', () => {
  const reason = (text: string) => {
    const read = readPasted(text);
    assert.equal(read.ok, false, text.slice(0, 40));
    return read.ok ? '' : read.message;
  };
  assert.equal(reason('   '), 'Paste the JSON first.');
  assert.match(reason('hello'), /^This isn't JSON\./);
  assert.match(reason('{"key":"DEMO-1","fields":{"description":"h1. Wiki markup"}}'), /REST API v2 format/);
  assert.match(reason('[1, 2, 3]'), /no ADF document/);
  assert.match(reason('{"type":"paragraph","content":[]}'), /no ADF document/);
  assert.equal(reason('x'.repeat(MAX_PASTE_CHARS + 1)), 'This is too long to be a Jira description.');
});

test("a document the core library can't read is refused when the page opens it, with the library's reason", () => {
  const read = readPasted(JSON.stringify({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(70_000) }] }] }));
  assert.ok(read.ok, 'it is JSON with a document in it');
  const prepared = prepare(read.doc);
  assert.equal(prepared.ok, false);
  assert.ok(!prepared.ok && /65,536|65536|limit/i.test(prepared.message), !prepared.ok ? prepared.message : '');
});
