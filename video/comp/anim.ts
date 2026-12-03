// Timing helpers for the composition. Every frame is a pure function of the time t, in seconds, so
// any frame can be rendered on its own and the video comes out the same each time.

export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));

export const lerp = (from: number, to: number, x: number): number => from + (to - from) * x;

/** 0 before `start`, 1 after `start + duration`, linear in between. */
export function progress(t: number, start: number, duration: number): number {
  if (duration <= 0) return t >= start ? 1 : 0;
  return clamp((t - start) / duration);
}

export type Easing = (x: number) => number;

export const ease = {
  linear: ((x) => x) as Easing,
  inCubic: ((x) => x * x * x) as Easing,
  outCubic: ((x) => 1 - (1 - x) ** 3) as Easing,
  inOutCubic: ((x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)) as Easing,
  outQuint: ((x) => 1 - (1 - x) ** 5) as Easing,
  outExpo: ((x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x))) as Easing,
  inOutExpo: ((x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2)) as Easing,
  outBack: ((x) => {
    const c1 = 1.6;
    const c3 = c1 + 1;
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
  }) as Easing,
};

/**
 * A damped spring from 0 to 1 over x in [0, 1]. With bounce 1 it overshoots by about 11% near
 * x = 0.3; with bounce 0, by about 3%.
 */
export function spring(x: number, bounce = 1): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return 1 - Math.exp(-7 * x) * Math.cos(x * (6 + 3 * bounce));
}

/** Eased progress: shorthand for ease(progress(t, start, duration)). */
export function eased(t: number, start: number, duration: number, easing: Easing = ease.outCubic): number {
  return easing(progress(t, start, duration));
}

/** How visible something is that fades in at `from` and out at `to`. */
export function visible(t: number, from: number, to: number, fadeIn = 0.35, fadeOut = 0.35): number {
  return Math.min(eased(t, from, fadeIn, ease.outCubic), 1 - eased(t, to - fadeOut, fadeOut, ease.inCubic));
}

export interface Key<T> {
  t: number;
  value: T;
  /** The easing into this key from the previous one. */
  easing?: Easing;
}

/** The value of a track of keys at t, holding before the first and after the last. */
export function track<T>(keys: readonly Key<T>[], t: number, mix: (a: T, b: T, x: number) => T): T {
  const first = keys[0];
  if (!first) throw new Error('An empty track.');
  if (t <= first.t) return first.value;
  for (let i = 1; i < keys.length; i++) {
    const next = keys[i] as Key<T>;
    if (t < next.t) {
      const prev = keys[i - 1] as Key<T>;
      const x = (next.easing ?? ease.inOutCubic)(progress(t, prev.t, next.t - prev.t));
      return mix(prev.value, next.value, x);
    }
  }
  return (keys[keys.length - 1] as Key<T>).value;
}

export const mixNumber = (a: number, b: number, x: number): number => lerp(a, b, x);

/** A small deterministic random number from an integer seed, for grain and scatter. */
export function noise(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}
