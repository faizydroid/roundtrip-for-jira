// A stand-in for @forge/bridge, for the browser smoke test only (test/browser/dialog.smoke.ts).
// It answers the dialog's "load" and "save" with the real handlers, run in the page against the fake Jira.
// "?doc=large" loads a description near Jira's size limit instead of the "everything" sample.

import { samples, type Doc } from '@roundtrip/core';
import { DIALOG_BUDGET } from '../../src/backend/budget.ts';
import { handleLoad, handleSave, type HandlerDeps } from '../../src/backend/handlers.ts';
import { FakeClock, FakeJira } from '../fake-jira.ts';

const SAMPLE = samples['everything']?.document as Doc;

/** The "everything" sample's blocks, repeated until the next one would pass 32,767 characters of JSON. */
function largeDoc(): Doc {
  const content: Doc['content'] = [];
  for (;;) {
    for (const block of SAMPLE.content) {
      const next = JSON.stringify({ type: 'doc', version: 1, content: [...content, block] }).length;
      if (next > 32_767) return { type: 'doc', version: 1, content };
      content.push(block);
    }
  }
}

const description = new URLSearchParams(window.location.search).get('doc') === 'large' ? largeDoc() : SAMPLE;

const clock = new FakeClock();
const jira = new FakeJira(clock);
jira.latency = 0;
jira.add({ id: '10042', key: 'SCRUM-8', summary: 'Login fails with an expired password', description });
const deps: HandlerDeps = { jira, clock, budget: DIALOG_BUDGET, log: () => {} };
const context = { accountId: 'user-1', extension: { issue: { id: '10042', key: 'SCRUM-8' } } };

declare global {
  interface Window {
    __roundtrip: { calls: string[]; flags: string[]; closed: number; refreshed: number; stored: () => unknown };
  }
}

window.__roundtrip = { calls: [], flags: [], closed: 0, refreshed: 0, stored: () => jira.issues.get('10042')?.description };

export async function invoke(name: string, payload?: unknown): Promise<unknown> {
  window.__roundtrip.calls.push(name);
  if (name === 'load') return handleLoad(deps, context);
  if (name === 'save') return handleSave(deps, context, payload);
  throw new Error(`unknown function ${name}`);
}

export function showFlag(options: { title?: string }): { close: () => Promise<void> } {
  window.__roundtrip.flags.push(options.title ?? '');
  return { close: async () => {} };
}

export const view = {
  theme: { enable: async () => {} },
  refresh: async () => {
    window.__roundtrip.refreshed++;
  },
  close: async () => {
    window.__roundtrip.closed++;
  },
};
