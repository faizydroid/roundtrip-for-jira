// Bundles the Forge functions into one CommonJS file, dist/backend/index.cjs, which the manifest
// uploads as is (app.package.bundler "manual@2026", path "dist").
//
// Forge's own bundler can't compile this code. It runs ts-loader with the app's tsconfig.json, and
// the app's imports name their ".ts" files, which TypeScript allows only with noEmit, so ts-loader
// gets no output. Rolldown, the bundler inside Vite, strips the types instead.
//
// After bundling, this loads the file and checks that it exports every handler the manifest names.

import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';
import { parse } from 'yaml';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const outDir = fileURLToPath(new URL('../dist', import.meta.url));
const entry = 'backend/index';
const outFile = `${outDir}/${entry}.cjs`;

type Manifest = { modules: { function: Array<{ key: string; handler: string }> } };

rmSync(outDir, { recursive: true, force: true });

const warnings: string[] = [];
await build({
  cwd: appDir,
  input: `src/${entry}.ts`,
  platform: 'node',
  onLog: (level, log) => {
    warnings.push(`${level}: ${log.message}`);
  },
  output: { format: 'cjs', file: outFile, codeSplitting: false, sourcemap: false },
});
for (const warning of warnings) console.warn(warning);

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')) as Manifest;
const bundle = createRequire(import.meta.url)(outFile) as Record<string, unknown>;
for (const fn of manifest.modules.function) {
  const [file, name] = fn.handler.split('.');
  if (file !== entry || name === undefined || typeof bundle[name] !== 'function') {
    throw new Error(`The bundle doesn't provide the handler "${fn.handler}" for the function "${fn.key}".`);
  }
}
console.log(`Bundled ${entry}.cjs (${Math.round(readFileSync(outFile).length / 1024)} KB) with ${manifest.modules.function.length} handlers.`);
