# Evidence: an agent's edit through Atlassian's MCP connector deletes an image

Tested on Nov 18, 2026, on a free Jira Cloud site, through Atlassian's Rovo MCP server v2 (`https://mcp.atlassian.com/v2/mcp`), connected in Kiro with OAuth. Every write used the connector's `editJiraIssue` tool with `contentFormat: "html"`, which the connector describes as lossless for a read-modify-write.

## Setup

1. Created a test issue with the connector's `createJiraIssue`.
2. Uploaded a small PNG with the connector's own `uploadAttachmentToJiraIssue` flow, which returns a media file ID.

## Results

| Step | What the agent wrote | Result |
|---|---|---|
| A. Control | A paragraph, an info panel, a mention, a 2-item bullet list, and the image at the top level, below the list | Everything kept. The image appeared as an attachment on the issue |
| B. Write-back | The description exactly as fetched in HTML, unchanged | Everything kept. No change in the issue's history |
| C. Image inside a list item | The same description, with the same image moved inside the second list item | **The image was dropped, with no error or warning.** The connector's response, a fresh read and the issue's history all show the description without it. **Jira also deleted the attachment**: the issue's attachment list is now empty |

Each step was checked three ways: the connector's own response, a fresh `getJiraIssue` read, and the issue's changelog and attachment list.

## Why this is a bug

- The connector's format guide (`getContentFormatGuide` for `editJiraIssue`) lists an image ("media single") as an allowed child of an ordinary list item.
- The `editJiraIssue` tool says HTML preserves inline media across a read-modify-write, and that a body fetched as HTML can be written straight back.
- Step C contradicts both.
- It reproduces the public report [atlassian/atlassian-mcp-server#311](https://github.com/atlassian/atlassian-mcp-server/issues/311), filed Nov 15, 2026, and still open with no replies on Nov 18.

## Not tested yet

- **The everyday case:** a person pastes a screenshot under a bullet in Jira's editor, and an agent later reads the description as HTML and writes it back unchanged. #311 reports that this fails too. Writing it back goes through the same HTML-to-ADF conversion that dropped the image in step C, so it very likely fails the same way. This is an inference, not yet an observation.

## Safeguards Atlassian already added

The connector's tools now return HTML instead of Markdown whenever a body holds media, panels, expands, statuses, mentions, dates or emoji, and they tell agents to write HTML when a body holds media. So the plain-Markdown path is mostly guarded. The loss found here sits in the HTML conversion itself, and it is silent.

## What Roundtrip does differently

- **It writes Jira's own document format (ADF) through Jira's REST API**, so a save never goes through this conversion.
- **It compares every save with what was there before.** If anything that existed would change or disappear without the user asking, it refuses the save and says what would have changed.
