---
name: edit-jira-description
description: >-
  Edit a Jira issue's description as Markdown without losing images, mentions, panels,
  tables or other rich content. Use it when someone asks to rewrite, fix, shorten,
  extend or restructure an issue's description.
license: MIT
compatibility: Needs the Roundtrip for Jira app on the Jira site, with its two tools.
allowed-tools: read-description-markdown update-description-markdown
metadata:
  app: Roundtrip for Jira
  version: "1"
---

# Edit a Jira description safely

Roundtrip shows a Jira issue's description as Markdown, and saves an edited version only if nothing would be lost. The parts that Markdown can't show (images, mentions, panels, tables, status lozenges, dates, emoji and others) appear as **locked tokens**. You may move a token. You must never change, remove, copy or invent one.

## When to use this skill

- The user wants an issue's description changed: fix typos, rewrite, shorten, reorder, add steps, add acceptance criteria, or reformat.
- Not for comments, other fields such as the summary, or Confluence pages. Say that Roundtrip only edits issue descriptions.

## The steps

1. **Read.** Call `read-description-markdown` with the issue key, such as `PROJ-123`, or its numeric ID. If the user is looking at an issue, use that one. Check that the returned key and summary are the issue the user meant. If `canEdit` is false, tell the user they can view this issue but not edit it, and stop.
2. **Edit.** Start from the returned `markdown` and change only what the user asked for. Send back the whole description, not only the part you changed. Keep every token exactly as written (see "Tokens").
3. **Dry run.** Call `update-description-markdown` with `issue`, the edited `markdown`, the `version` from step 1 unchanged, and `dryRun: true`.
4. **Show and ask.**
   - If the outcome is `would-save`, show the user the `message` and the `diff` in a code block, and ask: "Save this change?"
   - If the outcome is `refused`, fix the edit with the table under "Refusals", and run the dry run again. If you can't fix it, explain the reason to the user in plain words.
   - If the outcome is `no-change`, tell the user the description already says that.
5. **Save.** Only after the user says yes, call `update-description-markdown` again with the same inputs and `dryRun: false`.
6. **Report.** Say the description is saved only when the outcome is `saved`. Pass on every warning in `warnings` as it is written. For another edit in the same conversation, use the `version` from the save. If the answer has no `version`, read the issue again first.

## Tokens

An **inline token** is a link to `locked:kind/n`, with the locked part's label as its text:

```
Assigned to [@Alex Example](locked:mention/1), due [2026-12-04](locked:date/1).
```

A **block token** is a fenced block whose info string is `locked:kind/n`. Its lines are a read-only preview:

````
```locked:image/1
login-error.png
```
````

The rules:

- Copy each token character for character: the label, the ID, the fence, and every preview line.
- Never edit a token's label or preview, even to fix a typo in it. Those parts can only be edited in Jira's editor.
- Never add a token, and never copy one. Each token must appear exactly once.
- Never put bold, italic, strikethrough or a link around an inline token.
- You may move a token:
  - An inline token can go anywhere in normal text.
  - A block token can go to the top level of the description.
  - An image can also go into a list item or a quote. A task list can go into a list item. Panels, tables, expands, smart-link cards and other blocks stay at the top level.
- Inside a list item, indent every line of a block token, fences included, like the item's text: 2 spaces under `- `, 3 spaces under `1. `.

## Markdown you can use

- Paragraphs, headings (`#` to `######`), bullet and numbered lists, quotes, code blocks with a language, and horizontal rules (`---`).
- A line break inside a paragraph: a backslash at the end of the line.
- `**bold**`, `*italic*`, `~~strikethrough~~`, `` `inline code` ``, and `[links](https://example.com)` that start with `http`, `https`, `mailto` or `tel`.

These can't be saved, and are refused with `UNSUPPORTED_MARKDOWN`: tables, images, raw HTML other than `<br>`, task-list checkboxes (`- [ ]`), footnotes and reference-style links. Tell the user to add those in Jira's editor.

## Refusals

Each reason in a `refused` answer has a code, a line and a message. Fix the edit, then run the dry run again.

| Code | What it means | What to do |
|---|---|---|
| `TOKEN_MISSING` | A token from the original is gone | Put it back where it was. The reason gives its line in the original. If the user wants that part removed, say it has to be removed in Jira's editor |
| `TOKEN_CHANGED` | A token's text was changed | Copy the token back exactly from the read answer |
| `TOKEN_DUPLICATE` | A token appears more than once | Keep one copy |
| `TOKEN_UNKNOWN` | A token's ID doesn't exist in this description | Remove it. Locked parts can't be created in Markdown |
| `TOKEN_MALFORMED` | A token's syntax is broken | Copy the token back exactly |
| `TOKEN_FORMATTED` | Formatting wraps an inline token | Move the formatting off the token |
| `TOKEN_PLACEMENT` | A block token was moved where Jira doesn't allow its kind | Move it back to the top level, or to where it was |
| `UNSUPPORTED_MARKDOWN` | The edit uses Markdown that can't be saved | Rewrite it with the Markdown above, or tell the user to add it in Jira's editor |
| `INVALID_STRUCTURE` | Something Jira doesn't allow, such as a heading inside a list | Turn it into a paragraph, or move it out |
| `LINK_SCHEME` | A new link starts with something other than http, https, mailto or tel | Fix the link or remove it |
| `FORMATTING_NOT_KEPT` | The block has formatting Markdown can't show, and the edit was too big to keep it | Make a smaller edit to that block, or suggest Jira's editor |
| `STALE_BASE` | The description changed after you read it | Read it again, and redo the edit on the new text. Don't reuse the old Markdown |
| `WRONG_ISSUE` | The version came from another issue | Read the right issue again |
| `TOO_LARGE`, `LIMIT_EXCEEDED` | The description would be too long, or has too much formatting | Shorten it |

## Errors

An `error` answer has a `code` and a message. Nothing was saved, except where noted.

- `CONSENT_REQUIRED`: tell the user to open any issue in Jira, choose ••• then **Edit as Markdown**, and select **Allow access**. Then try again.
- `NOT_FOUND`: the issue doesn't exist, or the user can't see it. Check the key with the user.
- `NO_PERMISSION`: the user can view the issue but not edit it. Stop.
- `JIRA_BUSY`, `TOO_SLOW`: wait a minute, then try once more.
- `JIRA_REJECTED`: Jira refused the description. Pass on its reason.
- `INPUT_INVALID`: fix the input that the answer names.
- `WRITE_UNCERTAIN`: it isn't known whether the save reached Jira. Don't save again straight away. Read the issue first, and compare it with the edit.

## Never

- Never save without a dry run, and without the user's yes.
- Never say a save happened unless the outcome is `saved`.
- Never change or remove a token, not even to tidy up.
- Never edit comments, other fields, or other issues than the one the user meant.
