# Kiroween 2026: drafts for the submission

Texts for the owner to paste into Devpost: the story ("About the project"), the write-up on how Kiro was used, the video, and the form's fields. Written by Kiro on Nov 21, 2026 (playground spec, criterion 11.5), and updated on Dec 3 after publishing and again for the narrated video. Every claim links to a record or a source. Where something wasn't used, the write-up says so. All links are full URLs, so sections 1 and 2 paste into Devpost as they are. Section 1 is a block to copy whole. Copy section 2 from this file's source, such as the editor or GitHub's "Raw" view, not from a rendered page, so the Markdown and its links come along.

**Category:** Resurrection. **Due:** Fri Dec 4, 2:00 PM PT (Sat Dec 5, 3:30 AM IST).

**Status, Dec 4:** the repo and the playground are public, and the narrated video, its captions and a thumbnail are in `submission/` (section 3). Left for the owner: watching the video once with sound, uploading it to YouTube, and the form (section 5).

- **The playground:** <https://faizydroid.github.io/roundtrip-for-jira/>
- **The repo:** <https://github.com/faizydroid/roundtrip-for-jira>

## 1. About the project

For Devpost's "About the project" field. The block uses Devpost's own headings, so paste all of it over the template. On GitHub, the block's copy button copies it as Markdown.

```markdown
## Inspiration

Jira Cloud used to let people write descriptions as plain text, in wiki markup. In June 2019, Atlassian announced that the new editor had dropped it, and pointed people to Markdown typed into the rich editor instead ([Atlassian's announcement](https://community.developer.atlassian.com/t/jira-cloud-new-issue-view-editor-changes/29993)). Seven years later, Jira Cloud still has no plain-text mode. The request for one, [JRACLOUD-72631](https://jira.atlassian.com/browse/JRACLOUD-72631), had 1,794 votes on Dec 3, 2026.

Plain text matters more now, because AI agents edit Jira too, and they work in text. But a Jira description holds things plain text can't show: screenshots, panels, mentions, status lozenges. Convert to text and back, and something gets lost. On Nov 18, 2026, we reproduced it with Atlassian's own MCP connector: one edit dropped a screenshot inside a list item, with no error or warning, and Jira then deleted the attachment ([the reproduction](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/evidence.md), [atlassian-mcp-server #311](https://github.com/atlassian/atlassian-mcp-server/issues/311)).

So we set out to bring back what Jira Cloud took away in 2019, plain-text editing, for people and for agents, without that loss.

## What it does

Roundtrip lets you edit a Jira issue's description as plain Markdown, by hand or with an AI agent, and refuses any save that would lose something.

- **Locked parts.** Everything Markdown can't show becomes a locked token in the text, such as `[@Alex Example](locked:mention/1)`, or a fenced block for a screenshot or panel. In the editor, they show as protected chips and cards. You can move them, but not change them.
- **The guard.** Every save is checked against what was there before. If a locked part would change or disappear, or the result wouldn't match your text, the save is refused, and you see exactly why, line by line.
- **Jira's own format.** Saves write Jira's document format (ADF) directly. Blocks you didn't touch keep their exact JSON.

It comes in two parts:

- **The playground,** <https://faizydroid.github.io/roundtrip-for-jira/>: a web page that runs the same guard and editor on sample descriptions, or on one you paste, with no Atlassian account. It sends nothing anywhere.
- **A Jira app** (Forge): "Edit as Markdown" in an issue's ••• menu, two MCP tools so agents can read and update descriptions through the guard, with a dry run that previews the change, a skill that teaches agents that routine, and a Rovo agent that uses it. The app is deployed and installed on a demo site, but its functions haven't run on Jira yet.

## How we built it

- **With Kiro, spec first.** Kiro built Roundtrip in the Kiro IDE from [three specs](https://github.com/faizydroid/roundtrip-for-jira/tree/main/.kiro/specs): the core library, the Forge app and the playground. Each has EARS requirements, a design and tasks, and each spec's requirements were approved before any of its code. [Steering files](https://github.com/faizydroid/roundtrip-for-jira/tree/main/.kiro/steering) carried rules such as "never lose content" and "honest claims only" into every session, and a hook ran every offline test whenever a spec task was marked done. [How Kiro was used](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/kiroween.md#2-how-kiro-was-used) has the details.
- **A core library with no Atlassian dependency,** in strict TypeScript. It turns ADF into Markdown with locked tokens, reads Markdown back into ADF, and runs the guard. The same code runs in the Forge functions, the playground and the tests.
- **One editor,** in React and CodeMirror, shared by the Jira dialog and the playground. It shows the locked tokens as chips and cards.
- **The Forge app** calls Jira's REST API as the user, with `asUser()`, and offers its two tools through one `rovo:mcp` module. Rolldown bundles its functions.
- **The playground** is a static page on GitHub Pages, built and published by GitHub Actions, with a content security policy that blocks requests to other origins.
- **The tests** are fast-check properties, example tests, adversarial tests for slow inputs, and Playwright checks in Chromium, with axe-core for accessibility.
- **The demo video** is code too: an HTML page draws the motion graphics over screenshots of the published playground, and Kokoro-82M, an open-weight voice model, reads the narration.

## Challenges we ran into

- **Markdown can't write everything ADF can.** Early on, 26 of 388 generated blocks were locked when they didn't need to be, because some formatting, such as bold next to punctuation, couldn't be written back. Property tests found it. After a rewrite of the inline writer, the only blocks locked in generated documents are paragraphs that hold only line breaks, which are locked on purpose ([core check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/core-2026-11-19.md)).
- **An input that froze the guard.** The adversarial tests found a 100,000-character edit of `*a*a*a…` that kept the guard busy for 177.6 seconds. A one-pass count before reading now refuses it in under a millisecond.
- **Jira can't refuse a stale write.** Its edit endpoint has no conditional update. So the app reads the description again just before saving and refuses with `STALE_BASE` if it changed. It sends the write once, reads it back, and checks the issue's history for anyone else's change in between. The tests check all of this against a fake Jira.
- **Forge's limits.** Forge's own bundler couldn't compile the code, so the app bundles its functions with Rolldown and Forge uploads them as they are. `forge lint` found that tool descriptions are capped at 255 characters. And every step of a save has a time budget, because Forge stops functions called from the UI at 25 seconds and tools at 55 ([Forge app check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/forge-app-2026-11-20.md)).

## Accomplishments that we're proud of

- **The #311 loss is refused.** Drop the screenshot as the connector did, and the guard refuses the save with `TOKEN_MISSING`, the line the screenshot was on, and how to fix it. One undo brings it back.
- **Round trips are tested, not assumed.** There are 9 fast-check properties, each run on 2,000 generated cases. Among them: ADF to Markdown and back with no edit returns the same document, and every edit that touches a locked part is refused with the right code. A mutation check broke the code nine ways on purpose, and each breakage made at least one test fail.
- **285 offline tests** in four packages, plus 21 checks of the Jira dialog and the playground in Chromium, and the playground's 14 browser checks again against the published page. axe-core found no problems on the published playground, in light and dark ([playground check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/playground-2026-11-21.md)).
- **Nothing leaves the playground.** Its content security policy blocks requests to other origins. In the browser test of the published page, all 70 requests went to the page's own origin, and the page kept no cookies or local storage.
- **The Jira app is deployed and installed** on a demo site, with two scopes (`read:jira-work` and `write:jira-work`), and `forge eligibility` reports it eligible for Atlassian's Runs on Atlassian program.

## What we learned

- **Questions are cheaper before the code.** With specs, the open questions came up in the requirements, where they were cheap to answer: whether the app acts only as the user, whether the agents' update tool needs a dry run, and whether the playground may open a pasted description.
- **Property tests find what examples miss.** The needless locks, and an editor token scanner that missed tokens in some lists, both got past the example tests.
- **Some facts only a deploy can settle.** The designs listed "points to verify", and two of them failed at the first deploy.
- **A lossy conversion can cost more than formatting.** In the #311 test, losing one image node also cost the attachment: Jira deleted it.
- **One line of steering can prevent a real mistake.** "Never run plain `forge`" kept Kiro off this machine's other `forge`, an Ethereum tool, and on Atlassian's pinned CLI.

## What's next for Roundtrip for Jira

- **Run the Jira app on a real site.** None of its functions has run on Jira yet. The first run needs a person in Jira to choose "Edit as Markdown" and allow access. Then come the checks its spec lists, such as the #311 case through the dialog and the update tool, a lossy edit, a stale edit, and what Jira changes when the description is read back.
- **Connect agents to its MCP tools.** Once a site admin turns the tools on, Kiro and other MCP clients can edit descriptions through the guard.
- **Test with real agents' edits.** The property tests draw Markdown from 41 snippets written by hand, not from what agents actually write.
```

## 2. How Kiro was used

Kiro built all of Roundtrip in the Kiro IDE, across three specs. The owner set the rules and made the decisions, and Kiro did the research, the code, the tests and the records.

### Spec-driven development

- **Three specs, in order:**
  - [the core library](https://github.com/faizydroid/roundtrip-for-jira/tree/main/.kiro/specs/core);
  - [the Forge app](https://github.com/faizydroid/roundtrip-for-jira/tree/main/.kiro/specs/forge-app);
  - [the playground](https://github.com/faizydroid/roundtrip-for-jira/tree/main/.kiro/specs/playground).
- **Each spec has requirements with EARS acceptance criteria, a design and tasks.** The owner approved each spec's requirements before any of its code. They end with the decisions Kiro couldn't make alone, with options and a recommendation. Examples:
  - acting only as the user (`asUser()`), not with Atlassian's `asApp()` workaround;
  - a required dry run for the agents' update tool;
  - whether the playground may open a pasted description.
- **Each spec ends with a check that ran, recorded in `docs/checks/`.** The designs list "points to verify" that only a real deploy could settle. Two failed at the first deploy:
  - Forge's 255-character limit on tool descriptions;
  - Forge's bundler, which couldn't compile the code.

  Both are fixed and recorded ([Forge app check record, problems 7 to 9](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/forge-app-2026-11-20.md)).
- **Compared with vibe coding:** the questions came up before the code, in the requirements, where they were cheap to answer. Scope additions also went through the spec. When the owner asked for an agent skill on Nov 20, it went into the product's scope and the requirements first, then the design and tasks.

### Steering

[Three steering files](https://github.com/faizydroid/roundtrip-for-jira/tree/main/.kiro/steering) carry the rules into every session:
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

- **[`.kiro/hooks/test-after-task.json`](https://github.com/faizydroid/roundtrip-for-jira/blob/main/.kiro/hooks/test-after-task.json),** made with Kiro's hook tool: when a spec task is marked done, it runs the offline tests of all four packages (`npm run test:quick`). So a task can't be marked done on broken tests without it showing.

### MCP

- **Kiro used Atlassian's Rovo MCP server to find the bug Roundtrip fixes.** Connected in Kiro with OAuth, it created a test issue, uploaded an image, and wrote the description three times through the connector's own tools. The third write dropped the image ([the reproduction](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/evidence.md)).
- **The Jira app exposes its own MCP server** (`rovo:mcp`), so agents such as Kiro can edit descriptions through the guard. Connecting Kiro to it needs a site admin to turn the tools on. It's planned and not done yet.

### Agent skills

- **The app's skill, [`edit-jira-description`](https://github.com/faizydroid/roundtrip-for-jira/blob/main/app/skills/edit-jira-description/SKILL.md),** teaches any agent the safe routine: read, edit, dry run, show the diff, ask, save.
- **Kiro's copy is in [`.kiro/skills/`](https://github.com/faizydroid/roundtrip-for-jira/blob/main/.kiro/skills/edit-jira-description/SKILL.md).** Kiro lists it as an available skill in this workspace, and a test fails if the two copies differ.

### Property-based testing

- **The core library has 9 properties, written with fast-check, each run on 2,000 generated cases** ([core check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/core-2026-11-19.md). The ninth, for the editor's token scan, is in the [Forge app check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/forge-app-2026-11-20.md)). Among them:
  - a round trip with no edit returns the same document;
  - every edit that touches a locked part is refused with the right code;
  - a text-only edit keeps every locked part and every untouched block;
  - random input never makes the library throw.
- **What the property tests caught that example tests missed:**
  - 26 of 388 generated blocks were locked when they didn't need to be, because some formatting, such as bold next to punctuation, couldn't be written back;
  - in the editor, a property test showed that its first token scanner missed tokens in some lists, so the editor now uses the core library's own parser ([Forge app check record, problem 1](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/forge-app-2026-11-20.md)).
- **Slow inputs, a separate set of tests,** found a denial-of-service input: one edit kept the guard busy for 177.6 seconds. Now it's refused in under a millisecond.
- **A mutation check broke the code nine ways on purpose.** Each breakage made at least one test fail.

### The demo video

- **Kiro made the narrated video in [`video/`](https://github.com/faizydroid/roundtrip-for-jira/tree/main/video).**
  - `capture.ts` screenshots the published playground in each state the video shows. It only clicks, types and scrolls, so every verdict on screen comes from the page's own guard.
  - The motion graphics are an HTML page, `video/comp/`, where every frame is a function of time. `render.ts` draws the frames in Chromium and encodes them with ffmpeg.
  - The narration is read by [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open-weight voice model (Apache 2.0) that runs on this machine, with no account. Kiro checked how it says each name from its phonemes, and fixed "Kiro" and "Jira".
  - The narration drives the timing: Kokoro gives each word's start and end, and each zoom, ring and callout starts at the moment its phrase is spoken.
  - The music and sound effects are synthesized in `sound.ts`, so no outside audio is used.
- **Kiro reviewed each render** in stills and contact sheets, and fixed what it found, such as zooms that cut lines of text, a ring that never showed, and a QR code that was on screen for half a second ([video check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/video-2026-12-03.md)).
- **The first, silent video** came from a Playwright script, [`demo.record.ts`](https://github.com/faizydroid/roundtrip-for-jira/blob/main/playground/test/browser/demo.record.ts), that drives the published page and adds title cards and captions.

### Powers

- **The ElevenLabs power.** Kiro used its voice-settings guide for the video's ElevenLabs option, with the guide's starting point for narration: stability 0.7, similarity 0.5, no added style. It also checked that option's API calls against ElevenLabs' documentation. The video itself doesn't use ElevenLabs: there was no API key, so its voice is Kokoro's.

### Not used

- Kiro Crew;
- custom agents in Kiro;
- Kiro's CLI or web app.

## 3. The video

**Rendered:** `submission/roundtrip-demo.mp4`, with its captions in `submission/roundtrip-demo.srt`, in the repo's folder on this machine. Git ignores `submission/`.
- **Format:** 2:23, 1920 by 1080, 30 fps, H.264 and AAC. Narrated, with music and sound effects, at -16 LUFS ([video check record](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/video-2026-12-03.md)).
- **The voice:** "af_heart", the best-graded voice of [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open-weight model (Apache 2.0), made on this machine. The end card credits it.
- **Upload it to YouTube as Public,** and add the SRT file as its subtitles, with timing. A title could be "Roundtrip for Jira: Kiroween 2026 demo". A description could be:

  ```
  Edit Jira issue descriptions as plain Markdown, by hand or with an AI agent, without losing images, panels or mentions. A guard refuses any save that would drop something. Built with Kiro for Kiroween 2026.

  Try it, no account needed: https://faizydroid.github.io/roundtrip-for-jira/
  Code (MIT): https://github.com/faizydroid/roundtrip-for-jira
  Narration: Kokoro-82M (Apache 2.0), voice af_heart. The music and sounds are synthesized.
  ```
- **To use ElevenLabs instead,** add a key to `.env`, then run `npm --prefix video run voice` and render again. On ElevenLabs' free plan, its output is for non-commercial use only, and it asks for "elevenlabs.io" in the title of what you publish ([ElevenLabs' help center](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform)). Paid plans include a commercial license.
- **No third-party logos:** it shows the playground, its own graphics, and an illustration of the #311 test. "Jira" and "Atlassian" appear as names in the text.
- **Watch it once with sound before uploading.** Kiro checked the sound by measurement only.

| About | What it shows |
|---|---|
| 0:00 | What died: wiki markup, dropped in 2019, and the request's 1,794 votes |
| 0:13 | Why now: an illustration of the #311 test, where an image is dropped and Jira deletes the attachment |
| 0:32 | Roundtrip for Jira: by hand or with an AI agent |
| 0:44 | The playground: the screenshot as a locked card |
| 0:54 | Typing, the live verdict and the diff |
| 1:03 | Save, then the ADF tab: only the edited line changed |
| 1:14 | Remove a locked part, as a careless agent might: refused, with the reason. Undo |
| 1:25 | Everything at once: ten locked parts in one description, then the tokens as text |
| 1:38 | The Forge app: Edit as Markdown, two MCP tools, the skill and the Rovo agent |
| 1:53 | Built with Kiro: three specs, steering, the hook, 285 tests and the property tests |
| 2:10 | Try it in your browser: the address and a QR code |
| 2:16 | End card |

To build it again, see the README's commands for the narrated demo video. The first, silent video is still in `submission/roundtrip-demo.webm` (2:41, 1280 by 720), made by `PLAYGROUND_URL=https://faizydroid.github.io/roundtrip-for-jira/ npm --prefix playground run record:demo`.

## 4. Before submitting

- [x] The repo is public, with the MIT license shown in GitHub's About section, and `/.kiro` at the root.
- [x] The playground is live, and the browser test passed against it (the playground's task 9).
- [x] The README and this file have the real URLs.
- [x] The narrated video is rendered, at 2:23, with captions, in Kokoro's "af_heart" voice.
- [x] The thumbnail and the gallery images are in `submission/`, and the texts in sections 1 and 2 use full links (Dec 4).
- [ ] **(owner)** Watch the video once with sound. If the voice or the music should change, say so: Kokoro has other voices, and ElevenLabs works with a key in `.env`.
- [ ] **(owner)** Upload `submission/roundtrip-demo.mp4` to YouTube as Public, with `submission/roundtrip-demo.srt` as its subtitles, and copy its link.
- [ ] **(owner, optional)** For the Social Blitz and Blog bonus prizes, publish the post in section 5 and the blog in section 6, then put their URLs in the form.
- [ ] **(owner)** Fill in the Devpost form (section 5), and submit by Fri Dec 4, 2:00 PM PT.

## 5. The Devpost form

The field names follow Devpost's form for Kiroween 2026, as the owner saw it on Dec 4.

| Field | What to enter |
|---|---|
| Project name | Roundtrip for Jira |
| Elevator pitch (the short tagline) | Edit Jira descriptions as plain Markdown, by hand or with an AI agent, without losing images, panels or mentions. A guard refuses any save that would drop something. (165 characters) |
| Thumbnail | `submission/thumbnail.png`, 1200 by 800 (3:2): the video's title frame |
| About the project (the story) | Section 1's block, pasted over Devpost's template. It has the template's seven headings, from "Inspiration" to "What's next for Roundtrip for Jira". The field takes Markdown, so the lists and links carry over |
| Built with | `kiro, claude, typescript, react, codemirror, vite, rolldown, node.js, atlassian-forge, rovo, mcp, fast-check, playwright, axe-core, github-actions, github-pages, ffmpeg, kokoro`. `claude` names the model behind Kiro's agent (Claude Opus 5.5 in the Dec 4 session). Leave out `kiro-cli`: section 2 says Kiro's CLI wasn't used |
| Try it out | Two links: <https://faizydroid.github.io/roundtrip-for-jira/> (the playground) and <https://github.com/faizydroid/roundtrip-for-jira> (the code) |
| Demo video URL | The YouTube link. The form takes YouTube only, set to Public (not unlisted), and reviews the first 3 minutes; the video is 2:23 |
| Image gallery | Ten images from `submission/`, all PNG, 1200 by 800 (3:2) and under 1 MB, in the video's order: `thumbnail.png`, `gallery-7-problem.png` (the #311 illustration), `gallery-1-locked.png` to `gallery-6-dark.png` (the playground), `gallery-8-jira-app.png` and `gallery-9-kiro.png` (frames from the video) |
| Category | Resurrection |
| Public GitHub repo URL | <https://github.com/faizydroid/roundtrip-for-jira>. Checked on Dec 4: public, MIT shown in the About section, `/.kiro` at the root and not in `.gitignore` |
| URL to a working demo | <https://faizydroid.github.io/roundtrip-for-jira/> |
| Testing instructions or credentials | The first block below |
| Explain how your project meets the main technology requirement | The second block below. Section 2 is the full write-up, and the block links to it |
| Disclose any pre-existing code or work | The third block below |

### The form's own questions

These answers are plain text, since the form's questions may not show Markdown.

**Testing instructions or credentials:**

```text
No login or credentials are needed. Open https://faizydroid.github.io/roundtrip-for-jira/

1. The page opens on the #311 case: a screenshot under step 2 of a list, shown as a locked card. You can move it, but not change it.
2. Edit the text. The verdict on the right updates as you type, and the Changes tab shows the diff.
3. Under "Try an example", choose "Remove a locked part", as an agent's rewrite might. The guard refuses the save with TOKEN_MISSING and the line the screenshot was on. Undo (Ctrl+Z) brings it back.
4. Choose "Add a sentence", then Save. The ADF tab shows what the Jira app would write: only the edited block changes, and the screenshot's JSON stays exactly as it was.
5. In "Description", pick "Everything at once" (ten locked parts in one description), then tick "Show tokens as text" to see the Markdown underneath.
6. Optional: "Paste your own" takes a description's JSON from Jira's REST API (GET /rest/api/3/issue/{key}?fields=description). It stays in your browser tab.

Saves stay in the page, and nothing is sent to Jira or anywhere else. The Jira app (Forge) is in the repo and installed on our demo site, but its functions haven't run on Jira yet, and others can't install it until its production deploy.
```

**Explain how your project meets the main technology requirement:**

```text
Kiro built all of Roundtrip in the Kiro IDE. I set the rules and made the decisions; Kiro's agent did the research, the code, the tests and the records. The full write-up, with links: https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/kiroween.md#2-how-kiro-was-used

- Specs: three specs in .kiro/specs, for the core library, the Forge app and the playground. Each has EARS requirements, a design and tasks, and each spec's requirements were approved before any of its code. Each spec ends with a check that ran, recorded in docs/checks. Two of the designs' "points to verify" failed at the first deploy (Forge's 255-character limit on tool descriptions, and its bundler), and both are fixed and recorded.
- Steering: three files in .kiro/steering. product.md fixes the scope and the rules "never lose content" and "honest claims only". tech.md holds the stack, Forge's limits and this machine's rules, such as "never run plain forge", because here that's an Ethereum tool of the same name. structure.md holds the layout and its dependency rule.
- Hooks: .kiro/hooks/test-after-task.json, made with Kiro's hook tool. When a spec task is marked done, it runs the offline tests of all four packages, 285 tests.
- MCP: Kiro used Atlassian's Rovo MCP server to reproduce the bug Roundtrip fixes: a description written through the connector lost its screenshot, and Jira deleted the attachment. The Jira app exposes its own MCP tools (rovo:mcp), so agents can edit descriptions through the guard.
- PBT: 9 fast-check properties, each run on 2,000 generated cases. Among them: a round trip with no edit returns the same document, and every edit that touches a locked part is refused. They caught bugs the example tests missed: 26 of 388 generated blocks locked when they didn't need to be, and an editor token scanner that missed tokens in some lists.
- Agent skills: the app's edit-jira-description skill teaches agents the safe routine (read, edit, dry run, show the diff, ask, save). Kiro's copy is in .kiro/skills, and a test keeps the two identical.
- Powers: the ElevenLabs power's voice-settings guide set up the demo video's ElevenLabs option. The final video uses Kokoro-82M instead, because there was no ElevenLabs key.
- Not used: Kiro Crew, custom agents, and Kiro's CLI or web app.
```

**Disclose any pre-existing code or work:**

```text
No pre-existing code of ours, and no boilerplate, starter kit or template. Roundtrip is a new project: the repo's first commit is from Nov 18, 2026, inside the submission period, and all of its code was written for it with Kiro.

It uses standard open-source libraries, listed in each folder's package.json (such as React, CodeMirror, Vite, Rolldown, fast-check, Playwright, axe-core and Atlassian's @forge packages), and two outside works:
- Atlassian's ADF JSON schema (Apache-2.0), in core/test/fixtures/adf-schema, used only by the tests to check that the output is valid ADF;
- Kokoro-82M (Apache 2.0), an open-weight voice model, which reads the demo video's narration.
```

**Prizes:** the same rules apply to "Sponsor / Special Prizes" and "Which Bonus Prizes are you entering?".
- **Best Kiro Crew App:** leave it out. Kiro Crew wasn't used.
- **Best Startup Project, Best Student Project and Best Ghost of Kiroween Past:** only if they're true of the owner. They ask for a founder's LinkedIn and startup site, a student's school details, or a Kiroween 2025 registration, which Devpost verifies.
- **Social Blitz and Bonus Blog Prize:** only with a post published before the deadline, and its URL in the form. A Social Blitz post must start with #KiroweenHackathon26, for example (254 characters as X counts them):

  ```text
  #KiroweenHackathon26 I built Roundtrip for Jira with Kiro. Edit a Jira description as plain Markdown, by hand or with an AI agent, and a guard refuses any save that would drop an image, panel or mention. Try it, no account needed: https://faizydroid.github.io/roundtrip-for-jira/
  ```

**Only the owner can answer:** the country of residence, the age and eligibility boxes, the Kiroween 2025 registration, the submitter type, whether they work for AWS, and the two survey questions.

## 6. The blog post (for the Bonus Blog Prize)

Optional. The prize needs a public post about Kiro, published before the deadline, with its URL in the form. The block is ready for dev.to: paste all of it into a new post, front matter included, and replace `YOUR-YOUTUBE-LINK` with the video's link. On another platform, leave out the lines between the two `---`. It's about 1,100 words.

```markdown
---
title: "Plain text is back in Jira, safely: building Roundtrip with Kiro"
published: true
tags: kiro, jira, mcp, testing
---

In 2019, Jira Cloud's new editor dropped wiki markup, the plain-text way to write an issue description. Seven years later there's still no plain-text mode, and the request for one, [JRACLOUD-72631](https://jira.atlassian.com/browse/JRACLOUD-72631), had 1,794 votes on Dec 3, 2026.

Plain text matters more now that AI agents edit Jira, because agents work in text. The catch is that a Jira description holds things text can't show: screenshots, panels, mentions, status lozenges. On Nov 18, 2026, I had Kiro test Atlassian's own MCP connector on a description with a screenshot inside a list item. One edit dropped the screenshot, with no error or warning, and Jira then deleted the attachment ([the reproduction](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/evidence.md), [atlassian-mcp-server #311](https://github.com/atlassian/atlassian-mcp-server/issues/311)).

So for Kiroween I built **Roundtrip for Jira** with Kiro. It lets people and agents edit a description as plain Markdown. Everything Markdown can't show becomes a locked token, such as `[@Alex Example](locked:mention/1)`, and a guard refuses any save that would change or drop one. You can try it in the [playground](https://faizydroid.github.io/roundtrip-for-jira/), with no account, or watch the [demo video](YOUR-YOUTUBE-LINK).

Here's how Kiro's features shaped the build.

## Specs before code

Kiro built Roundtrip from three specs, in order: the core library, the Forge app and the playground. Each has requirements with EARS acceptance criteria, a design and tasks, and I approved each spec's requirements before any of its code.

The most useful part was where the questions came up. Each requirements document ended with the decisions Kiro couldn't make alone, with options and a recommendation. Should the app act only as the user, with `asUser()`? Should the agents' update tool have a dry run? May the playground open a description someone pastes? Answering those in a document took minutes. Finding them in code would have taken much longer.

The designs also listed "points to verify": facts that only a real deploy could settle. Two of them failed at the first deploy. Forge caps tool descriptions at 255 characters, and Forge's bundler couldn't compile imports that name `.ts` files. Kiro fixed both and recorded them, and the app now bundles its own functions with Rolldown.

## Steering that kept the rules

Three steering files carried the project's rules into every session:

- `product.md` fixes the scope ("ask the owner before adding anything") and two rules: **never lose content**, and **honest claims only**. The second is why every claim in the README sits in a "What was tested" table with links, and why I say plainly below that the Jira app hasn't run on Jira yet.
- `tech.md` holds the stack, Forge's limits and my machine's quirks. One line prevented a real mistake: "Never run plain `forge`". On my machine, `forge` is Foundry's Ethereum tool, so every Forge command ran the project's pinned copy of Atlassian's CLI instead.
- `structure.md` holds the layout and one dependency rule: the core library imports nothing, and the editor imports only the core.

## One hook that runs every test

A hook, made with Kiro's hook tool, runs the offline tests of all four packages whenever a spec task is marked done. There are 285 of them now. A task can't be marked done on broken tests without it showing.

## MCP, on both sides

Kiro connected to Atlassian's Rovo MCP server and used the connector's own tools to create a test issue, upload an image and write the description three times. The third write dropped the image. That reproduction is the reason Roundtrip exists.

The Jira app sits on the other side of MCP. It offers two tools through Forge's `rovo:mcp` module: one reads a description as Markdown, and the other updates it through the guard, with a dry-run option. A skill, `edit-jira-description`, teaches agents the routine: read, edit, dry run, show the diff, ask, save.

## Property-based tests caught what examples missed

The core library's guarantees are written as fast-check properties, each run on 2,000 generated cases. A round trip with no edit must return the same document. Every edit that touches a locked part must be refused with the right code. A text-only edit must keep every locked part and every untouched block.

They found real problems that the example tests had missed:

- 26 of 388 generated blocks were locked when they didn't need to be, because some formatting, such as bold next to punctuation, couldn't be written back. After a rewrite of the inline writer, the only blocks locked in generated documents are the ones the design locks on purpose.
- The editor's first token scanner missed tokens in some lists, so the editor now uses the core library's own parser.
- A separate set of adversarial tests found an input that kept the guard busy for 177.6 seconds. It's now refused in under a millisecond.

To check that the tests notice loss at all, Kiro broke the code nine ways on purpose. Each breakage made at least one test fail.

## Even the demo video is code

Kiro made the narrated demo in the repo's `video/` folder. A script screenshots the published playground in each state, so every verdict on screen is the real guard's. An HTML page, where each frame is a function of time, draws the motion graphics, and Chromium and ffmpeg render it. The narration comes from Kokoro-82M, an open-weight voice model that runs locally, and its word timings drive the animation: each zoom, ring and callout starts when its phrase is spoken. Kiro reviewed each render through stills and contact sheets, and fixed what it found, such as zooms that cut lines of text and a dissolve that showed two pages at once.

## What I'd tell another Kiro user

- **Let the spec ask the questions.** The decisions at the end of each requirements document were the most valuable part.
- **Put your honesty rules in steering.** "Honest claims only" changed how every record and README line was written.
- **Write properties for the guarantees you make.** Examples test the cases you thought of. Generated cases found the ones I didn't.
- **Deploy early.** Some facts only a real deploy can settle.

## What's next

The Jira app is deployed and installed on a demo site, but none of its functions has run on Jira yet. Next is that first run, then connecting Kiro and other MCP clients to the app's tools.

The code, the specs and the steering are on [GitHub](https://github.com/faizydroid/roundtrip-for-jira), under the MIT license.

*Written for the Kiroween 2026 hackathon. Drafted with Kiro from the repo's records.*
```
