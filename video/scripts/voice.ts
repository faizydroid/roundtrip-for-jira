// Makes the narration: one audio file per scene, into out/voice/.
//
// With ELEVENLABS_API_KEY, read from the repo's .env (which git ignores), it uses ElevenLabs and
// keeps each character's start time, so the motion can follow the words. The key is never printed.
// With --draft, it uses Windows' own voice instead, to time the cut before the real voice is made.
// A scene whose text, voice and settings haven't changed isn't made again.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPT, type SceneText } from '../comp/script.ts';

const out = fileURLToPath(new URL('../out/voice/', import.meta.url));
const draft = process.argv.includes('--draft');
const key = process.env['ELEVENLABS_API_KEY']?.trim();
const API = 'https://api.elevenlabs.io/v1';
const PREFERRED = ['Brian', 'Eric', 'Chris', 'George', 'Daniel', 'Will', 'Liam'];
const MODEL = process.env['ROUNDTRIP_VOICE_MODEL'] ?? 'eleven_multilingual_v2';
// The starting point for narration in the ElevenLabs Kiro power's voice-settings guide: steadier
// than the defaults, so the twelve clips sound like one read, and no added style.
const SETTINGS = { stability: 0.7, similarity_boost: 0.5, style: 0.0, use_speaker_boost: true, speed: 1.0 };

export interface VoiceClip {
  id: string;
  provider: 'elevenlabs' | 'windows';
  voice: string;
  hash: string;
  /** The narration this clip speaks, so the render can tell when the script has changed since. */
  text: string;
  file: string;
  duration: number;
  charStarts: number[] | null;
}

function duration(file: string): number {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const seconds = Number(probe.stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`ffprobe couldn't read ${file}`);
  return seconds;
}

function hashOf(scene: SceneText, voice: string, provider: string): string {
  return createHash('sha256').update(JSON.stringify({ text: scene.text, voice, provider, model: MODEL, settings: SETTINGS })).digest('hex').slice(0, 16);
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
    const hash = hashOf(scene, voice.id, 'elevenlabs');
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
    const hash = hashOf(scene, 'Microsoft David Desktop', 'windows');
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

async function main(): Promise<void> {
  mkdirSync(out, { recursive: true });
  let clips: VoiceClip[];
  if (draft) {
    clips = windows();
  } else if (key) {
    clips = await eleven();
  } else {
    console.error('No ELEVENLABS_API_KEY. Put it in the repo\'s .env as ELEVENLABS_API_KEY=..., or run with --draft for a draft voice.');
    process.exit(1);
  }
  const total = clips.reduce((sum, c) => sum + c.duration, 0);
  console.log(`Narration: ${clips.length} clips, ${total.toFixed(1)} s of speech.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
