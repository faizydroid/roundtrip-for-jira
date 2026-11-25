# Design: Roundtrip for Jira, the Forge app

This design implements `requirements.md` in this folder. It follows the owner's decisions of Nov 20, 2026, all recorded there:

- a required dry-run flag;
- a live check in the dialog;
- test issues from a script, plus one made by hand;
- the skill and the Roundtrip agent;
- a real editor, shared with the playground;
- a Kiro hook and Kiro's copy of the skill;
- a working install on the demo site by about Nov 24.

The facts it relies on are in the requirements, with sources. Anything that only a deployed app can confirm is marked **(verify)**, and section 14 lists those points in one place.

## 1. Shape of the code

```
editor/                     the shared editor (Requirement 12), for the dialog and the playground
  package.json              @roundtrip/editor. Exports its TypeScript source, which Vite compiles
  src/
    index.ts                public exports
    Editor.tsx              the CodeMirror editor, in a React component
    tokens.ts               finds tokens in the text, for display and protection only
    protect.ts              keeps the text inside tokens from changing
    widgets.ts              chips and cards
    problems.ts             turns the verdict's reasons into marks in the editor
    live-check.ts           runs the guard 300 ms after the last keystroke
    Verdict.tsx, ProblemList.tsx, DiffView.tsx, LockedParts.tsx
    styles.css              colors from Atlassian's design tokens, with fallbacks
  test/
app/
  manifest.yml
  package.json              ES module, exact versions, "@roundtrip/core" and "@roundtrip/editor" as file: links
  tsconfig.json             strict type checks only. Rolldown bundles the functions and Vite builds the dialog
  src/backend/
    index.ts                Forge entry points: the dialog's resolver and the two tool handlers
    forge-jira.ts           the only file that calls Jira: asUser(), route, time limits
    jira.ts                 the JiraClient interface and the shapes of Jira's answers
    service.ts              readIssue and checkAndSave: the app's logic, with no Forge imports
    version.ts, inputs.ts, readback.ts, history.ts, outcomes.ts, budget.ts
  static/dialog/            the dialog, in Custom UI: Vite and React
    index.html, vite.config.ts
    src/main.tsx            turns on Jira's theme, reads the context, starts the dialog
    src/Dialog.tsx          the dialog's layout
    src/model.ts            the dialog's states and transitions, with no UI imports
  skills/edit-jira-description/SKILL.md
  agent/prompt.md, agent/icon.svg
  test/                     offline tests, with test/fake-jira.ts
  scripts/seed-test-issues.ts
  scripts/build-backend.ts  bundles the functions into dist/backend/index.cjs, which Forge uploads as is
.kiro/skills/edit-jira-description/SKILL.md   Kiro's copy of the skill. A test keeps it identical
```

- **The dependency rule (structure.md):** `editor/` imports only `core/`. `app/` imports `core/` and `editor/`, and so will `playground/`. Nothing is copied.
- **Offline tests:** `service.ts`, `model.ts` and the editor's logic have no Forge or browser imports, so Node's test runner checks them, as in `core/`. Only `forge-jira.ts`, `index.ts` and the React views are out of the offline tests' reach. The checks on the demo site cover the first two (section 11.6). The playground spec adds browser tests for the views.
- **One change to `core/`:** a new `foldDiff` export folds a line diff for display (section 5.8), so the dialog, the update tool and the playground show the same diff. It gets its own tests in `core/`.

## 2. The manifest

```yaml
modules:
  jira:issueAction:
    - key: edit-as-markdown
      title: Edit as Markdown
      resource: dialog
      resolver:
        function: dialog
      viewportSize: max
  action:
    - key: read-description-markdown
      name: Read description as Markdown
      function: read-tool
      actionVerb: GET
      description: >-
        (the text in section 7.3)
      inputs:
        issue:
          title: Issue
          type: string
          required: true
          description: The issue key, such as PROJ-123, or the issue's numeric ID.
    - key: update-description-markdown
      name: Update description from Markdown
      function: update-tool
      actionVerb: UPDATE
      description: >-
        (the text in section 7.3)
      inputs:
        issue:
          title: Issue
          type: string
          required: true
          description: The issue key, such as PROJ-123, or the issue's numeric ID.
        markdown:
          title: Markdown
          type: string
          required: true
          description: The whole edited description, made from the Markdown the read tool returned.
        version:
          title: Version
          type: string
          required: true
          description: The version the read tool returned with that Markdown. Pass it unchanged.
        dryRun:
          title: Dry run
          type: boolean
          required: true
          description: true to check the edit and preview the change without saving. false to save it.
  rovo:mcp:
    - key: roundtrip
      name: Roundtrip for Jira
      tools:
        - read-description-markdown
        - update-description-markdown
  rovo:skill:
    - key: edit-jira-description
      source:
        dir: skills/edit-jira-description
      dependencies:
        tools:
          - read-description-markdown
          - update-description-markdown
  rovo:agent:
    - key: roundtrip-agent
      name: Roundtrip
      description: >-
        Edits Jira issue descriptions as Markdown without losing images, mentions,
        panels or other rich content. It shows every change and asks before saving.
      icon: resource:agent;icon.svg
      prompt: resource:agent;prompt.md
      conversationStarters:
        - Fix the typos in this issue's description
        - Turn the steps in this description into a numbered list
        - Add acceptance criteria to this description
      actions:
        - read-description-markdown
        - update-description-markdown
      skills:
        - edit-jira-description
  function:
    - key: dialog
      handler: backend/index.dialog
    - key: read-tool
      handler: backend/index.readTool
    - key: update-tool
      handler: backend/index.updateTool
resources:
  - key: dialog
    path: static/dialog/dist
  - key: agent
    path: agent
permissions:
  scopes:
    - read:jira-work
    - write:jira-work
  content:
    styles:
      - unsafe-inline
app:
  runtime:
    name: nodejs24.x
  id: (set when the app is registered)
```

- **Scopes (1.2):** the app calls four endpoints: read an issue, read the user's permissions, read the issue's history, and edit the issue. Jira's reference recommends `read:jira-work` for the first three and `write:jira-work` for the edit. The granular alternative is about a dozen scopes for the same four endpoints. I chose the classic pair because every call runs as the user, so Jira's permissions apply to each one anyway. The app can move to granular scopes later. The skill and the agent add no scopes (13.7).
- **Content security (1.8):** inline styles only. CodeMirror adds its styles at run time, which Forge's default policy blocks.
- **Runs on Atlassian (1.3):** no `permissions.external`, no remotes, no storage and no web triggers. Atlassian's eligibility rules don't list content permissions, so inline styles shouldn't affect it **(verify with `npx forge eligibility`)**.
- **Runtime:** `nodejs24.x`, which Atlassian recommends. If CLI 14.2.0 rejects it, `nodejs22.x` **(verify)**.
- **Dialog size:** `max`, so the editor and the diff fit side by side.

## 3. How a save flows

```mermaid
sequenceDiagram
  participant D as Dialog (browser)
  participant F as Forge function
  participant J as Jira REST API
  D->>F: save(markdown, version)
  F->>J: GET issue: summary, description (as the user)
  J-->>F: current description, and Jira's clock (T0)
  F->>F: guard: checkEdit(current, markdown, version)
  alt refused, stale or another issue
    F-->>D: refused, with reasons and diff. Nothing written
  else allowed
    F->>J: PUT the description field only (once, never retried)
    J-->>F: 204
    F->>J: GET description again (read-back)
    F->>J: GET the last changelog entries
    F-->>D: saved, new version, warnings
  end
```

The update tool takes the same path. Its issue comes from its input instead of the dialog's context, and a dry run stops after the guard. The Roundtrip agent and every other agent reach Jira only through the update tool.

## 4. The backend

### 4.1 The Jira client

```ts
interface JiraClient {
  getIssue(ref: IssueRef, deadline: number): Promise<JiraResult<IssueData>>;
  //   GET /rest/api/3/issue/{key or id}?fields=summary,description
  canEdit(issueId: string, deadline: number): Promise<JiraResult<boolean>>;
  //   GET /rest/api/3/mypermissions?issueId={id}&permissions=EDIT_ISSUES
  putDescription(issueId: string, doc: Doc, deadline: number): Promise<JiraResult<void>>;
  //   PUT /rest/api/3/issue/{id} with body { "fields": { "description": doc } }
  recentChanges(issueId: string, count: number, deadline: number): Promise<JiraResult<Change[]>>;
  //   GET /rest/api/3/issue/{id}/changelog?maxResults=1 for the total, then the last page
}

type JiraResult<T> =
  | { ok: true; value: T; jiraTime: number }
  | { ok: false; kind: 'not-found' | 'forbidden' | 'consent' | 'rejected' | 'busy' | 'timeout' | 'network';
      status?: number; retryAfterMs?: number; jiraMessage?: string };
```

- `forge-jira.ts` implements this interface with `api.asUser().requestJira(route\`...\`)`. Nothing else in the app talks to Jira (6.1, 6.5).
- Every call gets an `AbortSignal` that fires at its deadline. A community answer says `requestJira` accepts `signal` **(verify)**. If it doesn't, the call is raced against a timer, and a late answer is ignored.
- `jiraTime` comes from the `Date` header of Jira's answer. The history check uses it (4.7).
- `consent` means Forge threw `NEEDS_AUTHENTICATION_ERR`. The dialog's resolver throws it on, so Forge shows "Allow access" (2.5). The tools turn it into instructions (6.4).

### 4.2 Versions

- **Format:** `rt1:<issue ID>:<the 64 hex digits of the core library's fingerprint>`, for example `rt1:10042:9f86d081…`.
- **Why the ID:** an issue's key changes when it moves to another project. Its ID doesn't.
- **Use:** a save parses the version, compares its ID with the fresh read's ID (5.4), and passes `sha256:<hex>` to the guard as `baseFingerprint`. The guard refuses with `STALE_BASE` if the description changed.

### 4.3 Input checks (6.5)

| Input | Rule |
|---|---|
| `issue` | After trimming, a key (`^[A-Za-z][A-Za-z0-9_]{0,254}-[1-9][0-9]{0,17}$`, sent uppercased) or an ID (`^[1-9][0-9]{0,17}$`) |
| `markdown` | A string of at most 70,000 characters, the core library's limit |
| `version` | `^rt1:[1-9][0-9]{0,17}:[0-9a-f]{64}$` |
| `dryRun` | `true` or `false`. The strings `"true"` and `"false"` are accepted as well, in case a client sends booleans as text **(verify what Rovo sends)**. Anything else, or no value, is refused before any Jira call (5.8) |
| The dialog's save | `markdown` and `version` as above. The issue comes from the Forge context (`context.extension.issue.id`), never from the browser |

A failed check returns `INPUT_INVALID`, naming the input and the rule.

### 4.4 Reading (Requirements 2 and 4)

`readIssue(ref)` reads the issue, renders the description with the core library, and asks Jira whether the user may edit it. It returns the ID, key, summary, Markdown, locked parts, version and `canEdit`.

- The dialog also receives the description's ADF, so it can run the guard as the user types (3.2).
- The read tool reports `canEdit` too, so an agent knows before it edits.
- If the core library can't render the description (over its limits, or not valid ADF), the answer is an error with the library's message (8.6).

### 4.5 Checking and saving (3.3, 5, 7)

`checkAndSave({ ref, markdown, version, dryRun, accountId, budget })` runs these steps:

1. **Fresh read** of the issue, with one retry as in 4.8.
2. **Same issue?** If the version's ID isn't this issue's ID, refuse with `WRONG_ISSUE` (5.4).
3. **Guard:** `checkEdit({ current, markdown, baseFingerprint })`.
4. **Verdict:** `refused` returns the reasons and the diff. `no-change` returns as it is. `allowed` with `dryRun` returns `would-save`, the counts and the diff (5.2).
5. **Write**, only if the time left covers the write's whole time limit (4.8). Otherwise return `TOO_SLOW` with nothing written. The write runs once (7.4). If it times out or the connection drops, return `WRITE_UNCERTAIN` (7.5).
6. **Read-back (4.6) and history check (4.7)**, each only if time is left. A skipped check becomes a warning that says so.
7. **Return** `saved`, the version of the description as Jira stored it, the counts, the diff and any warnings.

### 4.6 Read-back (7.2)

- **Compare** what was sent with what Jira stored, after removing the attributes Jira adds. That list starts as `localId` on any node. It grows only from measurements on the demo site (11.6), and each addition gets a test.
- **If they differ,** the warning says that Jira stored something different from what was sent, and that the save happened. It gives the Markdown diff between the two, and the kind and label of each locked part whose JSON differs. If a locked part is missing from what Jira stored, the warning says that first, and that the previous description is in the issue's history.
- **The returned version** is that of the stored description, so the next edit starts from what Jira has (5.3).

### 4.7 History check (7.3)

- **Read** the last 20 entries of the issue's changelog.
- **Keep** the entries that change the `description` field, made at or after T0 minus 1 second. T0 is Jira's clock at the fresh read.
- **Expect** one entry by the current user, the app's own write. Every other entry is reported, with the person's name and the time, and the note that their version is in the issue's history.
- **Limit:** this finds an overwritten change afterwards. Jira offers no way to prevent it.

### 4.8 Time budgets and retries (8.3, 8.4)

| | Dialog | Tools |
|---|---|---|
| Whole request | 20 s | 50 s |
| Fresh read, each try | 6 s | 12 s |
| Write | 8 s | 15 s |
| Read-back | 3 s | 8 s |
| History check, both calls | 3 s | 8 s |
| Forge's limit | 25 s | 55 s |

- **Retries:** a read is retried once after HTTP 429, a 5xx answer or a network error, if Jira's `Retry-After` (1 second if it sends none) plus the read's limit still leaves time for the write. The write is never retried.
- **The write** starts only if its whole limit fits in the time left.

### 4.9 Outcomes and messages (8.1, 8.2)

| Code | When | What the user or agent reads |
|---|---|---|
| `saved` | The write succeeded | "Saved." plus any warnings |
| `would-save` | A dry run the guard allows | "Ready to save." plus the counts |
| `no-change` | The Markdown reads as the current description | "Nothing to save: the Markdown matches the current description." |
| `refused` | The guard refuses, including `STALE_BASE`, or `WRONG_ISSUE` | The guard's reasons, each with its fix |
| `NOT_FOUND` | 404, or 403 on a read | "This issue doesn't exist, or you can't see it." (one message for both, 8.1) |
| `NO_PERMISSION` | 403 on the write | "You can view this issue but not edit it." |
| `CONSENT_REQUIRED` | A tool hits `NEEDS_AUTHENTICATION_ERR` | "Open any issue in Jira, choose ••• then Edit as Markdown, and select Allow access. Then try again." |
| `JIRA_REJECTED` | 400 on the write | "Jira didn't accept the new description: (Jira's reason)." |
| `JIRA_BUSY` | 429 or 5xx after the retry | "Jira is busy, so nothing was saved. Try again in a minute." |
| `TOO_SLOW` | Not enough time left to write | "Jira is responding slowly, so nothing was saved. Try again." |
| `WRITE_UNCERTAIN` | The write timed out, or the connection dropped | "Roundtrip couldn't confirm whether the save reached Jira. Look at the issue before you save again." |
| `INPUT_INVALID` | An input fails 4.3 | Names the input and the rule |
| The core library's codes | Over a limit, or not valid ADF (8.6) | The library's message |
| `INTERNAL_ERROR` | Anything unexpected before the write | "Something went wrong, and nothing was saved." After the write started, `WRITE_UNCERTAIN` instead |

On the write, HTTP 429 means Jira didn't take the request, so it's `JIRA_BUSY`. A 5xx answer can come after the write landed, so it's `WRITE_UNCERTAIN`.

### 4.10 Logs (9.1)

Each request logs one line, such as `{"op":"save","outcome":"saved","ms":812,"retries":0}`. Logs never hold contents, keys, IDs, names or inputs. An error logs its outcome code, never Jira's message or a stack with values in it.

## 5. The editor (Requirement 12)

### 5.1 What it is

A React component around CodeMirror 6, plus the panels that the dialog and the playground both need: the verdict, the problem list, the folded diff and the list of locked parts. It runs only in browsers. It takes the current text, the description it was loaded from, and the guard's latest verdict, and it reports changes to the text.

### 5.2 How it shows tokens (12.1, 12.3, 12.4)

- **Finding tokens:** `tokens.ts` uses the core library's own parser, through its `findTokens` export, so the editor finds exactly the tokens the guard reads. A first version had its own scanner, and a property test showed it missing tokens in some lists. Reading takes up to about 70 ms near Jira's size limit, so the editor maps the known token ranges through each change, and scans again 150 ms after the user stops typing.
- **Chips:** each inline token is shown as a chip with an icon for its kind and its label, such as "@ Alex Example" or "2026-12-04".
- **Cards:** each block token is shown as a card with its kind, the first line of its preview in bold, and up to 3 more lines, muted. Longer previews end with "and 6 more lines".
- **Plain text:** a "Show tokens as text" switch turns chips and cards off, so the Markdown underneath can always be seen (12.3). The protection in 5.3 stays on.
- **The rest:** Markdown highlighting from `@codemirror/lang-markdown`, line numbers, and wrapped long lines.
- **What the scan decides:** only how text is shown and protected. A scan that misses a token, or finds one that isn't real, can't change a verdict, because the guard reads the Markdown with the core library's own parser (12.9).

### 5.3 How it protects tokens (12.2)

| What the user does | What happens |
|---|---|
| Types or deletes inside a token | Nothing. The change is blocked |
| Selects part of a token and types or deletes | Nothing. The change is blocked, and a short note says that locked parts move as a whole |
| Selects whole tokens and deletes or cuts | Allowed. The guard then reports each missing token, and Undo brings them back |
| Presses Backspace or Delete next to a token | Deletes the whole token |
| Moves the cursor | The cursor skips over a token in one step |
| Pastes text with a token in it | Allowed. The guard refuses a duplicate |
| Undoes | Works as usual, including for deleted tokens |

| Types or pastes right at a card's edge | The text goes onto its own line, inside the same list item or quote, so the card stays whole |
| Deletes the line break before a card | Nothing. The change is blocked, because it would join text to the card's fence line |

CodeMirror's `atomicRanges` handles cursor moves and deletion next to a token. A transaction filter blocks any change that touches the inside of a token without covering all of it, and moves text typed at a card's edge onto its own line.

### 5.4 Problems in the text (12.4, 12.5)

- **Marks:** each reason in the verdict with a line and column becomes a mark at that place, using `@codemirror/lint`, with the reason's message on hover.
- **The list:** the dialog's problem list shows every reason. Selecting one moves the cursor to its place (12.5).
- **Missing tokens:** a reason about a missing token points to a line of the original Markdown, which may no longer exist in the edited text, so it appears only in the list, with the line it came from.

### 5.5 Theme (12.6, 3.8)

- **Colors** come from CSS variables named after Atlassian's design tokens, with a fallback for each, for example `var(--ds-text, #172B4D)`.
- **In Jira,** `view.theme.enable()` supplies the variables for Jira's current light or dark theme, and updates them when the user switches.
- **In the playground,** the editor's stylesheet supplies light and dark values from the system's `prefers-color-scheme`.
- **Branding:** no Atlassian logos or fonts are bundled (1.6).

### 5.6 Keyboard and screen readers (12.7, 3.8)

- **Tab** moves the focus out of the editor. The editor doesn't use CodeMirror's `indentWithTab`.
- **Chips and cards** have labels such as "Locked image: login-error.png".
- **The verdict** is a polite live region, so a screen reader announces it when it changes.
- **The lists** are made of buttons, so the keyboard can reach and select every problem and locked part.

### 5.7 The live check (3.2)

- **When:** 200 ms after the last keystroke, `live-check.ts` runs `checkEdit` against the description the dialog loaded.
- **How fast:** in Chromium, the check on a description near Jira's 32,767-character limit took 106 to 133 ms, and the verdict showed 425 to 846 ms after the last keystroke (`docs/checks/forge-app-2026-11-20.md`). The pause was 300 ms at first, and was shortened to leave more margin under the 1 second of requirement 3.2.
- **What it decides:** only whether Save works. The Forge function runs the guard again on a fresh read before it writes (6.6).

### 5.8 The folded diff (3.7, 5.5)

- **From the core library:** `foldDiff(diff, 2)` takes the guard's line diff and keeps at most 2 unchanged lines around each change. A longer run becomes one item, such as "14 unchanged lines".
- **In the dialog and the playground:** `DiffView` shows each changed line with its `+` or `-` sign, a color and its line numbers.
- **In the update tool:** the same folded diff as plain text, with `@@ 14 unchanged lines @@` for each fold.

## 6. The dialog

### 6.1 Layout

The mock in the chat shows the dialog with an allowed edit.

- **Size:** `viewportSize: max`. In a window 1,100 pixels wide or more, the editor takes the left 60% and the verdict, tabs and buttons the right 40%. In a narrower window, they stack.
- **Header:** "Edit description as Markdown", the issue key, and the "Show tokens as text" switch.
- **One line on locked parts (2.2):** "Locked parts show as chips. You can move them, but not change them."
- **The verdict (3.1, 3.2)**, at the top of the right column:
  - success: "Ready to save. 1 block changed, 4 locked parts kept."
  - information: "No changes yet."
  - warning: "Can't save yet: 2 problems", with the first 3 problems and a link to the rest.
- **Tabs:** Changes (the folded diff), Locked parts (4), and Problems (2), with counts.
- **Buttons:** Cancel, and Save as the primary button, which works only when the verdict is `allowed` (3.1).

### 6.2 States

| State | What the dialog shows | Goes to |
|---|---|---|
| Loading | A spinner and "Reading the description" | Editing, read-only or load failed |
| Load failed | What went wrong, and Try again (2.6) | Loading |
| Read-only | The Markdown in a read-only editor, and "You can view this issue but not edit it" (2.4) | |
| Editing | The editor and the live verdict | Saving |
| Saving | Save shows a spinner. The editor is read-only, so the text can't change during the save | Saved, refused, changed or failed |
| Refused | The reasons, with the text kept (3.6) | Editing |
| Changed | "The description changed after you opened this dialog. Your text is still here. Copy it, then reload." and a Reload button (3.3) | Loading |
| Failed | The message from 4.9, with the text kept | Editing |
| Saved | A clean save closes the dialog (6.3). A save with warnings stays open, shows them, and offers Done | Closed |

`static/dialog/src/model.ts` holds these states and transitions as a plain reducer, so the offline tests check every transition (10.1).

### 6.3 After a save (3.5)

- **A clean save** shows the flag "Description saved", calls `view.refresh()` so the issue view shows the new description, and closes the dialog.
- **A save with warnings** stays open with the warnings. Done refreshes the issue view and closes the dialog.
- Atlassian lists `view.refresh()` as available to issue actions. Whether it also reloads the open dialog is unknown **(verify)**.

### 6.4 Allow access (2.5)

A user who hasn't allowed the app yet makes the resolver's first Jira call fail with `NEEDS_AUTHENTICATION_ERR`. The resolver throws it on, and Forge shows its "Allow access" prompt instead of the dialog's error. A community report from Nov 12, 2026 describes this pattern. A 2021 report says that Custom UI doesn't resend the request after the user allows access. So if the first load fails, the dialog shows Try again **(verify)**.

## 7. The agent tools

### 7.1 The read tool

Input: `issue`. Answer:

```json
{
  "issue": { "key": "SCRUM-8", "id": "10042", "summary": "Login fails with an expired password" },
  "canEdit": true,
  "version": "rt1:10042:9f86d081…",
  "markdown": "…",
  "lockedParts": [{ "id": "image/1", "kind": "image", "label": "login-error.png", "line": 7 }],
  "howToEdit": "Keep every token, such as [label](locked:kind/n) or a block fenced with ```locked:kind/n, exactly as written. You can move a token, but only to a place where Jira allows that kind of part. Then call 'Update description from Markdown' with this version and dryRun true, check the result, and call it again with dryRun false to save."
}
```

### 7.2 The update tool

Inputs: `issue`, `markdown`, `version`, `dryRun`. Answer:

```json
{
  "outcome": "would-save",
  "message": "Ready to save. 1 block changed, 4 locked parts kept.",
  "reasons": [],
  "counts": { "blocksKept": 11, "blocksChanged": 1, "blocksAdded": 0, "blocksRemoved": 0, "lockedKept": 4 },
  "diff": "@@ 6 unchanged lines @@\n- 3. Nothing else happens.\n+ 3. The page reloads.\n",
  "warnings": []
}
```

- **`outcome`:** `saved`, `would-save`, `no-change`, `refused` or `error`. An error also has `code`, from 4.9.
- **`reasons`:** each has a code, line, column and a message with the fix (5.5).
- **`version`:** included after `saved` and `no-change`. It's the version of the description as Jira has it, for the next edit (5.3).

### 7.3 Tool descriptions (5.7)

The CLI's schema caps an action's description at 255 characters (`forge lint`, Nov 21, 2026), so each one carries the workflow in short. The rules for each input go in that input's description, which has no cap.

**Read description as Markdown:**
> Reads a Jira issue's description as Markdown, with images, mentions, panels and other parts Markdown can't show as locked tokens. To edit, keep each token as written and call "Update description from Markdown" with dryRun true, then dryRun false to save.

**Update description from Markdown:**
> Saves a description edited from the Markdown and version that "Read description as Markdown" returned, only if nothing would be lost. Otherwise it refuses and says why, with line numbers. Call it with dryRun true first, then with dryRun false to save.

**Its inputs:**
- **`markdown`:** "The whole edited description, made from the Markdown the read tool returned. Keep every locked token exactly as written; you may move one. The save is refused if a token is changed, removed or duplicated, or if the Markdown uses something that can't be saved, such as a table, an image or raw HTML."
- **`version`:** "The version the read tool returned with that Markdown. Pass it unchanged. If the description changed since it was read, the save is refused; read it again and redo the edit."
- **`dryRun`:** "true to check the edit and preview the change without saving. Show the user that preview. false to save it, once the user agrees."

## 8. The skill and the Roundtrip agent (Requirement 13)

### 8.1 The skill

`app/skills/edit-jira-description/SKILL.md` follows the Agent Skills specification:

```yaml
---
name: edit-jira-description
description: >-
  Edit a Jira issue's description as Markdown without losing images, mentions,
  panels, tables or other rich content. Use it when someone asks to rewrite, fix,
  shorten, extend or restructure an issue's description.
license: MIT
compatibility: Needs the Roundtrip for Jira app on the Jira site.
allowed-tools: read-description-markdown update-description-markdown
---
```

The body, about 150 lines (Atlassian's limit is 500), has these sections:

1. **When to use it,** and when not to: comments, other fields, and Confluence are out of reach.
2. **The steps:** read the issue; make the edit; run a dry run; show the user the diff and the counts; ask before saving; save; report the outcome as the tool gives it.
3. **Tokens:** what inline and block tokens look like, with examples. Keep each one exactly as written. Move a token only where Jira allows it: a block token for an image or a code block may go into a list item, and a panel or table may not.
4. **Refusals:** each reason code, what it means, and how to fix the edit. For example: `TOKEN_MISSING` means put the token back; `STALE_BASE` means read the issue again and redo the edit; `UNSUPPORTED_MARKDOWN` for a table means tell the user to add the table in Jira's editor.
5. **Errors:** `CONSENT_REQUIRED`, `NOT_FOUND`, `NO_PERMISSION`, `JIRA_BUSY`, `TOO_SLOW` and `WRITE_UNCERTAIN`. After `WRITE_UNCERTAIN`, read the issue before trying anything else.
6. **When to stop:** if the request needs a locked part changed or removed, say that Roundtrip can't do that, and suggest Jira's editor.

### 8.2 The Roundtrip agent

- **Prompt** (`app/agent/prompt.md`): the agent's role is to edit issue descriptions with the skill, and nothing else.
  - It uses the issue the user is viewing, or the key the user names.
  - It always runs a dry run first, shows the diff, and asks "Save this change?" before it saves (13.4).
  - It says "saved" only when the tool's outcome is `saved` (13.5).
  - If the user asks for something outside descriptions, it says so.
- **Conversation starters** are in the manifest (section 2).
- **Limits** from the CLI's schema: the name is at most 30 characters ("Roundtrip" is 9) and the description at most 255 (ours is about 150).
- **Icon** (`app/agent/icon.svg`): a simple drawing of a lock between two arrows, made for this app. It uses no Atlassian logo (1.6).
- Rovo may also ask the user to confirm an `UPDATE` action before it runs. That's in addition to the agent's own question **(verify)**.

### 8.3 Kiro's copy, and outside agents (13.6)

- **Kiro:** `.kiro/skills/edit-jira-description/SKILL.md` is an exact copy, and an offline test fails if the two files differ. With the app's MCP server added to Kiro's config (an owner step), Kiro's agent can follow the skill to edit a Jira description safely. That's planned for the Kiroween video.
- **Other agents:** the README shows how to give the SKILL.md to an outside agent, such as Claude Code, next to the MCP server.

## 9. Security and privacy

- **As the user (6.1, 6.3):** every Jira call goes through `api.asUser()` in `forge-jira.ts`. The app never calls `asApp()`, and an offline test fails if the source contains it.
- **Identity (6.2):** the account ID for the history check comes from the Forge invocation context. No tool input names a user.
- **The dialog's issue:** the resolver takes the issue's ID from the Forge context, not from the browser. Every call runs as the user anyway, so even a forged ID could only reach an issue the user can already open.
- **Jira paths (6.5):** built only with `route`, from inputs that passed 4.3.
- **The guard runs on the server (6.6):** the dialog sends Markdown and a version. It never sends ADF to save.
- **Content security (1.8):** inline styles are the only exception. The dialog loads no outside scripts, fonts or images.
- **No logs of content (9.1), no storage (9.2), no egress (9.3, 1.3).**
- **Rovo's rules:** Atlassian's acceptable use policy for Rovo applies to the agent, the skill and the tools. Atlassian screens agents and can block one at deploy time.

## 10. Packaging and dependencies

| Package | Version | Where | Why |
|---|---|---|---|
| `@forge/api` | 8.5.0 | app functions | `requestJira` as the user, and `route` |
| `@forge/resolver` | 2.0.2 | app functions | The dialog's resolver |
| `@forge/bridge` | 7.3.0 | dialog | `invoke`, `view.theme`, `view.refresh`, `view.close`, `showFlag` |
| `react`, `react-dom` | 19.3.1 | editor, dialog | The views |
| `@codemirror/state` | 6.7.6 | editor | |
| `@codemirror/view` | 6.43.15 | editor | |
| `@codemirror/language` | 6.13.1 | editor | |
| `@codemirror/lang-markdown` | 6.5.2 | editor | Markdown highlighting |
| `@codemirror/commands` | 6.11.1 | editor | Keys and undo |
| `@codemirror/lint` | 6.9.8 | editor | Problem marks |
| `vite` | 8.3.8 | dialog (dev) | Builds the dialog |
| `@vitejs/plugin-react` | 6.3.0 | dialog (dev) | |
| `rolldown` | 1.2.19 | app (dev) | Bundles the functions. The same version Vite 8.3.8 uses |
| `typescript` 5.9.3, `@types/react` 19.3.0, `@types/react-dom` 19.3.0, `@types/node` 24.19.2 | | dev | Type checks and tests |
| `@roundtrip/core`, `@roundtrip/editor` | `file:` links | | This repo's packages |

All are MIT-licensed apart from the `@forge` packages, which are Atlassian's. They run only in the app, never in `core/`.

- **Building:** `npm run deploy` in `app/` builds `core/dist`, builds the dialog with Vite into `static/dialog/dist`, bundles the functions, then runs `npx forge deploy`. `tsc --noEmit` checks every package in strict mode (1.5).
- **The functions' bundle:** `scripts/build-backend.ts` bundles `src/backend/index.ts`, the core library and the `@forge` packages into one CommonJS file, `dist/backend/index.cjs`, with Rolldown 1.2.19, the bundler inside Vite. It then loads the file and checks that it exports every handler the manifest names. The manifest's `app.package` (`bundler: manual@2026`, `path: dist`) makes Forge upload that folder as is, which Atlassian's [packaging docs](https://developer.atlassian.com/platform/forge/manifest-reference/packaging/) describe (Preview).
- **Why not Forge's own bundler:** on the first deploy (Nov 21), its webpack ran `ts-loader` with the app's `tsconfig.json`. The app's imports name their `.ts` files, which TypeScript allows only with `noEmit`, so `ts-loader` got no output: "TypeScript emitted no output for src/backend/index.ts". Rolldown strips the types instead, so the code and the tests stay as they are.
- **Imports from `@forge` packages are named imports,** such as `makeResolver` and `asUser`. Those packages are CommonJS, and Node and the bundler disagree on what their default export is.
- **One React:** the editor lists React as a peer dependency, and the dialog's Vite config sets `resolve.dedupe` for React, so the linked editor can't bring a second copy.
- **Imports:** relative imports name the `.ts` file, as in `core/`, so Node runs the tests without a build step.

## 11. Test plan

### 11.1 The backend, offline (10.1)

`test/fake-jira.ts` holds issues in memory, each user's permissions, a changelog and a clock, with a switch for each failure. The service tests run these cases against it:

| Case | Expected |
|---|---|
| An allowed edit | `saved`. Only the description is sent. A clean read-back. The version is the stored description's |
| No change | `no-change`, and nothing written |
| A locked part removed | `refused` with `TOKEN_MISSING`, and nothing written |
| A dry run the guard allows | `would-save`, and nothing written |
| A stale version | `refused` with `STALE_BASE`, and nothing written |
| A version from another issue | `refused` with `WRONG_ISSUE`, and nothing written |
| The read-back adds `localId` | `saved`, with no warning |
| The read-back lacks a locked part | `saved`, and a warning that names the part |
| Someone else changed the description in the window | `saved`, and a warning that names them |
| The user's own earlier change, before T0 | No warning |
| 403 on the write | `NO_PERMISSION` |
| 404, and 403 on a read | `NOT_FOUND`, with the same message for both |
| No consent | The resolver throws it on. The tools return `CONSENT_REQUIRED` |
| 429 with `Retry-After: 1` on the read | One retry, which succeeds |
| 503 twice | `JIRA_BUSY`, and nothing written |
| A slow read that leaves no time to write | `TOO_SLOW`, and nothing written |
| The write times out | `WRITE_UNCERTAIN`, after exactly one write |
| 400 on the write | `JIRA_REJECTED`, with Jira's reason |
| Each bad input in 4.3, and a missing `dryRun` | `INPUT_INVALID`, and no call to Jira |
| Logs | No log line holds the issue's key, summary, Markdown or the account ID |

### 11.2 The editor, offline

- **The token scan (property-based):** for documents from the core library's generators, the scan finds exactly the tokens that `toMarkdown` reports, at the same offsets. The test imports the generators from `core/test/`.
- **The scan, by example:** escaped labels, block tokens inside list items, and look-alikes that aren't tokens.
- **Protection:** each row of the table in 5.3, run as CodeMirror transactions in Node. CodeMirror's state works without a browser.
- **The folded diff:** `foldDiff` in `core/`, with its own tests.

### 11.3 The dialog's states, offline

Every transition in 6.2, through the reducer in `model.ts`.

### 11.4 The skill, the agent and the manifest, offline

- **The SKILL.md:** valid frontmatter; the name matches its folder; the description is 50 to 1,024 characters; `allowed-tools` lists exactly the manifest's tool dependencies; the body is 500 lines or fewer.
- **Kiro's copy** is identical to the app's file.
- **The manifest:** the agent's name is 30 characters or fewer, and every action key that the MCP module, the skill and the agent name exists. A source check confirms that `asApp` appears nowhere.

### 11.5 Lint and eligibility (10.2)

`npx forge lint` before each deploy, and `npx forge eligibility` after.

### 11.6 On the demo site (10.3)

The checks listed in requirement 10.3, plus the points marked **(verify)** in this design. The results go to `docs/checks/forge-app-<date>.md`.

### 11.7 In a browser

`npm run test:browser` builds the real dialog with Vite, with `@forge/bridge` swapped for a fake that runs the real handlers against the in-memory Jira, and drives it in Chromium with Playwright. It checks the chips and cards, cursor moves, protection, refusal and undo, the tokens-as-text switch, a full save, the dark scheme, and typing speed near the size limit. It uses a Chromium that Playwright already installed, and downloads nothing. The playground spec will reuse it.

## 12. Test issues

- **`.env`**, gitignored, at the repo's root:
  - `ROUNDTRIP_SITE`, such as `example.atlassian.net`
  - `ROUNDTRIP_EMAIL`, the owner's Atlassian email
  - `ROUNDTRIP_API_TOKEN`, from id.atlassian.com
  - `ROUNDTRIP_PROJECT`, the key of the project to create issues in
- **`npm run seed`** in `app/` runs `scripts/seed-test-issues.ts` with Node's `--env-file` option. It creates one issue for each core sample, titled "Roundtrip sample: (the sample's title)", and prints only each new issue's key and Jira's answer. Node reads the token itself, and nothing prints it.
- **Made-up IDs:** the samples use made-up media and account IDs, so Jira may refuse or change those parts. The script reports what happened to each and carries on. That's data for the read-back list in 4.6. The real image inside a list is the issue the owner makes by hand.

## 13. Working with Kiro

- **The hook:** created with Kiro's hook tool, as structure.md requires. After each spec task is marked done, it runs the offline tests of `app/` and `editor/`, and a quick run of the core tests (`FC_RUNS=50`, about 15 seconds). The tasks phase creates it.
- **The skill** in `.kiro/skills/` (8.3).
- **MCP:** Kiro connects to the app's MCP server (an owner step), and uses the skill to edit a Jira description. This is planned for the Kiroween video.

## 14. Points to verify

**In the first tasks, before the rest is built:**

1. ~~Whether Forge accepts `rovo:skill` and the agent's `skills` property at deploy time.~~ **Settled Nov 21:** the deploy's manifest validation accepted `rovo:skill`, `rovo:agent` with `skills`, `rovo:mcp`, `nodejs24.x` and inline styles, with CLI 14.2.0.
2. ~~Forge's bundler with the `file:` links, `.ts` in import paths, and `"type": "module"`.~~ **Settled Nov 21:** it fails on the `.ts` imports, so the app bundles its functions itself (section 10).
3. That the deployed app runs on `nodejs24.x`. The deploy accepted it; no function has run yet.
4. The dialog's Vite build served as a Custom UI resource, CodeMirror under the content security policy with inline styles, and Jira's theme variables after `view.theme.enable()`.
5. `view.refresh()` from the open dialog, and `showFlag` from an issue action.
6. Whether the dialog needs Try again after "Allow access".
7. `signal` in `requestJira`.
8. ~~That `npx forge eligibility` still passes with inline styles.~~ **Settled Nov 21:** version 2.0.0 in development is eligible for Runs on Atlassian, with inline styles and manual packaging.

**After the owner sets up the agents (Nov 24):**

9. What Rovo sends for a boolean input, and whether Rovo asks the user to confirm an `UPDATE` action.
10. Whether the Roundtrip agent, a Rovo Studio agent and an outside MCP client all reach the tools with `asUser()`, after the user has allowed access in the dialog.
11. Where Rovo lists the skill: the Roundtrip agent, Rovo Chat, Rovo Studio.

## 15. Known limits

- **Lost updates:** another edit can land between the fresh read and the write. The app reports it afterwards (4.7), and can't prevent it.
- **Preview features:** the MCP tools for outside clients and the skill both depend on Preview features, which can change at short notice.
- **Development installs:** if only the app's owner can allow access there, judges need the production install.
- **Protection is in the editor only:** the editor stops accidental changes to tokens, but an agent's Markdown has no editor. The guard is what protects every save, from every source.
- **English only.**
