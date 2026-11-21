# Kiroween 2026: drafts for the submission

Drafts for the owner to edit and paste into Devpost: the description, the write-up on how Kiro was used, and a video script under 3 minutes. Written by Kiro on Nov 21, 2026 (playground spec, criterion 11.5). Every claim links to a record or a source. Where something wasn't used, the write-up says so. Numbers are as of Nov 21. Recheck them before submitting.

**Category:** Resurrection. **Due:** Fri Dec 4, 2:00 PM PT. **Plan:** record Sun Nov 29, submit Wed Dec 2.

## 1. The description

**Roundtrip for Jira: plain-text editing for Jira, back, without losing anything.**

Jira Cloud used to let people write descriptions as plain text, in wiki markup. In 2020, Atlassian removed wiki markup from the new editor, and pointed people to Markdown typed into the rich editor instead ([Atlassian's announcement](https://community.developer.atlassian.com/t/jira-cloud-new-issue-view-editor-changes/29993)). Six years later, there's still no plain-text mode. The request for one, [JRACLOUD-72631](https://jira.atlassian.com/browse/JRACLOUD-72631), had 1,789 votes on Nov 18, 2026.

Plain text matters more now, because AI agents edit Jira too, and they work in text. The catch is that a Jira description holds things plain text can't show: screenshots, panels, mentions, status lozenges. Convert to text and back, and something gets lost. On Nov 18, 2026, an edit through Atlassian's own MCP connector dropped a screenshot inside a list item, with no error, and Jira deleted the attachment ([the reproduction](evidence.md), [atlassian-mcp-server #311](https://github.com/atlassian/atlassian-mcp-server/issues/311)).

Roundtrip brings plain-text editing back, safely:

- **Locked parts.** Everything Markdown can't show becomes a locked token in the text, such as `[@Alex Example](locked:mention/1)`, or a fenced block for a screenshot or panel. In the editor, they show as protected chips and cards. You can move them, but not change them.
- **The guard.** Every save is checked against what was there before. If a locked part would change or disappear, or the result wouldn't match your text, the save is refused, and you see exactly why, line by line.
- **Jira's own format.** Saves write Jira's document format (ADF) directly. Blocks you didn't touch keep their exact JSON.

**What's in it:**
- **The playground** (this entry's app URL): a web page that runs the same guard and editor on sample descriptions, or on one you paste, with no Atlassian account. It sends nothing anywhere.
- **A Jira app** (Forge): "Edit as Markdown" in an issue's ••• menu, two MCP tools so agents can read and update descriptions through the guard, a skill that teaches agents the safe routine, and a Rovo agent that uses it.

**What's tested,** in the repo's check records ([core](checks/core-2026-11-19.md), [Forge app](checks/forge-app-2026-11-20.md), [playground](checks/playground-2026-11-21.md)):
- 285 offline tests in four packages, including property-based tests that each run 2,000 generated cases;
- 21 checks of the real dialog and the playground in Chromium, including an accessibility check with axe-core;
- a deploy and install of the Jira app on a demo site.

The Jira app hasn't run against Jira yet, and the README says so.

**Links:** the playground: `<the GitHub Pages URL>`. The code: `<the repo URL>`.

## 2. How Kiro was used

Kiro built all of Roundtrip in the Kiro IDE, across three specs. The owner set the rules and made the decisions, and Kiro did the research, the code, the tests and the records.

### Spec-driven development

- **Three specs, in order:**
  - [the core library](../.kiro/specs/core/);
  - [the Forge app](../.kiro/specs/forge-app/);
  - [the playground](../.kiro/specs/playground/).
- **Each spec has requirements with EARS acceptance criteria, a design and tasks.** The owner approved each spec's requirements before any of its code. They end with the decisions Kiro couldn't make alone, with options and a recommendation. Examples:
  - acting only as the user (`asUser()`), not with Atlassian's `asApp()` workaround;
  - a required dry run for the agents' update tool;
  - whether the playground may open a pasted description.
- **Each spec ends with a check that ran, recorded in `docs/checks/`.** The designs list "points to verify" that only a real deploy could settle. Two failed at the first deploy:
  - Forge's 255-character limit on tool descriptions;
  - Forge's bundler, which couldn't compile the code.

  Both are fixed and recorded ([Forge app check record, problems 7 to 9](checks/forge-app-2026-11-20.md)).
- **Compared with vibe coding:** the questions came up before the code, in the requirements, where they were cheap to answer. Scope additions also went through the spec. When the owner asked for an agent skill on Nov 20, it went into the product's scope and the requirements first, then the design and tasks.

### Steering

[Three steering files](../.kiro/steering/) carry the rules into every session:
- **`product.md`:**
  - the scope, fixed, with "ask the owner before adding anything";
  - "never lose content";
  - "honest claims only";
  - no data leaving Atlassian.

  The honesty rule is why every README claim sits in a "What was tested" table with links. The scope rule is why the playground's paste feature was a decision for the owner, not a quiet addition.
- **`tech.md`:**
  - the stack, and Forge's limits;
  - the machine's quirks: a shared disk, so rerun a timeout once before calling it a bug;
  - git rules: no push without approval.

  One line prevented a real mistake: "Never run plain `forge`", because on this machine that's Foundry's Ethereum tool, not Atlassian's CLI. Every Forge command ran the pinned CLI through Node.
- **`structure.md`:**
  - the layout and the dependency rule: the core library imports nothing, and the editor imports only the core;
  - every spec ends with a recorded check.

### Hooks

- **[`.kiro/hooks/test-after-task.json`](../.kiro/hooks/test-after-task.json),** made with Kiro's hook tool: when a spec task is marked done, it runs the offline tests of all four packages (`npm run test:quick`). So a task can't be marked done on broken tests without it showing.

### MCP

- **Kiro used Atlassian's Rovo MCP server to find the bug Roundtrip fixes.** Connected in Kiro with OAuth, it created a test issue, uploaded an image, and wrote the description three times through the connector's own tools. The third write dropped the image ([the reproduction](evidence.md)).
- **The Jira app exposes its own MCP server** (`rovo:mcp`), so agents such as Kiro can edit descriptions through the guard. Connecting Kiro to it needs a site admin to turn the tools on. It's planned and not done yet.

### Agent skills

- **The app's skill, [`edit-jira-description`](../app/skills/edit-jira-description/SKILL.md),** teaches any agent the safe routine: read, edit, dry run, show the diff, ask, save.
- **Kiro's copy is in [`.kiro/skills/`](../.kiro/skills/edit-jira-description/SKILL.md).** Kiro lists it as an available skill in this workspace, and a test fails if the two copies differ.

### Property-based testing

- **The core library has 9 properties, written with fast-check, each run on 2,000 generated cases** ([core check record](checks/core-2026-11-19.md). The ninth, for the editor's token scan, is in the [Forge app check record](checks/forge-app-2026-11-20.md)). Among them:
  - a round trip with no edit returns the same document;
  - every edit that touches a locked part is refused with the right code;
  - a text-only edit keeps every locked part and every untouched block;
  - random input never makes the library throw.
- **What the property tests caught that example tests missed:**
  - 26 of 388 generated blocks were locked when they didn't need to be, because some formatting, such as bold next to punctuation, couldn't be written back;
  - in the editor, a property test showed that its first token scanner missed tokens in some lists, so the editor now uses the core library's own parser ([Forge app check record, problem 1](checks/forge-app-2026-11-20.md)).
- **Slow inputs, a separate set of tests,** found a denial-of-service input: one edit kept the guard busy for 177.6 seconds. Now it's refused in under a millisecond.
- **A mutation check broke the code nine ways on purpose.** Each breakage made at least one test fail.

### Not used

- Kiro powers;
- Kiro Crew;
- custom agents in Kiro;
- Kiro's CLI or web app.

## 3. Video script (2:45)

Record in a browser at 1280 by 800, with the playground's public URL. Each scene says what to show, then what to say.

| Time | Show | Say |
|---|---|---|
| 0:00–0:15 | JRACLOUD-72631 with its vote count, then Atlassian's 2020 post about removing wiki markup | "Jira Cloud took away plain-text editing in 2020. Almost 1,800 people are still asking for it back." |
| 0:15–0:35 | `docs/evidence.md`: step C, and the empty attachment list | "And now AI agents edit Jira in text. When we tested Atlassian's own connector, an agent's edit dropped an image from a list, and Jira deleted the file." |
| 0:35–1:05 | The playground: the #311 sample, the locked screenshot card, then typing at the end of step 3. The verdict turns to Ready to save | "Roundtrip brings plain text back, safely. Anything text can't show is locked. You can edit everything else, and the guard checks every change as you type." |
| 1:05–1:30 | Save, then the ADF tab: only the edited line changed | "This is what Jira would get. Only my line changed. The screenshot's JSON is exactly what it was." |
| 1:30–1:55 | Try an example: "Remove a locked part". The refusal and its reason. Undo | "An agent's rewrite can drop the screenshot. Roundtrip refuses the save, and says exactly why." |
| 1:55–2:15 | Paste your own: a description's JSON from Jira's REST API. Then the page's note that nothing leaves the browser | "Try it on your own description. It stays in your browser. The page can't connect anywhere." |
| 2:15–2:35 | The repo's `.kiro` folder: the three specs, the steering, the hook, and a property test failing, then passing | "Kiro built it from three specs, with steering rules and a hook that runs the tests after every task. Property tests on thousands of generated documents caught what example tests missed." |
| 2:35–2:45 | The playground, then the README's test table | "Roundtrip for Jira. Plain text is back, and nothing gets lost." |

If the Jira app works on the demo site by Nov 29, replace 1:55–2:15 with "Edit as Markdown" on the real issue with a pasted screenshot. Keep the same lines about the guard.

**Before recording:**
- The video may not show third-party trademarks without permission (Kiroween's rules). Showing Jira's public tracker and Atlassian's post is a judgment call for the owner. The narration can carry the facts instead.
- No API tokens, emails or site addresses on screen.

## 4. Before submitting

- [ ] The repo is public, with the MIT license shown in GitHub's About section, and `/.kiro` at the root.
- [ ] The playground is live at its GitHub Pages URL, and the browser test passed against it (the playground's task 9).
- [ ] The README and this file have the real URLs, in place of the placeholders.
- [ ] The video is on YouTube, public, and under 3 minutes.
- [ ] The Devpost form: Resurrection; the description and the write-up from this file; the repo and playground URLs; the video.
