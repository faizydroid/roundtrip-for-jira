# Requirements: Roundtrip for Jira, the playground

## Introduction

The playground is a static web page that runs Roundtrip's core library and editor on sample descriptions, in the visitor's browser, with no Atlassian account. It is the "URL to the working app" for Kiroween, whose judges may not have a Jira site. It also lets anyone try Roundtrip before installing the Jira app.

The page shows the same editor as the Jira app's "Edit as Markdown" dialog, with the same live verdict, diff and lists. Its guard is the same function the Forge app runs before every save. A save in the page writes nothing to Jira. It shows the ADF document the Jira app would write, and what changed from the document before.

This spec covers `playground/`, its tests, and publishing it with GitHub Pages. It uses `core/` and `editor/` as they are, and never copies them (structure.md). The Forge app's checks on Jira stay in `.kiro/specs/forge-app/`, and run when the owner's steps for them are done.

**Facts this spec relies on** (read Nov 21, 2026, unless marked):

- **Kiroween's submission** needs ([overview](https://kiroween.devpost.com/)):
  - a public GitHub repo with all the source, assets and instructions needed to run the project, an open-source license that GitHub detects and shows in the About section, and the `/.kiro` folder at the root, not gitignored;
  - a URL to the working app, with any login details given in the private submission form;
  - a text description;
  - a public YouTube video under 3 minutes, showing the project working on the device it was built for;
  - a write-up on how Kiro was used, with prompts about hooks, specs, steering, MCP, property-based testing and Kiro powers.
- **Kiroween's judging** has five criteria (overview, read Nov 15). Potential Impact asks, among other things, whether someone would actually use the project. Technological Implementation asks how thoroughly the project uses Kiro. Design, Innovation and Presentation complete the five.
- **GitHub Pages** works for public repos on GitHub Free; private repos need a paid plan. A site is published from a branch, or built and deployed by a custom GitHub Actions workflow ([GitHub docs](https://docs.github.com/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)).
- **Commit emails:** pushed commits show the email set in Git, and GitHub offers a noreply address for people who want theirs private ([GitHub docs](https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-github-user-account/managing-email-preferences/setting-your-commit-email-address)). The repo's 7 commits use an address that isn't a GitHub noreply address. The repo has no remote yet (both checked Nov 21).
- **The samples:** the core library has 13 hand-written descriptions, from "Image inside a list item" (the #311 case) to "Everything at once" (`core/src/samples/`).
- **The editor** already follows the system's light or dark setting outside Jira. The dialog's browser test checks the dark scheme in Chromium ([check record](../../../docs/checks/forge-app-2026-11-20.md)).
- **Jira's REST API** returns an issue's description as ADF from `GET /rest/api/3/issue/{key}?fields=description`. My inference, to confirm on the demo site: opening that URL in a browser while signed in to Jira shows the JSON, so a person can copy it without an API token.

## Glossary

- **The page:** the playground, built from `playground/` into static files.
- **Visitor:** anyone who opens the page.
- **Sample:** one of the core library's hand-written descriptions.
- **The stored document:** the ADF document the page keeps in memory for the open description, as Jira would store it. It changes only when the visitor saves.
- **Save:** in the page, replacing the stored document with the guard's document. Nothing is sent anywhere.
- **Example edit:** a ready-made change to the text, applied with one click.
- **The published page:** the page as GitHub Pages serves it.
- **The dialog, the editor, chip and card, token, locked part, guard, verdict:** as in the forge-app and core specs.

## Requirements

### Requirement 1: The page and its platform

**User story:** As the owner, I want a static page that anyone can open at a public URL, so that Kiroween judges can try Roundtrip without an Atlassian account.

#### Acceptance criteria

1. THE page SHALL be static files (HTML, JavaScript, CSS and images) with no server code, and SHALL work from any static host, including from a sub-path such as `https://<user>.github.io/<repo>/`.
2. THE page SHALL run every conversion and check in the visitor's browser with the core library, and SHALL need no account, sign-in or Atlassian site.
3. THE page SHALL import the core library and the editor from `core/` and `editor/` as packages. It SHALL NOT copy their source, and SHALL NOT import anything from `app/`.
4. THE page SHALL be TypeScript in strict mode, with every dependency pinned to an exact version.
5. THE page SHALL be named "Roundtrip for Jira", SHALL say that it's a playground, and SHALL show no Atlassian logos.
6. THE repo SHALL build the page from its committed source with one command, which the README gives.

### Requirement 2: Samples

**User story:** As a visitor, I want to pick a ready-made Jira description, so that I can see how Roundtrip handles each kind of rich content.

#### Acceptance criteria

1. THE page SHALL offer every sample in the core library, each with its title and one-line description.
2. THE page SHALL open with the sample "Image inside a list item", the case Atlassian's MCP connector drops (`docs/evidence.md`).
3. WHEN a visitor picks a sample, THE page SHALL show it in the editor as Markdown, with its locked parts as chips and cards, and SHALL list the locked parts.
4. THE page SHALL let the visitor reset the open description to the document it was opened with.
5. IF the text or the stored document has changes, and the visitor picks another description or resets, THEN THE page SHALL ask before discarding them.
6. THE samples SHALL stay hand-written, with no data from a real Jira site (structure.md).

### Requirement 3: Edit and check

**User story:** As a visitor, I want to edit the Markdown and see the guard's verdict as I type, as in Jira, so that I can judge what the Jira app does.

#### Acceptance criteria

1. THE page SHALL use the shared editor with the behavior that forge-app Requirement 12 gives it: chips and cards, protected tokens, the tokens-as-text switch, line numbers, Markdown highlighting, problem marks and the keyboard rules.
2. WHILE the visitor edits, THE page SHALL show the verdict, every reason with its line, the counts and the folded diff, against the stored document. It SHALL update them within 1 second after the visitor stops typing.
3. THE verdict SHALL come from the core library's `checkEdit`, the function the Forge app runs before every save, with the same limits.
4. THE page SHALL show the verdict, the problems, the diff and the locked parts with the editor package's own components, as the dialog does.
5. WHEN the visitor selects a problem or a locked part in a list, THE editor SHALL move the cursor to it.

### Requirement 4: Save in the page

**User story:** As a visitor, I want to save an edit and see exactly what Jira would receive, so that I can check that nothing else changed.

#### Acceptance criteria

1. THE page SHALL offer to save only when the verdict for the exact text in the editor is `allowed`.
2. WHEN the visitor saves, THE page SHALL run the guard again against the stored document. IF the verdict is `allowed`, THEN THE page SHALL replace the stored document with the guard's document. THE page SHALL send nothing anywhere.
3. AFTER a save, THE page SHALL show the ADF document the Jira app would write, and the changes from the previous stored document as a folded diff of the JSON. The visitor can then see that untouched blocks and every locked part kept their exact JSON.
4. AFTER a save, THE editor SHALL show the saved document as Markdown, and the next edit SHALL start from it, as it would in Jira.
5. THE page SHALL say, next to the save button and after a save, that a save stays in the page.
6. IF a save is refused, THEN THE page SHALL keep the stored document unchanged, and the visitor's text exactly as typed.

### Requirement 5: Your own description (decision 1)

**User story:** As a Jira user, I want to try Roundtrip on one of my own descriptions without sending it anywhere, so that I can see how it handles my content before I install the app.

#### Acceptance criteria

1. THE page SHALL accept a pasted ADF document, or the JSON that Jira's REST API returns for an issue, and SHALL open the description it holds as the stored document.
2. IF the pasted text isn't JSON, holds no ADF document, or is over the core library's limits, THEN THE page SHALL say why in plain words, and SHALL keep the open description.
3. THE page SHALL hold pasted content only in the browser's memory, SHALL NOT store or send it, and SHALL say so next to the paste box.
4. THE page SHALL explain in numbered steps how to copy a description's JSON from Jira.

### Requirement 6: Example edits (decision 2)

**User story:** As a judge with little time, I want one-click example edits, so that I can see a save and a refusal in seconds.

#### Acceptance criteria

1. THE page SHALL offer example edits that apply to the text in the editor: at least one that the guard allows, and at least one for each of these refusals:
   - a locked part removed, as an agent's rewrite might do;
   - a locked part changed;
   - Markdown that can't be saved, such as a table.
2. IF an example edit can't apply to the open description, such as removing a locked part from a description that has none, THEN THE page SHALL show it as unavailable, and say why.
3. WHEN the visitor applies an example edit, THE page SHALL make it as an ordinary change to the text, which the visitor can see in the diff, undo, or keep editing.
4. THE example edits SHALL get their verdicts from the guard, like typed edits. THE page SHALL NOT script any verdict.

### Requirement 7: Privacy and safety

**User story:** As a visitor, I want the page to send nothing anywhere, so that I can paste my own content safely.

#### Acceptance criteria

1. THE page SHALL load only its own files, from its own origin, and SHALL make no other network requests.
2. THE page SHALL use no analytics, cookies or browser storage, and no outside fonts, scripts, styles or images.
3. THE page SHALL declare a content security policy that stops it from loading anything from, or connecting to, any other origin.
4. THE page SHALL treat every document as data. It SHALL show text, labels and URLs from a document as text, and SHALL NOT run them, insert them as HTML, or open them as links.

### Requirement 8: Layout, theme and keyboard

**User story:** As a visitor, I want the page to look right and work with a keyboard on any common screen, so that I can use it the way I browse.

#### Acceptance criteria

1. THE page SHALL follow the system's light or dark setting.
2. WHERE the window is at least 1,100 pixels wide, THE page SHALL show the editor beside the verdict and the lists. WHERE it is narrower, down to 360 pixels, THE page SHALL stack them.
3. THE page SHALL be usable with the keyboard alone, with a visible focus, and every control SHALL have an accessible name.
4. THE page's text and controls SHALL meet WCAG 2.2 level AA color contrast in both themes.

### Requirement 9: What the page says

**User story:** As a judge, I want a short, honest explanation on the page, so that I know what I'm trying and why it matters.

#### Acceptance criteria

1. THE page SHALL explain in a few sentences what Roundtrip does, and that the same core library and editor run in the Jira app.
2. THE page SHALL say why Roundtrip exists, with sources: JRACLOUD-72631, the request for a plain-text editor in Jira Cloud, with its vote count and the date it was counted; and the #311 reproduction in `docs/evidence.md`.
3. THE page SHALL link every claim to its source or to a check record, and SHALL claim nothing the tests don't show (product.md, rule 4).
4. THE page SHALL link to the repo, where the specs, steering and hooks used to build it are, and to the Jira app's install steps in the README.

### Requirement 10: Tests and checks

**User story:** As the owner, I want the page tested in a real browser, so that the claims in the video and the README are true.

#### Acceptance criteria

1. THE page's logic SHALL be tested offline with Node's test runner: its states and transitions, reading pasted content, and the example edits.
2. THE tests SHALL apply every example edit to every sample it applies to, and SHALL check that the guard's verdict and reason codes are what the example says they will be.
3. A browser test SHALL open the built page in Chromium, served from a sub-path as on GitHub Pages, and check:
   - every sample opens with "No changes yet" and no problems;
   - an allowed edit saves, and the page shows the ADF and its changes;
   - a refused edit can't be saved, and the stored document doesn't change;
   - each example edit, and undo after it;
   - pasting a description, and pasting text that isn't one;
   - the tokens-as-text switch;
   - both themes, and the narrow layout;
   - the whole flow with the keyboard alone;
   - that no request leaves the page's origin;
   - an automated accessibility check, with no serious or critical problems.
4. THE root's quick tests (`npm run test:quick`), which the Kiro hook runs after each task, SHALL include the page's offline tests.
5. AFTER the page is published, the browser test SHALL run against the public URL. THE spec's last task SHALL record its results, the page's size and how long it takes to open, in `docs/checks/playground-<date>.md`.

### Requirement 11: Publishing and Kiroween delivery

**User story:** As the owner, I want the page live at a public URL, and the repo public and complete, so that the Kiroween submission meets the rules.

#### Acceptance criteria

1. THE repo SHALL include a GitHub Actions workflow that builds the page from source and publishes it to GitHub Pages on each push to `main` (decision 3).
2. BEFORE the first push, THE repo's files and history SHALL be checked for secrets and for files that shouldn't be public, and the check record SHALL say what was checked and what was found.
3. THE repo SHALL meet Kiroween's rules: an MIT `LICENSE` that GitHub detects, the `.kiro` folder at the root and not gitignored, and instructions to build and run every part.
4. THE README SHALL give the page's URL, how to use it in numbered steps, how to build and run it locally, and what was tested, with links to the check records.
5. A draft of the Kiroween texts SHALL be in `docs/kiroween.md`: the description, the write-up on how Kiro was used, and a script for a video under 3 minutes. Every claim in them SHALL link to a check record or a source (decision 4).

## Not in this spec

- **Out of scope for the product (product.md):** comments, other fields, Confluence, a CLI, a VS Code extension, OAuth, and a full Jira client.
- **In the forge-app spec:** the Forge app's checks on Jira, its production deploy and its installation link.
- **Worth considering later, not added:**
  - Showing what the two MCP tools would answer for the open description. The answers' shape lives in `app/`, which the page can't import, so it would first have to move into `core/`.
  - A button that simulates another person's edit, to show how a stale version is refused.
  - Showing the description as Jira displays it. That needs an ADF renderer, which is a project of its own.
  - Sharing an edit through a link. The content would travel in the URL.
  - Test runs in Firefox and Safari. Playwright has only Chromium on this machine.

## Known limits

- **Pictures:** images show as cards, not as pictures, because the files live in Jira.
- **No read-back:** a save in the page doesn't reach Jira, so the page can't show what Jira changes when it stores a description. The Jira app checks that (forge-app criterion 7.2).
- **GitHub's own logs:** GitHub serves the page and may log visits, as for any GitHub Pages site. The page itself sends nothing.
- **Browsers:** tested in Chromium only.

## Decisions (Nov 21, 2026)

The owner approved these requirements and chose the recommended option for each decision: paste your own description, example edits, publishing with a GitHub Actions workflow, and Kiro's drafts of the Kiroween texts in `docs/kiroween.md`. product.md and structure.md now say so. The options as they were put to the owner:

1. **Your own description (Requirement 5).** product.md's scope says the page runs on sample documents, and pasting one's own goes beyond that.
   - **Recommended: add it.** It was in the plan of Nov 18 ("paste ADF or pick a sample"). It shows Roundtrip on real content instead of one prepared path, and the core library already refuses what it can't read. Pasted content never leaves the browser, and the page never ships it, so the rule that samples are hand-written still holds.
   - Alternative: samples only.
2. **Example edits (Requirement 6).**
   - **Recommended: add them.** Judges see a save and a refusal in two clicks, and the video can show the #311 refusal without typing. They are generic changes to the text, so they also work on pasted descriptions, and the guard decides every verdict.
   - Alternative: none. The page suggests what to try, in words.
3. **Publishing (criterion 11.1).**
   - **Recommended: a GitHub Actions workflow** that builds the page from source on each push to `main`. The owner sets the Pages source to "GitHub Actions" once. The page then always matches the committed source, and nothing built is committed.
   - Alternative: Kiro builds the page here and pushes it to a `gh-pages` branch. Each update is then a second push, of built files.
   - Either way, every push waits for the owner's approval (tech.md).
4. **The Kiroween texts (criterion 11.5).**
   - **Recommended: Kiro drafts them** in `docs/kiroween.md`: the description, the write-up on how Kiro was used (specs, steering, the hook, the skill, MCP, property-based tests), and a script for a video under 3 minutes. They become public with the repo. structure.md lists `docs/` for evidence, decisions and check records, so this adds one more kind of file there.
   - Alternatives: drafts outside the repo, or none.

## Plan and owner steps

| By | Who | Step | Time |
|---|---|---|---|
| Sat Nov 21 | Owner | Review these requirements and the 4 decisions | 10 min |
| Sun Nov 22 | Kiro | The design and the tasks, then the build | |
| Wed Nov 25 | Kiro | The page built and tested locally, and the repo checked for anything that shouldn't be public | |
| Wed Nov 25 | Owner | Choose the GitHub account and the repo's name. Create the repo as public and empty, with no README, license or `.gitignore`, because the repo has its own | 5 min |
| Wed Nov 25 | Owner | Decide the commit email. The 7 commits use an address that isn't GitHub's noreply one, and the push makes it public. To use the noreply address, set it for this repo yourself (Kiro doesn't change git config), and Kiro rewrites the 7 commits to match before the first push. If GitHub's "Block command line pushes that expose my email" is on, a push with the current address is rejected | 5 min |
| Wed Nov 25 | Owner | Approve adding the remote and pushing `main`. Then, in the repo's Settings, Pages, set the source to "GitHub Actions" | 5 min |
| Thu Nov 26 | Kiro | Run the browser test against the public URL, and record the results | |
| Sun Nov 29 | Owner | Record the video, under 3 minutes | |
| Wed Dec 2 | Owner | Submit on Devpost (due Fri Dec 4, 2:00 PM PT) | |
