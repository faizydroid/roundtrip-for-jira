# Tasks: Roundtrip core library

Each task names the requirements it serves. The last task is the recorded check, in `docs/checks/core-2026-11-19.md`.

- [x] 1. Set up `core/` as its own package
  - `package.json` (`@roundtrip/core`, ES module, exports `dist/`), `tsconfig.json` (library: strict, ES2022 only, no Node or DOM types), `tsconfig.test.json` (tests, Node types).
  - Installed, pinned exactly: `mdast-util-from-markdown`, the GFM strikethrough, table and task-list-item extensions, `typescript`, `fast-check`, `@types/node`, `@types/mdast`, `ajv`, `ajv-draft-04`.
  - Atlassian's ADF JSON schema vendored into `test/fixtures/adf-schema/` with its source, version and Apache-2.0 notice.
  - _Requirements: 8.1, 8.2, 8.4, 10.2, 10.10_

- [x] 2. Safe JSON helpers, SHA-256 and limits
  - `json.ts`: clone without prototype keys, JSON equality, canonical JSON with sorted keys.
  - `sha256.ts` and `fingerprint()`, tested against the standard test vectors.
  - `limits.ts`: the defaults from design section 10.
  - _Requirements: 1.1, 6.1, 9.1–9.3_

- [x] 3. The subset rules and token kinds
  - `model.ts`: which nodes and marks are in the subset, the carried attributes, and the kind of each locked node.
  - `text.ts`: labels and previews.
  - `schema.ts`: Jira's content rules for the document, list items and quotes.
  - _Requirements: 1.3–1.5, 2.2–2.4, 3.5_

- [x] 4. The Renderer
  - `escape.ts`, `inline.ts` (units, effective formatting), `render.ts` (Markdown, tokens, `LockedInfo` with lines and offsets).
  - The self-check loop that locks blocks that don't read back.
  - _Requirements: 1, 2_

- [x] 5. The Parser
  - `parse.ts`: Markdown to IR with token placeholders, and problems with lines and columns for everything outside the subset.
  - `build.ts`: IR to ADF in plain mode (`keepUnchanged: false`).
  - _Requirements: 3_

- [x] 6. Keeping what the edit didn't change
  - `diff.ts` (Myers diff with a cost limit).
  - In `build.ts`: block matching (unchanged, moved, changed, added), carried attributes, and the inline merge.
  - _Requirements: 4.1, 6.2–6.5_

- [x] 7. The Guard
  - `guard.ts`: the steps and reason codes in design section 9, messages, the line diff and the counts.
  - `index.ts`: the public API.
  - _Requirements: 4.2, 4.4, 5, 6.1, 6.6, 7, 9_

- [x] 8. Hand-written samples
  - `src/samples/`: an image inside a list item, a panel, a mention, a status, an expand, a task list, a table, nested lists, a code block, an emoji, a date, an inline smart link, and one sample with all of them. Made-up names, `example.com` addresses and made-up media IDs.
  - _Requirements: 11_

- [x] 9. Example tests
  - Samples (schema-valid, `no-change`), the #311 move, stale fingerprints, size limits, refused constructs, link schemes, placement rules, `__proto__` keys, deep nesting, formatting that can't be kept, the self-check's locking, inputs built to be slow, SHA-256 vectors. 48 example tests.
  - _Requirements: 3.4–3.6, 5.6, 5.7, 6.1, 6.5, 7.7, 9, 10.9, 10.11, 11.3_

- [x] 10. Property-based tests
  - `test/arbitraries.ts` (canonical and realistic documents, hostile text) and 8 properties in design section 12, including the self-check lock bound and hand-written Markdown.
  - _Requirements: 10.1–10.8_

- [x] 11. Benchmark
  - `bench/bench.ts`: three shapes at Jira's size limit, timed for render and for checking an edit.
  - _Requirements: 8.6_

- [x] 12. Build and the recorded check
  - `npm run typecheck`, `npm run build`, the full suite with `FC_RUNS=2000`, and the benchmark. 58 tests passed, the slowest benchmark step took 84.2 ms.
  - Results, commands, a mutation check, the defects found and what isn't shown are in `docs/checks/core-2026-11-19.md`.
  - _Requirements: 10.10, 8.6_

## Changes made while building

These went beyond the design as first written. Each is in `design.md` and the check record.

- **Requirement 9.2 and a new 10.11** now cover emphasis characters and inputs built to be slow, after a 100,000-character edit of `*a*a*a…` kept `checkEdit` busy for 177 seconds. Edits with more than 6,000 unescaped `*`, `_` or `~` (3,000 between blank lines) are refused before they are read. Limits were lowered to Jira's scale: ADF 65,536 and Markdown 70,000 characters.
- **The guard's order of checks:** `no-change` is decided before the size check, and the size check before the re-renders.
- **The inline writer:** mark nesting by how long a mark lasts, and character references where a `*` or `~~` run would not open or close.
- **The self-check** locks every failing block in one pass, at most 6 passes, then every top-level block.

## Ideas outside the scope, not built

- A CI job that runs the tests on every push.
- A way to delete a locked node on purpose (a list of token IDs the user agrees to drop).
- Editable text inside panels, expands and table cells.
- Creating tables, checklists, mentions, emoji or images from Markdown.
- Turning a paragraph of only line breaks into Markdown, instead of locking it.
- The research's 10-sample loss count (a plain conversion against Roundtrip) for the video.
- A Kiro hook that runs `npm test` in `core/` when a task finishes. Hooks are part of Kiroween's judging, and none exists yet.
