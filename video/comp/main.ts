// The demo video's composition. It runs in Chromium: __setup builds every element once, and
// __frame(t) sets each element's style for the time t, in seconds. Nothing depends on the clock,
// so the renderer can take frame after frame and the video comes out the same each time.
//
// The narration's timing drives the motion: cue(scene, phrase) is the moment a phrase is spoken.

import { clamp, ease, eased, lerp, noise, progress, spring, track, visible, type Key } from './anim.ts';
import type { Box, CompWindow, Manifest, SceneTiming, SoundEvent, SoundKind, Timeline } from './types.ts';

declare global {
  interface Window extends CompWindow {}
}

const W = 1920;
const H = 1080;

let TL: Timeline;
let MF: Manifest;
const updates: Array<(t: number) => void> = [];
const sounds: SoundEvent[] = [];
const stage = document.getElementById('stage') as HTMLDivElement;

// Helpers

function sound(t: number, kind: SoundKind, gain = 1): void {
  if (Number.isFinite(t) && t >= 0) sounds.push({ t, kind, gain });
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

/** For the composition's own fixed markup, such as icons. Never for content from a document. */
function markup(parent: HTMLElement, html: string): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = html.trim();
  const node = holder.firstElementChild as HTMLElement;
  parent.appendChild(node);
  return node;
}

const px = (n: number): string => `${n.toFixed(2)}px`;

function opacity(node: HTMLElement | SVGElement, value: number): void {
  const v = clamp(value);
  node.style.opacity = v.toFixed(3);
  node.style.visibility = v <= 0.002 ? 'hidden' : 'visible';
}

function place(node: HTMLElement, x: number, y: number): void {
  node.style.left = px(x);
  node.style.top = px(y);
}

function scene(id: string): SceneTiming {
  const found = TL.scenes.find((s) => s.id === id);
  if (!found) throw new Error(`No scene "${id}".`);
  return found;
}

function charTime(s: SceneTiming, index: number): number {
  const i = clamp(index, 0, s.text.length - 1);
  return s.charStarts ? s.charStarts[i] ?? (s.voiceDuration * i) / s.text.length : (s.voiceDuration * i) / s.text.length;
}

/** When a phrase starts in a scene's narration, in seconds from the start of the video. */
function cue(id: string, phrase: string, offset = 0): number {
  const s = scene(id);
  const at = s.text.indexOf(phrase);
  if (at < 0) throw new Error(`"${phrase}" isn't in the narration of "${id}".`);
  return s.voiceStart + charTime(s, at) + offset;
}

/** When a phrase ends. */
function cueEnd(id: string, phrase: string, offset = 0): number {
  const s = scene(id);
  const at = s.text.indexOf(phrase);
  if (at < 0) throw new Error(`"${phrase}" isn't in the narration of "${id}".`);
  return s.voiceStart + charTime(s, at + phrase.length - 1) + 0.08 + offset;
}

function voiceEnd(id: string): number {
  const s = scene(id);
  return s.voiceStart + s.voiceDuration;
}

/** Visible from a scene's start to its end, crossfading with its neighbours. */
function sceneVisible(id: string, t: number, fadeIn = 0.5, fadeOut = 0.5): number {
  const s = scene(id);
  return visible(t, s.start - fadeIn / 2, s.end + fadeOut / 2, fadeIn, fadeOut);
}

function words(parent: HTMLElement, text: string): HTMLSpanElement[] {
  return text.split(/(\s+)/).filter((part) => part !== '').map((part) => make('span', 'word', parent, part));
}

/** Words rise and fade in, one after another. */
function revealWords(spans: readonly HTMLElement[], t: number, start: number, stagger = 0.055, duration = 0.55, rise = 34): void {
  spans.forEach((span, i) => {
    const x = eased(t, start + i * stagger, duration, ease.outQuint);
    opacity(span, x);
    span.style.transform = `translateY(${px((1 - x) * rise)})`;
  });
}

function box(shot: string, name: string): Box {
  const found = MF.shots[shot]?.boxes[name];
  if (!found) throw new Error(`No box "${name}" in shot "${shot}".`);
  return found;
}

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

const ICON = {
  lock: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="${color}"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  check: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  cross: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="${color}" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  spark: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6-5.6-1.9 5.6-1.9z"/><path d="M18.5 14.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/></svg>`,
  keyboard: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10"/></svg>`,
  shield: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><path d="M12 2.8l7.5 3v5.6c0 4.6-3.2 8.3-7.5 9.8-4.3-1.5-7.5-5.2-7.5-9.8V5.8z" fill="${color}" opacity="0.22"/><path d="M12 2.8l7.5 3v5.6c0 4.6-3.2 8.3-7.5 9.8-4.3-1.5-7.5-5.2-7.5-9.8V5.8z" stroke="${color}" stroke-width="1.8"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  doc: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linejoin="round"><path d="M6 2.8h8l4.5 4.5V21H6z"/><path d="M14 2.8v4.5h4.5M9 12h6.5M9 15.5h6.5"/></svg>`,
  plug: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v4"/></svg>`,
  book: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linejoin="round"><path d="M4 4.5h6a2 2 0 0 1 2 2V20a1.5 1.5 0 0 0-1.5-1.5H4zM20 4.5h-6a2 2 0 0 0-2 2V20a1.5 1.5 0 0 1 1.5-1.5H20z"/></svg>`,
  chat: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linejoin="round"><path d="M4 5h16v11H9.5L5 19.5V16H4z"/><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" stroke-linecap="round" stroke-width="2.6"/></svg>`,
  clip: (size: number, color: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"><path d="M16.5 7.5l-7 7a2 2 0 0 0 2.8 2.8l7.4-7.4a4 4 0 0 0-5.7-5.7l-7.6 7.6a6 6 0 0 0 8.5 8.5l6.6-6.6"/></svg>`,
  cursor: () =>
    `<svg width="46" height="46" viewBox="0 0 32 32"><path d="M7 3.5l17.5 17-7.6.6 4.6 8.2-3.6 1.9-4.6-8.2-5.6 5.1z" fill="#0b0d12" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
};

const LOGO = `<svg viewBox="0 0 64 64" width="210" height="210">
  <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a66de"/><stop offset="1" stop-color="#4b3aa8"/></linearGradient></defs>
  <rect class="logo-rect" width="64" height="64" rx="15" fill="url(#lg)"/>
  <path class="logo-a1" d="M15 28a17 17 0 0 1 29-9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" pathLength="1"/>
  <path class="logo-a2" d="M45 11v9h-9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>
  <path class="logo-a3" d="M49 36a17 17 0 0 1-29 9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" pathLength="1"/>
  <path class="logo-a4" d="M19 53v-9h9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>
  <g class="logo-lock"><path d="M27.5 30v-3.5a4.5 4.5 0 0 1 9 0V30" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect x="24" y="30" width="16" height="12" rx="2.5" fill="#fff"/><circle cx="32" cy="35.5" r="1.8" fill="#5E4DB2"/></g>
</svg>`;

function drawLogo(root: Element, t: number, start: number): void {
  const rect = root.querySelector('.logo-rect') as SVGElement;
  const s = spring(progress(t, start, 0.9), 0.8);
  rect.style.transformOrigin = '32px 32px';
  rect.style.transform = `scale(${s.toFixed(4)})`;
  ['.logo-a1', '.logo-a2', '.logo-a3', '.logo-a4'].forEach((selector, i) => {
    const path = root.querySelector(selector) as SVGPathElement;
    const x = eased(t, start + 0.25 + i * 0.12, 0.55, ease.outCubic);
    path.style.strokeDasharray = '1';
    path.style.strokeDashoffset = (1 - x).toFixed(4);
    path.style.opacity = x > 0 ? '1' : '0';
  });
  const lock = root.querySelector('.logo-lock') as SVGGElement;
  const l = spring(progress(t, start + 0.75, 0.7), 1);
  lock.style.transformOrigin = '32px 36px';
  lock.style.transform = `translateY(${((1 - l) * -10).toFixed(3)}px) scale(${Math.max(0, l).toFixed(4)})`;
  lock.style.opacity = progress(t, start + 0.75, 0.15).toFixed(3);
}

// The background: a dark stage with slow light, a dot grid, a vignette and film grain.

function buildBackground(): void {
  const bg = make('div', 'layer', stage);
  bg.style.background = 'radial-gradient(ellipse 120% 90% at 50% 0%, #171c2c 0%, #0b0d12 70%)';
  const blobs = [
    { rgb: '110, 86, 207', size: 1250, x: 380, y: 260, fx: 0.045, fy: 0.034, phase: 0, alpha: 0.34 },
    { rgb: '29, 122, 252', size: 1000, x: 1560, y: 820, fx: 0.038, fy: 0.05, phase: 2.1, alpha: 0.24 },
    { rgb: '42, 187, 167', size: 820, x: 1380, y: 160, fx: 0.029, fy: 0.041, phase: 4.2, alpha: 0.14 },
  ].map((b) => {
    const node = make('div', 'abs', bg);
    node.style.width = px(b.size);
    node.style.height = px(b.size);
    node.style.borderRadius = '50%';
    node.style.background = `radial-gradient(circle, rgba(${b.rgb}, ${b.alpha}) 0%, rgba(${b.rgb}, 0) 66%)`;
    return { node, ...b };
  });
  const grid = make('div', 'layer', bg);
  grid.style.backgroundImage = 'radial-gradient(rgba(255,255,255,0.075) 1.2px, transparent 1.6px)';
  grid.style.backgroundSize = '36px 36px';
  grid.style.maskImage = 'radial-gradient(ellipse 75% 70% at 50% 50%, #000 30%, transparent 100%)';
  const vignette = make('div', 'layer', bg);
  vignette.style.background = 'radial-gradient(ellipse 85% 80% at 50% 50%, transparent 55%, rgba(0,0,0,0.6) 100%)';
  updates.push((t) => {
    for (const b of blobs) {
      const x = b.x + Math.sin(t * b.fx * Math.PI * 2 + b.phase) * 190;
      const y = b.y + Math.cos(t * b.fy * Math.PI * 2 + b.phase) * 130;
      b.node.style.transform = `translate(${px(x - b.size / 2)}, ${px(y - b.size / 2)})`;
    }
    grid.style.backgroundPosition = `${px((t * 6) % 36)} ${px((t * 3) % 36)}`;
  });
}

function buildGrain(): void {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const data = ctx.createImageData(256, 256);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = Math.floor(noise(i + 11) * 255);
    data.data[i] = v;
    data.data[i + 1] = v;
    data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  const grain = make('div', 'grain', stage);
  grain.style.backgroundImage = `url(${canvas.toDataURL('image/png')})`;
  // The grain moves 12 times a second, whatever the frame rate, so it reads as texture and the
  // encoder isn't spending its bits on fresh noise in every frame.
  updates.push((t) => {
    const frame = Math.floor(t * 12);
    grain.style.transform = `translate(${px(Math.floor(noise(frame) * 256))}, ${px(Math.floor(noise(frame + 97) * 256))})`;
  });
}

// 1. The hook: wiki markup, gone in 2019, and the votes for plain text.

function buildHook(): void {
  const id = 'hook';
  const s = scene(id);
  const root = make('div', 'layer', stage);
  const snippets = ['h1. Login fails', '*bold*', '_emphasis_', '{panel:title=Note}', '[spec|https://example.com]', '# Open the login page', '{code:java}', '||Browser||Result||', '!login-error.png!', 'bq. A quote', '{noformat}', '-strike-', 'h3. Steps', '{color:red}'];
  const bits = snippets.map((text, i) => {
    const node = make('div', 'abs mono', root, text);
    const x = 90 + noise(i * 7.3 + 1) * 1520;
    const y = 70 + noise(i * 13.1 + 5) * 900;
    node.style.fontSize = px(24 + noise(i * 3.7 + 2) * 18);
    node.style.color = 'rgba(184, 172, 246, 0.2)';
    node.style.whiteSpace = 'nowrap';
    return { node, x, y, spin: (noise(i + 40) - 0.5) * 50, delay: noise(i + 77) * 0.35 };
  });
  const kicker = make('div', 'abs kicker center-x', root, "Jira Cloud's new editor · 2019");
  kicker.style.top = '318px';
  const title = make('div', 'abs display center-x', root);
  title.style.top = '360px';
  title.style.fontSize = '172px';
  title.style.fontWeight = '700';
  title.style.lineHeight = '1.1';
  const wrap = make('span', '', title);
  wrap.style.position = 'relative';
  wrap.style.display = 'inline-block';
  const titleWords = words(wrap, 'Wiki markup');
  const strike = make('div', 'abs', wrap);
  strike.style.left = '-14px';
  strike.style.right = '-14px';
  strike.style.top = '54%';
  strike.style.height = '14px';
  strike.style.borderRadius = '8px';
  strike.style.background = 'linear-gradient(90deg, #ff6b5e, #f87168)';
  strike.style.transformOrigin = '0 50%';
  strike.style.boxShadow = '0 0 30px rgba(248, 113, 104, 0.6)';
  const sub = make('div', 'abs center-x', root);
  sub.style.top = '580px';
  sub.style.fontSize = '44px';
  sub.style.color = 'var(--sub)';
  const subWords = words(sub, 'the plain-text way to write a description');
  const first = [kicker, title, sub];

  const count = make('div', 'abs display center-x gradient-text', root, '0');
  count.style.top = '300px';
  count.style.fontSize = '260px';
  count.style.fontWeight = '800';
  count.style.fontVariantNumeric = 'tabular-nums';
  count.style.lineHeight = '1';
  const label = make('div', 'abs display center-x', root);
  label.style.top = '600px';
  label.style.fontSize = '52px';
  label.style.fontWeight = '650';
  const labelWords = words(label, 'votes for a plain-text Markdown editor');
  const meta = make('div', 'abs center-x mono', root, "JRACLOUD-72631 · Atlassian's public tracker · counted Dec 3, 2026");
  meta.style.top = '692px';
  meta.style.fontSize = '24px';
  meta.style.color = 'var(--dim)';

  const tKicker = s.voiceStart - 0.45;
  const tTitle = s.voiceStart - 0.2;
  const tDrop = cue(id, 'dropped');
  const tSub = cue(id, 'the plain-text way', -0.1);
  const tCount = cue(id, 'Almost eighteen hundred', -0.2);
  const tLabel = cue(id, 'have voted', -0.15);
  sound(0.15, 'whoosh', 0.7);
  sound(tDrop + 0.05, 'error', 0.55);
  sound(tCount, 'rise', 0.8);
  sound(tCount + 1.55, 'pop', 0.8);

  updates.push((t) => {
    opacity(root, sceneVisible(id, t, 0.6, 0.6));
    for (const [i, b] of bits.entries()) {
      const fall = eased(t, tDrop + 0.15 + b.delay, 1.1, ease.inCubic);
      const appear = eased(t, 0.1 + i * 0.05, 1.2, ease.outCubic);
      const drift = t * 9;
      place(b.node, b.x, b.y - drift + fall * 760);
      b.node.style.transform = `rotate(${(fall * b.spin).toFixed(2)}deg)`;
      opacity(b.node, appear * (1 - fall) * (1 - eased(t, tCount, 0.6)));
    }
    const lift = eased(t, tCount - 0.1, 0.55, ease.inOutCubic);
    const kick = eased(t, tKicker, 0.6, ease.outQuint);
    opacity(kicker, kick * (1 - lift));
    kicker.style.transform = `translateY(${px((1 - kick) * 20 - lift * 120)})`;
    revealWords(titleWords, t, tTitle, 0.12, 0.7, 60);
    strike.style.transform = `scaleX(${eased(t, tDrop, 0.45, ease.outCubic).toFixed(4)})`;
    opacity(strike, progress(t, tDrop, 0.05));
    const dim = eased(t, tDrop + 0.35, 0.5);
    title.style.opacity = ((1 - dim * 0.55) * (1 - lift)).toFixed(3);
    title.style.transform = `translateY(${px(-lift * 120)}) scale(${(1 - dim * 0.04).toFixed(4)})`;
    title.style.visibility = lift >= 1 ? 'hidden' : 'visible';
    revealWords(subWords, t, tSub, 0.05, 0.5, 20);
    sub.style.opacity = (1 - lift).toFixed(3);
    sub.style.transform = `translateY(${px(-lift * 120)})`;
    for (const node of first) if (lift >= 1) node.style.visibility = 'hidden';

    const c = eased(t, tCount, 1.6, ease.outExpo);
    count.textContent = Math.round(1794 * c).toLocaleString('en-US');
    const pop = spring(progress(t, tCount, 0.8), 0.6);
    opacity(count, progress(t, tCount, 0.25));
    count.style.transform = `scale(${lerp(0.8, 1, pop).toFixed(4)})`;
    revealWords(labelWords, t, tLabel, 0.06, 0.55, 24);
    const m = eased(t, tLabel + 0.5, 0.6);
    opacity(meta, m);
    meta.style.transform = `translateY(${px((1 - m) * 14)})`;
  });
}

// 2. The problem: an agent's edit drops a screenshot, and Jira deletes the file.

function buildProblem(): void {
  const id = 'problem';
  const s = scene(id);
  const root = make('div', 'layer', stage);
  const card = make('div', 'abs card-light', root);
  place(card, 230, 168);
  card.style.width = '860px';
  card.style.padding = '46px 52px 40px';
  const eyebrow = make('div', '', card, 'DESCRIPTION');
  eyebrow.style.cssText = 'font-size:17px;font-weight:700;letter-spacing:0.16em;color:#6b778c;margin-bottom:12px';
  const heading = make('div', 'display', card, 'Login fails with an expired password');
  heading.style.cssText += ';font-size:38px;font-weight:700;margin-bottom:26px;color:#172b4d';
  const list = make('div', '', card);
  list.style.cssText = 'font-size:27px;line-height:1.5;color:#253858';
  const li1 = make('div', '', list, '1.  Open the login page.');
  const li2 = make('div', '', list, '2.  Sign in with an expired password. The page shows this error:');
  li1.style.marginBottom = '10px';
  li2.style.marginBottom = '14px';
  const imgWrap = make('div', '', list);
  imgWrap.style.cssText = 'overflow:visible;margin-left:44px;height:200px;position:relative';
  const shotBox = make('div', 'abs', imgWrap);
  shotBox.style.cssText = 'left:0;top:0;width:470px;height:186px;border-radius:14px;background:#f4f5f7;border:2px solid #dfe1e6;overflow:hidden';
  const shotBar = make('div', 'abs', shotBox);
  shotBar.style.cssText = 'left:0;top:0;right:0;height:30px;background:#e9ebee';
  const shotBanner = make('div', 'abs', shotBox, 'Session expired. Sign in again.');
  shotBanner.style.cssText = 'left:22px;top:48px;right:22px;height:48px;border-radius:10px;background:#ffd5d2;color:#ae2e24;font-size:21px;font-weight:600;display:flex;align-items:center;padding-left:18px';
  for (const [i, w] of [300, 220].entries()) {
    const bar = make('div', 'abs', shotBox);
    bar.style.cssText = `left:22px;top:${116 + i * 26}px;width:${w}px;height:12px;border-radius:6px;background:#dcdfe4`;
  }
  const shotName = make('div', 'abs mono', shotBox, 'login-error.png');
  shotName.style.cssText = 'right:14px;bottom:10px;font-size:16px;color:#6b778c';
  const li3 = make('div', '', list, '3.  Nothing else happens.');
  li3.style.marginTop = '6px';
  const foot = make('div', '', card);
  foot.style.cssText = 'margin-top:28px;padding-top:22px;border-top:2px solid #ebecf0;display:flex;align-items:center;gap:16px;font-size:23px;color:#44546f;font-weight:600';
  make('span', '', foot, 'Attachments');
  const countBadge = make('span', '', foot, '1');
  countBadge.style.cssText = 'min-width:36px;text-align:center;padding:2px 10px;border-radius:999px;background:#dfe1e6;color:#172b4d;font-weight:700';
  const file = make('span', '', foot);
  file.style.cssText = 'display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:10px;background:#f4f5f7;border:1px solid #dfe1e6;font-family:var(--mono);font-size:19px;color:#253858;position:relative';
  file.insertAdjacentHTML('beforeend', ICON.clip(20, '#44546f'));
  make('span', '', file, 'login-error.png');
  const fileStrike = make('div', 'abs', file);
  fileStrike.style.cssText = 'left:6px;right:6px;top:50%;height:3px;background:#e2483d;transform-origin:0 50%';
  const deleted = make('div', 'abs pill', root);
  deleted.style.cssText += ';background:#e2483d;color:#fff;font-size:22px;padding:9px 18px';
  deleted.textContent = 'Attachment deleted';

  const ring = make('div', 'ring', root);
  ring.style.borderRadius = '18px';

  const agent = make('div', 'abs glass', root);
  place(agent, 1190, 300);
  agent.style.cssText += ';width:520px;padding:26px 28px;display:flex;gap:20px;align-items:center';
  const avatar = make('div', '', agent);
  avatar.style.cssText = 'width:76px;height:76px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#8f7ee7,#579dff)';
  avatar.insertAdjacentHTML('beforeend', ICON.spark(40, '#ffffff'));
  const agentText = make('div', '', agent);
  const agentTitle = make('div', 'display', agentText, 'AI agent');
  agentTitle.style.cssText += ';font-size:34px;font-weight:700';
  const agentSub = make('div', '', agentText, "Edits the description through Atlassian's MCP connector");
  agentSub.style.cssText = 'font-size:21px;color:var(--sub);line-height:1.35;margin-top:4px';
  const call = make('div', 'abs chip', root, 'editJiraIssue · contentFormat: "html"');
  place(call, 1190, 470);

  const beam = make('div', 'abs', root);
  beam.style.cssText = 'left:230px;width:860px;height:140px;background:linear-gradient(180deg, rgba(87,157,255,0) 0%, rgba(87,157,255,0.35) 50%, rgba(87,157,255,0) 100%);mix-blend-mode:screen;border-radius:24px';

  const stamps = ['No error.', 'No warning.'].map((text, i) => {
    const stamp = make('div', 'abs display', root, text);
    stamp.style.cssText += `;left:${1215 + i * 40}px;top:${606 + i * 112}px;font-size:62px;font-weight:800;color:#ff8f86;border:4px solid #ff8f86;border-radius:16px;padding:6px 26px;transform-origin:50% 50%`;
    return stamp;
  });
  const source = make('div', 'abs center-x mono', root, 'Illustration of our Nov 18, 2026 test · docs/evidence.md · atlassian-mcp-server #311');
  source.style.top = '992px';
  source.style.fontSize = '22px';
  source.style.color = 'var(--dim)';

  const svgNS = 'http://www.w3.org/2000/svg';
  const wire = document.createElementNS(svgNS, 'svg');
  wire.setAttribute('width', String(W));
  wire.setAttribute('height', String(H));
  wire.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M1190 380 C 1130 380, 1150 520, 1092 540');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#8f7ee7');
  path.setAttribute('stroke-width', '4');
  path.setAttribute('stroke-dasharray', '10 12');
  path.setAttribute('stroke-linecap', 'round');
  wire.appendChild(path);
  root.appendChild(wire);

  const tAgent = s.voiceStart + 0.15;
  const tShots = cue(id, 'screenshots', -0.1);
  const tTested = cue(id, 'When we tested', -0.1);
  const tEdit = cue(id, 'one edit', -0.1);
  const tDrop = cue(id, 'silently dropped', -0.05);
  const tDeleted = cue(id, 'Jira deleted', -0.05);
  sound(s.start + 0.05, 'whoosh', 0.8);
  sound(tAgent, 'pop', 0.7);
  sound(tShots, 'pop', 0.5);
  sound(tEdit, 'whoosh', 0.45);
  sound(tDrop + 0.1, 'error', 0.8);
  sound(tDrop + 0.45, 'pop', 0.6);
  sound(tDrop + 0.8, 'pop', 0.6);
  sound(tDeleted + 0.1, 'error', 0.6);

  updates.push((t) => {
    opacity(root, sceneVisible(id, t, 0.6, 0.6));
    const enter = eased(t, s.start, 0.8, ease.outQuint);
    card.style.transform = `translateY(${px((1 - enter) * 70)})`;
    opacity(card, enter);
    const a = eased(t, tAgent, 0.65, ease.outQuint);
    agent.style.transform = `translateX(${px((1 - a) * 90)})`;
    opacity(agent, a);
    const c = eased(t, tAgent + 0.25, 0.6, ease.outQuint);
    call.style.transform = `translateX(${px((1 - c) * 90)})`;
    opacity(call, c);

    // The screenshot, highlighted, then dropped.
    const glitch = progress(t, tDrop, 0.35);
    const collapse = eased(t, tDrop + 0.35, 0.55, ease.inOutCubic);
    const jitter = glitch > 0 && glitch < 1 ? (noise(Math.round(t * 60)) - 0.5) * 26 : 0;
    shotBox.style.transform = `translateX(${px(jitter)}) scale(${(1 - collapse * 0.25).toFixed(4)})`;
    shotBox.style.filter = glitch > 0 && glitch < 1 ? `hue-rotate(${Math.round(noise(Math.round(t * 60) + 3) * 140)}deg) saturate(2)` : 'none';
    opacity(shotBox, 1 - collapse);
    imgWrap.style.height = px(200 * (1 - collapse));
    const r = visible(t, tShots, tDrop + 0.1, 0.4, 0.25);
    const rb = shotBox.getBoundingClientRect();
    const rootBox = root.getBoundingClientRect();
    place(ring, rb.left - rootBox.left - 10, rb.top - rootBox.top - 10);
    ring.style.width = px(rb.width + 20);
    ring.style.height = px(rb.height + 20);
    ring.style.boxShadow = `0 0 ${px(18 + 10 * Math.sin(t * 6))} rgba(245, 205, 71, 0.55)`;
    opacity(ring, r);

    const beamX = progress(t, tEdit, 1.0);
    beam.style.top = px(168 + beamX * 640 - 70);
    opacity(beam, beamX > 0 && beamX < 1 ? Math.sin(beamX * Math.PI) : 0);

    const w = eased(t, tTested, 0.7, ease.outCubic);
    path.style.strokeDashoffset = String(Math.round(-t * 40));
    path.style.opacity = w.toFixed(3);
    opacity(source, eased(t, tTested, 0.6));

    const gone = t >= tDeleted;
    countBadge.textContent = gone ? '0' : '1';
    countBadge.style.background = gone ? '#ffd5d2' : '#dfe1e6';
    countBadge.style.color = gone ? '#ae2e24' : '#172b4d';
    fileStrike.style.transform = `scaleX(${eased(t, tDeleted, 0.35).toFixed(4)})`;
    opacity(file, 1 - eased(t, tDeleted + 0.45, 0.5) * 0.55);
    const fileBox = file.getBoundingClientRect();
    place(deleted, fileBox.right - rootBox.left + 20, fileBox.top - rootBox.top - 6);
    const d = spring(progress(t, tDeleted + 0.1, 0.6), 0.8);
    opacity(deleted, progress(t, tDeleted + 0.1, 0.12));
    deleted.style.transform = `scale(${Math.max(0, d).toFixed(4)})`;

    stamps.forEach((stamp, i) => {
      const st = tDrop + 0.45 + i * 0.35;
      const p = spring(progress(t, st, 0.6), 0.9);
      opacity(stamp, progress(t, st, 0.1));
      stamp.style.transform = `rotate(-5deg) scale(${lerp(1.6, 1, Math.max(0, p)).toFixed(4)})`;
    });
  });
}

// 3. The name, and the promise.

function buildIntro(): void {
  const id = 'intro';
  const s = scene(id);
  const root = make('div', 'layer', stage);
  const logo = markup(root, LOGO);
  logo.style.position = 'absolute';
  place(logo, 855, 170);
  const name = make('div', 'abs display center-x', root);
  name.style.top = '418px';
  name.style.fontSize = '104px';
  name.style.fontWeight = '700';
  const letters = Array.from('Roundtrip for Jira').map((ch) => make('span', 'word', name, ch));
  const row = make('div', 'abs center-x', root);
  row.style.top = '630px';
  row.style.display = 'flex';
  row.style.justifyContent = 'center';
  row.style.gap = '22px';
  const chips = [
    { icon: ICON.keyboard(32, '#b8acf6'), text: 'By hand' },
    { icon: ICON.spark(30, '#b8acf6'), text: 'With an AI agent' },
  ].map((c) => {
    const pill = make('div', 'pill glass', row);
    pill.insertAdjacentHTML('beforeend', c.icon);
    make('span', '', pill, c.text);
    return pill;
  });
  const md = make('div', 'abs center-x mono', root);
  // Below the title's descenders (the "p" reaches y 553), and it stays: the lines build the sentence.
  md.style.top = '562px';
  md.style.fontSize = '30px';
  md.style.color = 'var(--lilac)';
  md.textContent = 'as plain Markdown';
  const promise = make('div', 'abs', root);
  promise.style.cssText = 'left:0;width:1920px;top:752px;display:flex;justify-content:center';
  const pill = make('div', 'pill', promise);
  pill.style.cssText += ';font-size:34px;padding:18px 34px;background:rgba(75,206,151,0.13);border:2px solid rgba(75,206,151,0.55);color:#dcfff1';
  pill.insertAdjacentHTML('beforeend', ICON.shield(40, '#4bce97'));
  make('span', '', pill, 'Refuses any save that would lose something');

  const tLogo = s.start + 0.1;
  const tName = cue(id, 'Roundtrip for Jira', -0.25);
  const tMd = cue(id, 'plain Markdown', -0.1);
  const tHand = cue(id, 'by hand', -0.1);
  const tAgent = cue(id, 'with an AI agent', -0.1);
  const tPromise = cue(id, 'refuses any save', -0.15);
  sound(tLogo, 'whoosh', 0.8);
  sound(tLogo + 0.8, 'pop', 0.7);
  sound(tHand, 'pop', 0.5);
  sound(tAgent, 'pop', 0.5);
  sound(tPromise, 'success', 0.55);

  updates.push((t) => {
    const v = sceneVisible(id, t, 0.6, 0.7);
    opacity(root, v);
    const exit = eased(t, s.end - 0.5, 0.8, ease.inOutCubic);
    root.style.transform = `translateY(${px(-exit * 90)}) scale(${(1 - exit * 0.08).toFixed(4)})`;
    drawLogo(logo, t, tLogo);
    letters.forEach((letter, i) => {
      const x = eased(t, tName + i * 0.028, 0.5, ease.outQuint);
      opacity(letter, x);
      letter.style.transform = `translateY(${px((1 - x) * 40)})`;
    });
    const m = eased(t, tMd, 0.5);
    opacity(md, m);
    chips.forEach((chip, i) => {
      const p = spring(progress(t, i === 0 ? tHand : tAgent, 0.6), 0.8);
      opacity(chip, progress(t, i === 0 ? tHand : tAgent, 0.15));
      chip.style.transform = `scale(${Math.max(0, p).toFixed(4)})`;
    });
    const pr = eased(t, tPromise, 0.7, ease.outQuint);
    opacity(promise, pr);
    promise.style.transform = `translateY(${px((1 - pr) * 40)})`;
  });
}

// 4–8. The playground, in a browser window, from the screenshots of the published page.

interface Camera {
  x: number;
  y: number;
  z: number;
}

const mixCamera = (a: Camera, b: Camera, x: number): Camera => ({ x: lerp(a.x, b.x, x), y: lerp(a.y, b.y, x), z: lerp(a.z, b.z, x) });
const mixPoint = (a: { x: number; y: number }, b: { x: number; y: number }, x: number) => ({ x: lerp(a.x, b.x, x), y: lerp(a.y, b.y, x) });

const VIEW_W = 1408;
const VIEW_H = 880;
const BASE = VIEW_W / 1440;

function cameraTransform(c: Camera): { s: number; tx: number; ty: number } {
  const s = BASE * c.z;
  const tx = clamp(VIEW_W / 2 - c.x * s, VIEW_W - 1440 * s, 0);
  const ty = clamp(VIEW_H / 2 - c.y * s, VIEW_H - 900 * s, 0);
  return { s, tx, ty };
}

function focus(b: Box, z: number, dx = 0, dy = 0): Camera {
  return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 + dy, z };
}

const FIT: Camera = { x: 720, y: 450, z: 1 };

function buildUi(): void {
  const L = scene('locked');
  const Ty = scene('type');
  const S = scene('save');
  const R = scene('refuse');
  const B = scene('breadth');
  const root = make('div', 'layer', stage);
  const win = make('div', 'win', root);
  const bar = make('div', 'win-bar', win);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
    const dot = make('div', 'win-dot', bar);
    dot.style.left = px(20 + i * 22);
    dot.style.background = color;
  });
  const url = make('div', 'win-url', bar);
  url.insertAdjacentHTML('beforeend', ICON.lock(14, '#44546f'));
  make('span', '', url, 'faizydroid.github.io/roundtrip-for-jira');
  const view = make('div', 'win-view', win);
  const content = make('div', 'win-content', view);
  const shotNames = ['open', 'focused', 'ready', 'saved', 'examples', 'removed', 'refused', 'problems', 'restored', 'everything', 'locked', 'tokens'];
  const imgs = new Map<string, HTMLImageElement>();
  for (const name of shotNames) {
    const shot = MF.shots[name];
    if (!shot) throw new Error(`No shot "${name}".`);
    const img = make('img', '', content);
    img.src = shot.file;
    img.style.cssText = 'left:0;top:0;width:1440px;height:900px';
    opacity(img, 0);
    imgs.set(name, img);
  }
  // After the "Remove a locked part" click, the page got shorter and the browser scrolled the
  // examples down by this much. Shift that shot back, so the examples stay put at the click.
  const removedShift = box('removed', 'examples').y - box('examples', 'examples').y;
  const removedImg = imgs.get('removed');
  if (removedImg) removedImg.style.top = px(-removedShift);
  const typing = MF.typing;
  const typed = typing.files.map((file) => {
    const img = make('img', '', content);
    img.src = file;
    img.style.cssText = `left:${typing.clip.x}px;top:${typing.clip.y}px;width:${typing.clip.width}px;height:${typing.clip.height}px;z-index:5`;
    opacity(img, 0);
    return img;
  });
  const caret = make('div', 'abs', content);
  caret.style.cssText = 'width:2px;background:#172b4d;z-index:6';

  const overlay = make('div', 'win-overlay', win);
  // First in the overlay, so the rings and callouts stay above it.
  const spot = make('div', 'spot', overlay);
  const rings = Array.from({ length: 4 }, () => make('div', 'ring', overlay));
  const cursor = markup(overlay, `<div class="abs" style="width:46px;height:46px;z-index:20">${ICON.cursor()}</div>`);
  const ripple = make('div', 'ripple', overlay);

  const chapter = make('div', 'chapter', root);
  const chapterNum = make('span', 'num', chapter);
  const chapterText = make('span', '', chapter);

  const keys = make('div', 'abs', root);
  keys.style.cssText = 'left:0;width:1920px;top:850px;display:flex;justify-content:center';
  const ctrl = make('div', 'key', keys, 'Ctrl');
  const zKey = make('div', 'key', keys, 'Z');

  // Callouts: a label next to a box in a shot, shown between two times.
  interface Callout {
    node: HTMLDivElement;
    shot: string;
    box: Box;
    side: 'right' | 'left' | 'below' | 'above';
    from: number;
    to: number;
    dx: number;
    dy: number;
  }
  const callouts: Callout[] = [];
  function callout(shot: string, b: Box, side: Callout['side'], from: number, to: number, html: string, dot: string, dx = 0, dy = 0): void {
    const node = make('div', 'callout', overlay);
    if (dot) {
      const d = make('span', 'dot', node);
      d.style.background = dot;
      d.style.boxShadow = `0 0 14px ${dot}`;
    }
    node.insertAdjacentHTML('beforeend', html);
    callouts.push({ node, shot, box: b, side, from, to, dx, dy });
    sound(from, 'pop', 0.45);
  }

  // Rings: a highlight around a box, shown between two times.
  interface Ring {
    box: Box;
    from: number;
    to: number;
    color: string;
    pad: number;
  }
  const ringPlan: Ring[] = [];
  const ring = (b: Box, from: number, to: number, color = '#f5cd47', pad = 8): void => {
    ringPlan.push({ box: b, from, to, color, pad });
  };

  // Spotlights: everything outside a box is washed out, between two times.
  const spotPlan: Array<{ box: Box; from: number; to: number; pad: number }> = [];

  // When each shot shows: the screenshots crossfade, as if the page changed in place.
  const shotPlan: Array<{ t: number; name: string; fade: number }> = [];
  const showShot = (t: number, name: string, fade = 0.3): void => {
    shotPlan.push({ t, name, fade });
  };

  // The camera holds still between moves: each move starts from where the last one ended.
  const cam: Key<Camera>[] = [{ t: 0, value: FIT }];
  let lastCam: Camera = FIT;
  const move = (from: number, to: number, value: Camera, easing = ease.inOutCubic): void => {
    const last = (cam[cam.length - 1] as Key<Camera>).t;
    const start = Math.max(from, last + 0.01);
    const end = Math.max(to, start + 0.3);
    cam.push({ t: start, value: lastCam });
    cam.push({ t: end, value, easing });
    lastCam = value;
  };

  const pointer: Key<{ x: number; y: number }>[] = [];
  const pointerShown: Array<[number, number]> = [];
  const clicks: number[] = [];

  // 4. Locked parts.
  const tWin = L.start - 0.55;
  sound(tWin, 'rise', 0.9);
  showShot(0, 'open', 0);
  const card = box('open', 'card');
  move(cue('locked', 'The screenshot', -0.55), cue('locked', 'The screenshot', 0.45), focus(card, 1.95, 150, 50));
  ring(card, cue('locked', 'The screenshot', 0.55), L.end + 0.25, '#f5cd47', 4);
  callout('open', card, 'right', cue('locked', 'becomes a card', -0.1), L.end + 0.25, `${ICON.lock(24, '#b8acf6')}<span>Locked part</span><code>image/1</code>`, '', 26, -36);
  callout('open', card, 'right', cue('locked', 'You can move it', -0.05), L.end + 0.25, `${ICON.check(26, '#4bce97')}<span>Move it</span>`, '', 26, 34);
  callout('open', card, 'right', cue('locked', "you can't change", -0.05), L.end + 0.25, `${ICON.cross(26, '#f87168')}<span>Change it</span>`, '', 196, 34);

  // 5. Checked as you type.
  const caretEnd0 = typing.carets[0] ?? { x: 430, y: 300, height: 18 };
  const line3 = box('focused', 'line3');
  const lineWide = { x: line3.x, y: line3.y, width: 760, height: line3.height };
  move(Ty.start - 0.15, Ty.start + 0.6, focus(lineWide, 1.85, -60));
  const tClick = cue('type', 'Everything else', 0.55);
  pointer.push({ t: Ty.start - 0.2, value: { x: 980, y: 700 } });
  pointer.push({ t: tClick - 0.1, value: { x: caretEnd0.x + 4, y: caretEnd0.y + caretEnd0.height / 2 + 2 } });
  pointerShown.push([Ty.start - 0.1, tClick + 0.5]);
  clicks.push(tClick);
  showShot(tClick, 'focused', 0.12);
  const tType = tClick + 0.45;
  const typeDur = 1.85;
  const tReady = Math.max(tType + typeDur + 0.3, cue('type', 'the guard', -0.2));
  for (let i = 1; i < typed.length; i++) sound(tType + (typeDur * (i - 1)) / (typed.length - 1), 'tick', 0.35);
  showShot(tReady, 'ready', 0.25);
  const verdictReady = box('ready', 'verdict');
  const diff = box('ready', 'diff');
  move(tReady + 0.1, tReady + 1.0, focus(union(verdictReady, diff), 1.75, 0, 20));
  ring(verdictReady, cue('type', 'against the original', -0.2), cue('type', 'shows you exactly', -0.15), '#4bce97', 8);
  ring(diff, cue('type', 'shows you exactly', -0.1), Ty.end + 0.2, '#f5cd47', 8);

  // 6. Jira's own format.
  const save = box('ready', 'save');
  const tSave = cue('save', 'When you save', 0.55);
  pointer.push({ t: S.start - 0.1, value: { x: save.x + 220, y: save.y + 160 } });
  pointer.push({ t: tSave - 0.12, value: { x: save.x + save.width / 2 + 4, y: save.y + save.height / 2 + 4 } });
  pointerShown.push([S.start, tSave + 0.6]);
  clicks.push(tSave);
  ring(save, S.start + 0.2, tSave + 0.1, '#579dff', 6);
  sound(tSave + 0.12, 'success', 0.7);
  // Short, like the click-driven 'focused' and 'tokens' changes: the verdict grows a line and the
  // ADF tab replaces the Changes tab, so a longer dissolve shows two tab rows at once.
  showShot(tSave + 0.12, 'saved', 0.12);
  const adfDiff = box('saved', 'adfDiff');
  const changed = union(box('saved', 'adfDelete'), box('saved', 'adfInsert'));
  const skip = box('saved', 'adfSkip');
  // The "71 unchanged lines" label only (its text spans page x 967-1066), so the callout fits beside it.
  const skipLabel = { x: skip.x + 94, y: skip.y + 2, width: 111, height: 20 };
  move(Math.max(tSave + 0.35, cue('save', "Jira's own document format", -0.4)), cue('save', "Jira's own document format", 0.5), focus(adfDiff, 1.87, 0, 8));
  ring(changed, cue('save', 'Only the line', -0.1), cue('save', "The screenshot's data", -0.2), '#f5cd47', 2);
  // On the empty editor to the left, so it covers none of the diff.
  callout('saved', changed, 'left', cue('save', 'Only the line', 0.1), cue('save', "The screenshot's data", -0.2), '<span>Only this line changed</span>', '#f5cd47', 0, 0);
  ring(skipLabel, cue('save', "The screenshot's data", -0.05), S.end + 0.2, '#4bce97', 3);
  callout('saved', skipLabel, 'right', cue('save', "The screenshot's data", 0.1), S.end + 0.2, "<span>The screenshot's JSON is in here, unchanged</span>", '#4bce97', 18, 0);

  // 7. Lossy saves are refused.
  showShot(R.start + 0.1, 'examples', 0.35);
  move(R.start - 0.05, R.start + 0.5, FIT);
  const groups = box('examples', 'groups');
  const remove = box('examples', 'remove');
  // View x 0-857 (the gap before the right column), y 112-648 (empty editor above, and a gap
  // below both the examples and the note that appears after the click).
  move(R.start + 0.55, R.start + 1.25, focus(groups, 1.68, -10, -80));
  const tRemove = cue('refuse', 'drop the screenshot', 0.1);
  pointer.push({ t: R.start + 0.4, value: { x: remove.x + 420, y: remove.y + 220 } });
  pointer.push({ t: tRemove - 0.12, value: { x: remove.x + remove.width / 2, y: remove.y + remove.height / 2 + 4 } });
  pointerShown.push([R.start + 0.5, tRemove + 0.6]);
  clicks.push(tRemove);
  ring(remove, R.start + 1.0, tRemove + 0.1, '#f87168', 4);
  showShot(tRemove + 0.1, 'removed', 0.15);
  const tRefused = cue('refuse', 'The guard refuses', -0.25);
  sound(tRefused + 0.2, 'error', 0.85);
  showShot(tRefused, 'refused', 0.3);
  const verdictRefused = box('refused', 'verdict');
  // View y 72-574: the verdict sits near the top instead of under a band of empty page,
  // and the bottom edge falls between two JSON rows.
  move(tRefused + 0.05, tRefused + 0.75, focus(verdictRefused, 1.792, 0, 167.6));
  ring(verdictRefused, tRefused + 0.6, cue('refuse', "It says what's missing", -0.1), '#fea362', 8);
  const tProblems = cue('refuse', "It says what's missing", -0.2);
  showShot(tProblems, 'problems', 0.3);
  const list = box('problems', 'list');
  // The camera holds: the refused view also shows the whole list, so only the tab changes.
  ring(list, tProblems + 0.5, cue('refuse', 'One undo', -0.1), '#fea362', 8);
  callout('problems', list, 'below', tProblems + 0.7, cue('refuse', 'One undo', -0.1), '<code>TOKEN_MISSING</code><span>with the line, and a fix</span>', '#fea362', 0, 16);
  const tUndo = cue('refuse', 'One undo', 0.25);
  sound(tUndo, 'click', 0.8);
  showShot(tUndo + 0.1, 'restored', 0.3);
  const restoredCard = box('restored', 'card');
  move(tUndo + 0.15, tUndo + 0.85, focus(restoredCard, 1.68, 150, -5));
  ring(restoredCard, tUndo + 0.7, R.end + 0.2, '#4bce97', 4);

  // 8. Every kind of rich content.
  showShot(B.start + 0.05, 'everything', 0.4);
  move(B.start + 0.05, B.start + 0.7, FIT);
  const chipLine = box('everything', 'chipLine');
  const tMentions = cue('breadth', 'Mentions', -0.1);
  const tTables = cue('breadth', 'tables', -0.15);
  move(tMentions - 0.1, tMentions + 0.5, focus({ x: chipLine.x, y: chipLine.y, width: 820, height: chipLine.height }, 1.71, -60, 30));
  // The rings build up one per spoken word and fade together as the locked list crossfades in.
  // The chip line view already shows the panel card (line 15), so the camera holds. A move of
  // its own left the camera at the panel for under 0.1 s before "tables".
  const tRingsOut = tTables + 0.3;
  ring(box('everything', 'mention'), tMentions + 0.15, tRingsOut, '#f5cd47', 5);
  ring(box('everything', 'date'), cue('breadth', 'dates', -0.05), tRingsOut, '#f5cd47', 5);
  ring(box('everything', 'status'), cue('breadth', 'statuses', -0.05), tRingsOut, '#f5cd47', 5);
  ring(box('everything', 'panelCard'), cue('breadth', 'panels', -0.05), tRingsOut, '#f5cd47', 8);
  sound(cue('breadth', 'dates', -0.05), 'pop', 0.4);
  sound(cue('breadth', 'statuses', -0.05), 'pop', 0.4);
  sound(cue('breadth', 'panels', -0.05), 'pop', 0.4);
  showShot(tTables, 'locked', 0.3);
  const lockedList = box('locked', 'list');
  move(tTables + 0.05, tTables + 0.7, focus(lockedList, 1.35, 0, 60));
  // No zoom shows the whole list with a clean left edge, so the editor beside it is washed out.
  // It fades out during the crossfade to the tokens shot, not before it, so the cut text never shows.
  // The list's panel scrolls and clips the last item's value line at page y 838. The spotlight
  // ends just under the last label (ink to y 826), so the scrim washes out that sliver too.
  const spotBox = union(box('locked', 'tabs'), lockedList);
  spotPlan.push({ box: { ...spotBox, height: 826 - spotBox.y }, from: tTables + 0.35, to: cue('breadth', 'Underneath', 0.15), pad: 6 });
  callout('locked', lockedList, 'left', tTables + 0.6, cue('breadth', 'Underneath', -0.1), '<span>10 locked parts in one description</span>', '#b8acf6', 20, -120);
  // The camera goes back to the editor on the locked shot (same editor, still chips). Then the
  // pointer ticks "Show tokens as text" and the chips turn into their tokens in place, so the
  // crossfade never mixes two different views.
  const tTokens = cue('breadth', 'Underneath', -0.2);
  const tokenLine = box('tokens', 'tokenLine');
  move(tTokens + 0.05, tTokens + 0.85, focus({ x: tokenLine.x, y: tokenLine.y, width: 760, height: tokenLine.height }, 1.875, -52, 20));
  const toggle = box('tokens', 'toggle');
  // The checkbox's centre, measured in both shots (ink x 467-480, y 48-61).
  const tickBox = { x: 473.5, y: 54.5 };
  // After the camera has arrived, even if the final voice says "each one" sooner.
  const tToggle = Math.max(cue('breadth', 'each one', -0.05), tTokens + 0.95);
  pointer.push({ t: tTokens + 0.25, value: { x: toggle.x + 180, y: toggle.y + 300 } });
  pointer.push({ t: tToggle - 0.12, value: { x: tickBox.x + 2, y: tickBox.y + 3 } });
  pointerShown.push([tTokens + 0.35, tToggle + 0.6]);
  clicks.push(tToggle);
  // Short, like the page itself: the token text wraps differently, so a long dissolve smears.
  showShot(tToggle + 0.05, 'tokens', 0.12);
  // The mention's token, "[@Alex Example](locked:mention/1)", measured in the tokens shot.
  ring({ x: tokenLine.x + 90, y: tokenLine.y + 1, width: 239, height: 18 }, tToggle + 0.45, B.end, '#b8acf6', 4);
  callout('tokens', tokenLine, 'below', cue('breadth', 'a token in the Markdown', -0.05), B.end, '<span>A plain Markdown link to</span><code>locked:mention/1</code>', '', 70, 18);

  shotPlan.sort((a, b) => a.t - b.t);
  pointer.sort((a, b) => a.t - b.t);
  for (const t of clicks) sound(t, 'click', 0.9);
  const tExit = B.end - 0.35;
  sound(tExit, 'whoosh', 0.7);

  const chapters = [
    { from: L.voiceStart - 0.3, to: L.end, num: '01', text: 'Locked parts' },
    { from: Ty.start, to: Ty.end, num: '02', text: 'Checked as you type' },
    { from: S.start, to: S.end, num: '03', text: "Jira's own format" },
    { from: R.start, to: R.end, num: '04', text: 'Lossy saves are refused' },
    { from: B.start, to: B.end - 0.4, num: '05', text: 'Every kind of rich content' },
  ];

  updates.push((t) => {
    const enter = eased(t, tWin, 1.25, ease.outQuint);
    const exit = eased(t, tExit, 0.7, ease.inOutCubic);
    const v = Math.min(progress(t, tWin, 0.35), 1 - exit);
    opacity(root, v);
    win.style.transform = `perspective(2200px) translateY(${px((1 - enter) * 560 - exit * 50)}) rotateX(${((1 - enter) * 26).toFixed(3)}deg) scale(${(lerp(0.82, 1, enter) * (1 - exit * 0.1)).toFixed(4)})`;
    if (v <= 0) return;

    // Shots.
    let current = 0;
    for (let i = 0; i < shotPlan.length; i++) if ((shotPlan[i] as { t: number }).t <= t) current = i;
    const cur = shotPlan[current] as { t: number; name: string; fade: number };
    const prev = current > 0 ? (shotPlan[current - 1] as { name: string }) : null;
    const mix = cur.fade <= 0 ? 1 : progress(t, cur.t, cur.fade);
    for (const [name, img] of imgs) {
      if (name === cur.name) {
        opacity(img, mix);
        img.style.zIndex = '2';
      } else if (prev && name === prev.name && mix < 1) {
        opacity(img, 1);
        img.style.zIndex = '1';
      } else {
        opacity(img, 0);
      }
    }

    // Typing, over the focused editor.
    const typingOn = cur.name === 'focused' || (prev?.name === 'focused' && mix < 1);
    const n = typed.length - 1;
    const k = Math.round(clamp((t - tType) / typeDur) * n);
    typed.forEach((img, i) => opacity(img, typingOn && i === k && t >= tClick ? 1 : 0));
    const c = typing.carets[k];
    const blink = t < tType || t > tType + typeDur ? Math.floor((t - tClick) / 0.53) % 2 === 0 : true;
    if (typingOn && c && t >= tClick && blink) {
      opacity(caret, cur.name === 'focused' ? 1 : 1 - mix);
      place(caret, c.x, c.y);
      caret.style.height = px(c.height);
    } else {
      opacity(caret, 0);
    }

    // The camera.
    const cm = track(cam, t, mixCamera);
    const { s, tx, ty } = cameraTransform(cm);
    content.style.transform = `translate(${px(tx)}, ${px(ty)}) scale(${s.toFixed(5)})`;
    const toView = (x: number, y: number) => ({ x: tx + x * s, y: ty + y * s });

    // The spotlight.
    const sp = spotPlan.find((p) => t >= p.from - 0.05 && t <= p.to + 0.35);
    if (sp) {
      const a = toView(sp.box.x - sp.pad, sp.box.y - sp.pad);
      const bpt = toView(sp.box.x + sp.box.width + sp.pad, sp.box.y + sp.box.height + sp.pad);
      place(spot, a.x, a.y);
      spot.style.width = px(bpt.x - a.x);
      spot.style.height = px(bpt.y - a.y);
      opacity(spot, visible(t, sp.from, sp.to, 0.35, 0.3));
    } else {
      opacity(spot, 0);
    }

    // Rings.
    // visible() is 0 from `to` on, so a ring frees its node there.
    const live = ringPlan.filter((r) => t >= r.from - 0.05 && t < r.to).slice(0, rings.length);
    rings.forEach((node, i) => {
      const r = live[i];
      if (!r) {
        opacity(node, 0);
        return;
      }
      const a = toView(r.box.x - r.pad, r.box.y - r.pad);
      const bpt = toView(r.box.x + r.box.width + r.pad, r.box.y + r.box.height + r.pad);
      const grow = eased(t, r.from, 0.45, ease.outBack);
      const scale = lerp(1.18, 1, grow);
      const cx = (a.x + bpt.x) / 2;
      const cy = (a.y + bpt.y) / 2;
      const wdt = (bpt.x - a.x) * scale;
      const hgt = (bpt.y - a.y) * scale;
      place(node, cx - wdt / 2, cy - hgt / 2);
      node.style.width = px(wdt);
      node.style.height = px(hgt);
      node.style.borderColor = r.color;
      node.style.boxShadow = `0 0 ${px(16 + 8 * Math.sin((t - r.from) * 5))} ${r.color}, inset 0 0 ${px(10)} ${r.color}55`;
      opacity(node, visible(t, r.from, r.to, 0.3, 0.3));
    });

    // Callouts.
    for (const co of callouts) {
      const show = visible(t, co.from, co.to, 0.35, 0.3);
      if (show <= 0 || (co.shot !== cur.name && !(prev && co.shot === prev.name && mix < 1))) {
        opacity(co.node, 0);
        continue;
      }
      const a = toView(co.box.x, co.box.y);
      const bpt = toView(co.box.x + co.box.width, co.box.y + co.box.height);
      const wdt = co.node.offsetWidth;
      const hgt = co.node.offsetHeight;
      let x = bpt.x + 18;
      let y = (a.y + bpt.y) / 2 - hgt / 2;
      if (co.side === 'left') x = a.x - wdt - 18;
      if (co.side === 'below') {
        x = a.x;
        y = bpt.y + 14;
      }
      if (co.side === 'above') {
        x = a.x;
        y = a.y - hgt - 14;
      }
      x = clamp(x + co.dx, 12, VIEW_W - wdt - 12);
      y = clamp(y + co.dy, 12, VIEW_H - hgt - 12);
      const rise = eased(t, co.from, 0.45, ease.outBack);
      place(co.node, x, y);
      co.node.style.transform = `translateY(${px((1 - rise) * 16)}) scale(${lerp(0.9, 1, rise).toFixed(4)})`;
      opacity(co.node, show);
    }

    // The pointer, and its clicks.
    const shown = pointerShown.some(([a, b]) => t >= a && t <= b);
    const pv = pointerShown.reduce((m, [a, b]) => Math.max(m, visible(t, a, b, 0.25, 0.3)), 0);
    if (shown && pointer.length > 0) {
      const p = track(pointer, t, mixPoint);
      const q = toView(p.x, p.y);
      const lastClick = clicks.filter((c2) => c2 <= t).pop();
      const press = lastClick !== undefined ? 1 - 0.14 * Math.sin(Math.PI * clamp((t - lastClick) / 0.2)) : 1;
      place(cursor, q.x - 9, q.y - 5);
      cursor.style.transform = `scale(${press.toFixed(4)})`;
      opacity(cursor, pv);
    } else {
      opacity(cursor, 0);
    }
    const recent = clicks.filter((c2) => t >= c2 && t <= c2 + 0.55).pop();
    if (recent !== undefined) {
      const p = track(pointer, recent, mixPoint);
      const q = toView(p.x, p.y);
      const r = progress(t, recent, 0.55);
      place(ripple, q.x, q.y);
      ripple.style.transform = `scale(${lerp(0.2, 1.3, ease.outCubic(r)).toFixed(4)})`;
      opacity(ripple, 1 - r);
    } else {
      opacity(ripple, 0);
    }

    // The chapter label.
    const ch = chapters.find((c3) => t >= c3.from - 0.1 && t <= c3.to + 0.3);
    if (ch) {
      chapterNum.textContent = ch.num;
      chapterText.textContent = ch.text;
      const cv = visible(t, ch.from, ch.to, 0.35, 0.3);
      opacity(chapter, cv * (1 - exit));
      chapter.style.transform = `translateX(${px((1 - eased(t, ch.from, 0.45, ease.outQuint)) * -30)})`;
    } else {
      opacity(chapter, 0);
    }

    // Ctrl + Z.
    const kv = visible(t, tUndo - 0.45, tUndo + 1.0, 0.25, 0.35);
    opacity(keys, kv);
    keys.style.transform = `translateY(${px((1 - eased(t, tUndo - 0.45, 0.35, ease.outBack)) * 30)})`;
    const down = t >= tUndo && t <= tUndo + 0.22 ? 1 : 0;
    for (const key of [ctrl, zKey]) key.style.transform = `translateY(${px(down * 5)})`;
    zKey.style.borderBottomWidth = px(6 - down * 4);
    ctrl.style.borderBottomWidth = px(6 - down * 4);
  });
}

// 9. The Forge app.

function buildApp(): void {
  const id = 'app';
  const s = scene(id);
  const root = make('div', 'layer', stage);
  const kicker = make('div', 'abs kicker center-x', root, 'Also in the repo');
  kicker.style.top = '170px';
  const title = make('div', 'abs display center-x', root);
  title.style.top = '214px';
  title.style.fontSize = '80px';
  title.style.fontWeight = '700';
  const titleWords = words(title, 'A Forge app for Jira');
  const cards = [
    { icon: ICON.doc(40, '#ffffff'), title: 'Edit as Markdown', text: "In the issue's ••• menu, with the same editor and guard", cue: 'Edit as Markdown', hue: '#8f7ee7' },
    { icon: ICON.plug(40, '#ffffff'), title: 'Two MCP tools', text: 'Read and update descriptions through the guard, with a dry run', cue: 'two MCP tools', hue: '#579dff' },
    { icon: ICON.book(40, '#ffffff'), title: 'An agent skill', text: 'Read, edit, dry run, show the diff, ask, then save', cue: 'a skill', hue: '#2abba7' },
    { icon: ICON.chat(40, '#ffffff'), title: 'A Rovo agent', text: 'Uses the skill, and asks before it saves', cue: 'a Rovo agent', hue: '#f5cd47' },
  ].map((c, i) => {
    const node = make('div', 'abs glass', root);
    place(node, 180 + i * 400, 390);
    node.style.cssText += ';width:360px;height:330px;padding:34px 32px';
    const icon = make('div', '', node);
    icon.style.cssText = `width:76px;height:76px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:${c.hue};box-shadow:0 12px 30px ${c.hue}66;margin-bottom:26px`;
    icon.insertAdjacentHTML('beforeend', c.icon);
    const h = make('div', 'display', node, c.title);
    h.style.cssText += ';font-size:33px;font-weight:700;margin-bottom:14px';
    const p = make('div', '', node, c.text);
    p.style.cssText = 'font-size:23px;line-height:1.45;color:var(--sub)';
    return { node, at: cue(id, c.cue, -0.1) };
  });
  const fine = make('div', 'abs center-x', root, 'Installed on a demo Jira site, but none of its functions has run on Jira yet.');
  fine.style.top = '790px';
  fine.style.fontSize = '25px';
  fine.style.color = 'var(--dim)';
  const tTitle = s.start + 0.15;
  sound(s.start + 0.05, 'whoosh', 0.8);
  for (const c of cards) sound(c.at, 'pop', 0.6);

  updates.push((t) => {
    opacity(root, sceneVisible(id, t, 0.6, 0.6));
    const k = eased(t, tTitle, 0.5);
    opacity(kicker, k);
    revealWords(titleWords, t, tTitle + 0.1, 0.07, 0.6, 40);
    cards.forEach((c) => {
      const p = spring(progress(t, c.at, 0.75), 0.6);
      opacity(c.node, progress(t, c.at, 0.2));
      c.node.style.transform = `translateY(${px((1 - Math.min(1, p)) * 60)}) scale(${lerp(0.9, 1, Math.max(0, p)).toFixed(4)})`;
    });
    // The honest footnote comes in early, so it's on screen long enough to read.
    opacity(fine, eased(t, (cards[1] as { at: number }).at + 0.6, 0.6));
  });
}

// 10. Built with Kiro.

function buildKiro(): void {
  const id = 'kiro';
  const s = scene(id);
  const root = make('div', 'layer', stage);
  const title = make('div', 'abs display', root);
  place(title, 160, 140);
  title.style.fontSize = '84px';
  title.style.fontWeight = '700';
  const titleWords = words(title, 'Built with Kiro');

  const specs = make('div', 'abs', root);
  place(specs, 160, 300);
  const specLabel = make('div', 'kicker', specs, '3 specs');
  specLabel.style.marginBottom = '16px';
  const specRow = make('div', '', specs);
  specRow.style.cssText = 'display:flex;gap:18px';
  const specCols = ['core', 'forge-app', 'playground'].map((name) => {
    const col = make('div', 'glass', specRow);
    col.style.cssText += ';padding:18px 20px;border-radius:18px;width:236px';
    const n = make('div', 'display', col, name);
    n.style.cssText += ';font-size:27px;font-weight:700;margin-bottom:12px';
    for (const f of ['requirements.md', 'design.md', 'tasks.md']) {
      const chip = make('div', 'chip', col, f);
      chip.style.cssText += ';display:flex;font-size:18px;padding:7px 12px;margin-top:8px';
    }
    return col;
  });
  const steer = make('div', 'abs', root);
  place(steer, 160, 640);
  const steerLabel = make('div', 'kicker', steer, 'Steering');
  steerLabel.style.marginBottom = '14px';
  const steerRow = make('div', '', steer);
  steerRow.style.cssText = 'display:flex;gap:14px';
  const steerChips = ['product.md', 'tech.md', 'structure.md'].map((f) => make('div', 'chip', steerRow, f));
  const hook = make('div', 'abs', root);
  place(hook, 160, 790);
  const hookLabel = make('div', 'kicker', hook, 'Hook');
  hookLabel.style.marginBottom = '14px';
  const hookChip = make('div', 'chip', hook, 'After every spec task → npm run test:quick');

  const term = make('div', 'abs terminal', root);
  place(term, 1030, 230);
  term.style.width = '740px';
  term.style.height = '520px';
  const tbar = make('div', '', term);
  tbar.style.cssText = 'height:46px;background:#161b22;border-bottom:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;gap:10px;padding:0 18px';
  ['#ff5f57', '#febc2e', '#28c840'].forEach((color) => {
    const dot = make('div', '', tbar);
    dot.style.cssText = `width:13px;height:13px;border-radius:50%;background:${color}`;
  });
  const ttl = make('div', 'mono', tbar, 'roundtrip');
  ttl.style.cssText += ';margin-left:12px;font-size:17px;color:#7d8590';
  const body = make('div', 'mono', term);
  body.style.cssText += ';padding:26px 30px;font-size:24px;line-height:1.75;color:#c9d1d9';
  const cmd = make('div', '', body);
  const cmdText = '> npm run test:quick';
  const out = [
    ['core', '66'],
    ['editor', '27'],
    ['app', '85'],
    ['playground', '107'],
  ].map(([name, n]) => {
    const row = make('div', '', body);
    row.innerHTML = `<span style="color:#7d8590">===</span> ${name} <span style="float:right;color:#4bce97">${n} passed</span>`;
    return row;
  });
  const total = make('div', '', body);
  total.style.cssText = 'margin-top:12px;color:#4bce97;font-weight:700';
  total.textContent = '✓ All 285 tests passed';
  const badge1 = make('div', 'abs pill', root);
  place(badge1, 1030, 790);
  badge1.style.cssText += ';background:rgba(143,126,231,0.16);border:2px solid rgba(143,126,231,0.6);color:#e4ddff';
  badge1.innerHTML = `${ICON.spark(28, '#b8acf6')}<span>Full run: 2,000 generated cases per property</span>`;
  const badge2 = make('div', 'abs pill', root);
  place(badge2, 1030, 880);
  badge2.style.cssText += ';background:rgba(75,206,151,0.13);border:2px solid rgba(75,206,151,0.55);color:#dcfff1';
  badge2.innerHTML = `${ICON.check(28, '#4bce97')}<span>Caught bugs that example tests missed</span>`;

  const tTitle = s.start + 0.1;
  const tSpecs = cue(id, 'three specs', -0.15);
  const tSteer = cue(id, 'steering rules', -0.15);
  const tHook = cue(id, 'A hook', -0.15);
  const tRuns = cue(id, 'runs all 285', 0);
  const tTotal = cueEnd(id, '285 tests', 0.15);
  const tProps = cue(id, 'property tests', -0.15);
  const tCaught = cue(id, 'caught bugs', -0.15);
  sound(s.start + 0.05, 'whoosh', 0.8);
  sound(tSpecs, 'pop', 0.5);
  sound(tSteer, 'pop', 0.5);
  sound(tHook, 'pop', 0.5);
  for (let i = 0; i < 4; i++) sound(tRuns + i * 0.2, 'tick', 0.5);
  sound(tTotal, 'success', 0.6);
  sound(tProps, 'pop', 0.55);
  sound(tCaught, 'pop', 0.55);

  updates.push((t) => {
    opacity(root, sceneVisible(id, t, 0.6, 0.6));
    revealWords(titleWords, t, tTitle, 0.08, 0.6, 40);
    opacity(specLabel, eased(t, tSpecs - 0.1, 0.4));
    specCols.forEach((col, i) => {
      const p = eased(t, tSpecs + i * 0.14, 0.55, ease.outBack);
      opacity(col, progress(t, tSpecs + i * 0.14, 0.2));
      col.style.transform = `translateY(${px((1 - p) * 40)})`;
    });
    opacity(steerLabel, eased(t, tSteer - 0.1, 0.4));
    steerChips.forEach((chip, i) => {
      const p = eased(t, tSteer + i * 0.1, 0.45, ease.outBack);
      opacity(chip, progress(t, tSteer + i * 0.1, 0.2));
      chip.style.transform = `translateY(${px((1 - p) * 24)})`;
    });
    opacity(hookLabel, eased(t, tHook - 0.1, 0.4));
    const h = eased(t, tHook, 0.5, ease.outBack);
    opacity(hookChip, progress(t, tHook, 0.2));
    hookChip.style.transform = `translateY(${px((1 - h) * 24)})`;
    const tv = eased(t, tHook - 0.3, 0.6, ease.outQuint);
    opacity(term, tv);
    term.style.transform = `translateX(${px((1 - tv) * 80)})`;
    const typedChars = Math.round(clamp((t - tHook) / 0.7) * cmdText.length);
    cmd.textContent = cmdText.slice(0, typedChars) + (t >= tHook && Math.floor(t / 0.5) % 2 === 0 && typedChars < cmdText.length + 1 ? '▍' : '');
    out.forEach((row, i) => opacity(row, progress(t, tRuns + i * 0.2, 0.12)));
    const tt = spring(progress(t, tTotal, 0.6), 0.6);
    opacity(total, progress(t, tTotal, 0.12));
    total.style.transform = `scale(${lerp(0.92, 1, Math.max(0, tt)).toFixed(4)})`;
    total.style.transformOrigin = '0 50%';
    for (const [b, at] of [
      [badge1, tProps],
      [badge2, tCaught],
    ] as const) {
      const p = eased(t, at, 0.5, ease.outBack);
      opacity(b, progress(t, at, 0.2));
      b.style.transform = `translateY(${px((1 - p) * 30)})`;
    }
  });
}

// 11. Try it, and the end card.

function buildCta(): void {
  const id = 'cta';
  const s = scene(id);
  const root = make('div', 'layer', stage);
  const head = make('div', 'abs display', root);
  place(head, 160, 200);
  head.style.fontSize = '92px';
  head.style.fontWeight = '700';
  head.style.lineHeight = '1.05';
  const headWords = words(head, 'Try it in your browser');
  const addr = make('div', 'abs glass', root);
  place(addr, 160, 380);
  addr.style.cssText += ';display:flex;align-items:center;gap:16px;padding:22px 30px;border-radius:20px;width:880px';
  addr.insertAdjacentHTML('beforeend', ICON.lock(30, '#4bce97'));
  const addrText = make('span', '', addr);
  addrText.style.cssText = 'font-size:38px;font-weight:600;white-space:nowrap';
  const fullUrl = 'faizydroid.github.io/roundtrip-for-jira';
  const notes = make('div', 'abs', root);
  place(notes, 160, 520);
  notes.style.cssText += ';display:flex;gap:16px';
  const noteChips = ['No account needed', 'Nothing leaves your browser'].map((text) => {
    const pill = make('div', 'pill glass', notes);
    pill.insertAdjacentHTML('beforeend', ICON.check(26, '#4bce97'));
    make('span', '', pill, text);
    return pill;
  });
  const qr = make('div', 'abs', root);
  place(qr, 160, 640);
  qr.style.cssText += ';width:270px;height:270px;padding:20px;border-radius:24px;background:#ffffff';
  qr.innerHTML = MF.qrSvg;
  const qrSvg = qr.querySelector('svg');
  if (qrSvg) {
    qrSvg.setAttribute('width', '230');
    qrSvg.setAttribute('height', '230');
  }
  const qrLabel = make('div', 'abs', root, 'Scan to open it on your phone');
  place(qrLabel, 460, 755);
  qrLabel.style.cssText += ';font-size:28px;color:var(--sub);width:460px;line-height:1.35;white-space:nowrap';

  const phoneShot = MF.shots['phone'];
  const phone = make('div', 'abs', root);
  place(phone, 1290, 110);
  phone.style.cssText += ';width:430px;height:880px;border-radius:64px;background:#111318;padding:20px;box-shadow:0 60px 140px rgba(0,0,0,0.6), 0 0 0 2px rgba(255,255,255,0.12)';
  const screen = make('div', '', phone);
  screen.style.cssText = 'width:390px;height:840px;border-radius:46px;overflow:hidden;background:#fff;position:relative';
  if (phoneShot) {
    const img = make('img', '', screen);
    img.src = phoneShot.file;
    img.style.cssText = 'display:block;width:390px;height:844px';
  }

  const end = make('div', 'layer', root);
  const endLogo = markup(end, LOGO);
  endLogo.style.position = 'absolute';
  place(endLogo, 855, 200);
  const endName = make('div', 'abs display center-x', end, 'Roundtrip for Jira');
  endName.style.top = '440px';
  endName.style.fontSize = '104px';
  endName.style.fontWeight = '700';
  const tag = make('div', 'abs display center-x', end);
  tag.style.top = '585px';
  tag.style.fontSize = '58px';
  tag.style.fontWeight = '650';
  const tagWords = words(tag, 'Plain text is back, safely.');
  // Each word moves on its own, and background-clip:text on the parent doesn't reach text in
  // a child with its own transform. So each word gets its slice of one shared gradient.
  // Measured on the first frame, after the fonts have loaded.
  let tagGradient = false;
  const paintTag = (): void => {
    const first = tagWords[0];
    const last = tagWords[tagWords.length - 1];
    if (!first || !last) return;
    const left = first.offsetLeft;
    const width = last.offsetLeft + last.offsetWidth - left;
    for (const span of tagWords) {
      span.classList.add('gradient-text');
      span.style.backgroundSize = `${width}px 100%`;
      span.style.backgroundPosition = `${left - span.offsetLeft}px 0`;
    }
    tagGradient = true;
  };
  const credits = make('div', 'abs center-x', end);
  credits.style.top = '760px';
  credits.style.fontSize = '26px';
  credits.style.color = 'var(--sub)';
  credits.style.lineHeight = '1.6';
  credits.innerHTML = `faizydroid.github.io/roundtrip-for-jira &nbsp;·&nbsp; github.com/faizydroid/roundtrip-for-jira<br><span style="color:var(--dim)">Built with Kiro for Kiroween 2026 &nbsp;·&nbsp; ${TL.voiceCredit} &nbsp;·&nbsp; MIT license</span>`;
  const black = make('div', 'layer', stage);
  black.style.background = '#000';

  const tHead = s.start + 0.1;
  const tUrl = cue(id, 'Try it', 0.25);
  const tNoAccount = cue(id, 'No account needed', -0.1);
  const tEnd = cue('endcard', 'Roundtrip for Jira', -0.45);
  const tTag = cue('endcard', 'Plain text is back', -0.15);
  const last = scene('endcard');
  sound(s.start + 0.05, 'whoosh', 0.8);
  sound(tNoAccount, 'pop', 0.5);
  sound(tEnd + 0.1, 'whoosh', 0.7);
  sound(tTag, 'success', 0.65);

  updates.push((t) => {
    if (!tagGradient) paintTag();
    // One layer for both scenes: the "Try it" panel gives way to the end card inside it.
    opacity(root, visible(t, s.start - 0.3, last.end + 0.005, 0.6, 0.01));
    const away = eased(t, tEnd, 0.6, ease.inOutCubic);
    const first = 1 - away;
    revealWords(headWords, t, tHead, 0.07, 0.6, 40);
    head.style.opacity = first.toFixed(3);
    const a = eased(t, tUrl - 0.3, 0.5, ease.outQuint);
    opacity(addr, a * first);
    addr.style.transform = `translateY(${px((1 - a) * 30)})`;
    addrText.textContent = fullUrl.slice(0, Math.round(clamp((t - tUrl) / 1.1) * fullUrl.length));
    noteChips.forEach((chip, i) => {
      const p = eased(t, tNoAccount + i * 0.25, 0.5, ease.outBack);
      opacity(chip, progress(t, tNoAccount + i * 0.25, 0.2) * first);
      chip.style.transform = `translateY(${px((1 - p) * 26)})`;
    });
    const q = spring(progress(t, tNoAccount + 0.35, 0.7), 0.6);
    opacity(qr, progress(t, tNoAccount + 0.35, 0.2) * first);
    qr.style.transform = `scale(${lerp(0.85, 1, Math.max(0, q)).toFixed(4)})`;
    opacity(qrLabel, eased(t, tNoAccount + 0.6, 0.5) * first);
    const ph = eased(t, s.start + 0.2, 1.0, ease.outQuint);
    opacity(phone, ph * first);
    phone.style.transform = `translateY(${px((1 - ph) * 140)}) rotate(${((1 - ph) * 6 + 2).toFixed(3)}deg)`;

    opacity(end, away);
    drawLogo(endLogo, t, tEnd + 0.1);
    const n = eased(t, tEnd + 0.4, 0.7, ease.outQuint);
    opacity(endName, n);
    endName.style.transform = `translateY(${px((1 - n) * 30)})`;
    revealWords(tagWords, t, tTag, 0.08, 0.6, 30);
    opacity(credits, eased(t, tTag + 0.9, 0.8));
    opacity(black, eased(t, TL.duration - 0.9, 0.9, ease.inCubic));
  });
}

window.__setup = async (timeline: Timeline, manifest: Manifest): Promise<number> => {
  TL = timeline;
  MF = manifest;
  buildBackground();
  buildHook();
  buildProblem();
  buildIntro();
  buildUi();
  buildApp();
  buildKiro();
  buildCta();
  buildGrain();
  await document.fonts.ready;
  const images = Array.from(document.images);
  await Promise.all(images.map((img) => (img.complete ? img.decode().catch(() => undefined) : img.decode().catch(() => undefined))));
  sounds.sort((a, b) => a.t - b.t);
  window.__frame(0);
  return images.length;
};

window.__frame = (t: number): void => {
  for (const update of updates) update(t);
};

window.__sounds = (): SoundEvent[] => sounds.slice();
