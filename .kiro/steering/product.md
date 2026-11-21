# Roundtrip: product rules

Roundtrip lets people and AI agents edit a Jira issue description as plain Markdown without losing anything.
- Parts that Markdown can't show (images, panels, mentions, status lozenges, expands, dates, emoji and any other rich node) are locked as tokens in the text.
- Every save is checked against what was there before.
- Roundtrip refuses any save that would change or drop something the user didn't ask to change, and says exactly what would have changed.

In plain words, for anyone: "Edit your Jira tasks as simple text, by hand or with your AI helper. Roundtrip locks the parts plain text can't show, and it refuses to save anything that would delete content."

## Why it exists

- **The request:** Jira Cloud has no plain-text editor. JRACLOUD-72631, "Provide users with a plain text markdown editor", has 1,789 votes (Atlassian's tracker, Nov 18, 2026).
- **The scale:** AI agents edit Jira all day. Atlassian's Rovo MCP server handles 5M+ tool calls a day, and nearly a third are writes (Atlassian blog, "MCP enhancements").
- **The failure:** Atlassian's own MCP connector silently deletes an image inside a list item when an agent writes a description as HTML, and Jira then deletes the attachment. `docs/evidence.md` records the reproduction (Nov 18, 2026; atlassian/atlassian-mcp-server#311).
- **The competition:** Plain Ticket, a free Chrome extension, already locks rich parts and refuses lossy saves, but only for Jira comments, only in Chrome, and with no agent support. Roundtrip's difference is agents and descriptions, inside Jira for the whole team.

## Rules

1. **Never lose content.** A save goes through only if every locked node is unchanged and the result matches the user's text. Otherwise refuse, and show exactly what would have changed.
2. **Save Jira's own format.** Write ADF directly through Jira's REST API. Never route a save through a lossy converter.
3. **Content stays inside Atlassian.** No egress, no outside servers, no analytics. Keep the app eligible for "Runs on Atlassian" (`npx forge eligibility`).
4. **Honest claims only.** Say what was tested and how. Never call anything lossless that the tests don't prove.
5. **No secrets** in the repo, logs, tests or chat. API tokens live only in the gitignored `.env` or the OS credential store.
6. **Trademarks and code.** Use the name "Roundtrip for Jira" and no Atlassian logos. Write all code from scratch; don't copy other apps.

## Scope (fixed; ask the owner before adding anything)

- **Core library:**
  - Jira ADF to Markdown, with a locked token for every node Markdown can't express.
  - Markdown back to ADF.
  - The guard.
  - Property-based round-trip tests.
- **Forge app for Jira Cloud:**
  - An "Edit as Markdown" issue action for the description. It shows the diff and the guard's verdict before saving.
  - Two `rovo:mcp` tools: read a description as Markdown, and update it through the guard, with a dry-run option.
  - A Rovo skill (`rovo:skill`) that teaches agents to edit through the guard, and a Rovo agent that uses it. The owner added these on Nov 20, 2026.
- **The editor:** one editor, shared by the issue action and the playground, that shows locked parts as protected chips.
- **Playground:** a static web page that runs the same core library and editor on sample documents, with no Atlassian account. It is Kiroween's "URL to the app". The owner added these on Nov 21, 2026:
  - a description the visitor pastes, which never leaves the browser;
  - one-click example edits, whose verdicts come from the guard;
  - publishing with GitHub Actions to GitHub Pages;
  - drafts of the Kiroween texts in `docs/kiroween.md`.
- **Out of scope:** comments, other fields, Confluence, a CLI, a VS Code extension, OAuth, and a full Jira client.

## Hackathons

- **Atlassian Codegeist 2026 (main target):**
  - Due Dec 22, 2026, 12:00 PM PT. Submit Dec 21, after recording Dec 19.
  - A Forge app with an installation link, and a video under 5 minutes.
  - Category: Apps for Software Teams. Bonus: "Best app with Atlassian MCP" (`rovo:mcp`).
- **Kiroween 2026 (bonus):**
  - Due Dec 4, 2026, 2:00 PM PT. Submit Dec 2, after recording Nov 29.
  - Must be built with Kiro, with specs, steering and hooks really used.
  - A public GitHub repo with `/.kiro` and an OSI license, the playground's URL, and a video under 3 minutes.
  - Category: Resurrection, bringing back the plain-text editing Jira Cloud removed. The fit is loose, so make the case with evidence.
