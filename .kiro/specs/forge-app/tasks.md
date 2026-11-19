# Tasks: Roundtrip for Jira, the Forge app

Each task names the design sections and requirements it serves. The owner approved the design on Nov 20, 2026, and asked for the work to run without stopping. Steps that only the owner can do are marked **(owner)** and collected in the last task.

- [ ] 1. Quick tests and the Kiro hook
  - A root script, `npm run test:quick`, runs the offline tests of `core/` (with `FC_RUNS=50`), `editor/` and `app/`.
  - A Kiro hook, made with Kiro's hook tool, runs it after each spec task is marked done.
  - _Design 13. Requirements 10.1_

- [ ] 2. `foldDiff`, `diffText` and `lineDiff` in the core library
  - New public exports, with tests. Rebuild `core/dist`.
  - _Design 1, 5.8. Requirements 3.7, 5.5_

- [ ] 3. The app's package and manifest
  - `app/package.json` (exact versions, `file:` links), `tsconfig.json`, and `manifest.yml` as in design section 2.
  - _Design 2, 10. Requirements 1_

- [ ] 4. The backend's building blocks
  - `version.ts`, `inputs.ts`, `budget.ts`, `outcomes.ts`, `readback.ts` and `history.ts`, with tests.
  - _Design 4.2, 4.3, 4.6–4.9. Requirements 5.4, 5.8, 6.5, 7.2, 7.3, 8_

- [ ] 5. The Jira client
  - The `JiraClient` interface, the Forge adapter (`asUser()`, `route`, time limits, consent), and the fake Jira for tests.
  - _Design 4.1. Requirements 6.1–6.5, 8.3_

- [ ] 6. The service
  - `readIssue` and `checkAndSave`, tested against the fake Jira with every case in design section 11.1.
  - _Design 4.4, 4.5, 11.1. Requirements 2, 3.3–3.4, 4, 5, 7, 8, 10.1_

- [ ] 7. The entry points and logs
  - The dialog's resolver (`load`, `save`) and the two tool handlers. One log line per request, with no content.
  - _Design 4.10, 7. Requirements 4, 5, 6.2, 6.4, 9.1_

- [ ] 8. The skill, the Roundtrip agent and Kiro's copy
  - `SKILL.md`, the agent's prompt and icon, `.kiro/skills/` copy, and the offline checks in design section 11.4.
  - _Design 8, 11.4. Requirements 13_

- [ ] 9. The editor package
  - Token scan, protection, chips and cards, problem marks, live check, the four panels and the styles. Tests for the scan (property-based, with the core's generators) and for protection.
  - _Design 5, 11.2. Requirements 12, 3.2, 3.7, 3.8_

- [ ] 10. The dialog
  - The Vite app in `app/static/dialog/`, its state reducer with tests, and the layout from design section 6.
  - _Design 6, 11.3. Requirements 2, 3, 12.5_

- [ ] 11. The script for test issues
  - `npm run seed` creates one issue per core sample, from the token in `.env` **(owner: the token)**.
  - _Design 12_

- [ ] 12. Register, deploy and install
  - Register the app, `npx forge lint`, deploy to development, install on the owner's demo site, and `npx forge eligibility`.
  - _Design 14. Requirements 1, 10.2_

- [ ] 13. The README
  - Install, the dialog, the Roundtrip agent, a Rovo Studio agent, outside MCP clients and the skill, and what was tested.
  - _Requirements 11_

- [ ] 14. The check record
  - Everything that ran, with commands and numbers, in `docs/checks/forge-app-<date>.md`. The checks on the demo site that need the owner are listed there, with steps **(owner)**.
  - _Requirements 10.3_
