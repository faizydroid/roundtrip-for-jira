// Time budgets for one request (design 4.8). Forge stops a resolver after 25 s and an action after 55 s.

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface Budget {
  /** The whole request. */
  total: number;
  /** One read of the issue. */
  read: number;
  /** The write. */
  write: number;
  /** The read-back after the write. */
  readBack: number;
  /** Both calls of the history check. */
  history: number;
}

export const DIALOG_BUDGET: Readonly<Budget> = Object.freeze({ total: 20_000, read: 6_000, write: 8_000, readBack: 3_000, history: 3_000 });
export const TOOL_BUDGET: Readonly<Budget> = Object.freeze({ total: 50_000, read: 12_000, write: 15_000, readBack: 8_000, history: 8_000 });

/** Counts down one request's time. */
export class Timer {
  readonly clock: Clock;
  readonly end: number;

  constructor(clock: Clock, total: number) {
    this.clock = clock;
    this.end = clock.now() + total;
  }

  remaining(): number {
    return Math.max(0, this.end - this.clock.now());
  }

  /** The deadline for one call: its own limit, or the end of the request if that comes first. */
  deadline(cap: number): number {
    return this.clock.now() + Math.min(cap, this.remaining());
  }

  fits(ms: number): boolean {
    return this.remaining() >= ms;
  }
}
