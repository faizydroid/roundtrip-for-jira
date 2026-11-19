// Creates one Jira issue for each of the core library's hand-written samples (design 12), then reads
// each description back and reports what Jira stored, compared with what was sent. That is the data
// for the read-back list in design 4.6.
//
// Run from app/:   npm run seed              creates the issues
//                  npm run seed -- --dry-run  shows what it would create, without calling Jira
//
// It reads ROUNDTRIP_SITE, ROUNDTRIP_EMAIL, ROUNDTRIP_API_TOKEN and ROUNDTRIP_PROJECT from ../.env.
// It prints issue keys, outcomes and Jira's reasons only. It never prints the token, and it sends the
// token only to an *.atlassian.net site.

import { pathToFileURL } from 'node:url';
import { samples, type Doc } from '@roundtrip/core';
import { jiraReason } from '../src/backend/jira.ts';
import { compareReadback } from '../src/backend/readback.ts';

export interface SeedConfig {
  host: string;
  email: string;
  token: string;
  project: string;
}

export const VARIABLES = ['ROUNDTRIP_SITE', 'ROUNDTRIP_EMAIL', 'ROUNDTRIP_API_TOKEN', 'ROUNDTRIP_PROJECT'] as const;

const HOST = /^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/;
const PROJECT = /^[A-Z][A-Z0-9_]{0,254}$/;

/** The configuration from the environment, or what's missing or wrong. Never echoes the token. */
export function readConfig(env: Readonly<Record<string, string | undefined>>): { ok: true; config: SeedConfig } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const missing = VARIABLES.filter((name) => (env[name] ?? '').trim() === '');
  if (missing.length > 0) problems.push(`Set ${missing.join(', ')} in roundtrip/.env.`);
  const host = (env['ROUNDTRIP_SITE'] ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (host !== '' && !HOST.test(host)) problems.push('ROUNDTRIP_SITE must be a Jira Cloud site, such as example.atlassian.net.');
  const project = (env['ROUNDTRIP_PROJECT'] ?? '').trim().toUpperCase();
  if (project !== '' && !PROJECT.test(project)) problems.push('ROUNDTRIP_PROJECT must be a project key, such as SCRUM.');
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    config: { host, email: (env['ROUNDTRIP_EMAIL'] ?? '').trim(), token: (env['ROUNDTRIP_API_TOKEN'] ?? '').trim(), project },
  };
}

export function summaryFor(title: string): string {
  return `Roundtrip sample: ${title}`;
}

export function issueBody(project: string, issueTypeId: string, title: string, document: Doc): object {
  return { fields: { project: { key: project }, issuetype: { id: issueTypeId }, summary: summaryFor(title), description: document } };
}

/** The issue type to use: "Task" if the project has one, else its first type that isn't a subtask. */
export function pickIssueType(types: ReadonlyArray<{ id?: unknown; name?: unknown; subtask?: unknown }>): { id: string; name: string } | null {
  const usable = types.filter((t) => typeof t.id === 'string' && typeof t.name === 'string' && t.subtask !== true) as Array<{ id: string; name: string }>;
  return usable.find((t) => t.name.toLowerCase() === 'task') ?? usable[0] ?? null;
}

interface Answer {
  status: number;
  body: unknown;
}

async function call(config: SeedConfig, method: string, path: string, body?: unknown): Promise<Answer> {
  const response = await fetch(`https://${config.host}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.email}:${config.token}`).toString('base64')}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

function reason(answer: Answer): string {
  return `HTTP ${answer.status}${jiraReason(answer.body) ? `: ${jiraReason(answer.body)}` : ''}`;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const entries = Object.values(samples);
  if (dryRun) {
    for (const sample of entries) {
      console.log(`would create "${summaryFor(sample.title)}" (${JSON.stringify(sample.document).length} characters of ADF)`);
    }
    console.log(`${entries.length} samples. Nothing was sent.`);
    return;
  }
  const read = readConfig(process.env);
  if (!read.ok) {
    for (const problem of read.problems) console.error(problem);
    process.exit(2);
  }
  const config = read.config;

  const types = await call(config, 'GET', `/rest/api/3/issue/createmeta/${encodeURIComponent(config.project)}/issuetypes`);
  if (types.status !== 200) {
    console.error(`Couldn't read the issue types of project ${config.project}: ${reason(types)}`);
    process.exit(1);
  }
  const list = (types.body as { issueTypes?: unknown; values?: unknown } | null)?.issueTypes ?? (types.body as { values?: unknown } | null)?.values;
  const type = pickIssueType(Array.isArray(list) ? list : []);
  if (!type) {
    console.error(`Project ${config.project} has no issue type that the script can use.`);
    process.exit(1);
  }
  console.log(`Creating ${entries.length} issues in ${config.project} on ${config.host}, as "${type.name}".`);

  let created = 0;
  let same = 0;
  for (const sample of entries) {
    const answer = await call(config, 'POST', '/rest/api/3/issue', issueBody(config.project, type.id, sample.title, sample.document));
    if (answer.status !== 201) {
      console.log(`-          ${sample.title}: Jira refused it (${reason(answer)})`);
      continue;
    }
    created++;
    const key = String((answer.body as { key?: unknown } | null)?.key ?? '?');
    const stored = await call(config, 'GET', `/rest/api/3/issue/${encodeURIComponent(key)}?fields=description`);
    if (stored.status !== 200) {
      console.log(`${key.padEnd(10)} ${sample.title}: created, but couldn't be read back (${reason(stored)})`);
      continue;
    }
    const report = compareReadback(sample.document, (stored.body as { fields?: { description?: unknown } } | null)?.fields?.description ?? null);
    if (report.same) {
      same++;
      console.log(`${key.padEnd(10)} ${sample.title}: created. Jira stored it as sent, apart from localId.`);
    } else {
      console.log(`${key.padEnd(10)} ${sample.title}: created. Jira changed it:`);
      for (const warning of report.warnings) console.log(`             ${warning}`);
    }
  }
  console.log(`\n${created} of ${entries.length} created. ${same} stored as sent.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(`The script stopped: ${error instanceof Error ? error.message : 'unknown error'}`);
    process.exit(1);
  });
}
