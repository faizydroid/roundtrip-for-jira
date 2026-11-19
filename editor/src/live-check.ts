// The live check (design 5.7): runs the guard in the browser after the user stops typing.
// It only decides whether Save works. The Forge function checks again before it writes.

import { checkEdit, foldDiff, type FoldedItem, type Reason, type Stats } from '@roundtrip/core';

export type LiveStatus = 'allowed' | 'no-change' | 'refused';

export interface LiveVerdict {
  status: LiveStatus;
  reasons: Reason[];
  stats: Stats | null;
  diff: FoldedItem[];
}

/** The verdict for `markdown` as an edit of `base`, the description the editor was loaded with. */
export function liveVerdict(base: unknown, fingerprint: string, markdown: string): LiveVerdict {
  const verdict = checkEdit({ current: base ?? null, markdown, baseFingerprint: fingerprint });
  switch (verdict.status) {
    case 'allowed':
      return { status: 'allowed', reasons: [], stats: verdict.stats, diff: foldDiff(verdict.diff) };
    case 'no-change':
      return { status: 'no-change', reasons: [], stats: verdict.stats, diff: [] };
    case 'refused':
      return { status: 'refused', reasons: verdict.reasons, stats: null, diff: verdict.diff ? foldDiff(verdict.diff) : [] };
  }
}

/** Calls `run` once, `delay` ms after the last call to the returned function. */
export function debounce<A extends unknown[]>(run: (...args: A) => void, delay = 300): { call: (...args: A) => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    call: (...args: A) => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        run(...args);
      }, delay);
    },
    cancel: () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}
