// Shared test helpers: fast-check settings from the environment, and the ADF JSON schema check.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import fc from 'fast-check';

const require = createRequire(import.meta.url);

/** fast-check parameters. FC_RUNS sets the number of runs; FC_SEED and FC_PATH replay a failure. */
export function fcParams(defaultRuns = 300): fc.Parameters<unknown> {
  const runs = Number(process.env['FC_RUNS'] ?? defaultRuns);
  const params: fc.Parameters<unknown> = { numRuns: Number.isFinite(runs) && runs > 0 ? runs : defaultRuns, verbose: 1 };
  if (process.env['FC_SEED']) params.seed = Number(process.env['FC_SEED']);
  if (process.env['FC_PATH']) params.path = process.env['FC_PATH'];
  return params;
}

type Validator = ((data: unknown) => boolean) & { errors?: unknown };

let validator: Validator | null = null;

/** Validates a document against Atlassian's published ADF JSON schema (vendored, tests only). */
export function validateAdf(doc: unknown): { valid: boolean; errors: string } {
  if (!validator) {
    const Ajv = require('ajv-draft-04') as new (options: object) => { compile(schema: object): Validator };
    const schema = JSON.parse(readFileSync(new URL('./fixtures/adf-schema/full.json', import.meta.url), 'utf8')) as object;
    validator = new Ajv({ strict: false, allErrors: false }).compile(schema);
  }
  const valid = validator(doc);
  return { valid, errors: valid ? '' : JSON.stringify(validator.errors).slice(0, 2000) };
}
