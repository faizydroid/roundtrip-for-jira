// Labels and read-only previews for locked nodes (design section 4).

import { attr, contentOf, textOf, typeOf, type Node } from './model.ts';

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** One line for a label: control characters become spaces, runs of whitespace one space. */
export function oneLine(text: string): string {
  return text.replace(CONTROL, ' ').replace(/\s+/gu, ' ').trim();
}

/** The whole text of a locked run, kept as written apart from control characters. */
export function runLabel(text: string): string {
  return text.replace(CONTROL, ' ');
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function dateLabel(timestamp: unknown): string {
  const ms = typeof timestamp === 'number' ? timestamp : typeof timestamp === 'string' ? Number(timestamp) : NaN;
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return str(timestamp) || 'date';
  return new Date(ms).toISOString().slice(0, 10);
}

/** Label of a locked inline node (not a text run). */
export function inlineLabel(node: Node): string {
  switch (typeOf(node)) {
    case 'mention':
      return oneLine(str(attr(node, 'text'))) || '@user';
    case 'emoji':
      return oneLine(str(attr(node, 'shortName'))) || oneLine(str(attr(node, 'text'))) || 'emoji';
    case 'status':
      return oneLine(str(attr(node, 'text'))) || 'status';
    case 'date':
      return dateLabel(attr(node, 'timestamp'));
    case 'inlineCard':
      return oneLine(str(attr(node, 'url'))) || 'smart link';
    case 'mediaInline':
      return oneLine(str(attr(node, 'alt'))) || 'file';
    case 'placeholder':
      return oneLine(str(attr(node, 'text'))) || 'placeholder';
    case 'inlineExtension':
      return oneLine(str(attr(node, 'extensionKey'))) || 'extension';
    case 'hardBreak':
      return 'line break';
    default:
      return oneLine(typeOf(node)) || 'node';
  }
}

/** Plain text of inline content, with hard breaks as new lines. */
function inlinePlain(nodes: Node[]): string {
  let out = '';
  for (const node of nodes) {
    const type = typeOf(node);
    if (type === 'text') out += textOf(node);
    else if (type === 'hardBreak') out += '\n';
    else if (type === 'mention' || type === 'emoji' || type === 'status' || type === 'date' || type === 'inlineCard')
      out += inlineLabel(node);
    else if (type === 'mediaInline') out += inlineLabel(node);
    else out += inlinePlain(contentOf(node));
  }
  return out;
}

function mediaLabel(media: Node | undefined): string {
  if (!media) return 'image';
  const alt = oneLine(str(attr(media, 'alt')));
  if (alt) return alt;
  if (attr(media, 'type') === 'external') return oneLine(str(attr(media, 'url'))) || 'image';
  return 'image';
}

function blockLines(node: Node, out: string[], indent: string): void {
  const type = typeOf(node);
  const children = contentOf(node);
  switch (type) {
    case 'paragraph':
    case 'heading':
    case 'decisionItem':
    case 'caption':
      for (const line of inlinePlain(children).split('\n')) out.push(indent + line);
      return;
    case 'codeBlock':
      for (const line of children.map((c) => textOf(c)).join('').split('\n')) out.push(indent + line);
      return;
    case 'rule':
      out.push(`${indent}---`);
      return;
    case 'bulletList':
    case 'orderedList':
    case 'decisionList':
      for (const item of children) itemLines(item, out, indent, '- ');
      return;
    case 'taskList':
      for (const item of children) {
        if (typeOf(item) === 'taskList') blockLines(item, out, `${indent}  `);
        else itemLines(item, out, indent, attr(item, 'state') === 'DONE' ? '[x] ' : '[ ] ');
      }
      return;
    case 'blockquote': {
      const inner: string[] = [];
      for (const child of children) blockLines(child, inner, '');
      for (const line of inner) out.push(`${indent}> ${line}`);
      return;
    }
    case 'table':
      for (const row of children) {
        const cells = contentOf(row).map((cell) => {
          const lines: string[] = [];
          for (const child of contentOf(cell)) blockLines(child, lines, '');
          return lines.map((l) => l.trim()).filter((l) => l !== '').join(' ');
        });
        out.push(indent + cells.join(' | '));
      }
      return;
    case 'mediaSingle': {
      out.push(indent + mediaLabel(children.find((c) => typeOf(c) === 'media')));
      const caption = children.find((c) => typeOf(c) === 'caption');
      if (caption) out.push(`${indent}caption: ${oneLine(inlinePlain(contentOf(caption)))}`);
      return;
    }
    case 'mediaGroup':
      for (const media of children) out.push(indent + (oneLine(str(attr(media, 'alt'))) || 'file'));
      return;
    case 'expand':
    case 'nestedExpand': {
      const title = oneLine(str(attr(node, 'title')));
      out.push(indent + (title ? `expand: ${title}` : 'expand'));
      for (const child of children) blockLines(child, out, indent);
      return;
    }
    case 'panel':
      out.push(`${indent}${oneLine(str(attr(node, 'panelType'))) || 'info'} panel`);
      for (const child of children) blockLines(child, out, indent);
      return;
    case 'blockCard':
    case 'embedCard':
      out.push(indent + (oneLine(str(attr(node, 'url'))) || 'smart link'));
      return;
    case 'extension':
    case 'bodiedExtension':
    case 'multiBodiedExtension':
      out.push(indent + (oneLine(str(attr(node, 'extensionKey'))) || 'extension'));
      for (const child of children) blockLines(child, out, indent);
      return;
    default:
      for (const child of children) blockLines(child, out, indent);
  }
}

function itemLines(item: Node, out: string[], indent: string, bullet: string): void {
  const inner: string[] = [];
  const children = contentOf(item);
  if (typeOf(item) === 'taskItem' || typeOf(item) === 'decisionItem') {
    for (const line of inlinePlain(children).split('\n')) inner.push(line);
  } else {
    for (const child of children) blockLines(child, inner, '');
  }
  if (inner.length === 0) inner.push('');
  out.push(indent + bullet + (inner[0] as string));
  for (const line of inner.slice(1)) out.push(`${indent}  ${line}`);
}

/** The read-only preview inside a block token. */
export function blockPreview(node: Node): string {
  const lines: string[] = [];
  const type = typeOf(node);
  const known = new Set([
    'paragraph', 'heading', 'codeBlock', 'rule', 'bulletList', 'orderedList', 'decisionList', 'taskList',
    'blockquote', 'table', 'mediaSingle', 'mediaGroup', 'expand', 'nestedExpand', 'panel', 'blockCard',
    'embedCard', 'extension', 'bodiedExtension', 'multiBodiedExtension', 'layoutSection', 'syncBlock',
    'bodiedSyncBlock',
  ]);
  if (!known.has(type)) lines.push(oneLine(type) || 'block');
  blockLines(node, lines, '');
  return lines
    .map((line) => line.replace(/\t/g, '  ').replace(CONTROL, ' ').trimEnd())
    .join('\n');
}
