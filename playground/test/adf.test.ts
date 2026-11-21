// The ADF tab (design 4, requirement 4.3), and the page's claims and links (design 10, requirement 9).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkEdit, samples, toMarkdown } from '@roundtrip/core';
import { adfChanges, adfText, ordered, saveSummary } from '../src/adf.ts';
import { ISSUE_311, JRACLOUD_72631, builtWithKiro, links, reasons, repoUrlFrom, sameCode } from '../src/content.ts';
import { CONTENT_SECURITY_POLICY } from '../src/policy.ts';

describe('the ADF tab', () => {
  const doc = samples['imageInList']?.document;
  const rendered = toMarkdown(doc);
  assert.ok(rendered.ok);
  const verdict = checkEdit({ current: doc, markdown: rendered.markdown.replace('Nothing else happens.', 'Nothing else happens. Added.'), baseFingerprint: rendered.fingerprint });
  assert.equal(verdict.status, 'allowed');

  test("a save's changed lines are exactly the edited text, with none of the image's JSON", () => {
    if (verdict.status !== 'allowed') return;
    const changed = adfChanges(doc, verdict.document).filter((item) => item.kind === 'line' && item.op !== 'equal');
    assert.deepEqual(
      changed.map((item) => (item.kind === 'line' ? `${item.op} ${item.text.trim()}` : '')),
      ['delete "text": "Nothing else happens."', 'insert "text": "Nothing else happens. Added."'],
    );
  });

  test('the diff ignores the order of keys, which means nothing in JSON, and keeps a "__proto__" key', () => {
    const changes = adfChanges({ type: 'doc', version: 1, content: [] }, { content: [], version: 1, type: 'doc' });
    assert.ok(changes.every((item) => item.kind === 'skip' || item.op === 'equal'));
    const parsed = JSON.parse('{"type":"doc","__proto__":{"x":1}}') as object;
    assert.match(JSON.stringify(ordered(parsed)), /"__proto__":\{"x":1\}/);
  });

  test('the summary says what changed and what was kept', () => {
    if (verdict.status !== 'allowed') return;
    assert.equal(saveSummary(verdict.stats), '1 block changed, 1 block kept exactly, 1 locked part kept.');
    assert.equal(saveSummary({ blocksKept: 0, blocksChanged: 0, blocksAdded: 2, blocksRemoved: 1, lockedKept: 0 }), '2 blocks added, 1 block removed.');
  });

  test('an empty description is null', () => {
    assert.equal(adfText(null), 'null');
    assert.equal(adfText(undefined), 'null');
  });
});

describe("the page's links", () => {
  test("the repo's address comes from GitHub Actions or ROUNDTRIP_REPO_URL, and only a GitHub repo counts", () => {
    assert.equal(repoUrlFrom({ GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'someone/roundtrip' }), 'https://github.com/someone/roundtrip');
    assert.equal(repoUrlFrom({ ROUNDTRIP_REPO_URL: 'https://github.com/a-b/r.t_x' }), 'https://github.com/a-b/r.t_x');
    for (const bad of ['http://github.com/a/b', 'https://github.com/a/b/c', 'https://gitlab.com/a/b', 'https://github.com/a/..', 'javascript:alert(1)', 'https://github.com/-a/b']) {
      assert.equal(repoUrlFrom({ ROUNDTRIP_REPO_URL: bad }), null, bad);
    }
    assert.equal(repoUrlFrom({}), null);
  });

  test("with the repo's address, every source is an https link; without it, files are named", () => {
    const repo = links('https://github.com/someone/roundtrip');
    const all = [sameCode(repo), builtWithKiro(repo), ...reasons(repo)];
    for (const claim of all) {
      assert.ok(claim.sources.length > 0, claim.id);
      for (const source of claim.sources) assert.match(source.href ?? '', /^https:\/\//, `${claim.id}: ${source.label}`);
    }
    assert.equal(repo.file('docs/evidence.md'), 'https://github.com/someone/roundtrip/blob/main/docs/evidence.md');
    assert.equal(repo.folder('.kiro'), 'https://github.com/someone/roundtrip/tree/main/.kiro');
    const offline = [sameCode(null), builtWithKiro(null), ...reasons(null)];
    for (const claim of offline) for (const source of claim.sources) assert.ok(source.href !== null || source.path, `${claim.id}: ${source.label}`);
    assert.ok(reasons(null).some((c) => c.sources.some((s) => s.href === JRACLOUD_72631)));
    assert.ok(reasons(null).some((c) => c.sources.some((s) => s.href === ISSUE_311)));
  });

  test('the content security policy blocks every connection and outside source', () => {
    assert.match(CONTENT_SECURITY_POLICY, /default-src 'none'/);
    assert.match(CONTENT_SECURITY_POLICY, /connect-src 'none'/);
    assert.match(CONTENT_SECURITY_POLICY, /script-src 'self'(;|$)/);
    assert.ok(!/https?:|\*/.test(CONTENT_SECURITY_POLICY), 'no outside origin is allowed');
  });
});
