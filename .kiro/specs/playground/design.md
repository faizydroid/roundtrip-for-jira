# Design: Roundtrip for Jira, the playground

This design implements `requirements.md` in this folder, as approved on Nov 21, 2026, with the recommended option for each decision. It reuses the editor and its panels from `editor/`, and the guard from `core/`, unchanged except for one small addition to the editor (section 7).

## 1. Shape of the code

```
playground/
  package.json          @roundtrip/playground: ES module, exact versions, core and editor as file: links
  tsconfig.json         strict type checks only. Vite builds the page
  index.html            the page's shell. The build adds the content security policy (section 8)
  vite.config.ts        base "./", one React, the policy, and the repo's URL from the build's environment
  public/favicon.svg    the page's own icon, so the browser asks the origin for nothing else
  src/
    main.tsx            starts the page
    Playground.tsx      the layout (section 2)
    model.ts            the states and transitions, with no UI imports (section 3)
    paste.ts            reads pasted JSON (section 5)
    examples.ts         the example edits (section 6)
    adf.ts              the ADF as text, and its folded diff (section 4)
    content.ts          the page's claims, links and sources (section 10)
    policy.ts           the content security policy (section 8)
    build-env.d.ts      the repo's address, set at build time (section 10)
    playground.css      the layout. Colors come from the editor's variables
  test/
    model.test.ts, paste.test.ts, examples.test.ts
    adf.test.ts         the ADF tab, and also content.ts and the policy
    browser/playground.smoke.ts, browser/tsconfig.json
.github/workflows/pages.yml   builds, tests and publishes the page (section 11)
scripts/check-public.mjs      the check before a push (section 11.3)
```

- **The dependency rule (structure.md):** the playground imports `@roundtrip/core` and `@roundtrip/editor`, and nothing from `app/` (1.3).
- **Offline tests:** `model.ts`, `paste.ts`, `examples.ts`, `adf.ts` and `content.ts` import no React and no DOM, so Node's test runner checks them, as in `core/` and the dialog's `model.ts` (10.1).
- **The editor package** gains one method on its handle, `applyChanges` (section 7). The dialog doesn't use it.

## 2. The page

From top to bottom:

- **Header:** "Roundtrip for Jira" with a "Playground" badge, one sentence on what it does, and links to the source, the reasons it exists, and the Jira app's install steps (9.4).
- **Toolbar:**
  - a list of descriptions, labelled "Description", with the 13 samples by title, and the open one's one-line description under it (2.1);
  - **Paste your own**, which opens the paste panel (section 5);
  - **Reset**, which goes back to the description as it was opened (2.4);
  - the **Show tokens as text** switch (3.1).
- **The body,** side by side from 1,100 pixels wide, stacked below that (8.2):
  - **Left:** the hint "Locked parts show as chips. You can move them, but not change them.", the editor, and **Try an example** under it (section 6).
  - **Right:** the verdict, then **Save** with "Saves stay in this page. Nothing is sent to Jira or anywhere else." next to it (4.5), then four tabs: **Changes**, **Locked parts (n)**, **Problems (n)** and **ADF**.
- **Why this exists,** under the body (section 10). The toolbar, the paste panel, the body and this section are the page's `main` landmark.
- **Footer:** "Built with Kiro", and "Roundtrip for Jira isn't made or endorsed by Atlassian. Jira is a trademark of Atlassian." (1.5)

The verdict, problems, diff and locked parts are the editor package's own `VerdictPanel`, `ProblemList`, `DiffView` and `LockedList` (3.4). Selecting a problem or a locked part moves the editor's cursor to it, through the editor's handle (3.5).

**After a save,** a success message replaces the verdict: "Saved in this page. 1 block changed, 1 block kept exactly, 1 locked part kept." The ADF tab opens on its own, to show what the Jira app would write (4.3). The message goes away at the next edit.

## 3. States and transitions (`model.ts`)

```ts
interface Description {
  source: { kind: 'sample'; key: string } | { kind: 'pasted'; issueKey?: string };
  title: string;
  original: unknown;          // the document as opened, for Reset
}

interface Stored {            // the stored document (glossary)
  doc: unknown;
  markdown: string;
  fingerprint: string;
  locked: LockedInfo[];
}

interface State {
  description: Description;
  stored: Stored;
  text: string;               // the editor's text
  generation: number;         // the editor is created again when this changes
  saves: number;              // saves since the description was opened
  lastSave: SaveRecord | null;
  outcome: null | { kind: 'saved' } | { kind: 'no-change' } | { kind: 'refused'; reasons: Reason[] };
}
```

| Transition | What happens |
|---|---|
| `open(description)` | `toMarkdown` of the document. On success: a new stored document, the text set to its Markdown, `saves` 0, and a new generation. On failure: the reason, and nothing changes (5.2) |
| `edited(text)` | The text changes. Any save outcome goes away |
| `save()` | `checkEdit` of the exact text against the stored document (4.2). **Allowed:** the guard's document becomes the stored document. The text becomes its Markdown, with a new generation, and `lastSave` records the document before and after (4.3, 4.4). **No change:** an outcome that says so. **Refused:** the reasons, and the stored document and the text stay as they were (4.6) |
| `reset()` | `open` of the description's original document |

- **`hasChanges`** is true when the text differs from the stored document's Markdown, or after any save. Opening another description or resetting asks first when it's true (2.5), with the browser's own confirmation box.
- **`canSave`** is true when the live verdict for the current text is `allowed` (4.1).
- **The live verdict** comes from the editor package's `liveVerdict`, against the stored document, 200 ms after the last keystroke, as in the dialog (3.2).

All of `model.ts` is plain functions over plain data. The page keeps the state in a React reducer.

**Why the text changes after a save:** the editor then shows the saved document as the core library writes it (4.4). If the visitor wrote `*` for a bullet, the editor shows `-`. The content is the same. The guard's own check, that the result reads back as the edit, already compares the two that way.

## 4. Save in the page, and the ADF tab (`adf.ts`)

- **`adfText(doc)`:** `JSON.stringify(doc, null, 2)`. An empty description is `null`.
- **`adfChanges(before, after)`:** `foldDiff(lineDiff(...), 2)`, with the core library's own diff. A block the edit didn't touch keeps its exact JSON (core requirement 3), so it doesn't appear among the changed lines.
  - **Keys in a fixed order:** the diff compares the JSON with each object's keys in one order (`type`, `text`, `attrs`, `content`, `marks`, then the rest by name). A rebuilt block may write its keys in another order than Jira did, which means nothing in JSON. The browser test's screenshot showed this: the edited list's `attrs` appeared as removed and added again. The tab says in one line that keys that only moved don't show. The whole document below it is shown as stored.
- **`saveSummary(stats)`:** "1 block changed, 1 block kept exactly, 1 locked part kept.", from the verdict's counts.
- **The ADF tab** shows, after a save, "What the Jira app would write" with the summary and the folded diff, then the whole document. Before any save, it shows the stored document and "Save an edit to see what changes."
- **What the Jira app writes** is this document, as the description field of `PUT /rest/api/3/issue/{id}` (forge-app criterion 3.4). The tab says that in one line.

## 5. Your own description (`paste.ts`)

`readPasted(text)` returns the description to open, or a reason in plain words:

| Pasted | Result |
|---|---|
| Empty | "Paste the JSON first." |
| Over 1,000,000 characters | "This is too long to be a Jira description." Nothing is parsed |
| Not JSON | "This isn't JSON." with the parser's message |
| `{"type": "doc", ...}` | That document |
| `{"fields": {"description": {...}}, "key": ...}`, as Jira's REST API v3 returns | The description. The issue key, if any, goes in the title, such as "Your description (PROJ-123)" |
| `fields.description` as a string | "This is the REST API v2 format, which is wiki markup. Use /rest/api/3/ in the address." |
| `fields.description` as `null` | An empty description |
| Anything else | "There's no ADF document in this. Paste the description's ADF, or the JSON from /rest/api/3/issue/KEY?fields=description." |

The page then opens it with `open` (section 3), so the core library's own checks apply: a document over 65,536 characters, too deep, or not ADF is refused with the library's message (5.2).

**The panel:**
- a text box labelled "Description JSON", with "Your text stays in this browser tab. It isn't sent anywhere or stored." next to it (5.3);
- **Open**, and the reason if it can't (as an alert);
- three numbered steps (5.4):
  1. In Jira, note the issue's key, such as PROJ-123.
  2. In the same browser, open `https://<your-site>.atlassian.net/rest/api/3/issue/PROJ-123?fields=description`.
  3. Copy the whole page, and paste it here.

Step 2 relies on the browser's Jira session. Atlassian's community reports that this returns the JSON ([Nov 2026 thread](https://community.developer.atlassian.com/t/jira-cloud-api-v3-request-via-basic-authentication-not-working/98624)). It's still to confirm on the demo site **(verify)**.

## 6. Example edits (`examples.ts`)

Each example works on the text in the editor. It returns the changes to make, or why it can't apply (6.2). It finds tokens with the core library's `findTokens`, the same parser the guard uses.

| Example | Group | What it does | The guard's answer, tested on every sample it applies to (10.2) |
|---|---|---|---|
| **Add a sentence** | Edits that save | Adds the paragraph "Checked in the Roundtrip playground." at the end | `allowed` |
| **Move a locked part** | Edits that save | Moves the first block token to the end of the description, out of its list or quote, or to the start if it's already the last block. Without one, it moves the first inline token that shares its line with other text into its own paragraph at the end | `allowed` |
| **Remove a locked part** | Edits the guard refuses | Deletes the first image, or else the first token, as an agent's rewrite might. A block token's lines go with it, and so does the blank line the core library writes before a block inside a list or quote | `TOKEN_MISSING` |
| **Change a locked part** | Edits the guard refuses | Adds " (edited)" to the first token's label, or to the first line of its preview | `TOKEN_CHANGED` |
| **Copy a locked part** | Edits the guard refuses | Adds a copy of the first token at the end | `TOKEN_DUPLICATE` |
| **Add a table** | Edits the guard refuses | Adds a two-row Markdown table at the end | `UNSUPPORTED_MARKDOWN` |

- **Unavailable:** the four token examples need a token. Without one, the button is disabled and says "This description has no locked parts" (6.2).
- **As ordinary changes (6.3):** the page applies the changes through the editor (section 7). They go through the editor's protection like typing, join the undo history as one step, and show in the diff. Each change that touches a token covers all of it, so the protection lets it through.
- **No scripted verdicts (6.4):** the groups describe what the guard will say. The verdict panel shows what it does say. The offline tests check that the two agree on every sample.
- **For block tokens inside a list or quote,** each line after the fence carries the container's prefix, as wide as the fence line's prefix. Moving or copying a block token out removes that prefix from those lines. A token whose fence line starts with a list marker isn't moved, because that would also remove its list item.
- **Why the token examples exist:** an agent's Markdown never passes through an editor, so it can change or drop a token freely. These examples show what the guard does with such Markdown. The page says so in one line.

## 7. The editor's one addition

`EditorHandle.applyChanges(changes: readonly { from: number; to: number; insert: string }[]): boolean`

- **What it does:** dispatches the changes as one transaction, with the user event `input` and `isolateHistory`, so one undo removes them all. It moves the cursor to the end of the last change, and scrolls it into view.
- **Protection still applies:** the transaction goes through `protectTokens()` like any typing. The method returns false when the protection blocked it, so the page can say the example couldn't apply.
- **Positions** are offsets in the current text, the same as the core library's `findTokens` gives, because CodeMirror and the core library both turn every line break into `\n`.

## 8. Privacy and safety (Requirement 7)

- **The content security policy (7.3),** added to `index.html` by a small Vite plugin at build time only. The development server's live reload would break under it.

  ```
  default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
  font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'
  ```

  - `style-src 'unsafe-inline'` is for CodeMirror's styles, the same exception the Forge app has (forge-app criterion 1.8).
  - `img-src data:` is for the lint markers' icons, which CodeMirror writes as data URLs. A data URL makes no request.
  - `connect-src 'none'` stops every `fetch`, XHR and WebSocket.
  - GitHub Pages can't set response headers, so the policy is a `<meta>` tag. That form can't set `frame-ancestors`, which the page doesn't need.
- **Nothing else loads (7.1, 7.2):** no outside fonts, scripts or images, no analytics, no cookies, and no `localStorage` or `sessionStorage`. The icon is the page's own file.
- **Pasted content is data (7.4):**
  - React escapes all text, and nothing in the page or the editor sets HTML (checked: no `innerHTML` or `dangerouslySetInnerHTML` in `editor/` or the dialog).
  - The editor shows links and labels as text. The page never turns a URL from a document into a link.
  - JSON is read with `JSON.parse` only, after the size check.
- **Links the page does have** point only to fixed addresses: its sources and the repo (section 10).

## 9. Theme, layout and keyboard (Requirement 8)

- **Theme:** the editor's stylesheet already switches its color variables with `prefers-color-scheme`. `playground.css` uses only those variables, so the page follows them (8.1).
- **Layout:** a grid, with two columns from 1,100 pixels wide and one below that, down to 360 pixels (8.2). The editor's height is `clamp(320px, 62vh, 760px)`. The toolbar, the example buttons and the tabs wrap.
- **Keyboard (8.3):**
  - Every control is a native button, select, checkbox or text box, with a visible focus ring.
  - Tab leaves the editor, as in the dialog.
  - The tabs follow the WAI-ARIA tabs pattern: only the selected tab is in the Tab order, the arrow keys move between tabs, and each tab names its panel.
  - The verdict is announced when it changes (`aria-live`, from the editor package).
- **Contrast (8.4):** the color pairs come from the editor's variables, which the dialog already uses. The accessibility check (section 12.2) measures them in both themes.

## 10. What the page says (Requirement 9, `content.ts`)

- **What it is (9.1):** "Edit a Jira description as plain Markdown without losing images, panels or mentions. This page runs the same guard and editor as the Jira app, here in your browser."
- **Why this exists (9.2, 9.3):**
  - "Jira Cloud has no plain-text editor. The request for one, JRACLOUD-72631, had 1,789 votes on Nov 18, 2026." Linked to the request.
  - "AI agents edit Jira too. On Nov 18, 2026, an edit through Atlassian's own MCP connector dropped an image inside a list item, and Jira deleted the attachment." Linked to `docs/evidence.md` and to issue #311.
  - "What the tests show: for every generated document, a round trip with no edit returns the same document, and every edit that touches a locked part is refused." Linked to the core check record.
- **Links (9.4):**
  - `links(repoUrl)` builds the addresses of the repo, of files in it, and of the README's install section from one URL.
  - The URL comes from the build's environment: `GITHUB_SERVER_URL` and `GITHUB_REPOSITORY` in GitHub Actions, or `ROUNDTRIP_REPO_URL`. Only `https://github.com/<owner>/<repo>` is accepted.
  - Without a URL, as in a local build, the page names the files as text instead of linking them. So no owner or repo name is written into the code.
- **Kiro (9.4):** "Built with Kiro: the specs, steering and hooks are in the repo's .kiro folder." Linked to that folder.

## 11. Build and publishing (Requirement 11)

### 11.1 The build

- `npm --prefix playground run build` builds the core library, then the page into `playground/dist` (1.6). The README lists the installs before it.
- `vite.config.ts`:
  - `base: './'`, so the page works from any sub-path (1.1);
  - `resolve.dedupe` for React and CodeMirror, as in the dialog;
  - the policy plugin (section 8);
  - `define` for the repo's URL (section 10).

### 11.2 The workflow (`.github/workflows/pages.yml`)

- **When:** on each push to `main`, and by hand.
- **The build job:**
  - check out the repo, without keeping the token;
  - set up Node 24.16.0;
  - `npm ci` in `core/`, `editor/` and `playground/`;
  - run their offline tests, with 200 cases per property;
  - build the page, and upload `playground/dist` as the Pages artifact.
- **The deploy job:** publishes the artifact to the `github-pages` environment.
- **Permissions:** `contents: read` for the workflow. Only the deploy job gets `pages: write` and `id-token: write`, which GitHub's deploy action needs.
- **Pinned versions:** each action is pinned to the commit of its release, read on Nov 21, 2026:
  - `actions/checkout` v7.0.1;
  - `actions/setup-node` v7.1.0;
  - `actions/upload-pages-artifact` v5.0.0;
  - `actions/deploy-pages` v5.0.1.
- **The runner** is `ubuntu-24.04`.
- **Pages must be on before the first deploy:** the workflow doesn't use `actions/configure-pages`, so Pages is turned on once through GitHub's API (`POST /repos/{owner}/{repo}/pages` with `build_type: workflow`), when the repo is created. Without it, the deploy job fails.
- **Checked before the first push (Nov 25):** the build job's steps ran in a fresh clone of the repo on this machine, and passed: 200 offline tests, and a build whose links point to the repo given by `GITHUB_REPOSITORY`.

### 11.3 The check before a push (`scripts/check-public.mjs`)

It prints what it checked and what it found, never the matched text (11.2):

- **Tracked files:** none named like secrets (`.env`, `*.pem`, `*.key`, `id_rsa`, `credentials*`).
- **Every blob in the history:** no Atlassian API token (`ATATT`), GitHub token, AWS key, private key block or JSON web token. A match prints the file, line and pattern name only.
- **The rules Kiroween checks:** `LICENSE` is MIT, and `.gitignore` doesn't ignore `.kiro`.
- **Commit emails:** how many distinct author and committer addresses the commits use, and whether each is a GitHub noreply address. It never prints them.

It exits with an error if it finds a secret or breaks a rule. Commit emails are reported, because the owner decides them.

## 12. Test plan (Requirement 10)

### 12.1 Offline

- **`model.test.ts`:**
  - every sample opens;
  - every transition in section 3;
  - a refused save keeps the text and the stored document;
  - a save makes the next edit start from the saved document;
  - `hasChanges` and `canSave`.
- **`paste.test.ts`:** each row of the table in section 5, and a large document that the core library refuses.
- **`examples.test.ts` (10.2):**
  - every example on every sample: the guard's verdict and reason codes match the table in section 6;
  - "unavailable" exactly when the description has no tokens;
  - the changes don't overlap, and none cuts a token.
- **`adf.test.ts`:**
  - the ADF tab: the only changed lines of a save are the edited text, keys that only moved don't show, and the summary's wording;
  - `content.ts`: `repoUrlFrom` accepts only GitHub repo URLs, `links` builds the expected addresses, and every claim has a source;
  - the policy blocks every connection and outside origin.
- **The root's quick tests** run these too (10.4), so the Kiro hook runs them after each task.

### 12.2 In a browser (`npm run test:browser`)

- **Setup:** it builds the page, serves `dist/` from `/roundtrip/` on a local port, and drives the Chromium that Playwright already installed, as the dialog's test does.
- **The checks (10.3):**
  - every sample opens with "No changes yet";
  - the #311 sample saves an edit, and the ADF tab shows the change, with the image's JSON unchanged;
  - removing the image is refused, and Save stays disabled;
  - each example, and undo after it;
  - pasting a description, and pasting text that isn't one;
  - the tokens-as-text switch;
  - the dark scheme, and a 390-pixel-wide window;
  - the keyboard-only flow, which picks a sample, edits, and reaches Save with Tab alone;
  - that every request goes to the page's own origin, that `fetch` to another origin is blocked, and that no cookie or storage is set;
  - axe-core 4.14.1 in both themes, with no serious or critical problems.
- **Timings:** the time to open, and the time from the last keystroke to the verdict, in a description near Jira's size limit (3.2).
- **Screenshots:** `SMOKE_SHOTS=<folder>` saves them, for the README and the video.
- **The public run:** `PLAYGROUND_URL=<url>` skips the build and the local server, and runs the same checks against the published page (10.5).

## 13. The Kiroween texts (criterion 11.5)

`docs/kiroween.md` drafts:
- **the description:** what it does, the Resurrection case, and the URL;
- **the write-up on Kiro:** specs, steering, the hook, the skill, MCP, property-based testing, powers and custom agents, each with what it changed in the build, linked to the files and check records;
- **a video script** under 3 minutes, scene by scene, using the playground and, once it works, the Jira app.

Every claim links to a record. Where something wasn't used, such as Kiro powers, the write-up says so.

## 14. Points to verify

1. That opening the REST URL in a signed-in browser shows the JSON (section 5). Atlassian's community says yes. It's to confirm on the demo site.
2. ~~That the GitHub Actions workflow builds and publishes on GitHub's runner.~~ **Settled Dec 3:** the first push's run passed on `ubuntu-24.04`, with a 36 s build and a 13 s deploy.
3. ~~That the published page passes the browser test at its public URL.~~ **Settled Dec 3:** all 14 checks passed against <https://faizydroid.github.io/roundtrip-for-jira/>.

## 15. Known limits

As in the requirements:
- images show as cards;
- there's no read-back from Jira;
- GitHub keeps its own logs;
- only Chromium is tested.

Also, the example edits pick the first suitable token, so in a long pasted description they may act on a token the visitor wasn't looking at. The diff shows which one.
