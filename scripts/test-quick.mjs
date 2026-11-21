// Runs the offline tests of every package, quickly: core with 50 property runs
// (unless FC_RUNS is set), then editor, app and playground. Packages that don't exist yet are skipped.
// Used by the Kiro hook after each spec task, and by hand: npm run test:quick

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, FC_RUNS: process.env.FC_RUNS ?? '50' };
const failed = [];

for (const pkg of ['core', 'editor', 'app', 'playground']) {
  const dir = join(root, pkg);
  if (!existsSync(join(dir, 'package.json'))) continue;
  console.log(`\n=== ${pkg}: npm test`);
  const started = Date.now();
  const result = spawnSync('npm test', { cwd: dir, stdio: 'inherit', env, shell: true });
  console.log(`=== ${pkg}: ${result.status === 0 ? 'passed' : 'FAILED'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (result.status !== 0) failed.push(pkg);
}

if (failed.length > 0) {
  console.error(`\nTests failed in: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('\nAll offline tests passed.');
