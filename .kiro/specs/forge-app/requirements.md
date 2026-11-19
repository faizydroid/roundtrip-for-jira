# Requirements: Roundtrip for Jira, the Forge app

## Introduction

The Forge app puts the core library to work inside Jira Cloud, in three ways:

- **"Edit as Markdown"**, an item in the issue's ••• menu. It opens the description in an editor that shows locked parts as protected chips, shows the guard's verdict and the diff as you type, and saves only what the guard allows.
- **Two tools for AI agents**, exposed through one `rovo:mcp` module. One reads a description as Markdown. The other updates it through the guard, with a dry-run option. Custom agents in Rovo Studio can use them, and so can outside MCP clients such as Claude Code or Kiro.
- **A skill and an agent.** The skill (`rovo:skill`) teaches any agent the safe way to use the two tools. The Roundtrip agent (`rovo:agent`) uses the skill, so people can ask for an edit in plain words, see the change, and confirm it.

All three write Jira's own format (ADF) through Jira's REST API, as the user. A save never passes through a lossy converter, and Jira's own permissions and history apply.

This spec covers the app in `app/` and the shared editor in `editor/`, which the playground will reuse. The core library is finished (`.kiro/specs/core/`), and the playground is the next spec.

**Facts this spec relies on** (read Nov 19, 2026):

- `rovo:mcp` is in Preview. It exposes `action` modules as tools, up to 50 per app ([module reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)).
- Outside clients connect to `https://mcp.atlassian.com/forge/<appId>` and sign in with OAuth. This works only after a site admin turns the app's tools on in Atlassian Administration ([tutorial](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/)).
- An action's inputs are strings, integers, numbers or booleans. Its context carries the user's account ID, and Atlassian says never to use inputs for authorization ([action reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/)).
- **A known Preview issue:** when an outside client calls a tool, acting as the user (`asUser()`) can fail unless the user has a consent entry for the app in their connected apps. Atlassian's workaround is to act as the app instead ([tutorial](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/)). My inference, to confirm on the demo site: choosing "Allow access" in the dialog creates that entry.
- Jira's edit-issue endpoint (`PUT /rest/api/3/issue/{key}`) has no conditional update, so it can't refuse a write when the description changed since it was read. It no longer checks screen configuration ([REST reference](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/)).
- `jira:issueAction` opens a dialog from the ••• menu of the new issue view, built in UI Kit or Custom UI ([module reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-action/)).
- Codegeist's "Best app with Atlassian MCP" bonus goes to apps "exposing an MCP server". Its "Best Agents" bonus counts apps "with reusable rovo:skill and rovo:action modules that other agents can invoke as tools" ([Codegeist 2026](https://codegeist2026.devpost.com/)).
- `rovo:skill` is in Preview. A skill is a directory with a SKILL.md that follows the Agent Skills specification, and it may depend on the app's own actions. A Forge Rovo agent uses a skill listed in its `skills` property. Skills add no scopes ([module reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-skill/)). Atlassian's design notes say installed skills also register with Atlassian's Skills Registry for Rovo Chat ([RFC-137-A](https://community.developer.atlassian.com/t/rfc-137-a-forge-module-for-ai-skills/100984)). That part is to confirm on the demo site.
- A `rovo:agent` has a name of up to 30 characters, a prompt, conversation starters, actions and skills ([module reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/)).
- A Custom UI app can allow inline styles with `permissions.content.styles: unsafe-inline` ([content security](https://developer.atlassian.com/platform/forge/add-content-security-and-egress-controls/)). It follows Jira's light or dark theme after calling `view.theme.enable()` ([theming](https://developer.atlassian.com/platform/forge/design-tokens-and-theming/)). From an issue action, `view.refresh()` reloads the issue's data and `view.close()` closes the dialog ([bridge view](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/)).

## Glossary

- **The app:** Roundtrip for Jira, the Forge app in `app/`.
- **The dialog:** what "Edit as Markdown" opens.
- **The editor:** the text editor inside the dialog, from the shared `editor/` package. The playground uses the same one.
- **Chip and card:** how the editor shows an inline token and a block token.
- **The read tool and the update tool:** the two actions the `rovo:mcp` module exposes.
- **The skill:** the app's `rovo:skill`, `edit-jira-description`.
- **The Roundtrip agent:** the app's own `rovo:agent`.
- **Agent:** an AI agent that calls a tool: the Roundtrip agent, a custom agent in Rovo Studio, or an outside MCP client.
- **Version:** a string the app returns with the Markdown. It identifies the issue and the exact description the Markdown was made from: the issue's ID plus the core library's fingerprint.
- **Check:** running the guard without saving. The update tool's dry run is a check.
- **Fresh read:** the read of the description that the app makes right before a check or a save.
- **Save:** writing the guard's document to the description field.
- **Read-back:** reading the description again right after a save.
- **Token, locked part, guard, verdict:** as in the core spec.

## Requirements

### Requirement 1: Packaging and the platform

**User story:** As the owner, I want one Forge app that keeps every rule in product.md, so that any Jira Cloud site can install it and it stays eligible for "Runs on Atlassian".

#### Acceptance criteria

1. THE app SHALL declare one `jira:issueAction` module built with Custom UI, two `action` modules, one `rovo:mcp` module that exposes those two actions, one `rovo:skill` module and one `rovo:agent` module, and no other product modules.
2. THE app SHALL request only the scopes it needs to read and edit an issue's description, to check the user's permission to edit it, and to read the issue's history. The design names them.
3. THE app SHALL declare no external domains, remotes, Connect modules, providers or web triggers, and SHALL store nothing, so that `npx forge eligibility` reports it eligible for Runs on Atlassian.
4. THE app SHALL import the core library from `core/` as a package, and SHALL NOT copy its source.
5. THE app SHALL be TypeScript in strict mode, with every dependency pinned to an exact version.
6. THE app SHALL be named "Roundtrip for Jira", and SHALL show no Atlassian logos.
7. THE app SHALL be built, deployed and installed with the pinned Forge CLI (14.2.0, run as `npx forge`).
8. THE app's only exception to Forge's default content security policy SHALL be inline styles, which the editor needs.

### Requirement 2: Open a description as Markdown

**User story:** As a Jira user, I want to open a task's description as plain Markdown, so that I can edit it as text.

#### Acceptance criteria

1. WHEN a user chooses "Edit as Markdown" in an issue's ••• menu, THE dialog SHALL show the description as Markdown in the editor (Requirement 12).
2. THE dialog SHALL list every locked part with its kind, label and line, and SHALL explain in one sentence that locked parts must stay exactly as written but may be moved.
3. WHEN the description is empty, THE dialog SHALL show an empty editor.
4. IF the user can view the issue but not edit it, THEN THE dialog SHALL show the Markdown read-only, and say why.
5. IF the user hasn't yet allowed the app to act for them, THEN THE dialog SHALL let Forge show its "Allow access" prompt, and SHALL NOT replace that prompt with an error.
6. IF the description can't be read, THEN THE dialog SHALL say why in plain words, and offer to try again.

### Requirement 3: Check and save in the dialog

**User story:** As a Jira user, I want to see exactly what my save will change, and have it refused if it would lose anything, so that I can edit without fear.

#### Acceptance criteria

1. Before it offers to save, THE dialog SHALL show the guard's verdict for the exact text in the editor, with every reason and its line, and the diff. It SHALL offer to save only when that verdict is `allowed`.
2. WHILE the user edits, THE dialog SHALL compute that verdict and diff in the browser with the core library, against the description it loaded, and SHALL update them within 1 second after the user stops typing. This verdict only decides whether to offer saving. Criterion 3.3 decides whether to save.
3. WHEN the user saves, THE Forge function SHALL make a fresh read, run the guard again, and save only if the verdict is `allowed`. IF the description changed after the dialog loaded it, THEN THE dialog SHALL say so, and SHALL NOT save.
4. THE app SHALL save by writing the guard's ADF document to the description field through Jira's REST API as the user, and SHALL send no other field.
5. WHEN a save succeeds, THE dialog SHALL say so, and THE issue view SHALL show the new description without a manual reload.
6. IF a check or save is refused or fails, THEN THE dialog SHALL keep the user's text exactly as typed.
7. THE diff SHALL mark removed and added lines with signs as well as color, and SHALL fold long runs of unchanged lines.
8. THE dialog SHALL be usable with the keyboard alone, and in both of Jira's themes, light and dark.

### Requirement 4: The read tool

**User story:** As an AI agent, I want a description as Markdown with its locked parts, so that I can edit it without breaking them.

#### Acceptance criteria

1. WHEN an agent calls the read tool with an issue key or ID, THE app SHALL return the issue's key and summary, so the agent can confirm it has the right issue. The answer SHALL also include the description as Markdown, its version, and the list of locked parts (ID, kind, label and line).
2. THE answer SHALL state the editing rule in a few lines: keep every token exactly as written, move a token only where Jira allows its kind, and pass the version to the update tool.
3. IF the issue key or ID isn't valid in form, THEN THE tool SHALL refuse it without calling Jira.
4. THE read tool SHALL be declared as read-only (`actionVerb: GET`).

### Requirement 5: The update tool

**User story:** As an AI agent, I want to save an edited description only when nothing is lost, and to preview the result first, so that my edits are safe.

#### Acceptance criteria

1. WHEN an agent calls the update tool with an issue key or ID, the edited Markdown, the version and the dry-run flag, THE app SHALL make a fresh read and run the guard.
2. WHEN the dry-run flag is true, THE tool SHALL return the verdict and the diff, and SHALL NOT write anything.
3. WHEN the dry-run flag is false and the verdict is `allowed`, THE tool SHALL save as in 3.4. It SHALL return the result with the version of the description as Jira stored it, so the agent can edit again.
4. IF the version came from a different issue, or from a description that has since changed, THEN THE tool SHALL refuse and say to read the issue again. This also stops an agent that mixes up two issue keys.
5. THE answer SHALL give:
   - the outcome: saved, would save, no change, refused or error;
   - every reason, with its code, line and column, and a fix in plain words;
   - the counts from the verdict;
   - a diff limited to the changed lines, with up to 2 lines of context around each change.
6. THE update tool SHALL be declared as an action that changes data (`actionVerb: UPDATE`).
7. THE descriptions of both tools SHALL tell agents the order to use them (read, edit, dry run, save) and the rule for tokens.
8. THE dry-run flag SHALL be a required input. IF a call doesn't set it to true or false, THEN THE tool SHALL refuse without reading or writing anything.

### Requirement 6: Acting as the user

**User story:** As a team, I want the app to act with each person's own Jira permissions, so that no person or agent can use it to see or change what they couldn't otherwise.

#### Acceptance criteria

1. THE app SHALL read and write the description as the user who opened the dialog, or whose agent called the tool. Jira then applies that user's permissions, and records the save in the issue's history under that user's name.
2. THE app SHALL take the user's identity only from the Forge context, never from tool inputs.
3. THE app SHALL NOT read or change a description with the app's own identity, so the `asApp()` workaround for the Preview issue is not used.
4. IF a tool call fails because the user hasn't allowed the app to act for them, THEN THE tool SHALL say how to allow it: open "Edit as Markdown" on any issue once, and choose "Allow access".
5. THE app SHALL check every input where it enters (type, length and format) before using it, and SHALL build Jira URLs only with Forge's `route` helper.
6. THE Forge function SHALL run the guard itself before every save, and SHALL NOT trust a verdict computed in the browser.

### Requirement 7: Keep content at save time

**User story:** As a team, I want saves to keep what other people saved and what Jira stores, so that nothing is lost between reading and writing.

#### Acceptance criteria

1. THE app SHALL make its fresh read immediately before writing, so that the gap between the guard's check and the write is as short as the platform allows.
2. AFTER a save, THE app SHALL make a read-back and compare it with what it sent. IF they differ in anything other than attributes Jira adds, such as a `localId`, THEN THE app SHALL say what differs, and that the save happened. The design lists the attributes Jira adds, as measured on the demo site.
3. AFTER a save, THE app SHALL check the issue's history for a change to the description that someone else saved between its fresh read and its own write. IF it finds one, THEN THE app SHALL say who made it, and that their version is in the issue's history. Jira has no conditional update, so the app can detect this but not prevent it.
4. THE app SHALL never retry a save on its own.
5. IF the app can't tell whether a write reached Jira, such as after a timeout or a lost connection, THEN THE app SHALL say so, and tell the user to look at the issue before trying again.

### Requirement 8: Errors and limits

**User story:** As a user or an agent, I want clear answers when something goes wrong, so that I know what to do next.

#### Acceptance criteria

1. IF Jira answers that the issue doesn't exist or the user can't see it, THEN THE app SHALL say the issue wasn't found or isn't visible, without saying which.
2. IF Jira rejects a save, for example because the content is invalid or the description is too long, THEN THE app SHALL show Jira's reason in plain words, and keep the user's text.
3. IF Jira asks the app to slow down (HTTP 429) or is unavailable (HTTP 5xx) during a read, THEN THE app SHALL retry once when Jira's requested delay fits the time limit, and otherwise say to try again later.
4. THE app SHALL answer within 20 seconds in the dialog, where Forge's limit is 25, and within 50 seconds for a tool, where the limit is 55. Where Jira is too slow, it SHALL return a clear error before the platform's limit.
5. THE app SHALL keep every request and answer within Forge's payload limits: 500 KB per request and 5 MB per answer.
6. IF an input is over one of the core library's limits (size, nesting, tokens or emphasis characters), THEN THE app SHALL pass on the library's refusal and its message.

### Requirement 9: Privacy

**User story:** As a site admin, I want the app to keep our content inside Atlassian and out of logs, so that we can approve it.

#### Acceptance criteria

1. THE app SHALL NOT write descriptions, Markdown, ADF, issue keys or IDs, user names, account IDs or tool inputs to its logs. It MAY log the operation, the outcome code and the duration.
2. THE app SHALL keep no copy of a description after a request ends.
3. THE app SHALL send nothing outside Atlassian (criterion 1.3).

### Requirement 10: Tests and checks

**User story:** As the owner, I want the app tested against Jira's real behavior, so that the claims in the video are true.

#### Acceptance criteria

1. THE app's logic SHALL be tested offline against a fake Jira API, covering each outcome in Requirements 3, 5, 7 and 8:
   - allowed, no change and refused;
   - a stale version, and a version from another issue;
   - a read-back that differs, and another person's change found in the history;
   - no permission, not found, and missing consent;
   - HTTP 429 and 5xx, a slow Jira, and a write whose result is unknown.
2. THE manifest SHALL pass `npx forge lint`, and THE deployed app SHALL pass `npx forge eligibility`.
3. THE spec's last task SHALL run these checks on the owner's Forge demo site, and record their results in `docs/checks/`:
   - **The #311 case:** an image inside a list item survives an edit through the dialog and through the update tool, and the issue keeps its attachment.
   - **A lossy edit:** an edit that would drop a locked part is refused, and nothing is written.
   - **A stale edit:** a stale version is refused.
   - **What Jira changes:** anything Jira changes between the document sent and the read-back.
   - **Agents:** both tools work from a custom agent in Rovo Studio, and from one outside MCP client.
   - **The Roundtrip agent:** a request in plain words leads to a dry run, a diff, a question to the user, and a save only after the user confirms.
   - **The skill:** where Rovo lists it (the Roundtrip agent, Rovo Chat, Rovo Studio), and whether an outside agent such as Kiro can follow it with the MCP tools.
   - **The editor:** chips and cards in both themes, a token that can't be changed from the keyboard, and typing speed in a description near Jira's size limit.
   - **Timing:** how long the dialog takes to open, a check takes and a save takes, cold and warm.

### Requirement 11: Delivery for Codegeist

**User story:** As the owner, I want judges to install and try the app without help, so that it is judged on what it does.

#### Acceptance criteria

1. THE README SHALL explain in numbered steps how to:
   - install the app;
   - use "Edit as Markdown";
   - ask the Roundtrip agent for an edit;
   - add the tools to a Rovo Studio agent;
   - turn the tools on for an outside MCP client, connect one, and give it the skill.
2. THE README SHALL say what was tested and how, link to the check records, and claim nothing more.

### Requirement 12: The editor

**User story:** As a Jira user, I want locked parts shown clearly and protected while I type, so that I can't break them by accident.

#### Acceptance criteria

1. THE editor SHALL show each inline token as a chip and each block token as a card, with its kind and label, in place of the token's text.
2. THE editor SHALL NOT let the user change the text inside a token. The user SHALL still be able to delete, cut, paste or undo a whole token, and the guard decides whether the result can be saved.
3. THE editor SHALL let the user switch between chips and the tokens' plain text, so the Markdown underneath can always be seen.
4. THE editor SHALL show line numbers, highlight Markdown syntax, and mark each problem from the verdict at its line, with its message.
5. WHEN the user selects a problem or a locked part in the dialog's lists, THE editor SHALL move the cursor to it.
6. THE editor SHALL follow the host's theme: Jira's light or dark theme in the dialog, and the system's setting in the playground.
7. THE editor SHALL be usable with the keyboard alone, and the Tab key SHALL move the focus out of it instead of typing a tab.
8. THE dialog and the playground SHALL import the same editor package, `editor/`, and SHALL NOT copy it.
9. How the editor recognizes tokens SHALL only affect how text is shown and protected. The core library's guard SHALL decide every verdict.

### Requirement 13: The skill and the Roundtrip agent

**User story:** As a Rovo user, I want an agent that knows how to edit a description safely, so that I can ask for a change in plain words and see it before it's saved.

#### Acceptance criteria

1. THE app SHALL include one skill, `edit-jira-description`, whose SKILL.md follows the Agent Skills specification and depends only on the two tools.
2. THE skill SHALL teach:
   - the order: read, edit, dry run, show the diff, ask, save;
   - the token rules, with examples;
   - what each refusal code means, and how to fix the edit;
   - when to stop and send the user to Jira's editor, such as when the request needs a locked part changed or removed.
3. THE app SHALL include one Rovo agent, named "Roundtrip", that uses the skill and the two tools, with conversation starters for common edits.
4. THE Roundtrip agent SHALL show the user the dry run's diff, and SHALL save only after the user confirms.
5. THE Roundtrip agent SHALL report a save only when the update tool's outcome is `saved`.
6. THE SKILL.md SHALL be public in the repo under its MIT license, so that outside agents can use it with the MCP tools. Kiro's copy SHALL be in `.kiro/skills/`, and a test SHALL fail if the two differ.
7. THE skill and the agent SHALL add no scopes beyond the tools' scopes.

## Not in this spec

- **Out of scope for the product (product.md):** comments, other fields, Confluence, a CLI, a VS Code extension, the app's own OAuth, and a full Jira client.
- **Later work:**
  - the playground (next spec);
  - the production deployment and the installation link (owner steps, Dec 15);
  - a Marketplace listing.
- **Worth considering later, not added:**
  - A button in the dialog that opens Rovo Chat with the Roundtrip agent and the issue, through the Forge bridge's `rovo` API.
  - A one-step undo that keeps the previous description. Jira's history keeps the old description only as text.
  - A third, read-only tool that only checks. Agents started by automation rules don't call `UPDATE` actions, so they can't use the update tool's dry run.
  - Asking before the dialog closes with unsaved text, if Jira lets the app catch the close.
  - Translations. The app is English only for now.

## Known limits

- **Lost updates:** Jira has no conditional update, so another edit can land between the fresh read and the write and be overwritten. The app finds this afterwards (7.3), but can't prevent it.
- **Outside MCP clients:** they depend on two Preview features and on the consent issue above. Rovo Studio agents and the dialog don't.
- **Development installs:** a 2021 [community thread](https://community.developer.atlassian.com/t/grant-access-to-the-application/47847) reports that in the development environment, only the app's owner can choose "Allow access". If that still holds, other people, including judges, need the production install.
- **Skills are in Preview.** Whether Rovo Chat and Rovo Studio list the skill outside the Roundtrip agent is unconfirmed. The Roundtrip agent lists it explicitly, so it works there either way.

## Decisions (Nov 20, 2026)

The owner approved these requirements and chose the recommended option for each open decision.

1. **The update tool's dry-run flag is required** (criterion 5.8), so an agent chooses every time.
2. **The dialog checks while you type** (criterion 3.2). The Forge function still checks against a fresh read at every save (3.3).
3. **Test issues:** the owner makes one issue by hand, with a screenshot pasted under a bullet, a panel and a mention. It's the realistic #311 case, and the video needs it. A script creates the others from the hand-written samples, using an Atlassian API token that the owner puts in the repo's gitignored `.env`. The script reads the token at run time, and nobody prints it.
4. **The skill is added** (Requirement 13). The owner added it later on Nov 20, and product.md's scope now includes it.
5. **Order of work:** this spec up to a working install on the demo site by about Nov 24, then the playground spec, then the rest of this spec (the agent checks and the Codegeist delivery). The editor comes first, because both hackathons use it.

Later on Nov 20, the owner asked for the skill, and for the design choices most likely to win. These follow from that:

6. **The Roundtrip agent** (Requirement 13). Atlassian's docs show a skill working through a Forge agent's `skills` list, and the agent lets judges try the skill without building their own agent. It also counts toward Codegeist's "Best Agents" bonus.
7. **A real editor, shared with the playground** (Requirement 12). The dialog is built with Custom UI instead of UI Kit, so it can use CodeMirror: chips that protect locked parts, line numbers, and problems marked at their lines. Design is 20% of the score in both hackathons, and the playground reuses the same editor, so the Kiroween app looks like the Jira one.
8. **Kiro's copy of the skill and a Kiro hook.** Kiro can follow the same SKILL.md through the MCP tools, and Kiroween scores how Kiro was used.

## Owner steps

| By | Step | Time |
|---|---|---|
| Fri Nov 20 | Tell me the Forge demo site's address (it's not secret), and OK installing the development build there | 2 min |
| Sun Nov 22 | Make the test issue by hand: a screenshot pasted under a bullet, a panel and a mention | 10 min |
| Sun Nov 22 | Create an Atlassian API token at id.atlassian.com, and put it, your Atlassian email and the site address in `roundtrip/.env`. The design gives the variable names | 5 min |
| Tue Nov 24 | In Rovo Studio, create a custom agent and add the two tools | 5 min |
| Tue Nov 24 | In Atlassian Administration, turn on the app's tools for outside clients. Add the MCP server to Kiro's config (Kiro doesn't let agents write it), and sign in | 10 min |
| Tue Dec 15 | Approve the production deployment, and create the installation link | 10 min |
