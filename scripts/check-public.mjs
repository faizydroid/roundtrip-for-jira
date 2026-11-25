// The check before the repo goes public (playground design 11.3, requirement 11.2).
// It prints what it checked and what it found, but never a matched text or an email address.
// It exits with an error if it finds a secret or breaks a Kiroween rule. Commit emails are only
// reported: the owner decides them.
// Run with: npm run check:public

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, out: (result.stdout ?? '').split('\n').map((line) => line.trim()).filter(Boolean) };
}

const problems = [];
const lines = [];

// Tracked files named like secrets.
const SECRET_NAMES = [
  { name: 'an .env file', re: /(^|\/)\.env(\.(?!example$)[^/]*)?$/ },
  { name: 'a key or certificate file', re: /\.(pem|key|p12|pfx|jks|keystore)$/i },
  { name: 'an SSH key', re: /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/ },
  { name: 'a credentials file', re: /(^|\/)credentials(\.[a-z]+)?$/i },
];
const tracked = git(['ls-files']).out;
const badNames = tracked.flatMap((file) => SECRET_NAMES.filter((s) => s.re.test(file)).map((s) => `${file} (${s.name})`));
lines.push(`- tracked files: ${tracked.length}, ${badNames.length === 0 ? 'none named like a secret' : `${badNames.length} named like secrets`}`);
for (const bad of badNames) problems.push(`tracked file named like a secret: ${bad}`);

// Every text file in every commit, for secrets. git grep -l prints only "commit:path".
const PATTERNS = [
  { name: 'Atlassian API token', re: 'ATATT[A-Za-z0-9_=-]{20,}' },
  { name: 'GitHub token', re: '(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})' },
  { name: 'AWS access key', re: '(AKIA|ASIA)[0-9A-Z]{16}' },
  { name: 'private key block', re: '-----BEGIN [A-Z ]*PRIVATE KEY-----' },
  { name: 'JSON web token', re: 'eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}' },
  { name: 'Slack token', re: 'xox[abposr]-[A-Za-z0-9-]{10,}' },
  { name: 'npm token', re: 'npm_[A-Za-z0-9]{36}' },
];
const commits = git(['rev-list', '--all']).out;
let matches = 0;
// The history, then the working tree with the files not committed yet (gitignored files stay out).
for (const where of [commits, ['--untracked']]) {
  for (const pattern of PATTERNS) {
    const found = where[0] === '--untracked' ? git(['grep', '--untracked', '-I', '-l', '-E', '-e', pattern.re]) : git(['grep', '-I', '-l', '-E', '-e', pattern.re, ...where]);
    if (found.status !== 0 && found.status !== 1) problems.push(`git grep failed for the ${pattern.name} pattern`);
    for (const file of found.out) {
      matches++;
      problems.push(`${pattern.name} in ${file}`);
    }
  }
}
lines.push(`- history and working tree: ${commits.length} commits and the files not committed yet, ${PATTERNS.length} secret patterns, ${matches === 0 ? 'no matches' : `${matches} matches`}`);

// Kiroween's rules: an open-source license GitHub detects, and /.kiro at the root, not gitignored.
const license = existsSync(join(root, 'LICENSE')) ? readFileSync(join(root, 'LICENSE'), 'utf8') : '';
const mit = /^MIT License/.test(license) && license.includes('Permission is hereby granted, free of charge');
lines.push(`- LICENSE: ${mit ? 'MIT' : 'missing or not MIT'}`);
if (!mit) problems.push('LICENSE is missing or not the MIT license');
const kiroFiles = tracked.filter((file) => file.startsWith('.kiro/'));
const kiroIgnored = git(['check-ignore', '-q', '.kiro/steering/product.md']).status === 0;
lines.push(`- .kiro: ${kiroFiles.length} files tracked, ${kiroIgnored ? 'IGNORED' : 'not ignored'}`);
if (kiroFiles.length === 0 || kiroIgnored) problems.push('.kiro must be tracked and not gitignored');

// .env stays out.
const envIgnored = git(['check-ignore', '-q', '.env']).status === 0;
const envTracked = tracked.includes('.env');
lines.push(`- .env: ${envIgnored ? 'ignored' : 'NOT ignored'}, ${envTracked ? 'TRACKED' : 'not tracked'}`);
if (!envIgnored || envTracked) problems.push('.env must be gitignored and untracked');

// Commit emails on the branch that gets pushed: counted and classified, never printed.
// Local backups, such as refs/original after a rewrite, aren't pushed, so they don't count here.
const emails = [...new Set(git(['log', 'HEAD', '--format=%ae%n%ce']).out)];
const noreply = emails.filter((email) => /@users\.noreply\.github\.com$/i.test(email)).length;
lines.push(`- commit emails on HEAD: ${emails.length} distinct (authors and committers), ${noreply} of them GitHub noreply addresses`);

console.log('Checked before a push (scripts/check-public.mjs):');
for (const line of lines) console.log(line);
if (problems.length > 0) {
  console.error(`\nFound ${problems.length} problem${problems.length === 1 ? '' : 's'}:`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(`\nNothing found that blocks a push.${emails.length > noreply ? ' The commits show an email that becomes public with the push: that is the owner\u2019s decision.' : ''}`);
