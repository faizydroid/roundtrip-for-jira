// Chips and cards: how the editor shows tokens (design 5.2, requirement 12.1).

import { RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { tokenField, type TokenRange } from './tokens.ts';

/** Turns chips and cards on or off (the "Show tokens as text" switch, requirement 12.3). */
export const setChipsShown = StateEffect.define<boolean>();

export const chipsShown = StateField.define<boolean>({
  create: () => true,
  update: (value, tr) => {
    for (const effect of tr.effects) if (effect.is(setChipsShown)) return effect.value;
    return value;
  },
});

const KIND_NAMES: Readonly<Record<string, string>> = {
  mention: 'Mention',
  emoji: 'Emoji',
  status: 'Status',
  date: 'Date',
  card: 'Smart link',
  file: 'File',
  image: 'Image',
  files: 'Files',
  panel: 'Panel',
  expand: 'Expand',
  table: 'Table',
  tasks: 'Task list',
  decisions: 'Decisions',
  embed: 'Embed',
  extension: 'Extension',
  layout: 'Layout',
  sync: 'Synced block',
  underline: 'Underlined text',
  color: 'Colored text',
  highlight: 'Highlighted text',
  sub: 'Subscript',
  sup: 'Superscript',
  comment: 'Commented text',
  format: 'Formatted text',
  placeholder: 'Placeholder',
  paragraph: 'Paragraph',
  heading: 'Heading',
  list: 'List',
  quote: 'Quote',
  code: 'Code block',
  rule: 'Rule',
  node: 'Content',
  block: 'Content',
};

/** "Mention", "Image", or the kind itself for one the editor doesn't know. */
export function kindName(kind: string): string {
  return KIND_NAMES[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);
}

const ICONS: Readonly<Record<string, string>> = {
  mention: '@',
  emoji: '☺',
  status: '●',
  date: '▦',
  card: '↗',
  file: '▤',
  image: '▣',
  files: '▤',
  panel: 'ⓘ',
  expand: '▸',
  table: '▦',
  tasks: '☑',
  decisions: '✓',
  embed: '↗',
};

/** The words a screen reader says for a token: "Locked image: login-error.png". */
export function tokenLabel(token: TokenRange): string {
  const label = token.label.trim();
  return label === '' ? `Locked ${kindName(token.kind).toLowerCase()}` : `Locked ${kindName(token.kind).toLowerCase()}: ${label}`;
}

function lock(): HTMLElement {
  const span = document.createElement('span');
  span.className = 'rt-lock';
  span.setAttribute('aria-hidden', 'true');
  return span;
}

class ChipWidget extends WidgetType {
  readonly token: TokenRange;
  constructor(token: TokenRange) {
    super();
    this.token = token;
  }
  override eq(other: ChipWidget): boolean {
    return other.token.id === this.token.id && other.token.label === this.token.label && other.token.kind === this.token.kind;
  }
  toDOM(): HTMLElement {
    const chip = document.createElement('span');
    chip.className = `rt-chip rt-kind-${this.token.kind}`;
    chip.setAttribute('role', 'img');
    chip.setAttribute('aria-label', tokenLabel(this.token));
    chip.title = `${tokenLabel(this.token)} (${this.token.id}). Locked parts can be moved, but not changed.`;
    const shown = this.token.label.trim() === '' ? kindName(this.token.kind) : this.token.label;
    const symbol = ICONS[this.token.kind] ?? '◆';
    // A mention's label already starts with "@", so it needs no icon.
    if (!shown.startsWith(symbol)) {
      const icon = document.createElement('span');
      icon.className = 'rt-chip-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = symbol;
      chip.append(icon);
    }
    const text = document.createElement('span');
    text.className = 'rt-chip-label';
    text.textContent = shown;
    chip.append(text);
    return chip;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

const MAX_CARD_LINES = 3;

class CardWidget extends WidgetType {
  readonly token: TokenRange;
  constructor(token: TokenRange) {
    super();
    this.token = token;
  }
  override eq(other: CardWidget): boolean {
    return (
      other.token.id === this.token.id &&
      other.token.label === this.token.label &&
      other.token.preview.join('\n') === this.token.preview.join('\n')
    );
  }
  toDOM(): HTMLElement {
    const card = document.createElement('div');
    card.className = `rt-card rt-kind-${this.token.kind}`;
    card.setAttribute('role', 'img');
    card.setAttribute('aria-label', tokenLabel(this.token));
    card.title = `${tokenLabel(this.token)} (${this.token.id}). Locked parts can be moved, but not changed.`;
    const head = document.createElement('div');
    head.className = 'rt-card-head';
    const icon = document.createElement('span');
    icon.className = 'rt-chip-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = ICONS[this.token.kind] ?? '◆';
    const kind = document.createElement('span');
    kind.className = 'rt-card-kind';
    kind.textContent = kindName(this.token.kind);
    head.append(icon, kind, lock());
    card.append(head);
    if (this.token.label.trim() !== '') {
      const title = document.createElement('div');
      title.className = 'rt-card-title';
      title.textContent = this.token.label;
      card.append(title);
    }
    const lines = this.token.preview.filter((line) => line.trim() !== '');
    for (const line of lines.slice(0, MAX_CARD_LINES)) {
      const row = document.createElement('div');
      row.className = 'rt-card-line';
      row.textContent = line;
      card.append(row);
    }
    if (lines.length > MAX_CARD_LINES) {
      const more = document.createElement('div');
      more.className = 'rt-card-more';
      const extra = lines.length - MAX_CARD_LINES;
      more.textContent = `and ${extra} more line${extra === 1 ? '' : 's'}`;
      card.append(more);
    }
    return card;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

function buildDecorations(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  if (!state.field(chipsShown)) {
    // Tokens as text: mark them, so they still look locked.
    for (const token of state.field(tokenField)) {
      builder.add(token.from, token.to, Decoration.mark({ class: token.block ? 'rt-token-text rt-token-block-text' : 'rt-token-text' }));
    }
    return builder.finish();
  }
  for (const token of state.field(tokenField)) {
    const widget = token.block ? new CardWidget(token) : new ChipWidget(token);
    builder.add(token.from, token.to, Decoration.replace({ widget, block: false, inclusive: false }));
  }
  return builder.finish();
}

/** Chips and cards, as decorations on the token ranges. */
const decorationField = StateField.define<DecorationSet>({
  create: (state) => buildDecorations(state),
  update: (value, tr) => {
    const switched = tr.effects.some((effect) => effect.is(setChipsShown));
    if (tr.docChanged || switched || tr.startState.field(tokenField) !== tr.state.field(tokenField)) return buildDecorations(tr.state);
    return value;
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    // The cursor skips over a token, and Backspace and Delete next to one remove it whole.
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

export function tokenWidgets(): Extension {
  return [chipsShown, decorationField];
}
