// Escaping so CommonMark reads text back as the same characters (design section 5).

const ALWAYS = new Set(['\\', '`', '*', '_', '[', ']', '<', '~', '|']);
const LINE_START = new Set(['#', '>', '-', '+', '=']);
const REFERENCE = /&(?:#[0-9]{1,7};|#[xX][0-9a-fA-F]{1,6};|[A-Za-z][A-Za-z0-9]{0,31};)/y;
const WORD_CHAR = /^[\p{L}\p{N}]$/u;

function startsReference(text: string, index: number): boolean {
  REFERENCE.lastIndex = index;
  return REFERENCE.test(text);
}

function numeric(ch: string): string {
  return `&#${ch.codePointAt(0) ?? 0};`;
}

export interface TextContext {
  /** The text starts a line: the start of a block, or right after a hard break. */
  lineStart: boolean;
  /** The text ends a line: the end of a block, or right before a hard break. */
  lineEnd: boolean;
  /** The text is the last thing in a heading. */
  headingEnd: boolean;
}

/** Escapes plain text (no code mark) for use in Markdown. */
export function escapeText(text: string, context: TextContext): string {
  const chars = Array.from(text);
  const out: string[] = [];
  // Leading digits of an ordered-list marker: "12." or "12)" at the start of a line.
  let markerDot = -1;
  if (context.lineStart) {
    let i = 0;
    while (i < chars.length && i < 9 && /[0-9]/.test(chars[i] as string)) i++;
    if (i > 0 && (chars[i] === '.' || chars[i] === ')')) markerDot = i;
  }
  // A closing sequence of # at the end of a heading: escape its first #.
  let headingHash = -1;
  if (context.headingEnd) {
    let j = chars.length;
    while (j > 0 && chars[j - 1] === '#') j--;
    if (j < chars.length && (j === 0 || chars[j - 1] === ' ' || chars[j - 1] === '\t')) headingHash = j;
  }
  let offset = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] as string;
    const first = i === 0 && context.lineStart;
    const last = i === chars.length - 1;
    if (first && (ch === ' ' || ch === '\t')) out.push(numeric(ch));
    else if (last && context.lineEnd && (ch === ' ' || ch === '\t')) out.push(numeric(ch));
    else if (ch === '_' && i > 0 && !last && WORD_CHAR.test(chars[i - 1] as string) && WORD_CHAR.test(chars[i + 1] as string)) out.push(ch);
    else if (ALWAYS.has(ch)) out.push(`\\${ch}`);
    else if (first && LINE_START.has(ch)) out.push(`\\${ch}`);
    else if (i === markerDot || i === headingHash) out.push(`\\${ch}`);
    else if (ch === '&' && startsReference(text, offset)) out.push('\\&');
    else if (ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v' || ch === '\u007f') out.push(numeric(ch));
    else if (ch !== '\t' && ch.length === 1 && ch.charCodeAt(0) < 0x20 && ch.charCodeAt(0) !== 0) out.push(numeric(ch));
    else out.push(ch);
    offset += ch.length;
  }
  return out.join('');
}

/** A code span for text with the code mark. */
export function codeSpan(text: string): string {
  let longest = 0;
  let run = 0;
  for (const ch of text) {
    run = ch === '`' ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  const fence = '`'.repeat(longest + 1);
  const allSpaces = /^ +$/.test(text);
  const pad = text.startsWith('`') || text.endsWith('`') || (!allSpaces && text.startsWith(' ') && text.endsWith(' '));
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function escapeReferences(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === '&' && startsReference(text, i)) out += '\\&';
    else out += ch;
  }
  return out;
}

/** A link destination, in plain or <...> form. */
export function linkDestination(href: string): string {
  const needsAngle = href === '' || href.startsWith('<') || /[\u0000-\u0020\u007f<>]/.test(href);
  if (needsAngle) {
    return `<${escapeReferences(href.replace(/[\\<>]/g, (c) => `\\${c}`))}>`;
  }
  return escapeReferences(href.replace(/[\\()]/g, (c) => `\\${c}`));
}

export function linkTitle(title: string): string {
  return `"${escapeReferences(title.replace(/[\\"]/g, (c) => `\\${c}`))}"`;
}

/** Info string of a fenced code block. */
export function infoString(language: string): string {
  return escapeReferences(language.replace(/\\/g, '\\\\'));
}
