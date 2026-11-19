// Looks for someone else's change to the description at the moment of a save (design 4.7, requirement 7.3).
// Jira has no conditional update, so this finds an overwritten change afterwards. It can't prevent one.

import type { Change } from './jira.ts';

/** Clocks can differ a little, so the window starts a second before the fresh read. */
const MARGIN_MS = 1_000;

/**
 * The description changes made at or after `since` (Jira's clock at the fresh read), apart from the
 * app's own write: the latest one by the current user. If the user is unknown, the latest one overall.
 */
export function otherChanges(changes: readonly Change[], since: number, accountId: string | null): Change[] {
  const recent = changes.filter((change) => change.fields.includes('description') && change.created >= since - MARGIN_MS);
  let own = -1;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (accountId === null || (recent[i] as Change).accountId === accountId) {
      own = i;
      break;
    }
  }
  return recent.filter((_, i) => i !== own);
}

function when(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function describeChange(change: Change): string {
  const who = change.authorName.trim() === '' ? 'Someone else' : change.authorName.trim();
  return `${who} also changed the description at ${when(change.created)}, at about the same time as this save. If their change was overwritten, it's in the issue's history.`;
}
