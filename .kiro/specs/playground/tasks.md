# Tasks: Roundtrip for Jira, the playground

Each task names the design sections and requirements it serves. The owner approved the requirements on Nov 21, 2026, with the recommended option for each decision, and asked for the work to go ahead. Steps only the owner can do are marked **(owner)**. The results are in `docs/checks/playground-2026-11-21.md`.

- [x] 1. The editor's `applyChanges`
  - `editor/src/apply.ts` builds one transaction from a list of changes, as one undo step. `EditorHandle.applyChanges` dispatches it through the protection and says whether it went through. Tests: a whole-token replacement goes through, a partial one is blocked, and one undo reverts all the changes.
  - _Design 7. Requirements 6.3_

- [x] 2. The playground's package
  - `playground/package.json` (exact versions, `file:` links), `tsconfig.json`, `index.html`, `vite.config.ts` with the content security policy and the repo's URL, and the icon.
  - _Design 1, 8, 11.1. Requirements 1, 7.3_

- [x] 3. The logic, with offline tests
  - `model.ts`, `paste.ts`, `examples.ts`, `adf.ts`, `content.ts` and `policy.ts`, with the tests in design 12.1, including every example edit on every sample. 107 tests.
  - _Design 3–6, 10, 12.1. Requirements 2, 4, 5, 6, 9, 10.1, 10.2_

- [x] 4. The page
  - `Playground.tsx`, `main.tsx` and `playground.css`: the layout in design 2, the paste panel, the example buttons, the ADF tab, the keyboard and the narrow layout.
  - _Design 2, 5, 6, 9. Requirements 2–9_

- [x] 5. The browser test
  - `test/browser/playground.smoke.ts`, as in design 12.2: served from a sub-path, every check listed there, axe-core in both themes, timings near the size limit, and `PLAYGROUND_URL` for the public run. 14 checks pass. axe-core found three problems, which are fixed, two of them in the shared editor's styles.
  - _Design 12.2. Requirements 10.3, 10.5_

- [x] 6. The quick tests and the hook
  - The root's `npm run test:quick` runs the playground's offline tests, so the Kiro hook runs them after each task. The hook was made again with Kiro's hook tool, with the same command and a description that names all four packages.
  - _Design 12.1. Requirements 10.4_

- [x] 7. Publishing
  - `.github/workflows/pages.yml` as in design 11.2, and `scripts/check-public.mjs` (`npm run check:public`) as in design 11.3, run with its result recorded. The workflow runs once the repo is on GitHub (task 9).
  - _Design 11. Requirements 11.1–11.3_

- [x] 8. The README and the Kiroween texts
  - The README's playground section, build steps and test table. `docs/kiroween.md` with the description, the write-up on how Kiro was used, and a video script under 3 minutes. The URLs are placeholders until task 9.
  - _Design 13. Requirements 11.4, 11.5_

- [x] 9. Publish, and check the public page
  - The owner said to go ahead on Dec 2, with the least revealing options **(owner)**. The commits were rewritten to GitHub's noreply address, without the local path in `tech.md`. Then `npm run check:public` passed.
  - The repo is public at <https://github.com/faizydroid/roundtrip-for-jira>, Pages is on, and the workflow passed. The browser test passed against <https://faizydroid.github.io/roundtrip-for-jira/>. The URLs are in the README and `docs/kiroween.md`.
  - _Design 11.2, 14. Requirements 10.5, 11_

- [x] 10. The check record
  - `docs/checks/playground-2026-11-21.md`, with the local runs and the public one.
  - _Requirements 10.5_

- [x] 11. The demo video
  - Added on Dec 2, when the owner asked for what was left. `test/browser/demo.record.ts` records a captioned video of the published page, under 3 minutes, and screenshots for Devpost's image gallery. Both go into `submission/`, which git ignores. The browser test and the recorder share `test/browser/chromium.ts`.
  - _Requirements 11.5_
