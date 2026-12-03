// The soundtrack: interface sounds and an ambient music bed, synthesized here so there's nothing to
// license, mixed under the narration. The music ducks while the voice speaks.

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import type { SoundEvent, SoundKind, Timeline } from '../comp/types.ts';

export const SR = 48_000;

type Stereo = [Float32Array, Float32Array];

function stereo(seconds: number): Stereo {
  const n = Math.max(1, Math.ceil(seconds * SR));
  return [new Float32Array(n), new Float32Array(n)];
}

/** A small seeded random generator, so the sounds come out the same each time. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A band-pass filter whose centre frequency can change as it runs (RBJ biquad). */
class BandPass {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  set(freq: number, q: number): void {
    const w0 = (2 * Math.PI * Math.min(freq, SR * 0.45)) / SR;
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * Math.cos(w0)) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function normalize([l, r]: Stereo, peak: number): Stereo {
  let max = 0;
  for (let i = 0; i < l.length; i++) max = Math.max(max, Math.abs(l[i] as number), Math.abs(r[i] as number));
  if (max > 0) {
    const g = peak / max;
    for (let i = 0; i < l.length; i++) {
      l[i] = (l[i] as number) * g;
      r[i] = (r[i] as number) * g;
    }
  }
  return [l, r];
}

function whoosh(seed: number, dur = 0.95): Stereo {
  const out = stereo(dur);
  const rnd = random(seed);
  const bp = new BandPass();
  let low = 0;
  for (let n = 0; n < out[0].length; n++) {
    const x = n / out[0].length;
    if (n % 16 === 0) bp.set(260 * (3800 / 260) ** x, 1.15);
    const white = rnd() * 2 - 1;
    low += 0.04 * (white - low);
    const env = x < 0.42 ? (x / 0.42) ** 2.2 : (1 - (x - 0.42) / 0.58) ** 1.6;
    const s = (bp.run(white) * 1.0 + low * 0.9) * env;
    const theta = Math.PI / 4 + (x - 0.5) * (Math.PI / 2.4);
    out[0][n] = s * Math.cos(theta);
    out[1][n] = s * Math.sin(theta);
  }
  return normalize(out, 0.9);
}

function rise(seed: number, dur = 1.5): Stereo {
  const out = stereo(dur);
  const rnd = random(seed);
  const bp = new BandPass();
  let phase = 0;
  for (let n = 0; n < out[0].length; n++) {
    const x = n / out[0].length;
    if (n % 16 === 0) bp.set(380 * (5200 / 380) ** x, 1.6);
    const env = x < 0.88 ? (x / 0.88) ** 1.8 : (1 - (x - 0.88) / 0.12) ** 2;
    phase += (2 * Math.PI * (200 * (680 / 200) ** x)) / SR;
    const s = (bp.run(rnd() * 2 - 1) * 0.8 + Math.sin(phase) * 0.22) * env;
    out[0][n] = s;
    out[1][n] = s;
  }
  return normalize(out, 0.85);
}

function click(seed: number): Stereo {
  const out = stereo(0.07);
  const rnd = random(seed);
  for (let n = 0; n < out[0].length; n++) {
    const t = n / SR;
    const s = Math.sin(2 * Math.PI * 1750 * t) * Math.exp(-t / 0.006) * 0.6 + Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t / 0.012) * 0.45 + (rnd() * 2 - 1) * Math.exp(-t / 0.0018) * 0.35;
    out[0][n] = s;
    out[1][n] = s;
  }
  return normalize(out, 0.9);
}

function tick(seed: number): Stereo {
  const out = stereo(0.045);
  const rnd = random(seed);
  const bp = new BandPass();
  bp.set(2300 + rnd() * 900, 2.2);
  const pan = 0.4 + rnd() * 0.2;
  for (let n = 0; n < out[0].length; n++) {
    const t = n / SR;
    const s = bp.run(rnd() * 2 - 1) * Math.exp(-t / 0.0045) + Math.sin(2 * Math.PI * 3900 * t) * Math.exp(-t / 0.0025) * 0.25;
    out[0][n] = s * (1 - pan);
    out[1][n] = s * pan;
  }
  return normalize(out, 0.8);
}

function pop(seed: number): Stereo {
  const out = stereo(0.22);
  const rnd = random(seed);
  let phase = 0;
  for (let n = 0; n < out[0].length; n++) {
    const t = n / SR;
    phase += (2 * Math.PI * (440 + 460 * Math.exp(-t / 0.03))) / SR;
    const s = Math.sin(phase) * Math.exp(-t / 0.055) + (rnd() * 2 - 1) * Math.exp(-t / 0.0015) * 0.2;
    out[0][n] = s;
    out[1][n] = s;
  }
  return normalize(out, 0.85);
}

function chime(notes: readonly number[], spacing: number, decay: number, dur: number): Stereo {
  const out = stereo(dur);
  notes.forEach((f, i) => {
    const start = Math.round(i * spacing * SR);
    const pan = i % 2 === 0 ? 0.38 : 0.62;
    for (let n = start; n < out[0].length; n++) {
      const t = (n - start) / SR;
      const env = Math.min(1, t / 0.004) * Math.exp(-t / decay);
      const s = (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * 2 * f * t) + 0.12 * Math.sin(2 * Math.PI * f * 1.003 * t)) * env;
      out[0][n] = (out[0][n] as number) + s * (1 - pan);
      out[1][n] = (out[1][n] as number) + s * pan;
    }
  });
  return normalize(out, 0.85);
}

function error(): Stereo {
  const out = stereo(0.55);
  for (const [f, at] of [
    [330, 0],
    [247, 0.15],
  ] as const) {
    const start = Math.round(at * SR);
    for (let n = start; n < out[0].length; n++) {
      const t = (n - start) / SR;
      const env = Math.min(1, t / 0.005) * Math.exp(-t / 0.12);
      const s = (Math.sin(2 * Math.PI * f * t) + 0.28 * Math.sin(2 * Math.PI * 3 * f * t) + 0.1 * Math.sin(2 * Math.PI * 5 * f * t)) * env;
      out[0][n] = (out[0][n] as number) + s;
      out[1][n] = (out[1][n] as number) + s;
    }
  }
  return normalize(out, 0.85);
}

const LEVEL: Record<SoundKind, number> = { whoosh: 0.2, rise: 0.2, click: 0.32, tick: 0.1, pop: 0.16, success: 0.2, error: 0.26 };

function sample(kind: SoundKind, variant: number): Stereo {
  switch (kind) {
    case 'whoosh':
      return whoosh(11 + variant);
    case 'rise':
      return rise(23 + variant);
    case 'click':
      return click(37 + variant);
    case 'tick':
      return tick(41 + variant);
    case 'pop':
      return pop(53 + variant);
    case 'success':
      return chime([1318.51, 1661.22, 1975.53], 0.075, 0.32, 1.2);
    case 'error':
      return error();
  }
}

const NOTE = (name: string): number => {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  if (!m) throw new Error(name);
  const semis: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  const n = (semis[m[1] as string] as number) + (m[2] ? 1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * 2 ** (n / 12);
};

/** An ambient bed: four slow chords on soft detuned pads, a quiet sub, and a gentle plucked arpeggio. */
export function musicBed(seconds: number): Stereo {
  const chords = [
    ['A2', 'E3', 'G3', 'B3', 'C4'],
    ['F2', 'C3', 'E3', 'G3', 'A3'],
    ['C3', 'G3', 'B3', 'D4', 'E4'],
    ['G2', 'D3', 'E3', 'G3', 'B3'],
  ].map((c) => c.map(NOTE));
  const CHORD = 8;
  const table = new Float32Array(4096);
  for (let i = 0; i < table.length; i++) {
    let v = 0;
    for (let h = 1; h <= 9; h++) v += Math.sin((2 * Math.PI * h * i) / table.length) / h;
    table[i] = v * 0.55;
  }
  const out = stereo(seconds);
  const n = out[0].length;
  const lpL = [0, 0];
  const lpR = [0, 0];
  // Each chord's oscillators keep their own phases, two per note, starting at seeded places.
  const phases: Float64Array[] = [];
  const phasesFor = (idx: number, notes: number): Float64Array => {
    let p = phases[idx];
    if (!p) {
      const rnd = random(1000 + idx);
      p = new Float64Array(notes * 2).map(() => rnd());
      phases[idx] = p;
    }
    return p;
  };
  const N = table.length;
  const read = (p: Float64Array, i: number, freq: number): number => {
    const v = ((p[i] as number) + freq / SR) % 1;
    p[i] = v;
    const x = v * N;
    const i0 = Math.floor(x);
    const a = table[i0] as number;
    return a + ((table[(i0 + 1) % N] as number) - a) * (x - i0);
  };
  const beat = 60 / 96;
  const pattern = [0, 2, 4, 3, 1, 3, 2, 4];
  const echo = { len: Math.round(beat * 0.75 * SR), bufL: new Float32Array(Math.round(beat * 0.75 * SR)), bufR: new Float32Array(Math.round(beat * 0.75 * SR)), i: 0 };
  for (let s = 0; s < n; s++) {
    const t = s / SR;
    const k = Math.floor(t / CHORD);
    let padL = 0;
    let padR = 0;
    let sub = 0;
    for (let idx = k - 1; idx <= k; idx++) {
      if (idx < 0) continue;
      const chord = chords[idx % chords.length] as number[];
      const local = t - idx * CHORD;
      const env = Math.min(1, local / 2.6) * (local > CHORD ? Math.max(0, 1 - (local - CHORD) / 3.2) : 1);
      if (env <= 0) continue;
      const p = phasesFor(idx, chord.length);
      for (let j = 0; j < chord.length; j++) {
        const f = chord[j] as number;
        const a = read(p, 2 * j, f * 1.0035);
        const b = read(p, 2 * j + 1, f * 0.9965);
        padL += (a + 0.6 * b) * env * 0.16;
        padR += (b + 0.6 * a) * env * 0.16;
      }
      sub += Math.sin(2 * Math.PI * (chord[0] as number) * t) * env * 0.22;
    }
    const cutoff = 950 + 450 * Math.sin((2 * Math.PI * t) / 23);
    const c = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
    lpL[0] = (lpL[0] as number) + c * (padL - (lpL[0] as number));
    lpL[1] = (lpL[1] as number) + c * ((lpL[0] as number) - (lpL[1] as number));
    lpR[0] = (lpR[0] as number) + c * (padR - (lpR[0] as number));
    lpR[1] = (lpR[1] as number) + c * ((lpR[0] as number) - (lpR[1] as number));
    // The arpeggio, from 6 s in, one note per beat.
    let pluck = 0;
    if (t > 6) {
      const bi = Math.floor((t - 6) / beat);
      const bt = t - 6 - bi * beat;
      const chord = chords[Math.floor((6 + bi * beat) / CHORD) % chords.length] as number[];
      const f = (chord[(pattern[bi % pattern.length] as number) % chord.length] as number) * 4;
      pluck = (Math.sin(2 * Math.PI * f * bt) + 0.15 * Math.sin(4 * Math.PI * f * bt)) * Math.min(1, bt / 0.004) * Math.exp(-bt / 0.22) * 0.1;
    }
    const dl = echo.bufL[echo.i] as number;
    const dr = echo.bufR[echo.i] as number;
    echo.bufL[echo.i] = pluck + dr * 0.38;
    echo.bufR[echo.i] = dl * 0.38;
    echo.i = (echo.i + 1) % echo.len;
    const fade = Math.min(1, t / 2.5) * Math.min(1, (seconds - t) / 3);
    out[0][s] = ((lpL[1] as number) + sub + pluck + dl * 0.5) * fade;
    out[1][s] = ((lpR[1] as number) + sub + pluck * 0.7 + dr * 0.5) * fade;
  }
  return normalize(out, 0.5);
}

/** Any audio file as 48 kHz stereo samples, through ffmpeg. */
export function decode(file: string): Stereo {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), 'pipe:1'], { maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`ffmpeg couldn't read ${file}: ${run.stderr.toString().slice(0, 300)}`);
  const all = new Float32Array(run.stdout.buffer, run.stdout.byteOffset, run.stdout.byteLength / 4);
  const l = new Float32Array(all.length / 2);
  const r = new Float32Array(all.length / 2);
  for (let i = 0; i < l.length; i++) {
    l[i] = all[2 * i] as number;
    r[i] = all[2 * i + 1] as number;
  }
  return [l, r];
}

function add(target: Stereo, source: Stereo, at: number, gain: number): void {
  const start = Math.round(at * SR);
  for (let i = 0; i < source[0].length; i++) {
    const j = start + i;
    if (j < 0 || j >= target[0].length) continue;
    target[0][j] = (target[0][j] as number) + (source[0][i] as number) * gain;
    target[1][j] = (target[1][j] as number) + (source[1][i] as number) * gain;
  }
}

export interface MixInput {
  timeline: Timeline;
  events: SoundEvent[];
  voices: Array<{ at: number; file: string }>;
  music: boolean;
}

/**
 * The narration's speech level, as the RMS of the 50 ms blocks louder than -40 dBFS. The music and
 * its ducking were set against Windows' draft voice, which measured -19 dBFS this way, so every
 * clip is brought to that level, whichever voice made it (Kokoro's clips measure about -24).
 */
const SPEECH_RMS = 10 ** (-19 / 20);

function speechGain([l, r]: Stereo): number {
  const block = Math.round(0.05 * SR);
  let sum = 0;
  let count = 0;
  for (let b = 0; b + block <= l.length; b += block) {
    let s = 0;
    for (let i = b; i < b + block; i++) {
      const m = ((l[i] as number) + (r[i] as number)) / 2;
      s += m * m;
    }
    if (Math.sqrt(s / block) > 0.01) {
      sum += s;
      count += block;
    }
  }
  return count === 0 ? 1 : SPEECH_RMS / Math.sqrt(sum / count);
}

/** The whole soundtrack: the narration, the interface sounds, and the music, ducked under the voice. */
export function mix(input: MixInput): Stereo {
  const total = stereo(input.timeline.duration);
  const voice = stereo(input.timeline.duration);
  for (const v of input.voices) {
    const clip = decode(v.file);
    add(voice, clip, v.at, speechGain(clip));
  }
  // The voice's envelope, for ducking: fast to react, slow to let go.
  const env = new Float32Array(voice[0].length);
  let e = 0;
  const attack = 1 - Math.exp(-1 / (0.05 * SR));
  const release = 1 - Math.exp(-1 / (0.6 * SR));
  for (let i = 0; i < env.length; i++) {
    const level = Math.abs((voice[0][i] as number) + (voice[1][i] as number)) * 0.5;
    e += (level > e ? attack : release) * (level - e);
    env[i] = e;
  }
  if (input.music) {
    const bed = musicBed(input.timeline.duration);
    for (let i = 0; i < total[0].length; i++) {
      const duck = Math.min(1, (env[i] as number) / 0.045);
      const g = 0.34 * (1 - 0.62 * duck);
      total[0][i] = (total[0][i] as number) + (bed[0][i] as number) * g;
      total[1][i] = (total[1][i] as number) + (bed[1][i] as number) * g;
    }
  }
  const variants = new Map<SoundKind, number>();
  const cache = new Map<string, Stereo>();
  for (const ev of input.events) {
    const v = ((variants.get(ev.kind) ?? 0) + 1) % 4;
    variants.set(ev.kind, v);
    const key = `${ev.kind}:${v}`;
    if (!cache.has(key)) cache.set(key, sample(ev.kind, v));
    add(total, cache.get(key) as Stereo, ev.t, LEVEL[ev.kind] * (ev.gain ?? 1));
  }
  add(total, voice, 0, 1);
  return total;
}

/** A 32-bit float WAV, so nothing clips before the loudness pass. */
export function writeWav(path: string, [l, r]: Stereo): void {
  const frames = l.length;
  const data = Buffer.alloc(frames * 8);
  for (let i = 0; i < frames; i++) {
    data.writeFloatLE(l[i] as number, i * 8);
    data.writeFloatLE(r[i] as number, i * 8 + 4);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(3, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 8, 28);
  header.writeUInt16LE(8, 32);
  header.writeUInt16LE(32, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
}
