// Records the demo video for the Kiroween submission (docs/kiroween.md, section 3): the published
// playground, with title cards and captions, and no voice. It also saves screenshots for Devpost's
// image gallery. Every verdict in the video comes from the page's own guard: the script only clicks,
// types, scrolls and adds captions.
//
// Run with: PLAYGROUND_URL=<the published page> npm --prefix playground run record:demo
// It writes into DEMO_OUT, by default the repo's submission/ folder, which git ignores:
// - roundtrip-demo.webm: 1280 by 720, under 3 minutes;
// - gallery-1-locked.png to gallery-6-dark.png: 1200 by 800.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import { findChromium } from './chromium.ts';

const target = process.env['PLAYGROUND_URL'];
if (!target) throw new Error('Set PLAYGROUND_URL to the published page.');
const url = target.endsWith('/') ? target : `${target}/`;
const out = process.env['DEMO_OUT'] ?? fileURLToPath(new URL('../../../submission/', import.meta.url));
/**
 * Kiroween's limit is 3 minutes. The encoded video runs about 6% longer than this script's clock
 * (175.7 s of video for 165.9 s of clock on Dec 3, 2026), so the clock's limit leaves room for that.
 */
const MAX_SECONDS = 160;
const EDIT = ' The error stays on screen.';

interface Card {
  kicker?: string;
  title: string;
  lines: string[];
  small?: string;
}

const TITLE: Card = {
  kicker: 'Kiroween 2026 · Resurrection',
  title: 'Roundtrip for Jira',
  lines: ['Plain-text editing for Jira descriptions, back, without losing anything.'],
};

const WHAT_DIED: Card = {
  title: 'What died',
  lines: [
    "In 2019, Jira Cloud's new editor dropped wiki markup: the plain-text way to write a description.",
    'The request for a plain-text Markdown editor, JRACLOUD-72631, had 1,789 votes on Nov 18, 2026.',
  ],
};

const WHY_NOW: Card = {
  title: 'Why it matters now',
  lines: [
    'AI agents edit Jira in text.',
    "On Nov 18, 2026, an edit through Atlassian's own MCP connector dropped an image inside a list item, and Jira deleted the attachment.",
  ],
  small: 'The reproduction is in the repo: docs/evidence.md',
};

const KIRO: Card = {
  title: 'Built with Kiro',
  lines: [
    'Three specs, each with requirements, a design and tasks, and steering files for the rules.',
    'A hook runs all 285 tests after every spec task.',
    'Property tests ran 2,000 generated cases each: round trips return the same document, and edits that touch a locked part are refused.',
  ],
};

const END: Card = {
  title: 'Try it',
  lines: ['faizydroid.github.io/roundtrip-for-jira', 'Code, specs and steering: github.com/faizydroid/roundtrip-for-jira'],
  small: 'Also in the repo: the Jira app, with Edit as Markdown, two MCP tools, a skill and a Rovo agent. Deployed, not yet tried on Jira.',
};

const CSS = `
#demo-card { position: fixed; inset: 0; z-index: 2147483000; display: flex; flex-direction: column; justify-content: center;
  padding: 0 120px; background: #161a1d; color: #ffffff; opacity: 0; transition: opacity 450ms ease; pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; }
#demo-card.on { opacity: 1; }
#demo-card .kicker { color: #b8acf6; font-size: 21px; font-weight: 600; margin-bottom: 14px; }
#demo-card .title { font-size: 54px; font-weight: 700; line-height: 1.15; margin-bottom: 26px; }
#demo-card .line { max-width: 1010px; margin-bottom: 16px; color: #e6e9ed; font-size: 28px; line-height: 1.45; }
#demo-card .small { margin-top: 18px; color: #a9b6c4; font-size: 20px; line-height: 1.45; max-width: 1010px; }
#demo-caption { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147482000; padding: 16px 44px 18px;
  background: rgba(22, 26, 29, 0.95); color: #ffffff; opacity: 0; transition: opacity 300ms ease; pointer-events: none;
  font: 600 23px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; }
#demo-caption.on { opacity: 1; }
#demo-ring { position: fixed; z-index: 2147481000; border: 3px solid #f5cd47; border-radius: 8px; opacity: 0; pointer-events: none;
  box-shadow: 0 0 0 5px rgba(245, 205, 71, 0.35);
  transition: opacity 250ms ease, left 350ms ease, top 350ms ease, width 350ms ease, height 350ms ease; }
#demo-ring.on { opacity: 1; }
`;

async function verdict(page: Page, title: string): Promise<void> {
  await page.waitForSelector(`.pg-side .rt-verdict-title:has-text(${JSON.stringify(title)})`, { timeout: 20_000 });
}

async function editorFor(page: Page, title: string): Promise<void> {
  await page.waitForSelector(`.cm-content[aria-label=${JSON.stringify(`${title}, as Markdown`)}]`, { timeout: 10_000 });
}

/** The overlays: a card for titles, a caption bar, and a ring that shows what's about to be used. */
async function install(page: Page): Promise<void> {
  await page.addStyleTag({ content: CSS });
  await page.evaluate(() => {
    for (const id of ['demo-card', 'demo-caption', 'demo-ring']) {
      if (document.getElementById(id)) continue;
      const element = document.createElement('div');
      element.id = id;
      document.body.appendChild(element);
    }
  });
}

async function showCard(page: Page, card: Card): Promise<void> {
  await caption(page, null);
  await page.evaluate((c) => {
    const element = document.getElementById('demo-card') as HTMLElement;
    element.replaceChildren();
    const add = (className: string, text: string) => {
      const part = document.createElement('div');
      part.className = className;
      part.textContent = text;
      element.appendChild(part);
    };
    if (c.kicker) add('kicker', c.kicker);
    add('title', c.title);
    for (const line of c.lines) add('line', line);
    if (c.small) add('small', c.small);
    element.classList.add('on');
  }, card);
  await page.waitForTimeout(450);
}

async function hideCard(page: Page): Promise<void> {
  await page.evaluate(() => (document.getElementById('demo-card') as HTMLElement).classList.remove('on'));
  await page.waitForTimeout(450);
}

async function caption(page: Page, text: string | null): Promise<void> {
  await page.evaluate((t) => {
    const element = document.getElementById('demo-caption') as HTMLElement;
    if (t === null) {
      element.classList.remove('on');
      return;
    }
    element.textContent = t;
    element.classList.add('on');
  }, text);
}

async function ring(page: Page, where: Locator | null, pad = 6): Promise<void> {
  if (!where) {
    await page.evaluate(() => (document.getElementById('demo-ring') as HTMLElement).classList.remove('on'));
    return;
  }
  const box = await where.boundingBox();
  if (!box) throw new Error('Nothing to ring: the element has no box.');
  await page.evaluate(
    (b) => {
      const element = document.getElementById('demo-ring') as HTMLElement;
      element.style.left = `${b.x}px`;
      element.style.top = `${b.y}px`;
      element.style.width = `${b.width}px`;
      element.style.height = `${b.height}px`;
      element.classList.add('on');
    },
    { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad },
  );
}

/** Rings a control, waits so it can be seen, then uses it. */
async function press(page: Page, where: Locator, wait = 900): Promise<void> {
  await ring(page, where);
  await page.waitForTimeout(wait);
  await where.click();
  await page.waitForTimeout(250);
  await ring(page, null);
}

/** Scrolls smoothly so the toolbar is at the top: the editor, the verdict and the tabs in view. */
async function scrollToWork(page: Page): Promise<void> {
  await page.locator('.pg-toolbar').evaluate((element) => {
    window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - 12, behavior: 'smooth' });
  });
  await page.waitForTimeout(900);
}

async function scrollToExamples(page: Page): Promise<void> {
  await page.locator('.pg-examples').evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await page.waitForTimeout(900);
}

async function scrollToTop(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await page.waitForTimeout(900);
}

async function undo(page: Page): Promise<void> {
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+z');
  await verdict(page, 'No changes yet');
}

async function typeAtEndOf(page: Page, lineText: string, text: string, delay: number): Promise<void> {
  const line = page.locator('.cm-line', { hasText: lineText }).first();
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.type(text, { delay });
}

async function record(browser: Browser): Promise<{ seconds: number; marks: string[] }> {
  const videoDir = mkdtempSync(join(tmpdir(), 'roundtrip-demo-'));
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    colorScheme: 'light',
    recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
  });
  // A dark cover from the first paint, so the video opens on the title card's color.
  await context.addInitScript(() => {
    const add = (): boolean => {
      if (!document.documentElement || document.getElementById('demo-cover')) return Boolean(document.documentElement);
      const cover = document.createElement('div');
      cover.id = 'demo-cover';
      cover.setAttribute('style', 'position:fixed;inset:0;background:#161a1d;z-index:2147483646');
      document.documentElement.appendChild(cover);
      return true;
    };
    if (!add()) {
      new MutationObserver((_records, observer) => {
        if (add()) observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    }
  });
  const page = await context.newPage();
  page.on('dialog', (dialog) => void dialog.accept());
  const started = Date.now();
  const marks: string[] = [];
  const mark = (label: string) => marks.push(`${((Date.now() - started) / 1000).toFixed(1)} s  ${label}`);

  await page.goto(url);
  await verdict(page, 'No changes yet');
  await install(page);

  mark('title card');
  await showCard(page, TITLE);
  await page.evaluate(() => document.getElementById('demo-cover')?.remove());
  await page.waitForTimeout(4000);

  mark('what died');
  await showCard(page, WHAT_DIED);
  await page.waitForTimeout(10_000);

  mark('why it matters now');
  await showCard(page, WHY_NOW);
  await page.waitForTimeout(10_000);

  mark('the playground');
  await hideCard(page);
  await caption(page, "The playground runs Roundtrip's editor and guard in your browser. No account needed, and nothing leaves the page.");
  await page.waitForTimeout(5500);
  await scrollToWork(page);

  await ring(page, page.locator('.rt-card').first());
  await caption(page, "Markdown can't show the screenshot under step 2, so it's locked. It shows as a card: you can move it, but not change it.");
  await page.waitForTimeout(7500);

  mark('an edit');
  await ring(page, page.locator('.cm-line', { hasText: 'Nothing else happens.' }).first());
  await caption(page, 'The rest is plain text. Edit it as usual.');
  await page.waitForTimeout(1500);
  await ring(page, null);
  await typeAtEndOf(page, 'Nothing else happens.', EDIT, 75);
  await verdict(page, 'Ready to save');
  await ring(page, page.locator('.pg-side .rt-verdict').first());
  await caption(page, 'The guard checks every change as you type, and shows the diff.');
  await page.waitForTimeout(4000);
  await ring(page, page.locator('#pg-tabpanel .rt-diff').first());
  await page.waitForTimeout(3000);

  mark('save');
  await caption(page, 'Save runs the guard again. Here, the save stays in the page.');
  await press(page, page.getByRole('button', { name: 'Save', exact: true }), 2500);
  await verdict(page, 'Saved in this page');
  await ring(page, page.locator('#pg-tabpanel .rt-diff').first());
  await caption(page, "The ADF tab shows what the Jira app would write: only the edited line changed. The screenshot's JSON is exactly what it was.");
  await page.waitForTimeout(8000);
  await ring(page, null);

  mark('a refusal');
  await caption(page, 'Reset goes back to the description as it was opened.');
  await press(page, page.getByRole('button', { name: 'Reset', exact: true }), 700);
  await verdict(page, 'No changes yet');
  await page.waitForTimeout(800);
  await scrollToExamples(page);
  await caption(page, "An agent's Markdown never passes through this editor, so it can drop a locked part. These examples do what an agent might.");
  await page.waitForTimeout(7000);
  await press(page, page.getByRole('button', { name: 'Remove a locked part', exact: true }));
  await verdict(page, "Can't save yet");
  await scrollToWork(page);
  await ring(page, page.locator('.pg-side .rt-verdict').first());
  await caption(page, 'The guard refuses the save: the image is missing, and it says where it was.');
  await page.waitForTimeout(5500);
  await press(page, page.getByRole('tab', { name: /Problems/ }), 700);
  await ring(page, page.locator('#pg-tabpanel .rt-list').first());
  await caption(page, 'Each problem has a code, and says how to fix it.');
  await page.waitForTimeout(4500);
  await ring(page, null);
  await undo(page);
  await caption(page, 'Undo brings the image back.');
  await page.waitForTimeout(2500);

  mark('everything at once');
  // The select is set, not clicked: a native list's popup isn't in the video.
  await ring(page, page.locator('#pg-description'));
  await page.waitForTimeout(700);
  await page.locator('#pg-description').selectOption('everything');
  await ring(page, null);
  await editorFor(page, 'Everything at once');
  await verdict(page, 'No changes yet');
  await caption(page, 'A fuller bug report: a mention, a date, a status, an emoji, a smart link, an image, a panel, an expand, a table and a task list. All locked.');
  await page.waitForTimeout(8500);
  await press(page, page.locator('.pg-toggle'), 700);
  await caption(page, 'Underneath, each locked part is a token in the Markdown.');
  await page.waitForTimeout(4500);
  await page.locator('.pg-toggle input').uncheck();
  await page.waitForTimeout(800);

  await scrollToExamples(page);
  await press(page, page.getByRole('button', { name: 'Copy a locked part', exact: true }));
  await verdict(page, "Can't save yet");
  await scrollToWork(page);
  await ring(page, page.locator('.pg-side .rt-verdict').first());
  await caption(page, "A copy of a locked part is refused too. So is a changed one, or a table Roundtrip can't save yet.");
  await page.waitForTimeout(6000);
  await ring(page, null);
  await undo(page);
  await page.waitForTimeout(600);

  mark('your own description');
  await scrollToTop(page);
  await press(page, page.getByRole('button', { name: 'Paste your own', exact: true }), 700);
  await page.locator('#pg-paste').evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  await page.waitForTimeout(900);
  await ring(page, page.locator('.pg-privacy'));
  await caption(page, "Try your own: paste a description's JSON from Jira's REST API. It stays in this browser tab, and the page's security policy blocks every connection.");
  await page.waitForTimeout(8500);
  await press(page, page.locator('#pg-paste').getByRole('button', { name: 'Cancel', exact: true }), 500);

  mark('built with Kiro');
  await showCard(page, KIRO);
  await page.waitForTimeout(13_000);

  mark('try it');
  await showCard(page, END);
  await page.waitForTimeout(10_000);
  mark('end');

  const video = page.video();
  if (!video) throw new Error('The page has no video.');
  const saving = video.saveAs(join(out, 'roundtrip-demo.webm'));
  await page.close();
  await saving;
  await context.close();
  const seconds = (Date.now() - started) / 1000;
  rmSync(videoDir, { recursive: true, force: true });
  return { seconds, marks };
}

/** Screenshots for Devpost's image gallery, at 3:2, with no overlays. */
async function gallery(browser: Browser): Promise<string[]> {
  const saved: string[] = [];
  for (const scheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, colorScheme: scheme });
    const page = await context.newPage();
    page.on('dialog', (dialog) => void dialog.accept());
    const shoot = async (name: string) => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(out, name) });
      saved.push(name);
    };
    await page.goto(url);
    await verdict(page, 'No changes yet');
    if (scheme === 'light') {
      await shoot('gallery-1-locked.png');
      await typeAtEndOf(page, 'Nothing else happens.', EDIT, 0);
      await verdict(page, 'Ready to save');
      await shoot('gallery-2-ready.png');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await verdict(page, 'Saved in this page');
      await shoot('gallery-3-saved.png');
      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      await verdict(page, 'No changes yet');
      await page.getByRole('button', { name: 'Remove a locked part', exact: true }).click();
      await verdict(page, "Can't save yet");
      await page.getByRole('tab', { name: /Problems/ }).click();
      await shoot('gallery-4-refused.png');
      await undo(page);
      await page.locator('#pg-description').selectOption('everything');
      await editorFor(page, 'Everything at once');
      await verdict(page, 'No changes yet');
      await shoot('gallery-5-everything.png');
    } else {
      await page.locator('#pg-description').selectOption('everything');
      await editorFor(page, 'Everything at once');
      await verdict(page, 'No changes yet');
      await shoot('gallery-6-dark.png');
    }
    await context.close();
  }
  return saved;
}

async function main(): Promise<void> {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: findChromium(), headless: true });
  try {
    const shots = await gallery(browser);
    console.log(`gallery - ${shots.join(', ')}`);
    const { seconds, marks } = await record(browser);
    for (const line of marks) console.log(`mark - ${line}`);
    console.log(`video - roundtrip-demo.webm, ${seconds.toFixed(1)} s`);
    if (seconds > MAX_SECONDS) {
      console.error(`The video is ${seconds.toFixed(1)} s, over ${MAX_SECONDS} s.`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
  console.log(`Saved in ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
