# Check record: the playground, Nov 21, 2026

What ran against `playground/` and the editor's new `applyChanges`, what it showed, and what it didn't. Written for `.kiro/specs/playground/` task 10. **The page is published at <https://faizydroid.github.io/roundtrip-for-jira/>, and its browser test passes there** (section "Published, Dec 3, 2026"). The section "Not done yet" lists what's left.

## Setup

- **Machine:** Windows 11, PowerShell 5.1, Node v24.16.0. The disk is shared with other work, so timings carry noise.
- **Pinned versions:** React 19.3.1, Vite 8.3.8, `@vitejs/plugin-react` 6.3.0, TypeScript 5.9.3, axe-core 4.14.1, playwright-core 1.65.1. The core library and the editor come from `core/` and `editor/` as `file:` links.
- **Browser:** Chromium 159.0.8154.6, which Playwright had already installed (revision 1255). Nothing was downloaded.

## Commands and results

| Command | Result |
|---|---|
| `npm test` in `editor/` | **27 tests, all passed,** with 5 new ones for `applyChanges` |
| `npm test` in `playground/` | **107 tests, all passed** |
| `npm run typecheck` in `playground/` | Passed: the page, its tests and the browser test, each in strict mode |
| `npm run build` in `playground/` | Passed. 913 KB of JavaScript (302 KB gzipped), 14 KB of CSS, and a 1 KB page with the content security policy right after `<meta charset>` |
| `npm run test:browser` in `playground/` | **14 browser checks passed,** with no errors in the page, no missing file, and no request outside the page's origin |
| `npm run test:quick` at the root | **285 tests, all passed:** core 66 (50 cases per property), editor 27, app 85, playground 107 |
| `npm --prefix app run test:browser` | **The dialog's 7 checks still pass,** after the changes to the shared editor below |
| `npm run check:public` at the root | Nothing found that blocks a push (section "Before the repo goes public") |

## The playground's offline tests (107)

| Area | What's checked |
|---|---|
| Example edits on every sample (78 tests) | Each of the 6 examples on each of the 13 samples. Where an example applies, the guard's verdict is what its group says: `allowed`, or refused with `TOKEN_MISSING`, `TOKEN_CHANGED`, `TOKEN_DUPLICATE` or `UNSUPPORTED_MARKDOWN`. Where it doesn't apply, it says why. Its changes don't overlap, and none cuts part of a token, which the editor's protection would block |
| Example edits in particular (5 tests) | The #311 image is removed with its lines, and moved out of its list item; a sentence added to an empty description; an inline token moved without leaving a double space; two changes at one place apply as CodeMirror applies them |
| States and transitions (11 tests) | Opening every sample; the page's own copy of a sample; a document the core library can't read; a pasted description kept for picking again; a save, and the next edit starting from it; a refused save keeping the text; no change; Reset after a save; when Save works |
| Pasted JSON (6 tests) | An ADF document; Jira's REST API v3 answer, with the issue's key; an empty description; a key that isn't an issue key; each wrong paste with its own reason; a document over the core library's limit |
| The ADF tab, links and policy (7 tests) | A save's only changed lines are the edited text; keys that only moved don't show; the summary's wording; empty descriptions; the repo's address only from GitHub; every claim has a source; the policy blocks every connection |

## The playground in a browser (14 checks)

The built page, served from `/roundtrip/` on a local port, as GitHub Pages serves a project site. Driven by Playwright in Chromium, at 1,280 by 900 pixels unless stated.

1. Every one of the 13 samples opens with "No changes yet" and no problems. The #311 case comes first, with its screenshot as a card.
2. **The #311 case:** text typed at the end of step 3 saves. The ADF tab opens, the focus moves to the message, and the changed lines are only the edited text. The list item with the screenshot has the same JSON as before. The editor then shows the saved text.
3. Removing the image is refused, with `TOKEN_MISSING`. Save stays disabled, and undo brings the image back.
4. On "Everything at once", each of the 6 examples gets the verdict its group says, and one undo takes each back.
5. Pasting text that isn't JSON is refused with its reason, and the open description stays. Pasting a REST API answer opens it as "Your description (DEMO-7)", with its mention as a chip.
6. "Show tokens as text" shows the Markdown underneath.
7. The dark color scheme: the page, the editor and the cards have dark colors.
8. At 390 by 844 pixels, the editor is above the verdict, and nothing scrolls sideways.
9. **The keyboard alone:** Tab reaches the description list with a visible focus, the arrow key picks the next sample, Tab reaches the editor, and after an edit, Tab reaches Save and Enter saves.
10. **Nothing leaves the page:**
    - the content security policy in the page is the one in `src/policy.ts`;
    - a `fetch` to another origin is blocked by `connect-src`, and never reaches the network;
    - there are no cookies, `localStorage` or `sessionStorage`.

    Across the whole run, all 70 requests went to the page's own origin.
11. The page's links go to their sources, and every outside link opens in a new tab with `noopener noreferrer`.
12. **axe-core, light scheme:** as opened, with the paste panel open, and on the ADF tab after a save. No problems found. Between 50 and 52 rules applied and passed in each of the five axe runs, light and dark.
13. **axe-core, dark scheme:** as opened, and with a refused edit. No problems found.
14. **Near Jira's size limit** (a pasted description of 31,469 characters of JSON): 5 to 6 ms per keystroke as Playwright types, and 307 to 404 ms from the last keystroke to the verdict over three runs, including the 200 ms pause. Requirement 3.2 asks for under 1 second.

**Time to open,** from navigation to the first verdict, over the last run's 14 page loads: 439 to 670 ms. All from the local server, so this doesn't include the network.

## Problems found, and what was done

1. **Removing the image left a blank line in the list.** The core library writes a blank line before a block inside a list item. The example now removes that line too, unless more of the same item follows it. Found by an offline test.
2. **The changed lines' numbers in the diff were too faint** for WCAG AA on the light scheme's red and green line backgrounds. Found by axe-core on the ADF tab. On a changed line, the numbers now take the line's own color. The fix is in the editor's stylesheet, so it applies in the Jira dialog too, whose 7 checks still pass.
3. **The dark scheme had no color for Markdown syntax,** such as list numbers, so they kept the light scheme's gray, which is too faint on the dark background. Found by axe-core. The editor's dark colors now include it. In Jira, Jira's own theme sets this color, so the dialog was not affected.
4. **The ADF diff showed keys that had only moved.** The edited list was written back with `attrs` after `content`, so the diff showed `attrs` as removed and added again (seen in the first screenshot). JSON gives key order no meaning. The diff now compares keys in a fixed order, and the tab says so. The stored document isn't changed by this.
5. **Some content was outside landmarks** (axe-core's "region" rule, moderate). The toolbar, the paste panel, the body and "Why this exists" are now in the page's `main`.
6. **The check before a push missed one of its patterns.** `git grep` read the private-key pattern, which starts with dashes, as an option. Patterns now go after `-e`. To see that the check can fail, two made-up secrets were put in an untracked file: an Atlassian-style token and a private key header. It found both and failed. The file was then deleted.

## Before the repo goes public

`npm run check:public`, run at the end of this work, before the commit:

- **Tracked files:** 102, none named like a secret.
- **Secret patterns:** the history (7 commits) and the files not committed yet, 7 patterns, no matches.
- **Kiroween's rules:** `LICENSE` is MIT, and `.kiro` is tracked (11 files) and not ignored.
- **`.env`:** ignored and not tracked.
- **Commit emails:** 1 distinct address, which isn't a GitHub noreply address. The owner decides about it before the first push.

It has to run again right before the push, on the final history.

## Published, Dec 3, 2026

The owner asked for the rest to be done on Dec 2. This section is task 9.

**Before the first push,** all 13 commits were rewritten with `git filter-branch`, after a backup to a bundle file outside the repo:
- the author and committer email became GitHub's noreply address for the owner's account, so no personal address is public;
- `.kiro/steering/tech.md` lost a local folder path in its rule about Foundry's `forge`. The rule itself stays.

Each new commit was compared with the one it replaced. The only changed file is `tech.md`, and the dates, names and messages are the same. Then `npm run check:public` passed: no secret in 13 commits, and one commit email, the noreply one.

| Step | Result |
|---|---|
| The repo | Public at <https://github.com/faizydroid/roundtrip-for-jira>. GitHub detects the MIT license and shows it in the About section. `.kiro` is at the root, with `hooks`, `skills`, `specs` and `steering` |
| Pages | Turned on through GitHub's API, with GitHub Actions as the source |
| The workflow's first run (46941341337) | Passed on GitHub's `ubuntu-24.04` runner. The build job, with the offline tests at 200 cases per property, took 36 s, and the deploy job 13 s |
| The page | <https://faizydroid.github.io/roundtrip-for-jira/> answers with HTTP 200 and the content security policy. Its script is served gzipped |
| The browser test, against the public page | **All 14 checks passed.** All 70 requests went to `https://faizydroid.github.io`. axe-core found no problems in any of its 5 runs. Near Jira's size limit: 5.7 ms per keystroke, and 318 ms from the last keystroke to the verdict |
| Time to open, over the internet | 467 to 1,865 ms over 14 page loads, from navigation to the first verdict. The two slowest were the first two, before the browser cached anything |

**The demo video,** for the submission (`docs/kiroween.md`, section 3):
- `test/browser/demo.record.ts` recorded it from the public page: 2:41, 1280 by 720, WebM, with title cards and captions, and no voice.
- Its frames were checked at 12 moments in Chromium, which also read its length.
- **The first cut ran 2:56,** too close to Kiroween's 3 minutes. The encoded video runs about 6% longer than the script's own clock (175.7 s for 165.9 s). The second cut drops one example and shortens some pauses, and the script now refuses a clock over 160 s.
- It also saved six screenshots for Devpost's image gallery. Both the video and the screenshots are in `submission/`, which git ignores.

**A wrong year, fixed:** the README and the Kiroween texts said Atlassian removed wiki markup in 2020. Atlassian's announcement is dated Jun 20, 2019 (the forum's own data for that post).

## Not done yet

| What | Blocked by | Steps |
|---|---|---|
| The video on YouTube, and the Devpost form | The owner's accounts | **Owner:** upload `submission/roundtrip-demo.webm` as Public, then fill in the form from `docs/kiroween.md`, section 5 |
| Copying a description's JSON from Jira, as the paste panel says | A signed-in browser on a Jira site | Open `/rest/api/3/issue/<key>?fields=description` on the demo site, and paste the page into the playground |

## What this does not show

- **One browser.** Chromium only, at three window sizes. Not Firefox or Safari, which Playwright doesn't have on this machine.
- **The example edits were checked on the 13 samples,** not on any description someone might paste. On a pasted one, the guard still decides each verdict, so an example could be refused where its group says it saves.
- **The steps for copying JSON from Jira** rely on reports in Atlassian's community that a signed-in browser shows the REST API's JSON. They weren't tried here.
- **"Nothing leaves the page"** covers the page's own requests. GitHub serves the page, and may log visits, as for any GitHub Pages site.
- **Accessibility** was checked with axe-core and the keyboard. No screen reader was used, and axe can't judge everything.
- **Timings** are from this machine, first on a local server and then over its internet connection. Other machines and networks will differ.
