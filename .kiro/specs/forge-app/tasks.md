# Tasks: Roundtrip for Jira, the Forge app

Each task names the design sections and requirements it serves. The owner approved the design on Nov 20, 2026, and asked for the work to run without stopping. Steps that only the owner can do are marked **(owner)**. The results are in `docs/checks/forge-app-2026-11-20.md`.

- [x] 1. Quick tests and the Kiro hook
  - A root script, `npm run test:quick`, runs the offline tests of `core/` (with `FC_RUNS=50`), `editor/` and `app/`.
  - A Kiro hook, `.kiro/hooks/test-after-task.json`, made with Kiro's hook tool, runs it after each spec task is marked done.
  - _Design 13. Requirements 10.1_

- [x] 2. `foldDiff`, `diffText`, `lineDiff` and `findTokens` in the core library
  - New public exports, with tests, including a property test that `findTokens` finds exactly the tokens `toMarkdown` writes.
  - _Design 1, 5.2, 5.8. Requirements 3.7, 5.5, 12.9_

- [x] 3. The app's package and manifest
  - `app/package.json` (exact versions, `file:` links), `tsconfig.json`, and `manifest.yml` as in design section 2.
  - _Design 2, 10. Requirements 1_

- [x] 4. The backend's building blocks
  - `version.ts`, `inputs.ts`, `budget.ts`, `outcomes.ts`, `readback.ts` and `history.ts`, with tests.
  - _Design 4.2, 4.3, 4.6–4.9. Requirements 5.4, 5.8, 6.5, 7.2, 7.3, 8_

- [x] 5. The Jira client
  - The `JiraClient` interface, the Forge adapter (`asUser()`, `route`, time limits, consent), and the fake Jira for tests.
  - _Design 4.1. Requirements 6.1–6.5, 8.3_

- [x] 6. The service
  - `readIssue` and `checkAndSave`, tested against the fake Jira with every case in design section 11.1.
  - _Design 4.4, 4.5, 11.1. Requirements 2, 3.3–3.4, 4, 5, 7, 8, 10.1_

- [x] 7. The entry points and logs
  - The dialog's resolver (`load`, `save`) and the two tool handlers, in `handlers.ts`, with `index.ts` as the thin Forge wiring. One log line per request, with no content.
  - _Design 4.10, 7. Requirements 4, 5, 6.2, 6.4, 9.1_

- [x] 8. The skill, the Roundtrip agent and Kiro's copy
  - `SKILL.md`, the agent's prompt and icon, the `.kiro/skills/` copy, and the offline checks in design section 11.4.
  - _Design 8, 11.4. Requirements 13_

- [x] 9. The editor package
  - Tokens from the core's parser, protection, chips and cards, problem marks, the live check, the four panels and the styles. Tests for the scan (property-based) and for protection.
  - _Design 5, 11.2. Requirements 12, 3.2, 3.7, 3.8_

- [x] 10. The dialog
  - The Vite app in `app/static/dialog/`, its state reducer with tests, the layout from design section 6, and a browser test of the real dialog (design 11.7).
  - _Design 6, 11.3, 11.7. Requirements 2, 3, 12.5_

- [x] 11. The script for test issues
  - `npm run seed` creates one issue per core sample, from the token in `.env`, and reports what Jira stored. `.env.example` lists the variables. The dry run works. The real run waits for the token **(owner)**.
  - _Design 12_

- [x] 12. Register, deploy and install
  - The owner created a Developer Space **(owner)**. The app is registered as `6386027b-ebf5-4f1c-b374-720e08f087f8`, deployed to development as version 2.0.0, and installed in Jira on the owner's demo site, `one-atlas-bcvu.atlassian.net`. `forge lint` and `forge eligibility` pass.
  - Lint found two tool descriptions over the 255-character limit, and Forge's bundler couldn't compile the `.ts` imports. Both are fixed: shorter descriptions, and a bundle made with Rolldown that Forge uploads as is (design 10).
  - _Design 10, 14. Requirements 1, 10.2_

- [x] 13. The README
  - Install, the dialog, the Roundtrip agent, a Rovo Studio agent, outside MCP clients and the skill, and what was tested.
  - _Requirements 11_

- [ ] 14. The check record
  - Written, with everything that ran offline, in the browser, and in the deploy: `docs/checks/forge-app-2026-11-20.md`. It stays open until the checks on the demo site in requirement 10.3 have run. They need the owner in Jira: allowing access, the hand-made issue, and the API token for the test issues.
  - _Requirements 10.3_
