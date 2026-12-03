// Renders the demo video. It times every scene from the narration, takes each frame from the
// composition in Chromium, mixes the soundtrack, encodes the MP4 with ffmpeg, and writes captions.
//
//   npm run render                        a draft of the whole video, to out/roundtrip-demo.mp4
//   npm run render -- --final             the whole video, to ../submission/ (the MP4 and its SRT)
//   npm run render -- --from 30 --to 45   part of the video, to out/part.mp4
//   npm run render -- --still 12,40.5     PNG stills at those times, to out/stills/
//   npm run render -- --sheet 0:150:6     one picture of a frame every 6 s, to out/stills/
//   --fps 30, --scale 1, --workers 3, --no-music
//
// It needs the screenshots (npm run capture) and the narration (npm run voice, or voice:draft).
// It runs at below-normal priority, so the machine's other work goes first.

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { constants, cpus, setPriority, tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright-core';
import { SCRIPT } from '../comp/script.ts';
import type { CompWindow, Manifest, SceneTiming, SoundEvent, Timeline } from '../comp/types.ts';
import { findHeadlessShell } from './chromium.ts';
import { mix, writeWav } from './sound.ts';
import type { VoiceClip } from './voice.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'out');
const WEB = join(OUT, 'web');
const VOICE = join(OUT, 'voice');
const STILLS = join(OUT, 'stills');
const SUBMISSION = resolve(ROOT, '..', 'submission');
/** The soundtrack's large intermediate files, in the system's temp folder rather than next to the repo. */
const SCRATCH = join(tmpdir(), 'roundtrip-video');
const NAME = 'roundtrip-demo';
const WIDTH = 1920;
const HEIGHT = 1080;
/** The loudness the soundtrack is normalized to: EBU R128 style, with room under 0 dBFS for AAC. */
const LOUDNESS = 'I=-16:TP=-1.5:LRA=11';

// Options

interface Options {
  fps: number;
  scale: number;
  workers: number;
  music: boolean;
  final: boolean;
  from: number | null;
  to: number | null;
  stills: number[] | null;
  sheet: { from: number; to: number; step: number } | null;
}

function parse(argv: string[]): Options {
  const known = new Set(['--fps', '--scale', '--workers', '--from', '--to', '--still', '--sheet', '--no-music', '--final']);
  for (const a of argv) if (a.startsWith('--') && !known.has(a)) throw new Error(`Unknown option ${a}.`);
  const value = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    if (i < 0) return undefined;
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`--${name} needs a value.`);
    return v;
  };
  const num = (raw: string | undefined, name: string, fallback: number, low: number, high: number): number => {
    const v = raw === undefined ? fallback : Number(raw);
    if (!Number.isFinite(v) || v < low || v > high) throw new Error(`--${name} must be a number from ${low} to ${high}.`);
    return v;
  };
  const from = value('from');
  const to = value('to');
  const still = value('still');
  const sheet = value('sheet');
  let sheetSpec: Options['sheet'] = null;
  if (sheet !== undefined) {
    const parts = sheet.split(':');
    if (parts.length !== 3) throw new Error('--sheet takes from:to:step, in seconds.');
    sheetSpec = { from: num(parts[0], 'sheet', 0, 0, 600), to: num(parts[1], 'sheet', 0, 0, 600), step: num(parts[2], 'sheet', 1, 0.1, 60) };
  }
  return {
    fps: num(value('fps'), 'fps', 30, 12, 60),
    scale: num(value('scale'), 'scale', 1, 0.25, 2),
    workers: Math.round(num(value('workers'), 'workers', Math.max(1, Math.min(4, Math.floor(cpus().length / 4))), 1, 8)),
    music: !argv.includes('--no-music'),
    final: argv.includes('--final'),
    from: from === undefined ? null : num(from, 'from', 0, 0, 600),
    to: to === undefined ? null : num(to, 'to', 0, 0, 600),
    stills: still === undefined ? null : still.split(',').map((s) => num(s, 'still', 0, 0, 600)),
    sheet: sheetSpec,
  };
}

// The timeline: each scene lasts its narration, plus a lead before and a tail after.

function loadClips(): Map<string, VoiceClip> {
  const clips = new Map<string, VoiceClip>();
  for (const s of SCRIPT) {
    const meta = join(VOICE, `${s.id}.json`);
    if (!existsSync(meta)) throw new Error(`No narration for "${s.id}". Run npm run voice, voice:kokoro or voice:draft.`);
    const clip = JSON.parse(readFileSync(meta, 'utf8')) as VoiceClip;
    if (clip.text !== s.text) throw new Error(`The narration for "${s.id}" is older than the script. Run npm run voice again.`);
    if (!existsSync(join(VOICE, clip.file))) throw new Error(`The narration file ${clip.file} is missing. Run npm run voice again.`);
    clips.set(s.id, clip);
  }
  const providers = new Set([...clips.values()].map((c) => c.provider));
  if (providers.size > 1) throw new Error('The narration mixes clips from different voices. Run one of the voice commands again.');
  return clips;
}

/** The end card's credit for each voice. ElevenLabs asks free-plan users to credit "elevenlabs.io"
 * (its help center, "Can I publish the content I generate on the platform?"). */
const CREDITS: Record<VoiceClip['provider'], string> = {
  elevenlabs: 'Voice: elevenlabs.io',
  kokoro: 'Voice: Kokoro-82M (Apache 2.0)',
  windows: 'Draft voice: Windows',
};

function buildTimeline(clips: Map<string, VoiceClip>, fps: number): Timeline {
  let t = 0;
  const scenes: SceneTiming[] = SCRIPT.map((s) => {
    const clip = clips.get(s.id) as VoiceClip;
    const start = t;
    const voiceStart = start + s.lead;
    const end = voiceStart + clip.duration + s.tail;
    t = end;
    return { id: s.id, start, end, voiceStart, voiceDuration: clip.duration, text: s.text, charStarts: clip.charStarts };
  });
  const first = clips.get((SCRIPT[0] as { id: string }).id) as VoiceClip;
  return {
    fps,
    width: WIDTH,
    height: HEIGHT,
    duration: Math.ceil(t * fps) / fps,
    scenes,
    voiceCredit: CREDITS[first.provider],
  };
}

const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

function sceneAt(timeline: Timeline, t: number): string {
  return timeline.scenes.find((s) => t >= s.start && t < s.end)?.id ?? 'end';
}

function printTimeline(timeline: Timeline, clips: Map<string, VoiceClip>): void {
  const first = [...clips.values()][0] as VoiceClip;
  console.log(`Narration: ${first.voice} (${first.provider}${first.charStarts ? ', with character timings' : ', timings estimated'})`);
  for (const s of timeline.scenes) console.log(`  ${s.id.padEnd(8)} ${clock(s.start)} to ${clock(s.end)}  voice ${s.voiceDuration.toFixed(2)} s`);
  console.log(`Length: ${clock(timeline.duration)} at ${timeline.fps} fps, ${Math.round(timeline.duration * timeline.fps)} frames`);
}

// The composition, compiled to plain JavaScript and served over HTTP, since ES modules don't load
// from file:// pages.

function compile(): void {
  const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  const run = spawnSync(process.execPath, [tsc, '-p', join(ROOT, 'tsconfig.comp.json')], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`The composition didn't compile:\n${run.stdout}${run.stderr}`);
  copyFileSync(join(ROOT, 'comp', 'index.html'), join(WEB, 'index.html'));
  copyFileSync(join(ROOT, 'comp', 'comp.css'), join(WEB, 'comp.css'));
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** A static file server for one folder, on the loopback address only. */
function serve(dir: string): Promise<{ server: Server; url: string }> {
  const base = resolve(dir);
  const server = createServer((request, response) => {
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    const file = resolve(base, `.${path.endsWith('/') ? `${path}index.html` : path}`);
    if (!file.startsWith(base + sep)) {
      response.writeHead(403).end();
      return;
    }
    readFile(file).then(
      (data) => {
        response.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        response.end(data);
      },
      () => response.writeHead(404).end(),
    );
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` }));
  });
}

// Frames

interface Worker {
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  problems: string[];
}

async function openWorker(browser: Browser, url: string, timeline: Timeline, manifest: Manifest, scale: number): Promise<Worker> {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: scale });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} for ${response.url()}`);
  });
  await page.goto(`${url}index.html`);
  await page.waitForFunction(() => typeof (window as unknown as CompWindow).__setup === 'function', null, { timeout: 30_000 });
  await page.evaluate(([tl, mf]) => (window as unknown as CompWindow).__setup(tl, mf), [timeline, manifest] as const);
  if (problems.length > 0) throw new Error(`The composition failed to set up:\n${problems.join('\n')}`);
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, problems };
}

/** One frame: the composition set for the time t, then a picture of the page once it has painted. */
async function frame(w: Worker, t: number, format: 'jpeg' | 'png', scale = 1): Promise<Buffer> {
  await w.page.evaluate(
    (time) =>
      new Promise<void>((done) => {
        (window as unknown as CompWindow).__frame(time);
        const timer = setTimeout(done, 2000);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(timer);
            done();
          }),
        );
      }),
    t,
  );
  const result = await w.cdp.send('Page.captureScreenshot', {
    format,
    quality: format === 'jpeg' ? 94 : undefined,
    captureBeyondViewport: false,
    clip: scale === 1 ? undefined : { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale },
  });
  if (w.problems.length > 0) throw new Error(`The composition failed at ${t.toFixed(3)} s:\n${w.problems.join('\n')}`);
  return Buffer.from(result.data, 'base64');
}

async function stills(w: Worker, times: number[], timeline: Timeline): Promise<void> {
  mkdirSync(STILLS, { recursive: true });
  for (const t of times) {
    const file = join(STILLS, `t${t.toFixed(2).padStart(6, '0')}.png`);
    writeFileSync(file, await frame(w, t, 'png'));
    console.log(`still - ${clock(t)} (${sceneAt(timeline, t)}): ${file}`);
  }
}

/** Small frames from `from` to `to`, four across in one picture, each with its time and scene. */
async function sheet(browser: Browser, w: Worker, spec: NonNullable<Options['sheet']>, timeline: Timeline): Promise<void> {
  mkdirSync(STILLS, { recursive: true });
  const times: number[] = [];
  for (let t = spec.from; t <= spec.to + 1e-9 && times.length < 40; t += spec.step) times.push(Math.min(t, timeline.duration - 1 / timeline.fps));
  const cells: string[] = [];
  for (const t of times) {
    const data = (await frame(w, t, 'jpeg', 0.25)).toString('base64');
    cells.push(`<figure><img src="data:image/jpeg;base64,${data}"><figcaption>${clock(t)} · ${sceneAt(timeline, t)}</figcaption></figure>`);
  }
  const rows = Math.ceil(cells.length / 4);
  const context = await browser.newContext({ viewport: { width: 1928, height: rows * 306 + 8 }, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    await page.setContent(
      `<!doctype html><style>body{margin:0;padding:4px;background:#2b2b2b;display:grid;grid-template-columns:repeat(4,480px);gap:2px 0;font:600 17px 'Segoe UI',sans-serif;color:#eee}figure{margin:0}img{display:block;width:480px;height:270px}figcaption{height:32px;line-height:32px;padding-left:8px}</style>${cells.join('')}`,
    );
    const file = join(STILLS, `sheet-${spec.from}-${spec.to}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(`sheet - ${times.length} frames: ${file}`);
  } finally {
    await context.close();
  }
}

// The soundtrack

function soundtrack(timeline: Timeline, events: SoundEvent[], clips: Map<string, VoiceClip>, music: boolean): string {
  const voices = timeline.scenes.map((s) => ({ at: s.voiceStart, file: join(VOICE, (clips.get(s.id) as VoiceClip).file) }));
  mkdirSync(SCRATCH, { recursive: true });
  const raw = join(SCRATCH, 'mix-raw.wav');
  writeWav(raw, mix({ timeline, events, voices, music }));
  const measure = (filters: string): Record<string, string> => {
    const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', raw, '-af', `${filters}loudnorm=${LOUDNESS}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
    const json = /\{[^{}]*"input_i"[^{}]*\}/.exec(run.stderr)?.[0];
    if (run.status !== 0 || !json) throw new Error(`ffmpeg couldn't measure the mix's loudness:\n${run.stderr.slice(-600)}`);
    return JSON.parse(json) as Record<string, string>;
  };
  // A voice's peaks can stand 18 dB or more above its loudness, more than the target's true-peak
  // limit leaves room for, and then loudnorm falls back to its dynamic mode, which pumps. A limiter
  // CREST dB above the mix's loudness takes off just those brief peaks, so one gain reaches the
  // target and the levels inside the mix stay as set.
  const CREST = 13.5;
  const ceiling = Math.min(0.89, 10 ** ((Number(measure('')['input_i']) + CREST) / 20));
  const limiter = `alimiter=limit=${ceiling.toFixed(4)}:attack=5:release=60:level=0:latency=1,`;
  // Two passes: measure the loudness, then apply one gain.
  const m = measure(limiter);
  const measured = `measured_I=${m['input_i']}:measured_TP=${m['input_tp']}:measured_LRA=${m['input_lra']}:measured_thresh=${m['input_thresh']}:offset=${m['target_offset']}`;
  const file = join(SCRATCH, 'mix.wav');
  const apply = spawnSync('ffmpeg', ['-y', '-hide_banner', '-nostats', '-i', raw, '-af', `${limiter}loudnorm=${LOUDNESS}:${measured}:linear=true:print_format=json`, '-ar', '48000', '-c:a', 'pcm_s24le', file], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const after = /\{[^{}]*"output_i"[^{}]*\}/.exec(apply.stderr)?.[0];
  if (apply.status !== 0 || !after) throw new Error(`ffmpeg couldn't normalize the mix:\n${apply.stderr.slice(-600)}`);
  const o = JSON.parse(after) as Record<string, string>;
  console.log(`Soundtrack: ${m['input_i']} LUFS measured, now ${o['output_i']} LUFS, true peak ${o['output_tp']} dBTP, range ${o['output_lra']} LU (${o['normalization_type']})`);
  return file;
}

// Captions, from the narration's character timings: at most two lines of 42 characters each.

const LINE = 42;

/** The most even split of a text into lines of at most LINE characters, or null if two won't do. */
function wrap(text: string): string[] | null {
  if (text.length <= LINE) return [text];
  let best = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ' ' || i > LINE || text.length - i - 1 > LINE) continue;
    if (best < 0 || Math.abs(2 * i - text.length) < Math.abs(2 * best - text.length)) best = i;
  }
  return best < 0 ? null : [text.slice(0, best), text.slice(best + 1)];
}

/** Splits text[from, to) into caption-sized ranges, preferring the ends of clauses. */
function split(text: string, from: number, to: number): Array<[number, number]> {
  if (wrap(text.slice(from, to).trim())) return [[from, to]];
  const middle = (from + to) / 2;
  let best = -1;
  let score = Infinity;
  for (let i = from + 1; i < to - 1; i++) {
    if (text[i] !== ' ') continue;
    const clause = /[,:;]/.test(text[i - 1] as string) ? 0 : 1;
    const s = clause * 1000 + Math.abs(i - middle);
    if (s < score) {
      score = s;
      best = i;
    }
  }
  if (best < 0) return [[from, to]];
  return [...split(text, from, best), ...split(text, best + 1, to)];
}

function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

function captions(timeline: Timeline): string {
  const cues: Array<{ start: number; end: number; lines: string[] }> = [];
  for (const s of timeline.scenes) {
    const at = (i: number): number => {
      const k = Math.min(Math.max(i, 0), s.text.length - 1);
      return s.voiceStart + (s.charStarts?.[k] ?? (s.voiceDuration * k) / s.text.length);
    };
    const sentences = [...s.text.matchAll(/[^.!?]+[.!?]+/g)];
    for (const sentence of sentences) {
      const from = (sentence.index as number) + (sentence[0].length - sentence[0].trimStart().length);
      const to = (sentence.index as number) + sentence[0].length;
      for (const [a, b] of split(s.text, from, to)) {
        const text = s.text.slice(a, b).trim();
        cues.push({ start: at(a), end: at(b - 1) + 0.3, lines: wrap(text) ?? [text] });
      }
    }
  }
  cues.forEach((c, i) => {
    const next = cues[i + 1];
    c.end = Math.max(c.end, c.start + 1.0);
    if (next) c.end = Math.min(c.end, next.start - 0.04);
  });
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.lines.join('\n')}\n`).join('\n');
}

// Encoding

async function encode(workers: Worker[], timeline: Timeline, from: number, to: number, audio: string, output: string): Promise<void> {
  const fps = timeline.fps;
  const first = Math.round(from * fps);
  const end = Math.round(to * fps);
  const count = end - first;
  const seconds = (count / fps).toFixed(4);
  const args = [
    ['-y', '-hide_banner', '-v', 'error', '-nostats'],
    ['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0'],
    ['-ss', from.toFixed(4), '-t', seconds, '-i', audio],
    ['-map', '0:v:0', '-map', '1:a:0'],
    // Chromium's JPEGs are full-range BT.601; the video is limited-range BT.709, tagged as such.
    // setparams tags the frames too: this ffmpeg takes the primaries and transfer from the frames,
    // so the -color_* options alone left them "unknown".
    ['-vf', 'scale=in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709'],
    ['-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high', '-g', String(fps), '-bf', '2', '-flags', '+cgop'],
    ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'],
    ['-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-t', seconds, '-movflags', '+faststart', output],
  ].flat();
  const ffmpeg = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  ffmpeg.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const exited = new Promise<number | null>((ok) => ffmpeg.on('close', ok));
  let broken: Error | null = null;
  ffmpeg.stdin.on('error', (error) => {
    broken = error;
  });
  const write = (data: Buffer): Promise<void> =>
    new Promise((ok) => {
      if (ffmpeg.stdin.write(data)) ok();
      else ffmpeg.stdin.once('drain', ok);
    });

  // The workers take frames in turn; the frames go to ffmpeg in order.
  let next = first;
  let written = first;
  const ready = new Map<number, Buffer>();
  let flushing: Promise<void> = Promise.resolve();
  const flush = async (): Promise<void> => {
    while (ready.has(written)) {
      const data = ready.get(written) as Buffer;
      ready.delete(written);
      written++;
      await write(data);
    }
  };
  const started = Date.now();
  let reported = started;
  const report = (): void => {
    const now = Date.now();
    if (now - reported < 5000 && written < end) return;
    reported = now;
    const done = written - first;
    const rate = done / ((now - started) / 1000);
    const left = Math.round(rate > 0 ? (count - done) / rate : 0);
    console.log(`frames - ${done}/${count} (${Math.round((100 * done) / count)}%), ${rate.toFixed(1)} a second, ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`);
  };
  const run = async (w: Worker): Promise<void> => {
    for (;;) {
      if (broken) throw new Error(`ffmpeg stopped reading frames: ${stderr.slice(-600) || (broken as Error).message}`);
      while (next - written > workers.length * 4) await new Promise((ok) => setTimeout(ok, 5));
      const i = next++;
      if (i >= end) return;
      ready.set(i, await frame(w, i / fps, 'jpeg'));
      flushing = flushing.then(flush);
      await flushing;
      report();
    }
  };
  await Promise.all(workers.map(run));
  await flushing;
  ffmpeg.stdin.end();
  const code = await exited;
  if (code !== 0) throw new Error(`ffmpeg failed (${code}):\n${stderr.slice(-1200)}`);
  const minutes = (Date.now() - started) / 60_000;
  console.log(`Encoded ${count} frames in ${minutes.toFixed(1)} min: ${output} (${(statSync(output).size / 1e6).toFixed(1)} MB)`);
}

function probe(file: string): void {
  const run = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,bit_rate:stream=codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', file], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`ffprobe couldn't read ${file}: ${run.stderr}`);
  const info = JSON.parse(run.stdout) as { format: { duration: string; bit_rate: string }; streams: Array<Record<string, string | number>> };
  const streams = info.streams.map((s) => (s['width'] ? `${s['codec_name']} ${s['width']}x${s['height']} at ${s['r_frame_rate']}` : `${s['codec_name']} ${s['sample_rate']} Hz, ${s['channels']} channels`));
  console.log(`Checked: ${clock(Number(info.format.duration))} long, ${(Number(info.format.bit_rate) / 1e6).toFixed(1)} Mbit/s, ${streams.join(' + ')}`);
}

async function main(): Promise<void> {
  const options = parse(process.argv.slice(2));
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
  const manifestFile = join(WEB, 'shots', 'manifest.json');
  if (!existsSync(manifestFile)) throw new Error('No screenshots yet. Run npm run capture first.');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
  const clips = loadClips();
  const timeline = buildTimeline(clips, options.fps);
  writeFileSync(join(OUT, 'timeline.json'), JSON.stringify(timeline, null, 2));
  printTimeline(timeline, clips);
  compile();

  const { server, url } = await serve(WEB);
  const browser = await chromium.launch({
    executablePath: findHeadlessShell(),
    headless: true,
    args: ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars', '--mute-audio'],
  });
  try {
    if (options.stills || options.sheet) {
      const w = await openWorker(browser, url, timeline, manifest, 1);
      if (options.stills) await stills(w, options.stills, timeline);
      if (options.sheet) await sheet(browser, w, options.sheet, timeline);
      return;
    }
    const opening = Array.from({ length: options.workers }, () => openWorker(browser, url, timeline, manifest, options.scale));
    const workers = await Promise.all(opening);
    const events = await workers[0]!.page.evaluate(() => (window as unknown as CompWindow).__sounds());
    writeFileSync(join(OUT, 'sounds.json'), JSON.stringify(events));
    const audio = soundtrack(timeline, events, clips, options.music);
    const part = options.from !== null || options.to !== null;
    const from = Math.max(0, options.from ?? 0);
    const to = Math.min(timeline.duration, options.to ?? timeline.duration);
    if (to <= from) throw new Error('--to must be after --from.');
    const dir = options.final ? SUBMISSION : OUT;
    mkdirSync(dir, { recursive: true });
    const output = join(dir, part ? 'part.mp4' : `${NAME}.mp4`);
    console.log(`Rendering ${clock(from)} to ${clock(to)} with ${workers.length} workers, at ${Math.round(WIDTH * options.scale)}x${Math.round(HEIGHT * options.scale)}`);
    await encode(workers, timeline, from, to, audio, output);
    probe(output);
    if (!part) {
      const srt = join(dir, `${NAME}.srt`);
      writeFileSync(srt, captions(timeline), 'utf8');
      console.log(`Captions: ${srt}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
