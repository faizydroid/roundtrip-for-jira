// Makes the narration: one audio file per scene, into out/voice/.
//
// With ELEVENLABS_API_KEY, read from the repo's .env (which git ignores), it uses ElevenLabs and
// keeps each character's start time, so the motion can follow the words. The key is never printed.
// With --kokoro, it uses Kokoro-82M, an open-weight voice model (Apache 2.0) that runs on this
// machine, through scripts/kokoro_voice.py. It needs no account, and it keeps each word's timing.
// With --draft, it uses Windows' own voice instead, to time the cut before the real voice is made.
// A scene whose text, voice and settings haven't changed isn't made again.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPT, type SceneText } from '../comp/script.ts';

const out = fileURLToPath(new URL('../out/voice/', import.meta.url));
const draft = process.argv.includes('--draft');
const kokoro = process.argv.includes('--kokoro');
const key = process.env['ELEVENLABS_API_KEY']?.trim();
const API = 'https://api.elevenlabs.io/v1';
const PREFERRED = ['Brian', 'Eric', 'Chris', 'George', 'Daniel', 'Will', 'Liam'];
const MODEL = process.env['ROUNDTRIP_VOICE_MODEL'] ?? 'eleven_multilingual_v2';
// The starting point for narration in the ElevenLabs Kiro power's voice-settings guide: steadier
// than the defaults, so the twelve clips sound like one read, and no added style.
const SETTINGS = { stability: 0.7, similarity_boost: 0.5, style: 0.0, use_speaker_boost: true, speed: 1.0 };

// Kokoro: the voice, its pace, and a seed, since the model adds a little noise to its voice.
// af_heart has the best grade among Kokoro's voices (VOICES.md in hexgrad/Kokoro-82M).
const KOKORO = {
  model: 'hexgrad/Kokoro-82M',
  voice: process.env['ROUNDTRIP_KOKORO_VOICE'] ?? 'af_heart',
  speed: Number(process.env['ROUNDTRIP_KOKORO_SPEED'] ?? '1'),
  seed: 7,
};
/** Where the Kokoro environment lives: its Python (venv/) and the model's download (hf/). */
const TTS_HOME = process.env['ROUNDTRIP_TTS_HOME'] ?? join(process.env['LOCALAPPDATA'] ?? join(process.env['HOME'] ?? '.', '.local', 'share'), 'roundtrip-tts');
/** How Kokoro should say the names it would otherwise get wrong, in its phonemes (misaki's).
 * Without these it says "KY-roh" and "JEE-uh-ruh", and a voiceless "s" after Jira. */
const SAY: Record<string, string> = {
  Kiro: 'kˈiɹO',
  Jira: 'ʤˈiɹə',
  "Jira's": 'ʤˈiɹəz',
};

export interface Word {
  text: string;
  phonemes: string;
  start: number;
  end: number;
}

export interface VoiceClip {
  id: string;
  provider: 'elevenlabs' | 'kokoro' | 'windows';
  voice: string;
  hash: string;
  /** The narration this clip speaks, so the render can tell when the script has changed since. */
  text: string;
  file: string;
  duration: number;
  charStarts: number[] | null;
  /** Kokoro's words, with their sounds and times, for checking how names are said. */
  words?: Word[];
}

function duration(file: string): number {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const seconds = Number(probe.stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`ffprobe couldn't read ${file}`);
  return seconds;
}

/** A fingerprint of everything that shapes a clip, so a changed input makes the clip again. */
function hashOf(text: string, voice: string, provider: VoiceClip['provider'], settings: unknown): string {
  return createHash('sha256').update(JSON.stringify({ text, voice, provider, settings })).digest('hex').slice(0, 16);
}

function cached(id: string, hash: string): VoiceClip | null {
  const meta = join(out, `${id}.json`);
  if (!existsSync(meta)) return null;
  const clip = JSON.parse(readFileSync(meta, 'utf8')) as VoiceClip;
  return clip.hash === hash && existsSync(join(out, clip.file)) ? clip : null;
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), 'xi-api-key': key as string } });
  if (!response.ok) {
    const body = (await response.text()).slice(0, 400);
    throw new Error(`ElevenLabs answered ${response.status} to ${path.split('?')[0]}: ${body}`);
  }
  return response;
}

async function pickVoice(): Promise<{ id: string; name: string }> {
  const wanted = process.env['ROUNDTRIP_VOICE_ID'];
  const list = (await (await api('/voices')).json()) as { voices: Array<{ voice_id: string; name: string; category?: string }> };
  if (wanted) {
    const found = list.voices.find((v) => v.voice_id === wanted);
    if (!found) throw new Error(`The voice ${wanted} isn't in this account's voices.`);
    return { id: found.voice_id, name: found.name };
  }
  for (const name of PREFERRED) {
    const found = list.voices.find((v) => v.name.split(/\s|-/)[0] === name);
    if (found) return { id: found.voice_id, name: found.name };
  }
  const first = list.voices[0];
  if (!first) throw new Error('This ElevenLabs account has no voices.');
  return { id: first.voice_id, name: first.name };
}

/** The start time of each character of `text`, from ElevenLabs' alignment, or null if they don't line up. */
function startsFor(text: string, alignment: { characters: string[]; character_start_times_seconds: number[] } | null | undefined): number[] | null {
  if (!alignment) return null;
  if (alignment.characters.join('') === text && alignment.character_start_times_seconds.length === text.length) return alignment.character_start_times_seconds;
  // Line them up character by character, skipping what the voice added or dropped.
  const starts: number[] = [];
  let j = 0;
  for (const ch of text) {
    while (j < alignment.characters.length && alignment.characters[j] !== ch) j++;
    if (j >= alignment.characters.length) return null;
    starts.push(alignment.character_start_times_seconds[j] as number);
    j++;
  }
  return starts;
}

async function eleven(): Promise<VoiceClip[]> {
  const voice = await pickVoice();
  try {
    const sub = (await (await api('/user/subscription')).json()) as { tier?: string; character_count?: number; character_limit?: number };
    console.log(`ElevenLabs plan: ${sub.tier ?? 'unknown'}, ${sub.character_count ?? '?'} of ${sub.character_limit ?? '?'} characters used this period`);
  } catch {
    console.log("ElevenLabs plan: couldn't read it (the key may not have that permission)");
  }
  console.log(`voice - ${voice.name} (${voice.id}), model ${MODEL}`);
  const clips: VoiceClip[] = [];
  for (const [i, scene] of SCRIPT.entries()) {
    const hash = hashOf(scene.text, voice.id, 'elevenlabs', { model: MODEL, settings: SETTINGS });
    const hit = cached(scene.id, hash);
    if (hit) {
      clips.push(hit);
      console.log(`voice - ${scene.id}: kept, ${hit.duration.toFixed(2)} s`);
      continue;
    }
    const body = {
      text: scene.text,
      model_id: MODEL,
      voice_settings: SETTINGS,
      previous_text: SCRIPT[i - 1]?.text,
      next_text: SCRIPT[i + 1]?.text,
    };
    const response = await api(`/text-to-speech/${voice.id}/with-timestamps?output_format=mp3_44100_192`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await response.json()) as { audio_base64: string; alignment?: { characters: string[]; character_start_times_seconds: number[] } | null };
    const file = `${scene.id}.mp3`;
    writeFileSync(join(out, file), Buffer.from(json.audio_base64, 'base64'));
    const clip: VoiceClip = { id: scene.id, provider: 'elevenlabs', voice: voice.name, hash, text: scene.text, file, duration: duration(join(out, file)), charStarts: startsFor(scene.text, json.alignment) };
    writeFileSync(join(out, `${scene.id}.json`), JSON.stringify(clip));
    clips.push(clip);
    console.log(`voice - ${scene.id}: ${clip.duration.toFixed(2)} s, timings: ${clip.charStarts ? 'yes' : 'no'}`);
  }
  return clips;
}

function windows(): VoiceClip[] {
  const clips: VoiceClip[] = [];
  for (const scene of SCRIPT) {
    const hash = hashOf(scene.text, 'Microsoft David Desktop', 'windows', { rate: 1 });
    const hit = cached(scene.id, hash);
    if (hit) {
      clips.push(hit);
      continue;
    }
    const file = `${scene.id}.wav`;
    const textFile = join(out, `${scene.id}.txt`);
    writeFileSync(textFile, scene.text, 'utf8');
    const ps = [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      "$s.SelectVoice('Microsoft David Desktop')",
      '$s.Rate = 1',
      `$s.SetOutputToWaveFile('${join(out, file).replace(/'/g, "''")}')`,
      `$s.Speak((Get-Content -Raw -Encoding UTF8 '${textFile.replace(/'/g, "''")}'))`,
      '$s.Dispose()',
    ].join('; ');
    const run = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`Windows' voice failed: ${run.stderr.slice(0, 300)}`);
    const clip: VoiceClip = { id: scene.id, provider: 'windows', voice: 'Microsoft David (draft)', hash, text: scene.text, file, duration: duration(join(out, file)), charStarts: null };
    writeFileSync(join(out, `${scene.id}.json`), JSON.stringify(clip));
    clips.push(clip);
    console.log(`voice - ${scene.id}: ${clip.duration.toFixed(2)} s (draft voice)`);
  }
  return clips;
}

// Kokoro, on this machine

function kokoroPython(): string {
  const python = process.env['ROUNDTRIP_KOKORO_PYTHON'] ?? join(TTS_HOME, 'venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python');
  if (!existsSync(python)) throw new Error(`No Python environment for Kokoro at ${python}. The README's section on the narrated video says how to make one.`);
  return python;
}

/** The text as Kokoro gets it: the names in SAY carry misaki's pronunciation links, [Kiro](/kˈiɹO/). */
function spoken(text: string): string {
  // One pass, longest name first, so "Jira's" wins over "Jira" and no link lands inside another.
  const names = Object.keys(SAY).sort((a, b) => b.length - a.length);
  return text.replace(new RegExp(`\\b(${names.join('|')})(?![\\w'])`, 'g'), (name: string) => `[${name}](/${SAY[name] as string}/)`);
}

const letters = (s: string): number => s.replace(/[^\p{L}\p{N}]/gu, '').length;

/**
 * Each character's start time, from Kokoro's word times: a word's characters share its span, and
 * the spaces and punctuation before a word start where the word before it ended. Null, with a
 * warning, if the words don't line up with the text, since the voice may then have skipped some.
 */
function startsFromWords(id: string, text: string, words: readonly Word[]): number[] | null {
  const starts = new Array<number>(text.length).fill(0);
  let at = 0;
  let last = 0;
  let matched = 0;
  for (const w of words) {
    if (!w.text.trim()) continue;
    const i = text.indexOf(w.text, at);
    // A word may skip spaces and punctuation to reach its place, never another word.
    if (i < 0 || letters(text.slice(at, i)) > 0) continue;
    for (let k = at; k < i; k++) starts[k] = last;
    const span = Math.max(0, w.end - w.start);
    for (let k = 0; k < w.text.length; k++) starts[i + k] = w.start + (span * k) / w.text.length;
    matched += letters(w.text);
    at = i + w.text.length;
    last = w.end;
  }
  for (let k = at; k < text.length; k++) starts[k] = last;
  for (let k = 1; k < starts.length; k++) starts[k] = Math.max(starts[k] as number, starts[k - 1] as number);
  const silent = words.filter((w) => letters(w.text) > 0 && !w.phonemes.trim()).map((w) => w.text);
  if (silent.length > 0) console.warn(`voice - ${id}: Kokoro has no sounds for ${silent.join(', ')}. Add them to SAY.`);
  if (matched < letters(text)) console.warn(`voice - ${id}: ${matched} of ${letters(text)} letters line up with Kokoro's words.`);
  if (matched < 0.95 * letters(text)) {
    console.warn(`voice - ${id}: too few to trust, so this clip's timings are estimated.`);
    return null;
  }
  return starts;
}

function kokoroClips(): VoiceClip[] {
  const settings = { model: KOKORO.model, speed: KOKORO.speed, seed: KOKORO.seed };
  const clips = new Map<string, VoiceClip>();
  const todo: Array<{ scene: SceneText; input: string; hash: string }> = [];
  for (const scene of SCRIPT) {
    const input = spoken(scene.text);
    const hash = hashOf(input, KOKORO.voice, 'kokoro', settings);
    const hit = cached(scene.id, hash);
    if (hit) clips.set(scene.id, hit);
    else todo.push({ scene, input, hash });
  }
  if (todo.length > 0) {
    console.log(`voice - Kokoro ${KOKORO.voice} on this machine: ${todo.length} clip(s) to make`);
    const job = {
      voice: KOKORO.voice,
      speed: KOKORO.speed,
      seed: KOKORO.seed,
      // Half the cores, so the machine's other work keeps the rest.
      threads: Math.max(1, Math.floor(cpus().length / 2)),
      out,
      scenes: todo.map((t) => ({ id: t.scene.id, text: t.input })),
    };
    const run = spawnSync(kokoroPython(), [fileURLToPath(new URL('./kokoro_voice.py', import.meta.url))], {
      input: Buffer.from(JSON.stringify(job), 'utf8'),
      encoding: 'utf8',
      maxBuffer: 1 << 26,
      env: { ...process.env, HF_HOME: process.env['HF_HOME'] ?? join(TTS_HOME, 'hf'), HF_HUB_DISABLE_TELEMETRY: '1', PYTHONIOENCODING: 'utf-8' },
    });
    if (run.status !== 0) throw new Error(`Kokoro failed:\n${(run.stderr ?? '').slice(-1200)}`);
    for (const line of run.stdout.split(/\r?\n/)) {
      if (!line.startsWith('@@clip ')) continue;
      const made = JSON.parse(line.slice('@@clip '.length)) as { id: string; file: string; words: Word[] };
      const t = todo.find((x) => x.scene.id === made.id);
      if (!t) continue;
      const charStarts = startsFromWords(made.id, t.scene.text, made.words);
      const clip: VoiceClip = { id: made.id, provider: 'kokoro', voice: `Kokoro ${KOKORO.voice}`, hash: t.hash, text: t.scene.text, file: made.file, duration: duration(join(out, made.file)), charStarts, words: made.words };
      writeFileSync(join(out, `${made.id}.json`), JSON.stringify(clip));
      clips.set(made.id, clip);
      console.log(`voice - ${made.id}: ${clip.duration.toFixed(2)} s, timings: ${charStarts ? 'yes' : 'no'}`);
    }
  }
  return SCRIPT.map((s) => {
    const clip = clips.get(s.id);
    if (!clip) throw new Error(`Kokoro made no clip for "${s.id}".`);
    return clip;
  });
}

async function main(): Promise<void> {
  mkdirSync(out, { recursive: true });
  let clips: VoiceClip[];
  if (draft) {
    clips = windows();
  } else if (kokoro) {
    clips = kokoroClips();
  } else if (key) {
    clips = await eleven();
  } else {
    console.error("No ELEVENLABS_API_KEY. Put it in the repo's .env as ELEVENLABS_API_KEY=..., or run npm run voice:kokoro for the open voice that runs on this machine, or voice:draft for a draft voice.");
    process.exit(1);
  }
  const total = clips.reduce((sum, c) => sum + c.duration, 0);
  console.log(`Narration: ${clips.length} clips, ${total.toFixed(1)} s of speech.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
