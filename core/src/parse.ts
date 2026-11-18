// Markdown to the intermediate tree (IR): ADF-shaped nodes plus token placeholders,
// and a problem for everything outside the subset (design section 7).

import type { Nodes, PhrasingContent, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item';
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough';
import { gfmTable } from 'micromark-extension-gfm-table';
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item';
import { markSetKey, sortMarks } from './inline.ts';
import type { JsonObject } from './json.ts';
import type { Mark, Node } from './model.ts';

export interface Position {
  line: number;
  column: number;
  start: number;
  end: number;
}

export interface Problem {
  code: string;
  message: string;
  line?: number;
  column?: number;
  tokenId?: string;
}

/** A token as written in the Markdown. */
export interface TokenUse {
  id: string;
  kind: string;
  block: boolean;
  /** The label (inline) or preview (block), as read. */
  text: string;
  /** The link text contained formatting, so it can't equal a plain label. */
  formattedLabel: boolean;
  /** Bold, italic, strikethrough or a link was applied to the token. */
  formatted: boolean;
  /** The block token's info string had more than the ID. */
  extraInfo: boolean;
  position: Position;
}

export interface ParsedMarkdown {
  blocks: Node[];
  tokens: TokenUse[];
  problems: Problem[];
}

const TOKEN_ADDRESS = /^locked:([a-z][a-z0-9-]{0,31})\/([1-9][0-9]{0,5})$/;
const BR = /^<br\s*\/?>$/i;
const BR_LINE = /^[ \t]*<br\s*\/?>[ \t]*$/i;

const positions = new WeakMap<object, Position>();

export function positionOf(node: object): Position | undefined {
  return positions.get(node);
}

function setPosition(target: object, source: Nodes): void {
  const p = source.position;
  if (p) {
    positions.set(target, {
      line: p.start.line,
      column: p.start.column,
      start: p.start.offset ?? 0,
      end: p.end.offset ?? 0,
    });
  }
}

/** The IR placeholder for a token. Only `type`, `id` and `block` are enumerable, so they form its key. */
export function tokenPlaceholder(id: string, block: boolean): Node {
  return { type: '$token', id, block };
}

export function isPlaceholder(node: Node): boolean {
  return node['type'] === '$token';
}

function treeDepth(root: Nodes): number {
  let max = 0;
  const stack: Array<[Nodes, number]> = [[root, 0]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [Nodes, number];
    if (depth > max) max = depth;
    if ('children' in node) for (const child of node.children) stack.push([child as Nodes, depth + 1]);
  }
  return max;
}

export function readMarkdown(markdown: string, maxDepth: number): ParsedMarkdown {
  const source = markdown.replace(/\r\n?/g, '\n');
  const tree = fromMarkdown(source, {
    extensions: [gfmStrikethrough({ singleTilde: false }), gfmTable(), gfmTaskListItem()],
    mdastExtensions: [gfmStrikethroughFromMarkdown(), gfmTableFromMarkdown(), gfmTaskListItemFromMarkdown()],
  });
  const out: ParsedMarkdown = { blocks: [], tokens: [], problems: [] };
  if (treeDepth(tree) > maxDepth * 3) {
    out.problems.push({ code: 'LIMIT_EXCEEDED', message: `The Markdown is nested more than ${maxDepth} levels deep.` });
    return out;
  }
  out.blocks = flow(tree.children, out);
  return out;
}

function at(node: Nodes): { line?: number; column?: number } {
  const p = node.position;
  return p ? { line: p.start.line, column: p.start.column } : {};
}

function problem(out: ParsedMarkdown, node: Nodes, code: string, message: string): void {
  out.problems.push({ code, message, ...at(node) });
}

function emptyParagraph(): Node {
  return { type: 'paragraph', content: [] };
}

function flow(children: readonly RootContent[], out: ParsedMarkdown): Node[] {
  const blocks: Node[] = [];
  for (const child of children) {
    for (const block of flowNode(child, out)) blocks.push(block);
  }
  return blocks;
}

function flowNode(node: RootContent, out: ParsedMarkdown): Node[] {
  switch (node.type) {
    case 'paragraph': {
      const result: Node = { type: 'paragraph', content: normalizeInline(phrasing(node.children, [], out)) };
      setPosition(result, node);
      return [result];
    }
    case 'heading': {
      const result: Node = {
        type: 'heading',
        attrs: { level: node.depth },
        content: normalizeInline(phrasing(node.children, [], out)),
      };
      setPosition(result, node);
      return [result];
    }
    case 'thematicBreak': {
      const result: Node = { type: 'rule' };
      setPosition(result, node);
      return [result];
    }
    case 'blockquote': {
      const content = flow(node.children, out);
      const result: Node = { type: 'blockquote', content: content.length > 0 ? content : [emptyParagraph()] };
      setPosition(result, node);
      return [result];
    }
    case 'list': {
      const items: Node[] = [];
      for (const item of node.children) {
        if (typeof item.checked === 'boolean') {
          problem(out, item, 'UNSUPPORTED_MARKDOWN', 'Task-list checkboxes can\'t be created in Markdown yet. Add the checklist in Jira\'s editor, or write the item without "[ ]".');
        }
        const content = flow(item.children, out);
        const li: Node = { type: 'listItem', content: content.length > 0 ? content : [emptyParagraph()] };
        setPosition(li, item);
        items.push(li);
      }
      const result: Node = node.ordered
        ? { type: 'orderedList', attrs: { order: node.start ?? 1 }, content: items }
        : { type: 'bulletList', content: items };
      setPosition(result, node);
      return [result];
    }
    case 'code': {
      const lang = node.lang ?? '';
      if (lang.startsWith('locked:')) {
        const match = TOKEN_ADDRESS.exec(lang);
        if (!match) {
          problem(out, node, 'TOKEN_MALFORMED', `"${lang}" looks like a locked block, but its ID isn't valid. Copy the token back exactly as it was.`);
          return [];
        }
        const id = `${match[1]}/${match[2]}`;
        const placeholder = tokenPlaceholder(id, true);
        setPosition(placeholder, node);
        const p = positions.get(placeholder) as Position;
        out.tokens.push({
          id,
          kind: match[1] as string,
          block: true,
          text: node.value,
          formattedLabel: false,
          formatted: false,
          extraInfo: node.meta !== null && node.meta !== undefined && node.meta !== '',
          position: p ?? { line: 0, column: 0, start: 0, end: 0 },
        });
        return [placeholder];
      }
      const attrs: JsonObject = {};
      if (lang !== '') attrs['language'] = node.meta ? `${lang} ${node.meta}` : lang;
      const result: Node = { type: 'codeBlock', content: node.value === '' ? [] : [{ type: 'text', text: node.value }] };
      if (Object.keys(attrs).length > 0) result['attrs'] = attrs;
      setPosition(result, node);
      return [result];
    }
    case 'html': {
      const lines = node.value.split('\n').filter((l) => l.trim() !== '');
      if (lines.length > 0 && lines.every((l) => BR_LINE.test(l))) {
        return lines.map(() => {
          const p = emptyParagraph();
          setPosition(p, node);
          return p;
        });
      }
      problem(out, node, 'UNSUPPORTED_MARKDOWN', 'Raw HTML can\'t be saved. Only <br> is allowed, for a line break or an empty line.');
      return [];
    }
    case 'definition':
      problem(out, node, 'UNSUPPORTED_MARKDOWN', 'Link reference definitions ("[label]: url") aren\'t supported. Write the link inline as [text](url).');
      return [];
    case 'table':
      problem(out, node, 'UNSUPPORTED_MARKDOWN', 'Tables can\'t be created in Markdown yet. Add the table in Jira\'s editor.');
      return [];
    default:
      problem(out, node as Nodes, 'UNSUPPORTED_MARKDOWN', `This Markdown (${(node as Nodes).type}) isn't supported.`);
      return [];
  }
}

function plainLabel(children: readonly PhrasingContent[]): { text: string; formatted: boolean } {
  let text = '';
  let formatted = false;
  for (const child of children) {
    if (child.type === 'text') text += child.value;
    else {
      formatted = true;
      if ('children' in child) {
        const inner = plainLabel(child.children as PhrasingContent[]);
        text += inner.text;
      } else if ('value' in child) text += String(child.value);
    }
  }
  return { text, formatted };
}

function phrasing(children: readonly PhrasingContent[], marks: Mark[], out: ParsedMarkdown): Node[] {
  const nodes: Node[] = [];
  for (const child of children) {
    switch (child.type) {
      case 'text': {
        const text = child.value.replace(/\n/g, ' ');
        if (text !== '') nodes.push(marks.length > 0 ? { type: 'text', text, marks: [...marks] } : { type: 'text', text });
        break;
      }
      case 'emphasis':
        nodes.push(...phrasing(child.children, [...marks, { type: 'em' }], out));
        break;
      case 'strong':
        nodes.push(...phrasing(child.children, [...marks, { type: 'strong' }], out));
        break;
      case 'delete':
        nodes.push(...phrasing(child.children, [...marks, { type: 'strike' }], out));
        break;
      case 'inlineCode': {
        if (marks.some((m) => m['type'] !== 'link')) {
          problem(out, child, 'INVALID_STRUCTURE', 'Jira can\'t make inline code bold, italic or struck through. Remove that formatting around the code.');
        }
        const linkMarks = marks.filter((m) => m['type'] === 'link');
        nodes.push({ type: 'text', text: child.value, marks: [...linkMarks, { type: 'code' }] });
        break;
      }
      case 'link': {
        if (child.url.startsWith('locked:')) {
          const match = TOKEN_ADDRESS.exec(child.url);
          if (!match) {
            problem(out, child, 'TOKEN_MALFORMED', `"${child.url}" looks like a locked part, but its ID isn't valid. Copy the token back exactly as it was.`);
            break;
          }
          const id = `${match[1]}/${match[2]}`;
          const label = plainLabel(child.children);
          const placeholder = tokenPlaceholder(id, false);
          setPosition(placeholder, child);
          out.tokens.push({
            id,
            kind: match[1] as string,
            block: false,
            text: label.text,
            formattedLabel: label.formatted,
            formatted: marks.length > 0,
            extraInfo: child.title !== null && child.title !== undefined,
            position: positions.get(placeholder) ?? { line: 0, column: 0, start: 0, end: 0 },
          });
          nodes.push(placeholder);
          break;
        }
        if (child.children.length === 0) {
          problem(out, child, 'UNSUPPORTED_MARKDOWN', 'A link needs some text: write [text](url).');
          break;
        }
        const linkAttrs: JsonObject = { href: child.url };
        if (child.title !== null && child.title !== undefined) linkAttrs['title'] = child.title;
        const linkMark: Mark = { type: 'link', attrs: linkAttrs };
        const inner = phrasing(child.children, [...marks.filter((m) => m['type'] !== 'link'), linkMark], out);
        for (const n of inner) setPosition(n, child);
        nodes.push(...inner);
        break;
      }
      case 'break':
        nodes.push({ type: 'hardBreak' });
        break;
      case 'html':
        if (BR.test(child.value.trim())) nodes.push({ type: 'hardBreak' });
        else problem(out, child, 'UNSUPPORTED_MARKDOWN', 'Raw HTML can\'t be saved. Only <br> is allowed, for a line break.');
        break;
      case 'image':
      case 'imageReference':
        problem(out, child, 'UNSUPPORTED_MARKDOWN', 'Images can\'t be added in Markdown. Attach the image in Jira\'s editor.');
        break;
      case 'linkReference':
        problem(out, child, 'UNSUPPORTED_MARKDOWN', 'Reference-style links aren\'t supported. Write the link inline as [text](url).');
        break;
      default:
        problem(out, child as Nodes, 'UNSUPPORTED_MARKDOWN', `This Markdown (${(child as Nodes).type}) isn't supported.`);
    }
  }
  return nodes;
}

/** Joins adjacent text with the same marks and sorts marks, so equal Markdown gives equal IR. */
function normalizeInline(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const node of nodes) {
    if (node['type'] === 'text') {
      const marks = sortMarks((node['marks'] as Mark[] | undefined) ?? []);
      const prev = out[out.length - 1];
      if (prev && prev['type'] === 'text' && markSetKey((prev['marks'] as Mark[] | undefined) ?? []) === markSetKey(marks)) {
        prev['text'] = `${prev['text'] as string}${node['text'] as string}`;
        continue;
      }
      const copy: Node = { type: 'text', text: node['text'] as string };
      if (marks.length > 0) copy['marks'] = marks;
      const p = positions.get(node);
      if (p) positions.set(copy, p);
      out.push(copy);
    } else {
      out.push(node);
    }
  }
  return out;
}
