// Finds the Chromium that Playwright already installed, so nothing is downloaded. The headless shell
// renders the video's frames; the full browser takes the screenshots. CHROMIUM_PATH overrides both.

import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function newest(prefix: string, exes: (dir: string) => string[]): string {
  const base = process.env['LOCALAPPDATA'] ? join(process.env['LOCALAPPDATA'], 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright');
  const dirs = existsSync(base)
    ? readdirSync(base)
        .filter((d) => new RegExp(`^${prefix}-\\d+$`).test(d))
        .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()))
    : [];
  for (const dir of dirs) {
    for (const exe of exes(join(base, dir))) if (existsSync(exe)) return exe;
  }
  throw new Error(`No ${prefix} found. Set CHROMIUM_PATH.`);
}

export function findChromium(): string {
  if (process.env['CHROMIUM_PATH']) return process.env['CHROMIUM_PATH'];
  return newest('chromium', (dir) => [join(dir, 'chrome-win64', 'chrome.exe'), join(dir, 'chrome-linux', 'chrome'), join(dir, 'chrome-linux64', 'chrome')]);
}

export function findHeadlessShell(): string {
  if (process.env['CHROMIUM_PATH']) return process.env['CHROMIUM_PATH'];
  try {
    return newest('chromium_headless_shell', (dir) => [
      join(dir, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
      join(dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    ]);
  } catch {
    return findChromium();
  }
}
