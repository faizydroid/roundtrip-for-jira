# Requirements: Roundtrip core library

## Introduction

The core library lets people and AI agents edit a Jira issue description as Markdown without losing anything. It turns the description from Jira's own format (ADF) into Markdown, locks every part Markdown can't show as a token in the text, and turns edited Markdown back into ADF. Before anything is saved, its guard checks the edit against the description as it is in Jira, and refuses any save that would change or drop something the edit didn't ask to change.

The same library runs in the Forge app's functions, in the playground page and in the tests. This spec covers only the library. Fetching and saving through Jira's REST API, the "Edit as Markdown" issue action, the two MCP tools with their dry-run option, and the playground page belong to the forge-app and playground specs.

## Glossary

- **ADF:** Atlassian Document Format, the JSON format Jira stores descriptions in.
- **Markdown:** CommonMark 0.31.2 with GFM strikethrough (`~~text~~`), plus the few conventions the design adds, for example for empty paragraphs.
- **Subset:** the ADF nodes and marks the library writes as ordinary, editable Markdown: paragraphs, headings, bullet and numbered lists, quotes, code blocks, horizontal rules, line breaks, and text that is bold, italic, struck through, inline code or a link. The design gives the exact list.
- **Locked node:** any node outside the subset. That includes images, panels, mentions, status lozenges, expands, dates, emoji, tables, smart links, task lists, node types the library doesn't know, text with formatting Markdown can't show (underline, color, subscript), and blocks with formatting Markdown can't show (alignment, indentation).
- **Token:** the text in the Markdown that stands for one locked node. For text, one token may stand for several adjacent text nodes that share formatting Markdown can't show.
- **Renderer:** the part of the library that turns ADF into Markdown.
- **Parser:** the part that turns Markdown back into ADF. It uses the base document to restore tokens and to keep what the edit didn't change.
- **Guard:** the part that checks an edit and returns a verdict.
- **Base document:** the ADF the Markdown was rendered from.
- **Current document:** the ADF in Jira when a save is checked. The caller fetches it; the library never does.
- **Fingerprint:** a hash of a document's content that ignores the order of keys in JSON objects. The Renderer returns it with the Markdown, and the Guard uses it to tell whether the current document is still the base document.
- **Block:** a paragraph, heading, list, list item, quote, code block, rule or locked block.
- **Same document, same JSON:** equal as JSON values. The order of keys in an object doesn't count; everything else does, including attributes such as `localId`.
- **Canonical Markdown:** the Markdown the Renderer writes for a document.
- **Verdict:** the Guard's answer: `allowed` with the document to save, `no-change`, or `refused` with every reason.
- **Generated document:** a random ADF document made by the test generators.

## Requirements

### Requirement 1: Render a description as Markdown

**User story:** As a person or an AI agent, I want a Jira description as Markdown, so that I can read and edit it as plain text.

#### Acceptance criteria

1. WHEN the Renderer receives an ADF document, THE Renderer SHALL return the Markdown, the list of locked nodes and the document's fingerprint.
2. WHEN the Renderer receives `null`, which Jira returns for an empty description, THE Renderer SHALL treat it as a document with no content.
3. THE Renderer SHALL write every node and mark in the subset as ordinary Markdown.
4. THE Renderer SHALL write every locked node as a token, including node types and marks it doesn't recognize, and SHALL NOT leave any node out.
5. IF a subset node has an attribute that the design doesn't list as safe to carry, THEN THE Renderer SHALL lock that node.
6. IF a block's Markdown would not read back as the same block, apart from the attributes and formatting that Requirement 6 keeps, THEN THE Renderer SHALL lock that block.
7. THE Renderer SHALL escape any text that would otherwise read as Markdown syntax or as a token, so that it reads back as the same text.
8. THE Renderer SHALL return byte-identical output every time for the same input, in Node and in browsers, whatever the locale, time zone or clock.
9. IF the input isn't an ADF document (an object with `type` "doc", `version` 1 and a `content` array), THEN THE Renderer SHALL return an error that names the problem, and no Markdown.

### Requirement 2: Tokens

**User story:** As a reader, I want each token to say what it stands for, so that I know what's there and that my edit will keep it.

#### Acceptance criteria

1. THE Renderer SHALL give each token an ID that is unique within the document and the same every time the same document is rendered.
2. THE Renderer SHALL show in each token the kind of node, such as `image`, `mention` or `panel`, and a label taken from the node, such as the mention's name, the status text, the date, the emoji, the image's alt text or the link's address.
3. WHEN the Renderer writes a token for text with formatting Markdown can't show, THE Renderer SHALL use the whole text as the label.
4. WHEN the Renderer writes a token for a locked block that holds text, such as a panel, expand, table, task list or image caption, THE Renderer SHALL show that text inside the token as a read-only preview, so that a reader can see all of the description's text.
5. THE Renderer SHALL write tokens in standard Markdown, in ASCII apart from labels and previews, that a standard Markdown viewer displays as readable text.
6. THE Renderer SHALL make each token refer to its node by ID only, never carrying the node's data, so that no Markdown edit can create or alter a locked node.
7. IF a label or preview contains characters that could end the token early or start other Markdown syntax, THEN THE Renderer SHALL escape them so that the token stays whole.
8. THE Renderer SHALL give, for each token in the list of locked nodes, its ID, kind, label, whether it's a block or inline, and its line in the Markdown.

### Requirement 3: Read edited Markdown back into ADF

**User story:** As a person or an AI agent, I want my edited Markdown turned back into Jira's format exactly as written, so that what I see is what gets saved.

#### Acceptance criteria

1. WHEN the Parser receives edited Markdown and the base document, THE Parser SHALL turn each subset construct into the matching ADF node or mark, and each token into the base document's node for that ID, unchanged.
2. THE Parser SHALL read Markdown as CommonMark 0.31.2 with GFM strikethrough defines it, so that the result means what a standard Markdown viewer shows.
3. THE Parser SHALL treat CRLF and CR line endings as LF.
4. IF the Markdown contains a construct outside the subset, such as an image, a table, a task-list checkbox, a footnote or raw HTML that the design doesn't allow, THEN THE Parser SHALL report each one with its kind, line and column.
5. IF the result would break Jira's rules for where a node may sit, such as a heading inside a list item or a quote, or a panel token inside a list item, THEN THE Parser SHALL report the rule, line and column.
6. IF a link that the edit added or changed uses a scheme other than those the design allows, which include at least `http`, `https` and `mailto`, THEN THE Parser SHALL report it.
7. THE Parser SHALL build its result only from the edited Markdown and the base document.

### Requirement 4: Round trip with no edit

**User story:** As the owner, I want the round trip without edits to be proven lossless, so that Roundtrip's main claim is true.

#### Acceptance criteria

1. WHEN the Parser reads the Renderer's Markdown with no edit, together with the document it was rendered from, THE Parser SHALL return the same document.
2. WHEN the Guard receives the Renderer's Markdown with no edit, THE Guard SHALL return `no-change`.
3. THE Parser and the Guard SHALL meet criteria 1 and 2 for every document the Renderer accepts, not only for generated documents.
4. WHEN edited Markdown reads back as the same document as the current document, for example because it only uses `*` bullets instead of `-` or different line endings, THE Guard SHALL return `no-change`.

### Requirement 5: Refuse edits that touch tokens

**User story:** As a team, I want any edit that would drop or change a locked node refused, so that images, mentions, panels and the rest are never lost.

#### Acceptance criteria

1. IF a token from the current document is missing from the edited Markdown, THEN THE Guard SHALL refuse, naming the node's kind and label and the line the token was on.
2. IF a token's text differs from the current document's token with the same ID, THEN THE Guard SHALL refuse.
3. IF a token appears more than once, THEN THE Guard SHALL refuse.
4. IF the edited Markdown contains a token whose ID isn't in the current document, or text in token syntax that isn't a whole, valid token, THEN THE Guard SHALL refuse.
5. IF a token sits inside bold, italic, strikethrough, inline code or a link, THEN THE Guard SHALL refuse, because that formatting can't apply to a locked node.
6. WHEN a token has moved to a place where Jira's rules allow its node, THE Guard SHALL keep the node, unchanged, in the new place.
7. IF a token has moved to a place where Jira's rules don't allow its node, THEN THE Guard SHALL refuse, naming the place and the rule.
8. THE Guard SHALL allow a save only if the result contains every locked node of the current document exactly once, as the same JSON.

### Requirement 6: Keep everything the edit didn't change

**User story:** As someone making a small edit, I want everything else to stay exactly as it was, including details Markdown can't show, so that a small edit can't damage the rest of the description.

#### Acceptance criteria

1. IF the current document's fingerprint differs from the fingerprint the Markdown was rendered with, THEN THE Guard SHALL refuse, saying the description changed after it was read.
2. WHEN a block in the edited Markdown reads back the same as a block of the base document's canonical Markdown, THE Parser SHALL keep that block's JSON from the base document, also when the edit moved the block.
3. WHEN an edit changes a block's content but not its type, THE Parser SHALL keep that block's attributes that Markdown can't show, such as its `localId`.
4. WHEN an edit changes some characters in a block, THE Parser SHALL keep the original formatting of every character the edit left alone, including formatting Markdown can't place exactly, such as bold that covers the space after a word.
5. IF the Parser can't keep that formatting, THEN THE Guard SHALL refuse, naming the formatting that would change.
6. THE Guard SHALL allow a save only if rendering the result gives the same Markdown as rendering the Parser's reading of the edited Markdown.

### Requirement 7: The verdict

**User story:** As a person or an AI agent, I want to see exactly what a save would change, or why it was refused, so that I can decide, or fix my edit.

#### Acceptance criteria

1. THE Guard SHALL return exactly one verdict: `allowed` with the ADF document to save, `no-change`, or `refused` with no document.
2. IF the Parser reports any problem, THEN THE Guard SHALL refuse, giving each problem as a reason.
3. WHEN the Guard refuses, THE Guard SHALL list every reason it found, not only the first.
4. THE Guard SHALL give each reason a stable code, a plain-English message that names the node or construct and says how to fix the edit, and, where one applies, a line and column: in the edited Markdown, or in the base Markdown for a missing token.
5. WHEN the Guard allows a save, THE Guard SHALL include a line diff from the base Markdown to the result's Markdown, and the number of blocks added, changed and removed and of locked nodes kept.
6. WHEN the Guard refuses an edit it could read, THE Guard SHALL include a line diff from the base Markdown to the edited Markdown.
7. IF the result's JSON is longer than the configured limit, 32,767 characters by default (the description limit Jira enforces, JRACLOUD-78553), THEN THE Guard SHALL refuse, giving both lengths.
8. IF the current document can't be rendered, or anything unexpected goes wrong inside the Guard, THEN THE Guard SHALL return `refused` with the error as the reason and no document.
9. THE Guard SHALL only compute a verdict, and SHALL NOT save, send or store anything, so that a dry run and a real save get exactly the same check.

### Requirement 8: One library for the app, the playground and the tests

**User story:** As the developer, I want one core library that behaves the same in the Forge functions, the playground and the tests, so that what the playground shows is what the app does.

#### Acceptance criteria

1. THE library SHALL be TypeScript in strict mode, built as ES modules with type declarations.
2. THE library SHALL have no runtime dependency on Atlassian packages.
3. THE library's code SHALL NOT use the network, storage, timers, the file system, the DOM, `process` or logging, so that it runs unchanged in Node and in browsers.
4. THE library SHALL build to a package in `core/` that the app and the playground import without copying its source.
5. THE library SHALL use only JavaScript that runs in Node 22 and later, which covers the Forge runtime, and in current Chrome, Edge, Firefox and Safari.
6. WHEN given a description of 32,767 characters of JSON, THE library SHALL render it, and check an edit to it, in under 1 second each in Node on the owner's machine, as measured and recorded in `docs/`.

### Requirement 9: Untrusted input

**User story:** As the owner, I want the library to treat every document and every edit as untrusted, so that a broken or hostile input can't crash the app, slip content past the guard or run code.

#### Acceptance criteria

1. THE library SHALL accept any JSON value and any string without throwing, and SHALL report problems as errors or refusals.
2. IF an input exceeds the design's limits on size, nesting depth, number of tokens or number of emphasis characters (`*`, `_` and `~` in an edit), THEN THE library SHALL return an error or a refusal and no partial output.
3. THE library SHALL NOT run input as code, and keys such as `__proto__` and `constructor` in a document SHALL NOT change the library's own objects.
4. THE library SHALL keep its running time bounded for every input within the limits, and SHALL NOT use regular expressions that can backtrack catastrophically.

### Requirement 10: Property-based tests

**User story:** As the owner, I want property-based tests behind every claim, so that Roundtrip only claims what the tests prove.

#### Acceptance criteria

1. THE test suite SHALL generate random ADF documents covering every subset node and mark, every locked kind in the design, unknown node types and marks, nesting, attributes such as `localId`, formatting Markdown can't place exactly, and hostile text: Markdown syntax, token look-alikes, whitespace at the edges, character references, emoji and non-Latin scripts.
2. THE test suite SHALL check that every generated document is valid against Atlassian's published ADF JSON schema, which is used only in tests.
3. THE test suite SHALL check that, for every generated document, the Parser returns the same document from the unedited Markdown and the Guard returns `no-change`.
4. THE test suite SHALL check that, for every generated document that has no carried attributes and no formatting Markdown can't place exactly, the Parser rebuilds the same document from the Markdown, using the base document only to look up tokens.
5. THE test suite SHALL check that every generated edit that touches a token is refused with the matching reason code. The edits SHALL include deleting a token, changing one of its characters, duplicating it, adding an unknown token, formatting it, and moving it where its node isn't allowed.
6. THE test suite SHALL check that every generated edit that changes only editable text is allowed, that every locked node and every unedited block stays the same JSON, and that rendering the result gives the same Markdown as rendering the Parser's reading of the edit.
7. THE test suite SHALL check that, for every generated edit inside a block, the block keeps its carried attributes and every character the edit left alone keeps its original formatting.
8. THE test suite SHALL run each property at least as many times as the design sets, print the seed of any failure, and replay a failure from its seed.
9. THE test suite SHALL include example tests on the hand-written samples, including the image inside a list item from `docs/evidence.md`.
10. THE test suite SHALL run offline with one command, and the spec's last task SHALL record a run's results in `docs/`.
11. THE test suite SHALL feed the library Markdown and ADF built to make a reader or a diff slow (long runs of emphasis characters, unmatched brackets, tens of thousands of blocks, links or list items), and check that each gets an answer in under 10 seconds.

### Requirement 11: Hand-written sample documents

**User story:** As the owner, I want hand-written sample descriptions, so that the tests and the playground show realistic cases without anyone's real data.

#### Acceptance criteria

1. THE library SHALL include hand-written ADF samples covering at least an image inside a list item, a panel, a mention, a status, an expand, a task list, a table, nested lists, a code block, an emoji, a date and an inline smart link, plus one sample with all of them.
2. THE samples SHALL use made-up names, `example.com` addresses and made-up media IDs, and nothing copied from a real Jira site.
3. THE samples SHALL each be valid against the published ADF JSON schema and SHALL each round-trip with `no-change`.
4. THE library SHALL export the samples, so that the playground uses them without keeping its own copy.

## Not in this spec

- **Out of scope for the product (product.md):** comments, other fields, Confluence, a CLI, a VS Code extension, OAuth and a full Jira client.
- **In later specs:** the Jira REST calls, the issue action, the MCP tools and their dry-run option (forge-app spec), and the playground page (playground spec).
- **Worth considering later, not added:**
  - Editable text inside panels, expands and table cells. Here they're locked whole.
  - Creating tables, checklists, mentions, emoji or images from Markdown. Here the Parser refuses them.
  - A way to delete a locked node on purpose, such as a list of token IDs the user agrees to drop. Here every deletion is refused.
  - Turning bare URLs into links.
  - The research's 10-sample loss count (a plain conversion against Roundtrip) for the video.
  - GitHub CI that runs the tests on every push.

## Decisions to confirm

1. **Moving a token is allowed (5.6).** tech.md says any edit that touches a locked token must be refused. This draft reads "touch" as change, delete, duplicate or format, and allows a move when Jira accepts the node in its new place. That's the #311 case: an agent moves a screenshot into a list item. Roundtrip writes ADF directly, so it would keep the image there. If moves should be refused too, 5.6 becomes a refusal.
2. **Locked blocks show their text (2.4),** so agents can read panels and tables. Tokens get longer, and an agent that edits a preview is refused.
3. **Markdown outside the subset is refused, not saved as text (3.4).** An agent that writes a table is told tables can't be created yet, instead of getting a paragraph of pipes.
4. **Formatting Markdown can't place exactly is kept per character, or the edit is refused (6.4, 6.5).** It is never quietly simplified. Example: bold that covers the space after a word, which happens when a word is selected together with its trailing space and made bold.
