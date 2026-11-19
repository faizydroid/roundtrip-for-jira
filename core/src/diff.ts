// Myers' O(ND) diff, with a cost limit. Used for blocks, for the characters of one block,
// and for the line diff in a verdict.

/** Matched index pairs of a longest common subsequence, or null if the diff costs more than `maxCost`. */
export function matchPairs<T>(
  a: readonly T[],
  b: readonly T[],
  eq: (x: T, y: T) => boolean,
  maxCost: number,
): Array<[number, number]> | null {
  let start = 0;
  while (start < a.length && start < b.length && eq(a[start] as T, b[start] as T)) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && eq(a[endA - 1] as T, b[endB - 1] as T)) {
    endA--;
    endB--;
  }
  const middle = myers(endA - start, endB - start, (i, j) => eq(a[start + i] as T, b[start + j] as T), maxCost);
  if (middle === null) return null;
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);
  for (const [i, j] of middle) pairs.push([i + start, j + start]);
  for (let k = 0; k < a.length - endA; k++) pairs.push([endA + k, endB + k]);
  return pairs;
}

function myers(n: number, m: number, eq: (i: number, j: number) => boolean, maxCost: number): Array<[number, number]> | null {
  if (n === 0 || m === 0) return [];
  const max = Math.min(n + m, Math.max(0, maxCost));
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(d === 0 ? new Int32Array(0) : v.slice(offset - (d - 1), offset + d));
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && (v[offset + k - 1] as number) < (v[offset + k + 1] as number))) {
        x = v[offset + k + 1] as number;
      } else {
        x = (v[offset + k - 1] as number) + 1;
      }
      let y = x - k;
      while (x < n && y < m && eq(x, y)) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, d, n, m);
    }
  }
  return null;
}

function backtrack(trace: Int32Array[], dEnd: number, n: number, m: number): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  let x = n;
  let y = m;
  for (let d = dEnd; d > 0; d--) {
    const vd = trace[d] as Int32Array;
    const get = (k: number): number => vd[k + (d - 1)] as number;
    const k = x - y;
    const prevK = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
    const prevX = get(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      pairs.push([x, y]);
    }
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    pairs.push([x, y]);
  }
  pairs.reverse();
  return pairs;
}

export interface DiffLine {
  op: 'equal' | 'delete' | 'insert';
  text: string;
  oldLine?: number;
  newLine?: number;
}

function lines(text: string): string[] {
  if (text === '') return [];
  const parts = text.split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** Line diff between two texts. Past the cost limit, the changed middle shows as deleted then inserted. */
export function lineDiff(oldText: string, newText: string, maxCost: number): DiffLine[] {
  const a = lines(oldText);
  const b = lines(newText);
  let pairs = matchPairs(a, b, (x, y) => x === y, maxCost);
  if (pairs === null) {
    pairs = [];
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) pairs.push([s, s++]);
    const tail: Array<[number, number]> = [];
    let i = a.length - 1;
    let j = b.length - 1;
    while (i >= s && j >= s && a[i] === b[j]) tail.push([i--, j--]);
    pairs.push(...tail.reverse());
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length] as [number, number]]) {
    while (i < pi) out.push({ op: 'delete', text: a[i] as string, oldLine: ++i });
    while (j < pj) out.push({ op: 'insert', text: b[j] as string, newLine: ++j });
    if (pi < a.length && pj < b.length) {
      out.push({ op: 'equal', text: a[pi] as string, oldLine: pi + 1, newLine: pj + 1 });
      i = pi + 1;
      j = pj + 1;
    }
  }
  return out;
}

/** A line diff folded for display: changed lines with a little context, and runs of unchanged lines as one item. */
export type FoldedItem =
  | { kind: 'line'; op: DiffLine['op']; text: string; oldLine?: number; newLine?: number }
  | { kind: 'skip'; count: number };

/**
 * Keeps at most `context` unchanged lines around each change. A longer run of unchanged
 * lines becomes one `skip` item, except a run of a single line, which stays as it is.
 */
export function foldDiff(diff: readonly DiffLine[], context = 2): FoldedItem[] {
  const n = diff.length;
  const keep: boolean[] = new Array(n).fill(false);
  const reach = Math.max(0, Math.floor(context));
  for (let i = 0; i < n; i++) {
    if ((diff[i] as DiffLine).op === 'equal') continue;
    for (let k = Math.max(0, i - reach); k <= Math.min(n - 1, i + reach); k++) keep[k] = true;
  }
  const out: FoldedItem[] = [];
  let i = 0;
  while (i < n) {
    if (!keep[i]) {
      let j = i;
      while (j < n && !keep[j]) j++;
      if (j - i > 1) {
        out.push({ kind: 'skip', count: j - i });
        i = j;
        continue;
      }
    }
    const line = diff[i] as DiffLine;
    const item: FoldedItem = { kind: 'line', op: line.op, text: line.text };
    if (line.oldLine !== undefined) item.oldLine = line.oldLine;
    if (line.newLine !== undefined) item.newLine = line.newLine;
    out.push(item);
    i++;
  }
  return out;
}

/** The folded diff as text: "+ " and "- " for changed lines, two spaces for context, "@@ n unchanged lines @@" for folds. */
export function diffText(items: readonly FoldedItem[]): string {
  if (items.length === 0) return '';
  const lines = items.map((item) => {
    if (item.kind === 'skip') return `@@ ${item.count} unchanged line${item.count === 1 ? '' : 's'} @@`;
    const sign = item.op === 'insert' ? '+ ' : item.op === 'delete' ? '- ' : '  ';
    return sign + item.text;
  });
  return `${lines.join('\n')}\n`;
}
