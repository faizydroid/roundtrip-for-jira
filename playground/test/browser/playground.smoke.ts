// The browser test of the playground (design 12.2, requirement 10.3). Run with: npm run test:browser.
//
// It builds the page, serves it from /roundtrip/ as GitHub Pages would serve a project site, and drives
// a Chromium that Playwright already installed. It downloads nothing.
// - PLAYGROUND_URL=<url> skips the build and the server, and checks the page at that address (10.5).
// - SMOKE_SHOTS=<folder> saves screenshots there.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import axe from 'axe-core';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { samples, type Doc } from '@roundtrip/core';
import { ISSUE_311, JRACLOUD_72631 } from '../../src/content.ts';
import { EXAMPLES } from '../../src/examples.ts';
import { CONTENT_SECURITY_POLICY } from '../../src/policy.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = join(root, '.smoke-dist');
const shots = process.env['SMOKE_SHOTS'];
const publicUrl = process.env['PLAYGROUND_URL'];
const TEST_REPO = 'https://github.com/example-owner/roundtrip';
const MEDIA_ID = '00000000-0000-4000-8000-00000000a001';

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
  origin: string;
  browser: Browser;
  errors: string[];
  requests: string[];
  notes: string[];
}

interface Opened {
  page: Page;
  context: BrowserContext;
}

/** Messages the tests cause on purpose: Chromium reports the fetch the privacy check makes, and the policy blocks. */
const EXPECTED_CONSOLE = [/https:\/\/example\.com\/roundtrip-test/];

async function open(run: Run, scheme: Scheme, width = 1280, height = 900): Promise<Opened> {
  const context = await run.browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  const page = await context.newPage();
  page.on('pageerror', (error) => run.errors.push(`${scheme}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !EXPECTED_CONSOLE.some((re) => re.test(message.text()))) run.errors.push(`${scheme} console: ${message.text()}`);
  });
  page.on('request', (request) => run.requests.push(request.url()));
  page.on('dialog', (dialog) => void dialog.accept());
  const started = Date.now();
  await page.goto(run.url);
  await verdict(page, 'No changes yet', 30_000);
  run.notes.push(`opened in ${Date.now() - started} ms (${scheme}, ${width} px wide)`);
  return { page, context };
}

async function shot(page: Page, name: string): Promise<void> {
  if (shots) await page.screenshot({ path: join(shots, name), fullPage: true });
}

async function verdict(page: Page, title: string, timeout = 10_000): Promise<void> {
  await page.waitForSelector(`.pg-side .rt-verdict-title:has-text(${JSON.stringify(title)})`, { timeout });
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

/** Opens a sample, and waits for its own verdict, not the last one's. */
async function pick(page: Page, key: string): Promise<void> {
  const title = samples[key]?.title ?? key;
  await page.locator('#pg-description').selectOption(key);
  await page.waitForSelector(`.cm-content[aria-label=${JSON.stringify(`${title}, as Markdown`)}]`, { timeout: 10_000 });
  await verdict(page, 'No changes yet');
}

async function problems(page: Page): Promise<string> {
  await page.getByRole('tab', { name: /Problems/ }).click();
  return page.locator('#pg-tabpanel').innerText();
}

async function undo(page: Page, expected: string): Promise<void> {
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+z');
  await verdict(page, expected);
}

/** Puts the cursor at the end of the line with this text. */
async function endOfLine(page: Page, text: string): Promise<void> {
  const line = page.locator('.cm-line', { hasText: text }).first();
  await line.scrollIntoViewIfNeeded();
  await line.click();
  await page.keyboard.press('End');
}

async function axeCheck(run: Run, page: Page, where: string): Promise<void> {
  await page.evaluate(axe.source);
  const result = (await page.evaluate(() =>
    (window as unknown as { axe: { run(context: Document, options: object): Promise<unknown> } }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    }),
  )) as { violations: Array<{ id: string; impact: string | null; nodes: Array<{ target: unknown }>; help: string }>; passes: unknown[] };
  const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  for (const v of result.violations) run.notes.push(`axe, ${where}: ${v.impact} ${v.id} (${v.nodes.length}): ${v.help}`);
  run.notes.push(`axe, ${where}: ${result.passes.length} rules passed, ${result.violations.length} found something`);
  assert.deepEqual(
    serious.map((v) => `${v.id}: ${JSON.stringify(v.nodes.slice(0, 3).map((n) => n.target))}`),
    [],
    `serious or critical accessibility problems ${where}`,
  );
}

/** A description near Jira's size limit: the "Everything at once" sample plus paragraphs, under 32,000 characters of JSON. */
function largeDocument(): Doc {
  const base = samples['everything']?.document as Doc;
  const content = [...base.content];
  for (let i = 1; JSON.stringify({ ...base, content }).length < 31_400; i++) {
    content.push({ type: 'paragraph', content: [{ type: 'text', text: `Paragraph ${i}: the quick brown fox jumps over the lazy dog, and every locked part stays.` }] });
  }
  return { ...base, content };
}

async function pasteJson(page: Page, json: string): Promise<void> {
  if (!(await page.locator('#pg-paste-box').isVisible())) await button(page, 'Paste your own').click();
  await page.locator('#pg-paste-box').fill(json);
  await button(page, 'Open').click();
}

async function main(): Promise<void> {
  let url: string;
  let close = (): void => undefined;
  const missing: string[] = [];
  if (publicUrl) {
    url = publicUrl.endsWith('/') ? publicUrl : `${publicUrl}/`;
  } else {
    const build = spawnSync('npx vite build --outDir .smoke-dist --emptyOutDir --logLevel warn', {
      cwd: root,
      shell: true,
      stdio: 'inherit',
      env: { ...process.env, ROUNDTRIP_REPO_URL: TEST_REPO },
    });
    assert.equal(build.status, 0, 'the smoke build failed');
    // Served from /roundtrip/, as GitHub Pages serves a project site, so an absolute path would fail.
    const server = createServer((req, res) => {
      const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
      if (path === '/roundtrip') {
        res.writeHead(301, { Location: '/roundtrip/' }).end();
        return;
      }
      const inside = path.startsWith('/roundtrip/') ? path.slice('/roundtrip'.length) : null;
      const file = inside === null ? null : join(dist, inside === '/' ? '/index.html' : inside);
      if (!file || !file.startsWith(dist) || !existsSync(file)) {
        missing.push(path);
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    url = `http://127.0.0.1:${port}/roundtrip/`;
    close = () => server.close();
  }

  const browser = await chromium.launch({ executablePath: findChromium(), headless: true });
  const run: Run = { url, origin: new URL(url).origin, browser, errors: [], requests: [], notes: [] };
  const passed: string[] = [];
  const check = async (name: string, body: (opened: Opened) => Promise<void>, scheme: Scheme = 'light', width = 1280, height = 900): Promise<void> => {
    const opened = await open(run, scheme, width, height);
    try {
      await body(opened);
      passed.push(`ok - ${name}`);
    } finally {
      await opened.context.close();
    }
  };

  try {
    await check('every sample opens with "No changes yet" and no problems, and the #311 case comes first', async ({ page }) => {
      const select = page.locator('#pg-description');
      assert.equal(await select.inputValue(), 'imageInList');
      const values = await select.locator('option').evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value));
      assert.deepEqual(values, Object.keys(samples));
      assert.equal(await page.locator('.rt-card').count(), 1, 'the screenshot shows as a card');
      await shot(page, 'playground-light.png');
      for (const key of values.slice(1)) {
        await pick(page, key);
        assert.equal(await button(page, 'Save').isDisabled(), true, key);
        assert.match(await page.getByRole('tab', { name: /Problems/ }).innerText(), /Problems \(0\)/, key);
      }
    });

    await check("the #311 case: an edit saves, and the ADF tab shows only that change, with the image's JSON unchanged", async ({ page }) => {
      await endOfLine(page, 'Nothing else happens.');
      await page.keyboard.type(' Added.');
      await verdict(page, 'Ready to save');
      await button(page, 'Save').click();
      await verdict(page, 'Saved in this page');
      assert.equal(await page.getByRole('tab', { name: 'ADF' }).getAttribute('aria-selected'), 'true', 'the ADF tab opens');
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('pg-saved') ?? false), true, 'the focus moves to the message');
      const changed = await page.locator('#pg-tabpanel .rt-diff-insert, #pg-tabpanel .rt-diff-delete').allInnerTexts();
      assert.ok(changed.some((line) => line.includes('Added.')), changed.join('\n'));
      assert.ok(!changed.some((line) => line.includes(MEDIA_ID) || line.includes('mediaSingle')), 'no changed line is part of the image');
      const stored = JSON.parse(await page.locator('#pg-tabpanel .pg-json').innerText()) as Doc;
      const original = samples['imageInList']?.document as Doc;
      const item = (doc: Doc, i: number) => (doc.content[1] as unknown as { content: unknown[] }).content[i];
      assert.deepEqual(item(stored, 1), item(original, 1), 'the list item with the image is unchanged');
      assert.ok((await page.locator('.cm-content').innerText()).includes('Nothing else happens. Added.'), 'the next edit starts from the saved text');
      await shot(page, 'playground-saved.png');
    });

    await check('removing the image is refused, Save stays disabled, and undo brings it back', async ({ page }) => {
      await button(page, 'Remove a locked part').click();
      await verdict(page, "Can't save yet");
      assert.equal(await page.locator('.rt-card').count(), 0);
      assert.equal(await button(page, 'Save').isDisabled(), true);
      assert.match(await page.locator('.pg-note').innerText(), /login-error\.png/);
      assert.match(await problems(page), /TOKEN_MISSING/);
      await shot(page, 'playground-refused.png');
      await undo(page, 'No changes yet');
      assert.equal(await page.locator('.rt-card').count(), 1);
    });

    await check('on "Everything at once", each example gets the verdict its group says, and undo takes it back', async ({ page }) => {
      await pick(page, 'everything');
      for (const example of EXAMPLES) {
        await button(page, example.title).click();
        if (example.group === 'saves') {
          await verdict(page, 'Ready to save');
        } else {
          await verdict(page, "Can't save yet");
          assert.match(await problems(page), new RegExp(example.expect), example.title);
        }
        await undo(page, 'No changes yet');
      }
    });

    await check("pasting a description opens it, and text that isn't one is refused with its reason", async ({ page }) => {
      await pasteJson(page, 'hello');
      assert.match(await page.getByRole('alert').innerText(), /This isn't JSON/);
      assert.equal(await page.locator('#pg-description').inputValue(), 'imageInList', 'the open description stays');
      await pasteJson(page, JSON.stringify({ key: 'DEMO-7', fields: { description: samples['mention']?.document } }));
      await page.waitForSelector('.cm-content[aria-label="Your description (DEMO-7), as Markdown"]');
      await verdict(page, 'No changes yet');
      assert.equal(await page.locator('#pg-description').inputValue(), 'pasted');
      assert.equal((await page.locator('.rt-chip').first().innerText()).trim(), '@Alex Example');
      assert.equal(await page.locator('#pg-paste').isHidden(), true, 'the panel closes');
    });

    await check('"Show tokens as text" shows the Markdown underneath', async ({ page }) => {
      await page.getByLabel('Show tokens as text').check();
      await page.waitForFunction(() => document.querySelectorAll('.rt-card').length === 0, null, { timeout: 5_000 });
      assert.ok((await page.locator('.cm-content').innerText()).includes('```locked:image/1'));
    });

    await check(
      'the page follows the dark color scheme',
      async ({ page }) => {
        const body = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        assert.equal(body, 'rgb(29, 33, 37)');
        assert.equal(await page.locator('.rt-editor .cm-editor').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(29, 33, 37)');
        assert.equal(await page.locator('.rt-card').first().evaluate((el) => getComputedStyle(el).color), 'rgb(223, 216, 253)');
        await shot(page, 'playground-dark.png');
      },
      'dark',
    );

    await check(
      'a 390-pixel-wide window stacks the editor above the verdict, with no sideways scrolling',
      async ({ page }) => {
        const editorBox = await page.locator('.pg-editor').boundingBox();
        const verdictBox = await page.locator('.pg-side .rt-verdict').boundingBox();
        assert.ok(editorBox && verdictBox);
        assert.ok(verdictBox.y >= editorBox.y + editorBox.height - 1, 'the verdict is below the editor');
        assert.ok(editorBox.width > 300, `${editorBox.width} px wide`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scrolling');
        await shot(page, 'playground-narrow.png');
      },
      'light',
      390,
      844,
    );

    await check('with the keyboard alone: pick a sample, edit it, and save', async ({ page }) => {
      const tabUntil = async (test: () => boolean, what: string): Promise<void> => {
        for (let i = 0; i < 40; i++) {
          if (await page.evaluate(test)) return;
          await page.keyboard.press('Tab');
        }
        assert.fail(`Tab never reached ${what}`);
      };
      await tabUntil(() => document.activeElement?.id === 'pg-description', 'the description list');
      assert.notEqual(await page.locator('#pg-description').evaluate((el) => getComputedStyle(el).outlineStyle), 'none', 'the focus is visible');
      await page.keyboard.press('ArrowDown');
      await page.waitForSelector('.cm-content[aria-label="Info panel, as Markdown"]', { timeout: 5_000 });
      await verdict(page, 'No changes yet');
      await tabUntil(() => document.activeElement?.classList.contains('cm-content') ?? false, 'the editor');
      await page.keyboard.press('Control+End');
      await page.keyboard.type('Edited with the keyboard.');
      await verdict(page, 'Ready to save');
      await tabUntil(() => document.activeElement?.textContent === 'Save', 'Save');
      await page.keyboard.press('Enter');
      await verdict(page, 'Saved in this page');
    });

    await check("nothing leaves the page: every request is to its own origin, fetch elsewhere is blocked, and there's no cookie or storage", async ({ page, context }) => {
      assert.equal(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'), CONTENT_SECURITY_POLICY);
      let reached = false;
      await context.route('https://example.com/**', (route) => {
        reached = true;
        void route.abort();
      });
      const blocked = await page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            document.addEventListener('securitypolicyviolation', (event) => resolve(event.effectiveDirective), { once: true });
            fetch('https://example.com/roundtrip-test').catch(() => undefined);
            setTimeout(() => resolve('no violation'), 3_000);
          }),
      );
      assert.equal(blocked, 'connect-src');
      assert.equal(reached, false, 'the request never left the browser');
      assert.deepEqual(await context.cookies(), []);
      assert.deepEqual(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]), ['', 0, 0]);
    });

    await check("the page's links go to their sources, and outside links open in a new tab", async ({ page }) => {
      const hrefs = await page.locator('a[href^="http"]').evaluateAll((anchors) =>
        anchors.map((a) => ({ href: a.getAttribute('href') ?? '', target: a.getAttribute('target'), rel: a.getAttribute('rel') })),
      );
      for (const link of hrefs) {
        assert.equal(link.target, '_blank', link.href);
        assert.equal(link.rel, 'noopener noreferrer', link.href);
      }
      const all = hrefs.map((l) => l.href);
      assert.ok(all.includes(JRACLOUD_72631));
      assert.ok(all.includes(ISSUE_311));
      if (!publicUrl) {
        for (const expected of [TEST_REPO, `${TEST_REPO}#install-for-judges-and-testers`, `${TEST_REPO}/blob/main/docs/evidence.md`, `${TEST_REPO}/tree/main/.kiro`]) {
          assert.ok(all.includes(expected), expected);
        }
      } else {
        assert.ok(all.some((href) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/main\/docs\/evidence\.md$/.test(href)), 'the evidence link');
      }
    });

    await check('axe-core finds no serious or critical problems, in the light scheme, with the paste panel and after a save', async ({ page }) => {
      await axeCheck(run, page, 'light, as opened');
      await button(page, 'Paste your own').click();
      await axeCheck(run, page, 'light, paste panel open');
      await button(page, 'Cancel').click();
      await endOfLine(page, 'Nothing else happens.');
      await page.keyboard.type(' Added.');
      await verdict(page, 'Ready to save');
      await button(page, 'Save').click();
      await verdict(page, 'Saved in this page');
      await axeCheck(run, page, 'light, ADF tab after a save');
    });

    await check(
      'axe-core finds no serious or critical problems in the dark scheme, with a refused edit',
      async ({ page }) => {
        await axeCheck(run, page, 'dark, as opened');
        await button(page, 'Remove a locked part').click();
        await verdict(page, "Can't save yet");
        await axeCheck(run, page, 'dark, refused edit');
      },
      'dark',
    );

    await check("near Jira's size limit, the verdict updates within 1 second of the last keystroke (requirement 3.2)", async ({ page }) => {
      const json = JSON.stringify(largeDocument());
      await pasteJson(page, json);
      await page.waitForSelector('.cm-content[aria-label="Your description, as Markdown"]');
      await verdict(page, 'No changes yet');
      await page.locator('.cm-content').click();
      await page.keyboard.press('Control+End');
      const typed = 'quick brown fox';
      const started = Date.now();
      await page.keyboard.type(typed);
      const lastKey = Date.now();
      await verdict(page, 'Ready to save');
      const toVerdict = Date.now() - lastKey;
      run.notes.push(`near the size limit (${json.length} characters of JSON): ${((lastKey - started) / typed.length).toFixed(1)} ms per keystroke, as Playwright types`);
      run.notes.push(`near the size limit: ${toVerdict} ms from the last keystroke to the verdict, including the 200 ms pause`);
      assert.ok(toVerdict < 1_000, `${toVerdict} ms`);
    });
  } finally {
    await browser.close();
    close();
  }

  const outside = run.requests.filter((request) => !request.startsWith(run.origin) && !request.startsWith('data:'));
  for (const line of passed) console.log(line);
  for (const line of run.notes) console.log(`note - ${line}`);
  console.log(`note - ${run.requests.length} requests, all to ${run.origin}: ${outside.length === 0}`);
  if (run.errors.length > 0 || missing.length > 0 || outside.length > 0) {
    console.error(`Problems:\n${[...run.errors, ...missing.map((p) => `not found: ${p}`), ...outside.map((u) => `outside request: ${u}`)].join('\n')}`);
    process.exit(1);
  }
  console.log(`\n${passed.length} browser checks passed.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
