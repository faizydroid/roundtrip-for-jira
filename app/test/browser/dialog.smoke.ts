// A browser smoke test of the real dialog, with a fake Forge bridge and the fake Jira (design 11.7).
// Run with: npm run test:browser. It builds the dialog with Vite, serves the build, and drives a
// Chromium that Playwright already installed. It downloads nothing.
// SMOKE_SHOTS=<folder> saves screenshots there.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { samples, type Doc } from '@roundtrip/core';

const appDir = fileURLToPath(new URL('../../', import.meta.url));
const dist = join(appDir, '.smoke-dist');
const shots = process.env['SMOKE_SHOTS'];
const MENTION = '[@Alex Example](locked:mention/1)';
const SAMPLE = samples['everything']?.document as Doc;

function findChromium(): string {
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

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

type Scheme = 'light' | 'dark';

interface Run {
  url: string;
  browser: Browser;
  errors: string[];
}

async function open(run: Run, scheme: Scheme, query = ''): Promise<Page> {
  const page = await run.browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
  page.on('pageerror', (error) => run.errors.push(`${scheme}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') run.errors.push(`${scheme} console: ${message.text()}`);
  });
  await page.goto(`${run.url}${query}`);
  await page.waitForSelector('.rt-chip', { timeout: 20_000 });
  await page.waitForSelector('.rt-verdict-title:has-text("No changes yet")', { timeout: 20_000 });
  return page;
}

async function shot(page: Page, name: string): Promise<void> {
  if (shots) await page.screenshot({ path: join(shots, name) });
}

async function verdict(page: Page, title: string): Promise<void> {
  await page.waitForSelector(`.rt-verdict-title:has-text(${JSON.stringify(title)})`, { timeout: 10_000 });
}

function saveButton(page: Page) {
  return page.getByRole('button', { name: 'Save', exact: true });
}

/** Puts the cursor at the start of the line with the first chip, then presses the right arrow `steps` times. */
async function cursorOnChipLine(page: Page, steps: number): Promise<void> {
  const line = page.locator('.cm-line', { has: page.locator('.rt-chip') }).first();
  await line.scrollIntoViewIfNeeded();
  const box = await line.boundingBox();
  assert.ok(box, 'the line with the first chip is on screen');
  await page.mouse.click(box.x + 2, box.y + box.height / 2);
  await page.keyboard.press('Home');
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
}

/** The editor's text with tokens shown as text, then chips back on. */
async function markdownOf(page: Page): Promise<string> {
  const toggle = page.locator('label:has-text("Show tokens as text") input');
  await toggle.check();
  await page.waitForFunction(() => document.querySelectorAll('.rt-chip').length === 0, null, { timeout: 5_000 });
  const text = await page.locator('.cm-content').innerText();
  await toggle.uncheck();
  await page.waitForSelector('.rt-chip', { timeout: 5_000 });
  return text;
}

async function main(): Promise<void> {
  const build = spawnSync('npx vite build --config test/browser/vite.smoke.config.ts --logLevel warn', { cwd: appDir, shell: true, stdio: 'inherit' });
  assert.equal(build.status, 0, 'the smoke build failed');

  const missing: string[] = [];
  const server = createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    // Jira serves the page's icon. Here the browser asks for one too, which isn't the dialog's concern.
    if (url === '/favicon.ico') {
      res.writeHead(204).end();
      return;
    }
    const path = join(dist, url.replace(/^\/$/, '/index.html'));
    if (!path.startsWith(dist) || !existsSync(path)) {
      missing.push(url);
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  const browser = await chromium.launch({ executablePath: findChromium(), headless: true });
  const run: Run = { url: `http://127.0.0.1:${port}/index.html`, browser, errors: [] };
  const passed: string[] = [];
  const notes: string[] = [];
  const check = async (name: string, scheme: Scheme, body: (page: Page) => Promise<void>, query = ''): Promise<void> => {
    const page = await open(run, scheme, query);
    try {
      await body(page);
      passed.push(`ok - ${name}`);
    } finally {
      await page.close();
    }
  };

  try {
    await check('the dialog opens the description with chips and cards, and Save waits for an edit', 'light', async (page) => {
      const chips = await page.locator('.rt-chip').count();
      const cards = await page.locator('.rt-card').count();
      assert.ok(chips >= 5, `${chips} chips`);
      assert.ok(cards >= 4, `${cards} cards`);
      assert.equal(await page.locator('.rt-key').innerText(), 'SCRUM-8');
      assert.equal((await page.locator('.rt-chip').first().innerText()).trim(), '@Alex Example', 'a mention shows one "@"');
      assert.equal(await saveButton(page).isDisabled(), true);
      await shot(page, 'dialog-light.png');
    });

    await check('the cursor moves over a chip in one step, and typing next to it keeps the token whole', 'light', async (page) => {
      // "Reported by " is 12 characters. The 13th step jumps over the chip.
      await cursorOnChipLine(page, 13);
      await page.keyboard.type('X');
      await verdict(page, 'Ready to save');
      const text = await markdownOf(page);
      assert.ok(text.includes(`${MENTION}X on`), text.slice(0, 400));
    });

    await check('Backspace next to a chip deletes the whole chip, the guard refuses it, and undo brings it back', 'light', async (page) => {
      const before = await page.locator('.rt-chip').count();
      await cursorOnChipLine(page, 13);
      await page.keyboard.press('Backspace');
      await page.waitForFunction((n) => document.querySelectorAll('.rt-chip').length === n - 1, before, { timeout: 5_000 });
      await verdict(page, "Can't save yet");
      assert.equal(await saveButton(page).isDisabled(), true);
      // A missing token's line is in the original text, so it isn't a link into the editor.
      assert.equal(await page.locator('.rt-verdict .rt-link-button').count(), 0);
      assert.ok((await page.locator('.rt-verdict').innerText()).includes('line 3 of the original'));
      await page.getByRole('tab', { name: /Problems/ }).click();
      assert.ok((await page.locator('.rt-tab-panel').innerText()).includes('TOKEN_MISSING'));
      await shot(page, 'dialog-light-refused.png');
      await page.locator('.cm-content').focus();
      await page.keyboard.press('Control+z');
      await page.waitForFunction((n) => document.querySelectorAll('.rt-chip').length === n, before, { timeout: 5_000 });
      await verdict(page, 'No changes yet');
    });

    await check('"Show tokens as text" shows the Markdown underneath, and the locked parts tab lists all 10 parts', 'light', async (page) => {
      const text = await markdownOf(page);
      assert.ok(text.includes(MENTION));
      assert.ok(text.includes('```locked:image/1'));
      await page.getByRole('tab', { name: /Locked parts/ }).click();
      assert.equal(await page.locator('.rt-tab-panel .rt-list li').count(), 10);
    });

    await check('a checked edit saves through the guard, keeps every other block exactly, shows a flag, refreshes and closes', 'light', async (page) => {
      await page.locator('.cm-content').click();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.type(' Added in the smoke test.');
      await verdict(page, 'Ready to save');
      assert.equal(await saveButton(page).isDisabled(), false);
      await shot(page, 'dialog-light-ready.png');
      await saveButton(page).click();
      await page.waitForFunction(() => window.__roundtrip.closed === 1, null, { timeout: 10_000 });
      const state = await page.evaluate(() => ({
        calls: window.__roundtrip.calls,
        flags: window.__roundtrip.flags,
        refreshed: window.__roundtrip.refreshed,
        stored: window.__roundtrip.stored(),
      }));
      assert.deepEqual(state.calls, ['load', 'save']);
      assert.deepEqual(state.flags, ['Description saved']);
      assert.equal(state.refreshed, 1);
      const stored = state.stored as Doc;
      assert.deepEqual(stored.content.slice(0, -1), SAMPLE.content.slice(0, -1), 'every block but the edited one is unchanged');
      assert.ok(JSON.stringify(stored.content.at(-1)).includes('Added in the smoke test.'));
    });

    await check('the dialog follows the dark color scheme', 'dark', async (page) => {
      const background = await page.locator('.rt-editor .cm-editor').evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.equal(background, 'rgb(29, 33, 37)');
      const chip = await page.locator('.rt-chip').first().evaluate((el) => getComputedStyle(el).color);
      assert.equal(chip, 'rgb(223, 216, 253)');
      // The buttons have a visible background in the dark scheme, even with no edit yet.
      const cancel = await page.getByRole('button', { name: 'Cancel' }).evaluate((el) => getComputedStyle(el).backgroundColor);
      const save = await saveButton(page).evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.notEqual(cancel, 'rgba(0, 0, 0, 0)');
      assert.notEqual(save, 'rgba(0, 0, 0, 0)');
      assert.notEqual(save, 'rgba(9, 30, 66, 0.03)', 'the disabled Save uses the dark fallback');
      await shot(page, 'dialog-dark.png');
    });

    await check(
      "near Jira's size limit, typing stays responsive and the verdict updates within 1 second of the last keystroke (requirement 3.2)",
      'light',
      async (page) => {
        await page.locator('.cm-content').click();
        await page.keyboard.press('Control+End');
        await page.keyboard.press('ArrowLeft');
        const typed = ' quick brown fox';
        const started = Date.now();
        await page.keyboard.type(typed);
        const lastKey = Date.now();
        await verdict(page, 'Ready to save');
        const toVerdict = Date.now() - lastKey;
        notes.push(`typing near the size limit: ${((lastKey - started) / typed.length).toFixed(1)} ms per keystroke, as Playwright types`);
        notes.push(`last keystroke to updated verdict, near the size limit: ${toVerdict} ms, including the 200 ms pause`);
        assert.ok(toVerdict < 1_000, `${toVerdict} ms`);
      },
      '?doc=large',
    );
  } finally {
    await browser.close();
    server.close();
  }

  for (const line of passed) console.log(line);
  for (const line of notes) console.log(`note - ${line}`);
  if (run.errors.length > 0 || missing.length > 0) {
    console.error(`Errors in the page:\n${[...run.errors, ...missing.map((url) => `not found: ${url}`)].join('\n')}`);
    process.exit(1);
  }
  console.log(`\n${passed.length} browser checks passed.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
