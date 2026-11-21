// Reads pasted JSON (design 5, requirement 5): an ADF document, or what Jira's REST API v3 returns for
// an issue. It only parses and picks out the description. The core library checks the document when
// the page opens it. Nothing here keeps or sends the text.

/** Longer than any Jira description, so a paste this long is refused before it's parsed. */
export const MAX_PASTE_CHARS = 1_000_000;

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,254}-[1-9][0-9]{0,17}$/;

export type Pasted = { ok: true; doc: unknown; issueKey: string | null } | { ok: false; message: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDoc(value: unknown): boolean {
  return isObject(value) && value['type'] === 'doc';
}

export function readPasted(text: string): Pasted {
  if (text.length > MAX_PASTE_CHARS) return { ok: false, message: 'This is too long to be a Jira description.' };
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, message: 'Paste the JSON first.' };
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : '';
    return { ok: false, message: `This isn't JSON.${detail}` };
  }
  if (isDoc(value)) return { ok: true, doc: value, issueKey: null };
  if (isObject(value) && isObject(value['fields']) && 'description' in value['fields']) {
    const description = value['fields']['description'];
    const key = value['key'];
    const issueKey = typeof key === 'string' && ISSUE_KEY.test(key) ? key : null;
    if (description === null) return { ok: true, doc: null, issueKey };
    if (typeof description === 'string') {
      return { ok: false, message: 'This is the REST API v2 format, which is wiki markup. Use /rest/api/3/ in the address.' };
    }
    if (isDoc(description)) return { ok: true, doc: description, issueKey };
  }
  return {
    ok: false,
    message: "There's no ADF document in this. Paste the description's ADF, or the JSON from /rest/api/3/issue/KEY?fields=description.",
  };
}
