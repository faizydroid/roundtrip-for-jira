# Kiroween 2026: drafts for the submission

Texts for the owner to paste into Devpost: the description, the write-up on how Kiro was used, the video, and the form's fields. Written by Kiro on Nov 21, 2026 (playground spec, criterion 11.5), and updated on Dec 3 after publishing and again for the narrated video. Every claim links to a record or a source. Where something wasn't used, the write-up says so. All links are full URLs, so sections 1 and 2 paste into Devpost as they are. Copy them from this file's source, such as the editor or GitHub's "Raw" view, not from a rendered page, so the Markdown and its links come along.

**Category:** Resurrection. **Due:** Fri Dec 4, 2:00 PM PT (Sat Dec 5, 3:30 AM IST).

**Status, Dec 4:** the repo and the playground are public, and the narrated video, its captions and a thumbnail are in `submission/` (section 3). Left for the owner: watching the video once with sound, uploading it to YouTube, and the form (section 5).

- **The playground:** <https://faizydroid.github.io/roundtrip-for-jira/>
- **The repo:** <https://github.com/faizydroid/roundtrip-for-jira>

## 1. The description

**Roundtrip for Jira: plain-text editing for Jira, back, without losing anything.**

Jira Cloud used to let people write descriptions as plain text, in wiki markup. In June 2019, Atlassian announced that it had removed wiki markup from the new editor, and pointed people to Markdown typed into the rich editor instead ([Atlassian's announcement](https://community.developer.atlassian.com/t/jira-cloud-new-issue-view-editor-changes/29993)). Seven years later, there's still no plain-text mode. The request for one, [JRACLOUD-72631](https://jira.atlassian.com/browse/JRACLOUD-72631), had 1,794 votes on Dec 3, 2026.

Plain text matters more now, because AI agents edit Jira too, and they work in text. The catch is that a Jira description holds things plain text can't show: screenshots, panels, mentions, status lozenges. Convert to text and back, and something gets lost. On Nov 18, 2026, an edit through Atlassian's own MCP connector dropped a screenshot inside a list item, with no error, and Jira deleted the attachment ([the reproduction](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/evidence.md), [atlassian-mcp-server #311](https://github.com/atlassian/atlassian-mcp-server/issues/311)).

Roundtrip brings plain-text editing back, safely:

- **Locked parts.** Everything Markdown can't show becomes a locked token in the text, such as `[@Alex Example](locked:mention/1)`, or a fenced block for a screenshot or panel. In the editor, they show as protected chips and cards. You can move them, but not change them.
- **The guard.** Every save is checked against what was there before. If a locked part would change or disappear, or the result wouldn't match your text, the save is refused, and you see exactly why, line by line.
- **Jira's own format.** Saves write Jira's document format (ADF) directly. Blocks you didn't touch keep their exact JSON.

**What's in it:**
- **The playground** (this entry's app URL): a web page that runs the same guard and editor on sample descriptions, or on one you paste, with no Atlassian account. It sends nothing anywhere.
- **A Jira app** (Forge): "Edit as Markdown" in an issue's ••• menu, two MCP tools so agents can read and update descriptions through the guard, a skill that teaches agents the safe routine, and a Rovo agent that uses it.

**What's tested,** in the repo's check records ([core](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/core-2026-11-19.md), [Forge app](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/forge-app-2026-11-20.md), [playground](https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/checks/playground-2026-11-21.md)):
- 285 offline tests in four packages, including property-based tests that each run 2,000 generated cases;
- 21 checks of the real dialog and the playground in Chromium, including an accessibility check with axe-core;
- the playground's 14 browser checks again, against the published page;
- a deploy and install of the Jira app on a demo site.

The Jira app hasn't run against Jira yet, and the README says so.

**Links:** the playground: <https://faizydroid.github.io/roundtrip-for-jira/>. The code: <https://github.com/faizydroid/roundtrip-for-jira>.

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
- [ ] **(owner)** Fill in the Devpost form (section 5), and submit by Fri Dec 4, 2:00 PM PT.

## 5. The Devpost form

Kiroween's rules ask for the repo, the app's URL, a description, the video and a write-up on Kiro. The form's own field names may differ from these.

| Field | What to enter |
|---|---|
| Project name | Roundtrip for Jira |
| Elevator pitch (the short tagline) | Edit Jira descriptions as plain Markdown, by hand or with an AI agent, without losing images, panels or mentions. A guard refuses any save that would drop something. (165 characters) |
| Thumbnail | `submission/thumbnail.png`, 1200 by 800 (3:2): the video's title frame |
| About the project (the story) | Section 1, pasted over Devpost's template. The field takes Markdown, so the headings, lists and links carry over |
| Built with | TypeScript, React, CodeMirror, Vite, Rolldown, Node.js, Atlassian Forge, Kiro, fast-check, Playwright, GitHub Actions, GitHub Pages, ffmpeg, Kokoro-82M |
| Try it out | <https://faizydroid.github.io/roundtrip-for-jira/>, <https://github.com/faizydroid/roundtrip-for-jira> |
| Video | The YouTube link, once the video is public |
| Image gallery | `submission/thumbnail.png`, then `submission/gallery-1-locked.png` to `gallery-6-dark.png`, all 1200 by 800 (3:2) and under 1 MB |
| Category | Resurrection |
| Public GitHub repo | <https://github.com/faizydroid/roundtrip-for-jira> |
| URL to the working app | <https://faizydroid.github.io/roundtrip-for-jira/>. No login is needed, so there are no credentials to give |
| How Kiro was used | Section 2. If the form has no question of its own for it, add it to the story under a "How Kiro was used" heading |

### If the Kiro question has a length limit

Section 2 is about 1,060 words (7,700 characters). If the form's question for it takes less, this version is 298 words (about 1,940 characters), with a link to the full one:

```markdown
Kiro built Roundtrip in the Kiro IDE. The owner set the rules and made the decisions; Kiro did the research, the code, the tests and the records.

- **Specs:** three specs (the core library, the Forge app, the playground), each with EARS requirements, a design and tasks. The owner approved each spec's requirements before any of its code. Each spec ends with a check that ran, recorded in `docs/checks/`. Two of the designs' "points to verify" failed at the first deploy (Forge's 255-character tool descriptions, and its bundler), and both are fixed and recorded.
- **Steering:** `product.md` (a fixed scope, "never lose content", "honest claims only"), `tech.md` (the stack, Forge's limits, and "never run plain `forge`", which on this machine is Foundry's Ethereum tool) and `structure.md` (the layout and its dependency rule).
- **Hooks:** when a spec task is marked done, a hook runs the offline tests of all four packages, 285 tests.
- **MCP:** Kiro used Atlassian's Rovo MCP server to reproduce the bug Roundtrip fixes: a description written through the connector lost its image. The Jira app exposes its own `rovo:mcp` tools for agents.
- **Property-based testing:** 9 fast-check properties, 2,000 generated cases each. They caught what example tests missed: 26 of 388 generated blocks locked when they didn't need to be, and an editor token scanner that missed tokens in some lists.
- **Agent skills:** the app's `edit-jira-description` skill teaches agents the safe routine: read, edit, dry run, show the diff, ask, save. Kiro's copy is kept identical by a test.
- **Powers:** the ElevenLabs power's voice-settings guide set the video's ElevenLabs option. The video itself uses Kokoro-82M, since there was no key.
- **Not used:** Kiro Crew, custom agents, and Kiro's CLI or web app.

The full write-up, with links to every record: https://github.com/faizydroid/roundtrip-for-jira/blob/main/docs/kiroween.md#2-how-kiro-was-used
```
