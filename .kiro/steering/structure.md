# Structure

The proposed layout is below. The specs settle the details, and this file follows them.

```
roundtrip/
  .kiro/
    steering/     product.md, tech.md, structure.md
    specs/        one folder per spec: core first, then forge-app, then playground
    hooks/        created with Kiro's hook tool, never by hand
    skills/       Kiro's copy of the Roundtrip skill, kept identical to app/skills/ by a test
  core/           the library: ADF and Markdown with locked tokens, the guard, tests
  editor/         the shared editor: React and CodeMirror, for the issue action and the playground
  app/            the Forge app: manifest.yml, src/ (functions), static/ (the dialog), skills/, agent/
  playground/     the static page that runs core/ and editor/ on sample documents, or on a pasted one
  video/          the demo video: an HTML composition over screenshots of the published playground, with narration and sound, rendered frame by frame
  docs/           evidence, decisions, check records, and the Kiroween texts (kiroween.md)
  scripts/        repo-wide scripts: the quick tests, and the check before a push
  .github/        workflows/pages.yml, which publishes the playground to GitHub Pages
  README.md, LICENSE, package.json
```

- **`core/` imports nothing from the other folders.** `editor/` imports only `core/`.
- **`app/` and `playground/` import `core/` and `editor/`;** they never copy them.
- **`video/` imports nothing from the other folders.** It screenshots the published playground, so every verdict on screen comes from the page's own guard. Its output (`video/out/`, `submission/`) stays out of git.
- **Each spec's tasks end with a check that ran,** such as tests, a deploy or a page in a browser, and record its result in `docs/`.
- **Sample ADF documents for tests and the playground** are written by hand. They never come from a real customer site.
