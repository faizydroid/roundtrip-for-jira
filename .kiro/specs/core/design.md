# Design: Roundtrip core library

This design implements `requirements.md`. The owner said "start building" on Nov 19, 2026, which I took to approve the requirements and the four decisions as drafted: tokens may move (5.6), locked blocks show a read-only preview (2.4), Markdown outside the subset is refused (3.4), and formatting Markdown can't place exactly is kept per character or the edit is refused (6.4, 6.5).

## 1. Shape of the library

```
core/
  package.json        @roundtrip/core, ES module, exports dist/index.js and dist/index.d.ts
  tsconfig.json       the library: strict, lib ES2022 only, no Node or DOM types
  tsconfig.test.json  tests and bench: adds Node types
  src/
    index.ts          public API
    json.ts           safe JSON helpers: clone, equality, canonical form
    sha256.ts         fingerprint (own SHA-256, synchronous)
    limits.ts         default limits
    model.ts          ADF types, the subset rules, carried attributes, token kinds
    text.ts           plain text, labels and previews for locked nodes
    inline.ts         inline units, effective formatting, inline merge
    escape.ts         Markdown escaping
    render.ts         ADF to Markdown, with tokens and the self-check
    parse.ts          Markdown to an intermediate tree (IR), problems
    build.ts          IR to ADF, keeping what the edit didn't change
    schema.ts         where nodes may sit (content rules)
    diff.ts           Myers diff for blocks, characters and lines
    guard.ts          checkEdit: the verdict
    samples/          hand-written ADF samples
  test/               node:test files, fast-check generators, vendored ADF JSON schema
  bench/              the 32,767-character timing script
```

`core/` has its own `package.json` and lockfile. The app and the playground will depend on it as a local package (`"@roundtrip/core": "file:../core"`), so nobody copies its source.

## 2. Public API

```ts
toMarkdown(adf: unknown, options?): RenderResult
  // { ok: true, markdown, locked: LockedInfo[], fingerprint } | { ok: false, error: Problem }
toAdf(markdown: string, base: unknown, options?): ParseResult
  // { ok: true, document, problems: [] } | { ok: false, problems }
  // options.keepUnchanged (default true): reuse the base document's JSON for unedited parts
checkEdit({ current, markdown, baseFingerprint }, options?): Verdict
fingerprint(adf: unknown): string            // "sha256:" + hex of the canonical JSON
samples: Record<string, { title, description, document }>
```

- `LockedInfo`: `{ id, kind, label, block, line, start, end }`. `start` and `end` are character offsets in the Markdown, so a UI can highlight a token.
- `Verdict`:
  - `{ status: "allowed", document, markdown, diff, stats }`
  - `{ status: "no-change", stats }`
  - `{ status: "refused", reasons, diff? }`
- `Reason`: `{ code, message, line?, column?, tokenId? }`.
- `DiffLine`: `{ op: "equal" | "delete" | "insert", text, oldLine?, newLine? }`.
- `stats`: `{ blocksKept, blocksChanged, blocksAdded, blocksRemoved, lockedKept }`, counted on the document's top-level blocks.
- `null` input to `toMarkdown`, `toAdf` or `fingerprint` means an empty description: `{ type: "doc", version: 1, content: [] }`.
- No function throws. Bad input comes back as `ok: false`, or as a `refused` verdict.

## 3. The Markdown subset

The library converts these ADF nodes and marks itself, both ways.

| ADF | Markdown the Renderer writes | Also accepted when reading |
|---|---|---|
| `paragraph` | the text on one line; `\` line ends for hard breaks | soft line breaks, which become one space |
| empty `paragraph` | `<br>` alone on a line | `<br/>`, `<br />` |
| `heading` 1–6 | `#` to `######` | setext `===` and `---` |
| `bulletList`, `listItem` | `- item`; a list right after another list uses `*` | `*` and `+` bullets |
| `orderedList` (`order` n) | `n. item`; a list right after another uses `n)` | `n)` |
| `blockquote` | `> ` on every line | |
| `codeBlock` (`language`) | a backtick fence, longer than any backtick run inside; the language as the info string | `~~~` fences, indented code |
| `rule` | `---` | `***`, `___` |
| text with `strong` | `**text**` | `__text__` |
| `em` | `*text*` | `_text_` |
| `strike` | `~~text~~` | single `~` is plain text |
| `code` | `` `text` `` with a longer backtick fence and padding when needed | |
| `link` (`href`, optional `title`) | `[text](href "title")` | `<https://...>` autolinks |
| `hardBreak` | `\` at the end of the line; `<br>` at the end of a block and inside headings | two trailing spaces, inline `<br>` |

- **Carried, not shown:** `localId` on every subset node, `uniqueId`, `wrap` and `hideLineNumbers` on code blocks, and `text` on hard breaks. The Parser keeps them on blocks the edit changed (requirement 6.3) and keeps the original JSON of blocks it didn't change (6.2).
- **Locked instead:** any other attribute, any block mark (`alignment`, `indentation`, `fontSize` and unknown ones), a list item with marks, and an ordered list whose `order` isn't a whole number from 0 to 999,999,999. A paragraph, heading, quote, code block or rule that is locked keeps its kind (`paragraph`, `heading`, `quote`, `code`, `rule`). A list with a locked item is locked whole (`list`).
- **Refused when written** (requirement 3.4): images, tables, task-list checkboxes, raw HTML other than `<br>`, link reference definitions (and so reference-style links and footnotes), and bold, italic or strikethrough on inline code, which Jira doesn't allow.
- **Jira's content rules** (`schema.ts`, from Atlassian's schema, Nov 2026):
  - A list item may hold paragraphs, lists, task lists, images (`mediaSingle`), code blocks and extensions.
  - A quote may hold paragraphs, lists, code blocks, images, file groups and extensions.
  - Headings, rules and quotes are top level only.
  - A locked node of a type the library doesn't know may move only into the same kind of container it came from.
- **Links:** a link the edit added or changed must have no scheme (a relative link) or one of `http`, `https`, `mailto` and `tel`. Control characters and spaces are stripped before the scheme is read, as browsers do.

## 4. Tokens

**Inline token:** a Markdown link whose address is `locked:<kind>/<n>`, with the label as its text.

```
Assigned to [@Alex Example](locked:mention/1), due [2026-12-04](locked:date/1) [:rocket:](locked:emoji/1)
```

**Block token:** a fenced code block whose info string is `locked:<kind>/<n>`, holding the read-only preview.

````
```locked:panel/1
info panel
Deploy only after QA sign-off.
```
````

- **IDs:** `<kind>/<n>`, numbered per kind in document order from 1. They're the same every time the same document is rendered.
- **References only:** the Parser takes a token's node from the base document by ID. The label and preview are only compared, never read as data.
- **Kinds and labels:**

| Node | Kind | Label or preview |
|---|---|---|
| `mention` | `mention` | `attrs.text`, or `@user` |
| `emoji` | `emoji` | `attrs.shortName` |
| `status` | `status` | `attrs.text` |
| `date` | `date` | `attrs.timestamp` as a UTC date, `YYYY-MM-DD` |
| `inlineCard` | `card` | `attrs.url`, or `smart link` |
| `mediaInline` | `file` | `attrs.alt`, or `file` |
| `placeholder` | `placeholder` | `attrs.text` |
| `inlineExtension` | `extension` | `attrs.extensionKey` |
| text with other marks | `underline`, `color`, `highlight`, `sub`, `sup`, `comment`, or `format` for mixed or unknown marks | the whole text |
| unknown inline node | `node` | its type |
| `mediaSingle` | `image` | the media's `alt` (or `image`), then `caption: ...` |
| `mediaGroup` | `files` | one line per file: its `alt`, or `file` |
| `panel` | `panel` | `<panelType> panel`, then its text |
| `expand`, `nestedExpand` | `expand` | `expand: <title>`, then its text |
| `table` | `table` | one line per row, cells joined by ` \| ` |
| `taskList` | `tasks` | `[ ] text` or `[x] text` per item |
| `decisionList` | `decisions` | `- text` per item |
| `blockCard`, `embedCard` | `card`, `embed` | the URL |
| extensions | `extension` | the extension key, then any text |
| `layoutSection` | `layout` | its text |
| `syncBlock`, `bodiedSyncBlock` | `sync` | its text |
| unknown block | `block` | its type, then its text |

- **Text runs:** adjacent text nodes with the same set of marks outside the subset share one token.
- **Labels:** one line, with runs of whitespace turned into one space, and escaped like any other text.
- **Previews:** plain text with one line per block, list items as `- `, nested items indented by two spaces, hard breaks as new lines, tabs as spaces and control characters removed. The fence is longer than any backtick run in the preview.
- **Checks** (requirement 5):
  - an inline token matches if its link text, read as plain text, equals the label;
  - a block token matches if the info string is exactly `locked:<kind>/<n>` and the code text equals the preview;
  - an inline ID written as a block, or a block ID written inline, is malformed.

## 5. Escaping text

The Renderer escapes plain text so CommonMark reads it back as the same characters:

- **Always** backslash-escaped: `\`, `` ` ``, `*`, `_`, `[`, `]`, `<`, `~` and `|`.
- **`&`** is escaped when it would start a character reference (`&name;`, `&#123;` or `&#x1F;`).
- **`!`** is escaped when it ends a text run, so it can't turn a following link or token into an image.
- **At the start of a line** (the start of a block, or after a hard break):
  - `#`, `>`, `-`, `+` and `=` are escaped;
  - the `.` or `)` after leading digits is escaped;
  - a first space or tab is written as `&#32;` or `&#9;`.
- **At the end of a line,** a last space or tab is written as `&#32;` or `&#9;`.
- **Text that contains other control characters** is written as numeric references. U+0000 can't be written, so a block that contains it is locked by the self-check.
- **Headings:** a trailing run of `#` after a space is escaped.
- **Code spans and code blocks** are literal; only the fence length and padding change.
- **Link addresses:**
  - A plain address is written as is, with `\`, `(`, `)` and character-reference `&` escaped.
  - An address with spaces, `<`, `>` or control characters is written in `<...>` form.
  - A title is written in double quotes, with `"` and `\` escaped.

## 6. Rendering (ADF to Markdown)

1. **Check the input.** It must be `null` or a doc (`type` "doc", `version` 1, `content` an array) within the size and depth limits, and every node must be an object with a string `type`.
2. **Classify every node:** subset or locked (section 3).
3. **Write the Markdown:**
   - Top-level blocks are separated by a blank line, and the document ends with a newline.
   - List items are indented to their content column.
   - Quotes prefix every line with `> `.
   - A list item whose only child is an empty paragraph is written as the bare marker.
4. **Effective formatting.** Markdown can't put bold, italic or strikethrough on a space at the edge of the formatted text. Before writing a paragraph or heading, the Renderer drops `strong`, `em` and `strike` from each whitespace character unless the nearest non-whitespace characters on both sides, between the same hard breaks and tokens, also have that mark. The result is the paragraph's *effective* form. A block is *exact* if it equals its effective form, and *inexact* otherwise.
5. **Self-check.** The Renderer reads its own Markdown back with the Parser, without reusing anything, and compares each block with the effective form of the original, ignoring carried attributes.
   - Every block that differs is locked, all in the same pass. When the number of blocks inside a list or quote differs, the list or quote is locked. At the top level the blocks are lined up with a diff, and the ones that don't match are locked.
   - If the Markdown has a problem the comparison can't place, the Renderer locks the top-level blocks that the problem's line falls in, or all of them if that can't be worked out.
   - It then renders again. After 6 passes it locks every top-level block, which always reads back, so the loop ends and the running time stays within a small multiple of one render (requirement 9.4).
   - This is how requirement 1.6 holds for inputs nobody predicted.

**Writing inline formatting** (`render.ts`, `emitInline`):
- **Mark order:** where several marks are open, the one that lasts longest opens first, so it stays open across later text. Ties go in this order: link, strike, strong, em. Code is written as its own span, inside a link if there is one.
- **Closing:** tokens and hard breaks close open formatting first.
- **Flanking:** CommonMark lets a `*` or `~~` run open or close formatting only if the characters around it allow it, which fails for text like `**"quoted"**x`. Where a run wouldn't work, the Renderer writes the neighbouring letter as a numeric character reference (`&#120;`), which counts as punctuation, and repeats up to 12 rounds. The check treats an emoji as both a letter and punctuation, because the CommonMark spec and micromark read it differently, so the output works in either reading.
- **Line breaks:** a hard break at the end of a paragraph, or anywhere in a heading, is written as `<br>`. Elsewhere it is a backslash at the end of the line.
- **Tight lists:** a nested list directly under a paragraph's text needs no blank line, except under a paragraph written as `<br>`. That starts an HTML block, which would swallow the list.
- **What it leaves to the self-check:** partly overlapping bold and italic inside a word, and anything else the rules above don't cover. The self-check locks such a paragraph, and the tests count how often that happens.

## 7. Parsing (Markdown to ADF)

1. Turn CRLF and CR into LF, and check the length limit.
2. Read the Markdown with `mdast-util-from-markdown`, using CommonMark 0.31.2, GFM strikethrough with `singleTilde: false`, and GFM tables and task-list items only so they can be refused.
3. Check the tree's depth before walking it.
4. Map each node to the IR: ADF-shaped nodes, plus `{ type: "$token", id, kind, text, block, position }` placeholders.
   - Soft line breaks in text become one space.
   - An empty list item, or an empty quote, gets an empty paragraph, as Jira's editor does.
   - Every construct outside the subset becomes a problem with its kind, line and column.
5. Build ADF from the IR (section 8). Tokens are replaced by the base document's nodes.

## 8. Keeping what the edit didn't change

This is how requirement 6 holds without a lossy rewrite.

- **Pairing:** the base document's canonical Markdown, read back without reuse, gives an IR with exactly the base document's block structure. The self-check guarantees this.
- **Matching:** for each container (the document, list items, quotes and lists), the Parser compares the new IR's children with the base IR's children, using canonical JSON as the key.
  1. **Unchanged:** a longest-common-subsequence match (Myers diff) marks blocks the edit left alone. They get the base document's JSON, exactly as it was.
  2. **Moved:** an unmatched new block that equals an unmatched base block reuses that base block's JSON.
  3. **Changed:** within each run of changed blocks, remaining blocks of the same type are paired in order.
     - A paired block is rebuilt from the Markdown.
     - It takes the base block's carried attributes.
     - It keeps the base representation of shown attributes the edit didn't change: an `order` of 1 written or omitted, a language of `""` or none.
     - Containers recurse. Paragraphs and headings get the inline merge.
  4. **Added and removed:** anything left over is new, or removed. A removed block that held a token is caught by the token checks.
- **Inline merge** (requirement 6.4):
  1. The Parser splits the base block (B), its effective form (N) and the edited block (E) into units: one per character with its marks, and one per hard break or token.
  2. It diffs N against E. A unit E kept, with the same character and the same marks, takes B's unit, including any bold on a space and any carried hard-break attributes.
  3. One correction: a kept space takes E's marks if the edit's Markdown sets that space's formatting explicitly. That happens when both neighbours have the mark, as in `**a** **b**`.
  4. With that rule, rendering the merged block gives exactly the Markdown of E, which is requirement 6.6.
  5. If the diff exceeds its cost limit and B has hidden formatting, the Guard refuses with `FORMATTING_NOT_KEPT` (6.5).

## 9. The guard's rules

`checkEdit` runs these steps in order. Any reason means `refused`.

| # | Check | Code |
|---|---|---|
| 1 | Inputs are within limits (size, emphasis characters, nesting, tokens), and `current` renders | `LIMIT_EXCEEDED`, `INPUT_INVALID` |
| 2 | `fingerprint(current)` equals `baseFingerprint`. If not, this is the only reason given | `STALE_BASE` |
| 3 | The edited Markdown uses only the subset | `UNSUPPORTED_MARKDOWN` |
| 4 | No formatting on tokens or on inline code | `TOKEN_FORMATTED`, `INVALID_STRUCTURE` |
| 5 | Every token is well formed, known, unchanged and present exactly once | `TOKEN_MALFORMED`, `TOKEN_UNKNOWN`, `TOKEN_CHANGED`, `TOKEN_DUPLICATE`, `TOKEN_MISSING` |
| 6 | The result can keep the base formatting of unchanged characters | `FORMATTING_NOT_KEPT` |
| 7 | Every node sits where Jira allows it, including moved tokens | `TOKEN_PLACEMENT`, `INVALID_STRUCTURE` |
| 8 | New and changed links use allowed schemes | `LINK_SCHEME` |
| 9 | If the result equals `current`, the verdict is `no-change`, and nothing below is measured | |
| 10 | The result's JSON is at most 32,767 characters, or the configured limit | `TOO_LARGE` |
| 11 | Every locked node is in the result exactly once, as the same JSON, and rendering the result gives the same Markdown as rendering the plain reading of the edit | `INTERNAL_CHECK_FAILED` |
| 12 | Otherwise the verdict is `allowed`, with the diff and the counts | |

- Any exception becomes `INTERNAL_ERROR`, and there's no document.
- Refused verdicts carry a line diff of the base Markdown against the edited Markdown. Allowed ones carry the base Markdown against the result's Markdown.
- Messages are plain English, name the node by kind and label, and say how to fix the edit. Example: "The edit removes the image 'screenshot.png' (token image/1, line 7). Put the token back, or remove the image in Jira's editor."

## 10. Limits and safety

| Limit | Default | Why |
|---|---|---|
| ADF input, as JSON | 65,536 characters | Jira stores at most 32,767; this leaves a margin |
| Markdown input | 70,000 characters | The Markdown of a 32,767-character description is at most about twice its JSON (text made only of characters that need a backslash) |
| `*`, `_` and `~` characters in an edit | 6,000 in total, 3,000 between two blank lines | See below. A description Jira can hold has at most about 2,200 emphasis characters |
| Nesting depth, ADF and Markdown | 48 | |
| Tokens | 5,000 | |
| Result JSON (`TOO_LARGE`) | 32,767 characters | Jira's description limit (JRACLOUD-78553) |
| Diff cost (Myers D) | 2,000 for blocks and lines, 2,000 for the characters of one block | Keeps the diff to a few hundred milliseconds. Past it, unchanged blocks are still found by their content, but the diff can't pair edited blocks that moved |

**Why the emphasis limit exists.** The Markdown reader's matching of `*` and `_` grows with the square of their number inside one paragraph. A test with 100,000 characters of `*a*a*a…` kept `checkEdit` busy for 177 seconds, which an agent or a user could use to hold up a Forge function. Counting the characters before reading costs one pass, and a counted edit is refused at once with `LIMIT_EXCEEDED`. The count skips characters a backslash escapes (an even or odd run of backslashes is handled) and underscores between two ASCII letters or digits, which can't open or close emphasis. After the limit, the worst inputs found take under a second to answer (the check record has the numbers).

**Order of the guard's checks.** An edit that reads as the description already there is `no-change` before anything else is measured, so an unedited description is never refused for its size. The size check comes before the two re-renders, which are most of the cost.

- Inputs are `unknown`. Each field is checked before it's used.
- Cloning goes through `Object.defineProperty`, so a `__proto__` key stays plain data.
- The library has no `eval`, no dynamic import, no timers, no network, no storage and no logging.
- Every regular expression is anchored or bounded, and there's no nested repetition.

## 11. Dependencies and tools

| Need | Choice | Why |
|---|---|---|
| Reading Markdown | `mdast-util-from-markdown` with `micromark-extension-gfm-strikethrough`, `-gfm-table`, `-gfm-task-list-item` and their `mdast-util-*` partners | Fully CommonMark compliant, exact positions for every node, ESM, runs in Node and browsers, MIT. Not Atlassian |
| Test runner | Node's built-in `node:test`, running the TypeScript test files through Node 24's type stripping | Nothing to install on a slow disk, offline |
| Property testing | `fast-check` | The standard JavaScript property-based testing library; prints and replays seeds |
| Schema check in tests | `ajv` with `ajv-draft-04`, against Atlassian's ADF JSON schema vendored in `test/fixtures/adf-schema/` with its Apache-2.0 notice | Dev-only, never shipped |
| Types and build | `typescript`, `@types/node` (tests only), `@types/mdast` | |
| Hash | own SHA-256 | Web Crypto is asynchronous, and browsers only offer it on secure pages |
| Diff | own Myers diff | Small, and used three ways |

## 12. Test plan

**Generators** (`test/arbitraries.ts`):
- **Documents:** every subset node and mark; nesting up to depth 3; list starts from 0 to 1,000; all locked kinds; unknown node types and marks; `localId` and other carried attributes; bold, italic and strikethrough on edge spaces.
- **Text:** hostile text, including Markdown syntax at line starts, token look-alikes, backtick and tilde runs, pipes, `&amp;` and `&#32;`, tabs, non-breaking spaces, emoji, CJK, Arabic and combining marks.
- **Two document shapes:** a canonical generator (merged text nodes, no carried attributes, effective formatting, canonical attributes) and a realistic one (everything else).

**Properties** (default 300 runs each; `FC_RUNS` overrides; the recorded run uses 2,000):

| Property | Requirement |
|---|---|
| Every generated document validates against the ADF JSON schema | 10.2 |
| `toAdf(toMarkdown(d).markdown, d)` equals `d`, and `checkEdit` returns `no-change` | 4, 10.3 |
| For canonical documents, `toAdf(..., { keepUnchanged: false })` equals `d`. The test also reports how many blocks the self-check locked | 10.4 |
| Token edits are refused with the right code: delete, change one character of the token itself (not the indentation a list puts in front of it), duplicate, add an unknown token, wrap in `**`, move a panel, expand, table, block card or decision list into a list item | 5, 10.5 |
| Text-only edits are allowed; locked nodes and unedited blocks keep the same JSON; the edited block keeps its `localId` and the formatting of every character the edit left alone, including bold on a trailing space; the result's Markdown equals the Markdown of the plain reading of the edit | 6, 10.6, 10.7 |
| For canonical documents, every block the self-check locks is a paragraph that is only line breaks (checked per document), and across 600 documents under 3% of top-level blocks are locked | 1.6, 10.4 |
| `toMarkdown` is deterministic. Random JSON values and random strings never make any function throw | 1.8, 9.1 |

**Example tests:**
- every sample;
- the #311 case: move the image token into a list item, and the save is allowed with the image's JSON unchanged;
- a stale fingerprint;
- the size limits (ADF, Markdown, tokens);
- refused constructs;
- link schemes;
- `__proto__` keys;
- deep nesting;
- formatting that can't be kept (refused) and the same paragraph with a small edit (kept);
- the self-check: a line-break-only paragraph is locked and the list under it stays Markdown;
- the SHA-256 test vectors.

**Seeds:** fast-check prints the seed and path of any failure. `FC_SEED` and `FC_PATH` replay it (checked: a failure found after 13 runs replayed after 1 run with the same counterexample).

**Do the tests notice loss?** Before the recorded run, nine deliberate breakages were applied one at a time, and each made at least one test fail: ignoring missing locked nodes, dropping `localId` on edited blocks, ignoring bold on a space, accepting a stale fingerprint, rebuilding unedited blocks from Markdown, allowing `javascript:` links, skipping placement checks, skipping the flanking fix-ups, and not escaping text. The results are in the check record.

**Record:** the last task runs the full suite with 2,000 runs per property, and runs the benchmark. It writes both results to `docs/checks/core-<date>.md`.

## 13. Known limits

- **Locked on purpose:** a paragraph that is only hard breaks, because `<br>` alone means an empty paragraph. Partly overlapping bold and italic inside a word, and any other paragraph the self-check finds doesn't read back, are locked too. In 2,000 runs of generated documents, the only blocks the self-check locked were line-break-only paragraphs.
- **Soft line breaks** become spaces, as CommonMark defines.
- **Bare URLs** stay plain text.
- **Previews** don't show the text of every rich node inside a locked block. Mentions, emoji, dates and statuses show as their labels, and media and cards as their alt text or URL.
- **Unicode versions:** the Renderer decides what counts as punctuation with `\p{P}` and `\p{S}`, as micromark does. Node and a browser can disagree about characters added in a newer Unicode version, so the Markdown for such a character could differ between them. The self-check runs where the Markdown is written, so what is written always reads back there. Requirement 1.8's "same output in Node and in browsers" holds for every character both engines classify the same way, and the property tests only ran in Node.
- **Tested only in Node.** The library avoids Node and browser APIs (the compiler is set up with no Node or DOM types, so using one is a compile error), but nothing has run it in a browser or in the Forge runtime yet. The playground and forge-app specs will do that.
