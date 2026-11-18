import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256Hex, utf8 } from '../src/sha256.ts';

test('SHA-256 matches the standard test vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  assert.equal(sha256Hex('a'.repeat(1_000_000)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

test('UTF-8 encoding matches Node for every kind of character', () => {
  for (const value of ['plain', 'é', '日本語', '🚀', 'a\u0000b', 'lone \ud800 surrogate', 'end \udfff']) {
    assert.deepEqual(Buffer.from(utf8(value)), Buffer.from(value, 'utf8'));
  }
});
