// The example edits (design 6, requirement 6). Each works on the text in the editor and returns the
// changes to make, or why it can't apply. Tokens come from the core library's findTokens, the parser
// the guard uses. No example decides a verdict: the guard does, as for typed edits (6.4). The group
// only says what the guard is expected to answer, and the offline tests check that on every sample.

import { findTokens, type FoundToken } from '@roundtrip/core';

/** The same shape as the editor's TextChange: offsets in the current text, [from, to). */
export interface Change {
  from: number;
  to: number;
  insert: string;
}

export type Plan = { ok: true; changes: Change[]; summary: string } | { ok: false; reason: string };

export type Expected = 'allowed' | 'TOKEN_MISSING' | 'TOKEN_CHANGED' | 'TOKEN_DUPLICATE' | 'UNSUPPORTED_MARKDOWN';

export interface Example {
  id: string;
  title: string;
  /** One sentence on what it does. */
  help: string;
  group: 'saves' | 'refused';
  expect: Expected;
  /** Whether it needs a locked part to work on (6.2). */
  needsToken: boolean;
  plan(text: string): Plan;
}

export const SENTENCE = 'Checked in the Roundtrip playground.';
export const TABLE = '| Browser | Result |\n| --- | --- |\n| Firefox | Fails |\n';
export const NO_TOKENS = 'This description has no locked parts.';

/** What may come before a block token's fence on its line for it to be moved out: indentation and quote markers. */
const CONTAINER_PREFIX = /^[ \t>]*$/;

function lineStartOf(text: string, pos: number): number {
  return text.lastIndexOf('\n', pos - 1) + 1;
}

/** The end of the line `pos` is on, before its line break. */
function lineEndOf(text: string, pos: number): number {
  const nl = text.indexOf('\n', pos);
  return nl === -1 ? text.length : nl;
}

/** After the line that `pos` is on, including its line break. */
function afterLine(text: string, pos: number): number {
  const end = lineEndOf(text, pos);
  return end < text.length ? end + 1 : end;
}

/** An insertion at the end of the text that starts a new block. `block` ends with a line break. */
function appendBlock(text: string, block: string): Change {
  const separator = text.trim() === '' || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  return { from: text.length, to: text.length, insert: `${text.trim() === '' ? '' : separator}${block}` };
}

/** A short name for a token in a summary, from its label or the first line of its preview. */
function named(token: FoundToken): string {
  const first = token.text.split('\n')[0]?.trim() ?? '';
  const label = first.length > 40 ? `${first.slice(0, 39)}…` : first;
  return label === '' ? `the locked part ${token.id}` : `the locked part "${label}"`;
}

/**
 * A token's text as it would be written at the top level. A block token inside a list or quote has the
 * container's prefix, as wide as its fence line's, on each following line, and that comes off.
 * Returns null if a following line doesn't start with such a prefix.
 */
function atTopLevel(text: string, token: FoundToken): string | null {
  const raw = text.slice(token.start, token.end);
  if (!token.block) return raw;
  const width = token.start - lineStartOf(text, token.start);
  if (width === 0) return raw;
  const lines = raw.split('\n');
  const out = [lines[0] ?? ''];
  for (const line of lines.slice(1)) {
    if (!CONTAINER_PREFIX.test(line.slice(0, width))) return null;
    out.push(line.slice(width));
  }
  return out.join('\n');
}

/** Removes an inline token, and one space next to it, so no double space or space before punctuation is left. */
function removeInline(text: string, token: FoundToken): Change {
  let from = token.start;
  let to = token.end;
  const before = text[from - 1];
  const after = text[to];
  if (before === ' ' && (after === undefined || after === '\n' || after === ' ' || /[.,;:!?)]/.test(after))) from -= 1;
  else if (after === ' ' && (before === undefined || before === '\n')) to += 1;
  return { from, to, insert: '' };
}

/**
 * A block token's own lines. Inside a list or quote, the core library writes a blank line before the
 * token, so that goes too, unless more of the same container follows and would then join the line above.
 */
function blockLines(text: string, token: FoundToken): { from: number; to: number } {
  const lineStart = lineStartOf(text, token.start);
  const to = afterLine(text, token.end);
  const width = token.start - lineStart;
  if (width === 0 || lineStart === 0) return { from: lineStart, to };
  const previousStart = lineStartOf(text, lineStart - 1);
  if (text.slice(previousStart, lineStart - 1).trim() !== '') return { from: lineStart, to };
  const next = text.slice(to, lineEndOf(text, to));
  const continues = next.trim() !== '' && next.length > width && CONTAINER_PREFIX.test(next.slice(0, width));
  return continues ? { from: lineStart, to } : { from: previousStart, to };
}

/** Removes a block token. Its lines go with it when only indentation or quote markers come before it. */
function removeBlock(text: string, token: FoundToken): Change {
  const lineStart = lineStartOf(text, token.start);
  if (CONTAINER_PREFIX.test(text.slice(lineStart, token.start))) return { ...blockLines(text, token), insert: '' };
  return { from: token.start, to: token.end, insert: '' };
}

function addSentence(text: string): Plan {
  return { ok: true, changes: [appendBlock(text, `${SENTENCE}\n`)], summary: 'Added a sentence at the end.' };
}

function moveToken(text: string): Plan {
  const tokens = findTokens(text);
  if (tokens.length === 0) return { ok: false, reason: NO_TOKENS };
  for (const token of tokens) {
    if (!token.block) continue;
    const lineStart = lineStartOf(text, token.start);
    if (!CONTAINER_PREFIX.test(text.slice(lineStart, token.start))) continue;
    const moved = atTopLevel(text, token);
    if (moved === null) continue;
    const lines = blockLines(text, token);
    const inContainer = lineStart < token.start;
    if (text.slice(lines.to).trim() !== '') {
      return {
        ok: true,
        changes: [
          { ...lines, insert: '' },
          appendBlock(text, `${moved}\n`),
        ],
        summary: `Moved ${named(token)} to the end${inContainer ? ', out of its list or quote' : ''}.`,
      };
    }
    // Already the last block: move it to the start instead, if anything comes before it.
    if (text.slice(0, lines.from).trim() === '') continue;
    return {
      ok: true,
      changes: [
        { from: 0, to: 0, insert: `${moved}\n\n` },
        { ...lines, insert: '' },
      ],
      summary: `Moved ${named(token)} to the start.`,
    };
  }
  for (const token of tokens) {
    if (token.block) continue;
    const lineStart = lineStartOf(text, token.start);
    const lineEnd = lineEndOf(text, token.end);
    // The rest of the line, without list, heading or quote markers.
    const rest = `${text.slice(lineStart, token.start)}${text.slice(token.end, lineEnd)}`.replace(/^[\s>*+\-#\d.)]*/, '').trim();
    if (rest === '') continue;
    return {
      ok: true,
      changes: [removeInline(text, token), appendBlock(text, `${text.slice(token.start, token.end)}\n`)],
      summary: `Moved ${named(token)} into a paragraph of its own at the end.`,
    };
  }
  return { ok: false, reason: 'No locked part here can be moved without emptying a list item.' };
}

function removeToken(text: string): Plan {
  const tokens = findTokens(text);
  const token = tokens.find((t) => t.kind === 'image') ?? tokens[0];
  if (!token) return { ok: false, reason: NO_TOKENS };
  return {
    ok: true,
    changes: [token.block ? removeBlock(text, token) : removeInline(text, token)],
    summary: `Removed ${named(token)}, as an agent's rewrite might.`,
  };
}

function changeToken(text: string): Plan {
  const token = findTokens(text)[0];
  if (!token) return { ok: false, reason: NO_TOKENS };
  const raw = text.slice(token.start, token.end);
  let changed: string;
  if (token.block) {
    // The first line of the preview, after the opening fence.
    const first = raw.indexOf('\n');
    const second = first < 0 ? -1 : raw.indexOf('\n', first + 1);
    if (second < 0) return { ok: false, reason: "This locked part's preview is empty." };
    changed = `${raw.slice(0, second)} (edited)${raw.slice(second)}`;
  } else {
    const end = raw.lastIndexOf('](locked:');
    if (end < 0) return { ok: false, reason: "This locked part's label can't be found." };
    changed = `${raw.slice(0, end)} (edited)${raw.slice(end)}`;
  }
  // The change covers the whole token, so the editor's protection lets it through (design 6).
  return { ok: true, changes: [{ from: token.start, to: token.end, insert: changed }], summary: `Changed ${named(token)} by adding " (edited)".` };
}

function copyToken(text: string): Plan {
  const token = findTokens(text)[0];
  if (!token) return { ok: false, reason: NO_TOKENS };
  const copy = atTopLevel(text, token);
  if (copy === null) return { ok: false, reason: "This locked part can't be copied out of its list or quote." };
  return { ok: true, changes: [appendBlock(text, `${copy}\n`)], summary: `Added a copy of ${named(token)} at the end.` };
}

function addTable(text: string): Plan {
  return { ok: true, changes: [appendBlock(text, TABLE)], summary: 'Added a Markdown table at the end.' };
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'add-sentence',
    title: 'Add a sentence',
    help: 'Adds a short paragraph at the end.',
    group: 'saves',
    expect: 'allowed',
    needsToken: false,
    plan: addSentence,
  },
  {
    id: 'move-token',
    title: 'Move a locked part',
    help: 'Moves a locked part to another place, which Jira allows.',
    group: 'saves',
    expect: 'allowed',
    needsToken: true,
    plan: moveToken,
  },
  {
    id: 'remove-token',
    title: 'Remove a locked part',
    help: 'Deletes the image, or else the first locked part, as an agent rewriting the text might.',
    group: 'refused',
    expect: 'TOKEN_MISSING',
    needsToken: true,
    plan: removeToken,
  },
  {
    id: 'change-token',
    title: 'Change a locked part',
    help: 'Edits the text of the first locked part.',
    group: 'refused',
    expect: 'TOKEN_CHANGED',
    needsToken: true,
    plan: changeToken,
  },
  {
    id: 'copy-token',
    title: 'Copy a locked part',
    help: 'Adds a second copy of the first locked part at the end.',
    group: 'refused',
    expect: 'TOKEN_DUPLICATE',
    needsToken: true,
    plan: copyToken,
  },
  {
    id: 'add-table',
    title: 'Add a table',
    help: "Adds a Markdown table, which Roundtrip can't save yet.",
    group: 'refused',
    expect: 'UNSUPPORTED_MARKDOWN',
    needsToken: false,
    plan: addTable,
  },
];

/** The text after a plan's changes, for tests and for checking a plan before it's applied. */
export function applied(text: string, changes: readonly Change[]): string {
  let out = text;
  // From the end, so earlier offsets stay right. At the same offset, the longer change first, so an
  // insertion lands before it, as in CodeMirror.
  for (const change of [...changes].sort((a, b) => b.from - a.from || b.to - a.to)) {
    out = `${out.slice(0, change.from)}${change.insert}${out.slice(change.to)}`;
  }
  return out;
}
