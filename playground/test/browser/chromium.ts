// Finds the Chromium that Playwright already installed, so the browser test and the demo recording
// download nothing. CHROMIUM_PATH overrides it.

import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function findChromium(): string {
  if (process.env['CHROMIUM_PATH']) return process.env['CHROMIUM_PATH'];
  const base = process.env['LOCALAPPDATA'] ? join(process.env['LOCALAPPDATA'], 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright');
  const dirs = existsSync(base)
    ? readdirSync(base)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    : [];
  for (const dir of dirs) {
    for (const exe of [join(base, dir, 'chrome-win64', 'chrome.exe'), join(base, dir, 'chrome-linux', 'chrome'), join(base, dir, 'chrome-linux64', 'chrome')]) {
      if (existsSync(exe)) return exe;
    }
  }
  throw new Error('No Chromium found. Set CHROMIUM_PATH.');
}
