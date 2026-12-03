// Captures the published playground for the video: screenshots at twice the pixel density, in each
// state the video shows, with the boxes of the parts it zooms to and points at. Every state is the
// page's own: this script only clicks, types and scrolls, and the guard decides every verdict.
//
// Run with: npm run capture (PLAYGROUND_URL overrides the address). Writes out/web/shots/.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import qrcode from 'qrcode-generator';
import type { Box, Manifest, Shot } from '../comp/types.ts';
import { findChromium } from './chromium.ts';

const URL_ = (process.env['PLAYGROUND_URL'] ?? 'https://faizydroid.github.io/roundtrip-for-jira/').replace(/\/?$/, '/');
const out = fileURLToPath(new URL('../out/web/shots/', import.meta.url));
const VIEW = { width: 1440, height: 900 };
const DPR = 2;
const EDIT = ' The error stays on screen.';

/** No blinking caret, no smooth scrolling, so every capture is the same each time. */
const STEADY = `html { scroll-behavior: auto !important; } * { transition: none !important; animation: none !important; }`;

const shots: Record<string, Shot> = {};

async function verdict(page: Page, title: string): Promise<void> {
  await page.waitForSelector(`.pg-side .rt-verdict-title:has-text(${JSON.stringify(title)})`, { timeout: 20_000 });
}

async function editorFor(page: Page, title: string): Promise<void> {
  await page.waitForSelector(`.cm-content[aria-label=${JSON.stringify(`${title}, as Markdown`)}]`, { timeout: 10_000 });
}

async function box(locator: Locator): Promise<Box | null> {
  if ((await locator.count()) === 0) return null;
  const b = await locator.first().boundingBox();
  return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
}

async function shoot(page: Page, name: string, parts: Record<string, Locator>, settle = 350, keepFocus = false): Promise<void> {
  if (!keepFocus) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.waitForTimeout(settle);
  const boxes: Record<string, Box> = {};
  for (const [key, locator] of Object.entries(parts)) {
    const found = await box(locator);
    if (found) boxes[key] = found;
  }
  const viewport = page.viewportSize() ?? VIEW;
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  await page.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 92 });
  shots[name] = { file: `shots/${name}.jpg`, width: viewport.width, height: viewport.height, dpr, boxes };
  console.log(`shot - ${name} (${Object.keys(boxes).length} boxes)`);
}

async function scrollTo(page: Page, selector: string, offset = 16): Promise<void> {
  await page.locator(selector).first().evaluate((element, off) => {
    window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - off);
  }, offset);
  await page.waitForTimeout(150);
}

async function scrollCenter(page: Page, selector: string): Promise<void> {
  await page.locator(selector).first().evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(150);
}

async function undo(page: Page): Promise<void> {
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+z');
  await verdict(page, 'No changes yet');
}

function line(page: Page, text: string): Locator {
  return page.locator('.cm-line', { hasText: text }).first();
}

async function open(browser: Browser, scheme: 'light' | 'dark', viewport = VIEW, dpr = DPR): Promise<Page> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, colorScheme: scheme });
  const page = await context.newPage();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto(URL_);
  await verdict(page, 'No changes yet');
  await page.addStyleTag({ content: STEADY });
  return page;
}

async function main(): Promise<void> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: findChromium(), headless: true });
  const typing: Manifest['typing'] = { shot: 'focused', clip: { x: 0, y: 0, width: 0, height: 0 }, files: [], carets: [] };
  try {
    const page = await open(browser, 'light');
    const side = '.pg-side';
    const common = {
      editor: page.locator('.pg-editor'),
      verdict: page.locator(`${side} .rt-verdict`),
      save: page.getByRole('button', { name: 'Save', exact: true }),
      tabs: page.locator('.pg-tabs'),
      tabpanel: page.locator('#pg-tabpanel'),
      toolbar: page.locator('.pg-toolbar'),
      select: page.locator('#pg-description'),
    };

    await shoot(page, 'hero', { ...common, header: page.locator('.pg-header') });

    await scrollTo(page, '.pg-toolbar');
    await shoot(page, 'open', { ...common, card: page.locator('.rt-card'), line3: line(page, 'Nothing else happens.'), line2: line(page, '2. Sign in') });

    // The typing: the focused editor as the base, then one crop of the edited line per character, with
    // the caret's place in each. The crop stays inside the line, so the editor's focus border isn't in it.
    const lineBox = await box(line(page, 'Nothing else happens.'));
    if (!lineBox) throw new Error('No line 3.');
    const clip = { x: lineBox.x, y: lineBox.y, width: lineBox.width - 2, height: lineBox.height };
    typing.clip = clip;
    await line(page, 'Nothing else happens.').click();
    await page.keyboard.press('End');
    await shoot(page, 'focused', { ...common, card: page.locator('.rt-card'), line3: line(page, 'Nothing else happens.') }, 350, true);
    const caretNow = () =>
      page.evaluate(() => {
        const selection = window.getSelection();
        const rect = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).getClientRects()[0] : undefined;
        return rect ? { x: rect.x, y: rect.y, height: rect.height } : null;
      });
    for (let i = 0; i <= EDIT.length; i++) {
      if (i > 0) await page.keyboard.type(EDIT[i - 1] as string);
      await page.waitForTimeout(40);
      const file = `shots/type-${String(i).padStart(2, '0')}.jpg`;
      await page.screenshot({ path: join(out, file.slice('shots/'.length)), type: 'jpeg', quality: 92, clip });
      typing.files.push(file);
      typing.carets.push(await caretNow());
    }
    console.log(`typing - ${typing.files.length} crops, ${typing.carets.filter(Boolean).length} carets`);
    await verdict(page, 'Ready to save');
    await shoot(page, 'ready', {
      ...common,
      line3: line(page, 'Nothing else happens.'),
      diff: page.locator('#pg-tabpanel .rt-diff'),
      diffInsert: page.locator('#pg-tabpanel .rt-diff-insert'),
      diffDelete: page.locator('#pg-tabpanel .rt-diff-delete'),
    });

    await common.save.click();
    await verdict(page, 'Saved in this page');
    await shoot(page, 'saved', {
      ...common,
      card: page.locator('.rt-card'),
      saved: page.locator('.pg-saved'),
      adfTab: page.getByRole('tab', { name: 'ADF' }),
      adfDiff: page.locator('#pg-tabpanel .rt-diff'),
      adfDelete: page.locator('#pg-tabpanel .rt-diff-delete'),
      adfInsert: page.locator('#pg-tabpanel .rt-diff-insert'),
      adfSkip: page.locator('#pg-tabpanel .rt-diff-skip'),
      adfSummary: page.locator('#pg-tabpanel .pg-adf > p').first(),
    }, 500);

    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await verdict(page, 'No changes yet');
    await scrollCenter(page, '.pg-examples');
    const examples = {
      examples: page.locator('.pg-examples'),
      groups: page.locator('.pg-groups'),
      remove: page.getByRole('button', { name: 'Remove a locked part', exact: true }),
      copy: page.getByRole('button', { name: 'Copy a locked part', exact: true }),
      change: page.getByRole('button', { name: 'Change a locked part', exact: true }),
      addSentence: page.getByRole('button', { name: 'Add a sentence', exact: true }),
      note: page.locator('.pg-note'),
    };
    await shoot(page, 'examples', examples);
    await examples.remove.click();
    await verdict(page, "Can't save yet");
    await shoot(page, 'removed', examples);

    await scrollTo(page, '.pg-toolbar');
    await shoot(page, 'refused', { ...common, line2: line(page, '2. Sign in'), line3: line(page, 'Nothing else happens.') });
    await page.getByRole('tab', { name: /Problems/ }).click();
    await shoot(page, 'problems', { ...common, list: page.locator('#pg-tabpanel .rt-list'), problemsTab: page.getByRole('tab', { name: /Problems/ }) });
    await undo(page);
    await shoot(page, 'restored', { ...common, card: page.locator('.rt-card') });

    await page.locator('#pg-description').selectOption('everything');
    await editorFor(page, 'Everything at once');
    await verdict(page, 'No changes yet');
    await scrollTo(page, '.pg-toolbar');
    const chipLine = page.locator('.cm-line', { has: page.locator('.rt-chip') }).first();
    await shoot(page, 'everything', {
      ...common,
      chipLine,
      mention: page.locator('.rt-chip').nth(0),
      date: page.locator('.rt-chip').nth(1),
      status: page.locator('.rt-chip').nth(2),
      emoji: page.locator('.rt-chip').nth(3),
      link: page.locator('.rt-chip').nth(4),
      imageCard: page.locator('.rt-card').nth(0),
      panelCard: page.locator('.rt-card').nth(1),
      lockedTab: page.getByRole('tab', { name: /Locked parts/ }),
    });
    await page.getByRole('tab', { name: /Locked parts/ }).click();
    await shoot(page, 'locked', { ...common, list: page.locator('#pg-tabpanel .rt-list'), lockedTab: page.getByRole('tab', { name: /Locked parts/ }) });
    await page.getByRole('tab', { name: 'Changes' }).click();
    await page.locator('.pg-toggle input').check();
    await page.waitForFunction(() => document.querySelectorAll('.rt-chip').length === 0, null, { timeout: 5_000 });
    await shoot(page, 'tokens', { ...common, tokenLine: line(page, 'locked:mention/1'), toggle: page.locator('.pg-toggle') });
    await page.locator('.pg-toggle input').uncheck();
    await page.waitForSelector('.rt-chip', { timeout: 5_000 });

    await scrollCenter(page, '.pg-examples');
    await examples.copy.click();
    await verdict(page, "Can't save yet");
    await scrollTo(page, '.pg-toolbar');
    await shoot(page, 'copied', { ...common });
    await undo(page);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Paste your own', exact: true }).click();
    await scrollTo(page, '#pg-paste');
    await shoot(page, 'paste', {
      panel: page.locator('#pg-paste'),
      privacy: page.locator('.pg-privacy'),
      steps: page.locator('.pg-steps'),
      box: page.locator('#pg-paste-box'),
    });
    await page.context().close();

    const dark = await open(browser, 'dark');
    await dark.locator('#pg-description').selectOption('everything');
    await editorFor(dark, 'Everything at once');
    await verdict(dark, 'No changes yet');
    await scrollTo(dark, '.pg-toolbar');
    await shoot(dark, 'dark', { editor: dark.locator('.pg-editor'), verdict: dark.locator('.pg-side .rt-verdict') });
    await dark.context().close();

    const phone = await open(browser, 'light', { width: 390, height: 844 }, 3);
    await shoot(phone, 'phone', { editor: phone.locator('.pg-editor'), card: phone.locator('.rt-card') });
    await phone.context().close();
  } finally {
    await browser.close();
  }

  const qr = qrcode(0, 'M');
  qr.addData(URL_);
  qr.make();
  const manifest: Manifest = { url: URL_, capturedAt: new Date().toISOString(), shots, typing, qrSvg: qr.createSvgTag({ cellSize: 10, margin: 0, scalable: true }) };
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Saved ${Object.keys(shots).length} shots and ${typing.files.length} typing crops in ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
