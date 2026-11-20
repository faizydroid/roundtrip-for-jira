// Forge entry points (manifest: functions "dialog", "read-tool" and "update-tool").
// The work is in handlers.ts. This file only connects it to Forge.

// makeResolver is a named import because @forge/resolver is CommonJS, and Node and the bundler
// disagree on what its default import is.
import { makeResolver } from '@forge/resolver';
import { DIALOG_BUDGET, TOOL_BUDGET, systemClock } from './budget.ts';
import { forgeJira } from './forge-jira.ts';
import { consoleLogger, handleLoad, handleReadTool, handleSave, handleUpdateTool, type HandlerDeps } from './handlers.ts';

const dialogDeps: HandlerDeps = { jira: forgeJira, clock: systemClock, budget: DIALOG_BUDGET, log: consoleLogger };
const toolDeps: HandlerDeps = { ...dialogDeps, budget: TOOL_BUDGET };

/** The "Edit as Markdown" dialog's resolver. */
export const dialog = makeResolver({
  load: (request) => handleLoad(dialogDeps, request.context),
  save: (request) => handleSave(dialogDeps, request.context, request.payload),
});

/** The action "read-description-markdown". */
export function readTool(payload: unknown, context: unknown): Promise<object> {
  return handleReadTool(toolDeps, payload, context);
}

/** The action "update-description-markdown". */
export function updateTool(payload: unknown, context: unknown): Promise<object> {
  return handleUpdateTool(toolDeps, payload, context);
}
