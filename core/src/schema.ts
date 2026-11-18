// Where Jira allows a block to sit, from Atlassian's ADF schema (Nov 2026).

const DOC = new Set([
  'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'rule', 'panel', 'table',
  'expand', 'mediaSingle', 'mediaGroup', 'taskList', 'decisionList', 'blockCard', 'embedCard', 'extension',
  'bodiedExtension', 'multiBodiedExtension', 'layoutSection', 'syncBlock', 'bodiedSyncBlock', 'bodiedRule',
]);
const LIST_ITEM = new Set(['paragraph', 'bulletList', 'orderedList', 'taskList', 'mediaSingle', 'codeBlock', 'extension']);
const BLOCKQUOTE = new Set(['paragraph', 'orderedList', 'bulletList', 'codeBlock', 'mediaSingle', 'mediaGroup', 'extension']);

const ALL_KNOWN = new Set([...DOC, ...LIST_ITEM, ...BLOCKQUOTE, 'nestedExpand']);

export type Container = 'doc' | 'listItem' | 'blockquote';

const NAMES: Readonly<Record<Container, string>> = {
  doc: 'the top level of the description',
  listItem: 'a list item',
  blockquote: 'a quote',
};

export function containerName(container: Container): string {
  return NAMES[container];
}

/**
 * May a block of this type sit in this container? A type the library doesn't know is allowed
 * only in the kind of container it came from.
 */
export function allowedIn(type: string, container: Container, origin: Container | null): boolean {
  if (!ALL_KNOWN.has(type)) return origin === container;
  if (container === 'doc') return DOC.has(type);
  if (container === 'listItem') return LIST_ITEM.has(type);
  return BLOCKQUOTE.has(type);
}
