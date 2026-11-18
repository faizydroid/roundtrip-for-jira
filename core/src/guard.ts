// The guard: checks an edit and returns a verdict (design section 9).

import { buildPlain, buildReconciled, type BuildContext, type TokenEntry } from './build.ts';
import { lineDiff, matchPairs, type DiffLine } from './diff.ts';
import { canonicalJson, copyJson, isObject, jsonEqual, setOwn } from './json.ts';
import { resolveLimits, type Limits } from './limits.ts';
import { contentOf, marksOf, typeOf, type Doc, type Node } from './model.ts';
import { positionOf, readMarkdown, type Problem, type TokenUse } from './parse.ts';
import { renderDocument, type Rendered } from './render.ts';

export type Reason = Problem;

export interface Stats {
  blocksKept: number;
  blocksChanged: number;
  blocksAdded: number;
  blocksRemoved: number;
  lockedKept: number;
}

export type Verdict =
  | { status: 'allowed'; document: Doc; markdown: string; diff: DiffLine[]; stats: Stats }
  | { status: 'no-change'; stats: Stats }
  | { status: 'refused'; reasons: Reason[]; diff?: DiffLine[] };

export interface CheckOptions {
  limits?: Partial<Limits>;
}

const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

function describe(entry: TokenEntry): string {
  const label = entry.block ? (entry.text.split('\n')[0] ?? '').trim() : entry.text;
  const shown = label.length > 60 ? `${label.slice(0, 57)}...` : label;
  return shown ? `the ${entry.kind} "${shown}" (token ${entry.id})` : `the ${entry.kind} (token ${entry.id})`;
}

function at(use: TokenUse): { line: number; column: number } {
  return { line: use.position.line, column: use.position.column };
}

/** Token checks (requirement 5.1–5.5). */
export function tokenProblems(rendered: Rendered, uses: readonly TokenUse[]): Problem[] {
  const problems: Problem[] = [];
  const seen = new Map<string, number>();
  for (const use of uses) {
    const entry = rendered.table.get(use.id);
    if (!entry) {
      problems.push({
        code: 'TOKEN_UNKNOWN',
        message: `"locked:${use.id}" doesn't match any locked part of this description. Remove it; locked parts can't be created in Markdown.`,
        tokenId: use.id,
        ...at(use),
      });
      continue;
    }
    const count = (seen.get(use.id) ?? 0) + 1;
    seen.set(use.id, count);
    if (count > 1) {
      problems.push({
        code: 'TOKEN_DUPLICATE',
        message: `${describe(entry)} appears more than once. Keep only one copy of the token.`,
        tokenId: use.id,
        ...at(use),
      });
    }
    if (entry.block !== use.block) {
      problems.push({
        code: 'TOKEN_MALFORMED',
        message: `${describe(entry)} is written as ${use.block ? 'a block' : 'inline text'}, but it is ${entry.block ? 'a block' : 'inline'}. Copy the token back exactly as it was.`,
        tokenId: use.id,
        ...at(use),
      });
    } else if (use.text !== entry.text || use.formattedLabel || use.extraInfo) {
      problems.push({
        code: 'TOKEN_CHANGED',
        message: `${describe(entry)} was changed. Locked parts can't be edited in Markdown; put the token back exactly as it was, or edit that part in Jira's editor.`,
        tokenId: use.id,
        ...at(use),
      });
    }
    if (use.formatted) {
      problems.push({
        code: 'TOKEN_FORMATTED',
        message: `Bold, italic, strikethrough or a link can't apply to ${describe(entry)}. Move the formatting so it doesn't cover the token.`,
        tokenId: use.id,
        ...at(use),
      });
    }
  }
  const lines = new Map(rendered.locked.map((info) => [info.id, info]));
  for (const entry of rendered.table.values()) {
    if (seen.has(entry.id)) continue;
    const info = lines.get(entry.id);
    problems.push({
      code: 'TOKEN_MISSING',
      message: `The edit removes ${describe(entry)}${info ? ` (line ${info.line} of the original)` : ''}. Put the token back, or remove that part in Jira's editor.`,
      tokenId: entry.id,
      ...(info ? { line: info.line, column: 1 } : {}),
    });
  }
  return problems;
}

function schemeOf(href: string): string | null {
  const cleaned = href.replace(/[\u0000-\u0020\u007f]/g, '');
  const match = /^([A-Za-z][A-Za-z0-9+.-]{0,31}):/.exec(cleaned);
  return match ? (match[1] as string).toLowerCase() : null;
}

function collectHrefs(nodes: readonly Node[], out: Set<string>): void {
  for (const node of nodes) {
    for (const mark of marksOf(node)) {
      if (mark['type'] === 'link' && isObject(mark['attrs']) && typeof mark['attrs']['href'] === 'string') {
        out.add(mark['attrs']['href']);
      }
    }
    collectHrefs(contentOf(node), out);
  }
}

/** Links the edit added or changed must use an allowed scheme (requirement 3.6). */
export function linkProblems(base: Doc, ir: readonly Node[]): Problem[] {
  const known = new Set<string>();
  collectHrefs(base.content, known);
  const problems: Problem[] = [];
  const visit = (nodes: readonly Node[]): void => {
    for (const node of nodes) {
      for (const mark of marksOf(node)) {
        if (mark['type'] !== 'link' || !isObject(mark['attrs'])) continue;
        const href = mark['attrs']['href'];
        if (typeof href !== 'string' || known.has(href)) continue;
        const scheme = schemeOf(href);
        if (scheme !== null && !ALLOWED_SCHEMES.has(scheme)) {
          const p = positionOf(node);
          problems.push({
            code: 'LINK_SCHEME',
            message: `Links starting with "${scheme}:" aren't allowed. Use an http, https, mailto or tel link.`,
            ...(p ? { line: p.line, column: p.column } : {}),
          });
          known.add(href);
        }
      }
      visit(contentOf(node));
    }
  };
  visit(ir);
  return problems;
}

function isAsciiAlphanumeric(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

/** An underscore between two ASCII letters or digits (snake_case) can neither open nor close emphasis. */
function insideWord(text: string, index: number): boolean {
  return index > 0 && index + 1 < text.length && isAsciiAlphanumeric(text.charCodeAt(index - 1)) && isAsciiAlphanumeric(text.charCodeAt(index + 1));
}

/**
 * Counts the `*`, `_` and `~` that a backslash doesn't escape, and refuses an edit with too many, in
 * total or between two blank lines. A run of backslashes escapes the next character only if it is odd.
 * Underscores inside a word are not counted. Code spans and fenced code count, which only over-counts.
 * One linear pass, before the Markdown is read.
 */
export function densityProblem(markdown: string, limits: Limits): Problem | null {
  let total = 0;
  let block = 0;
  let line = 1;
  let blank = true;
  let count = 0;
  let slashes = 0;
  for (let i = 0; i <= markdown.length; i++) {
    const code = i === markdown.length ? 10 : markdown.charCodeAt(i);
    if (code === 10) {
      if (blank) {
        block = 0;
      } else {
        block += count;
        total += count;
        if (block > limits.maxDelimiterCharsPerBlock) {
          return {
            code: 'LIMIT_EXCEEDED',
            message: `Around line ${line}, more than ${limits.maxDelimiterCharsPerBlock} of the characters * _ ~ sit between two blank lines. Split the text up with blank lines, or remove the extra ones.`,
            line,
            column: 1,
          };
        }
      }
      count = 0;
      slashes = 0;
      blank = true;
      line++;
    } else {
      if (code === 92) {
        slashes++;
      } else {
        if (slashes % 2 === 0 && (code === 42 || code === 126 || (code === 95 && !insideWord(markdown, i)))) count++;
        slashes = 0;
      }
      if (code !== 32 && code !== 9) blank = false;
    }
  }
  if (total > limits.maxDelimiterChars) {
    return {
      code: 'LIMIT_EXCEEDED',
      message: `The Markdown has ${total} of the characters * _ ~; the limit is ${limits.maxDelimiterChars}. Remove some, or split the description up.`,
    };
  }
  return null;
}

export interface Analysis {
  rendered: Rendered;
  markdown: string;
  problems: Problem[];
  document: Doc | null;
  plain: Doc | null;
}

/** Shared by the Parser API and the Guard: read the edit against the base document. */
export function analyze(rendered: Rendered, markdownInput: string, limits: Limits, keepUnchanged: boolean): Analysis {
  const markdown = markdownInput.replace(/\r\n?/g, '\n');
  const problems: Problem[] = [];
  if (markdown.length > limits.maxMarkdownChars) {
    problems.push({
      code: 'LIMIT_EXCEEDED',
      message: `The Markdown is ${markdown.length} characters; the limit is ${limits.maxMarkdownChars}.`,
    });
    return { rendered, markdown, problems, document: null, plain: null };
  }
  const dense = densityProblem(markdown, limits);
  if (dense) {
    problems.push(dense);
    return { rendered, markdown, problems, document: null, plain: null };
  }
  const parsed = readMarkdown(markdown, limits.maxDepth);
  problems.push(...parsed.problems);
  if (parsed.problems.some((p) => p.code === 'LIMIT_EXCEEDED')) return { rendered, markdown, problems, document: null, plain: null };
  if (parsed.tokens.length > limits.maxTokens) {
    problems.push({ code: 'LIMIT_EXCEEDED', message: `The Markdown has more than ${limits.maxTokens} tokens.` });
    return { rendered, markdown, problems, document: null, plain: null };
  }
  problems.push(...tokenProblems(rendered, parsed.tokens));
  const ctx: BuildContext = {
    table: rendered.table,
    tokenOfNode: rendered.tokenOfNode,
    limits,
    problems: [],
    formattingLost: [],
  };
  const content = keepUnchanged
    ? buildReconciled(parsed.blocks, rendered.doc.content, rendered.baseIr, ctx)
    : buildPlain(parsed.blocks, ctx);
  problems.push(...ctx.problems);
  for (const ir of ctx.formattingLost) {
    const p = positionOf(ir);
    problems.push({
      code: 'FORMATTING_NOT_KEPT',
      message:
        'This block has formatting Markdown can\'t show (such as bold on a space), and Roundtrip couldn\'t keep it for this edit. Make a smaller edit to this block, or edit it in Jira\'s editor.',
      ...(p ? { line: p.line, column: p.column } : {}),
    });
  }
  problems.push(...linkProblems(rendered.doc, parsed.blocks));
  const plainCtx: BuildContext = { ...ctx, problems: [], formattingLost: [] };
  const plainContent = keepUnchanged ? buildPlain(parsed.blocks, plainCtx) : content;
  return {
    rendered,
    markdown,
    problems,
    document: withContent(rendered.doc, content),
    plain: withContent(rendered.doc, plainContent),
  };
}

function withContent(base: Doc, content: Node[]): Doc {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(base)) if (key !== 'content') setOwn(out, key, copyJson(base[key] ?? null));
  setOwn(out, 'content', content);
  return out as Doc;
}

/** Locked nodes in editable positions, as a multiset of canonical JSON. */
function lockedCounts(doc: Doc, table: Map<string, TokenEntry>): { expected: Map<string, number>; actual: Map<string, number> } {
  const expected = new Map<string, number>();
  const blockKeys = new Set<string>();
  const inlineKeys = new Set<string>();
  for (const entry of table.values()) {
    for (const node of entry.nodes) {
      const k = canonicalJson(node);
      expected.set(k, (expected.get(k) ?? 0) + 1);
      (entry.block ? blockKeys : inlineKeys).add(k);
    }
  }
  const actual = new Map<string, number>();
  const bump = (k: string): void => {
    actual.set(k, (actual.get(k) ?? 0) + 1);
  };
  const visitBlocks = (nodes: readonly Node[]): void => {
    for (const node of nodes) {
      const k = canonicalJson(node);
      if (blockKeys.has(k)) {
        bump(k);
        continue;
      }
      const type = typeOf(node);
      if (type === 'paragraph' || type === 'heading') {
        for (const child of contentOf(node)) {
          const ck = canonicalJson(child);
          if (inlineKeys.has(ck)) bump(ck);
        }
      } else if (type === 'bulletList' || type === 'orderedList' || type === 'listItem' || type === 'blockquote') {
        visitBlocks(contentOf(node));
      }
    }
  };
  visitBlocks(doc.content);
  return { expected, actual };
}

function sameCounts(a: Map<string, number>, b: Map<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

function stats(base: Doc, result: Doc, lockedKept: number): Stats {
  const a = base.content.map((n) => canonicalJson(n));
  const b = result.content.map((n) => canonicalJson(n));
  const pairs = matchPairs(a, b, (x, y) => x === y, 2_000) ?? [];
  let changed = 0;
  const anchors: Array<[number, number]> = [[-1, -1], ...pairs, [a.length, b.length]];
  for (let k = 0; k + 1 < anchors.length; k++) {
    const [i0, j0] = anchors[k] as [number, number];
    const [i1, j1] = anchors[k + 1] as [number, number];
    const removedTypes = base.content.slice(i0 + 1, i1).map((n) => typeOf(n));
    for (const node of result.content.slice(j0 + 1, j1)) {
      const at = removedTypes.indexOf(typeOf(node));
      if (at >= 0) {
        removedTypes.splice(at, 1);
        changed++;
      }
    }
  }
  return {
    blocksKept: pairs.length,
    blocksChanged: changed,
    blocksAdded: b.length - pairs.length - changed,
    blocksRemoved: a.length - pairs.length - changed,
    lockedKept,
  };
}

function refused(reasons: Reason[], diff?: DiffLine[]): Verdict {
  return diff ? { status: 'refused', reasons, diff } : { status: 'refused', reasons };
}

export function checkEdit(input: unknown, options?: CheckOptions): Verdict {
  try {
    return check(input, resolveLimits(options?.limits));
  } catch {
    return refused([{ code: 'INTERNAL_ERROR', message: 'Something went wrong while checking the edit, so nothing was saved.' }]);
  }
}

function check(input: unknown, limits: Limits): Verdict {
  if (!isObject(input) || typeof input['markdown'] !== 'string' || typeof input['baseFingerprint'] !== 'string') {
    return refused([
      {
        code: 'INPUT_INVALID',
        message: 'checkEdit needs { current, markdown, baseFingerprint }, with markdown and baseFingerprint as strings.',
      },
    ]);
  }
  const current = Object.prototype.hasOwnProperty.call(input, 'current') ? input['current'] : null;
  const rendered = renderDocument(current, limits);
  if (!rendered.ok) return refused([rendered.problem]);
  if (rendered.value.fingerprint !== input['baseFingerprint']) {
    return refused([
      {
        code: 'STALE_BASE',
        message: 'The description changed after it was read. Read it again and redo the edit on the new version.',
      },
    ]);
  }
  const analysis = analyze(rendered.value, input['markdown'], limits, true);
  const editDiff = lineDiff(rendered.value.markdown, analysis.markdown, limits.maxBlockDiffCost);
  if (analysis.problems.length > 0 || !analysis.document || !analysis.plain) return refused(analysis.problems, editDiff);
  const document = analysis.document;
  const s = stats(rendered.value.doc, document, rendered.value.table.size);

  // Nothing to save: the edit reads as the description that is already there.
  if (jsonEqual(document, rendered.value.doc)) return { status: 'no-change', stats: s };

  // Requirement 7.7. Checked before the renders below, which are the expensive part.
  const size = JSON.stringify(document).length;
  if (size > limits.maxResultChars) {
    return refused(
      [
        {
          code: 'TOO_LARGE',
          message: `The new description is ${size} characters of Jira's format; the limit is ${limits.maxResultChars}. Shorten it.`,
        },
      ],
      editDiff,
    );
  }

  // Requirement 5.8: every locked node exactly once, as the same JSON.
  const counts = lockedCounts(document, rendered.value.table);
  if (!sameCounts(counts.expected, counts.actual)) {
    return refused(
      [{ code: 'INTERNAL_CHECK_FAILED', message: 'A locked part would not be saved exactly once, so the save was refused. This is a bug in Roundtrip.' }],
      editDiff,
    );
  }
  // Requirement 6.6: the result reads as the edit.
  const resultRender = renderDocument(document, { ...limits, maxAdfChars: Number.MAX_SAFE_INTEGER });
  const plainRender = renderDocument(analysis.plain, { ...limits, maxAdfChars: Number.MAX_SAFE_INTEGER });
  if (!resultRender.ok || !plainRender.ok || resultRender.value.markdown !== plainRender.value.markdown) {
    return refused(
      [{ code: 'INTERNAL_CHECK_FAILED', message: 'The result would not read exactly as the edit, so the save was refused. This is a bug in Roundtrip.' }],
      editDiff,
    );
  }
  return {
    status: 'allowed',
    document,
    markdown: resultRender.value.markdown,
    diff: lineDiff(rendered.value.markdown, resultRender.value.markdown, limits.maxBlockDiffCost),
    stats: s,
  };
}
