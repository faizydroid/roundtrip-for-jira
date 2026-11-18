# Structure

The proposed layout is below. The specs settle the details, and this file follows them.

```
roundtrip/
  .kiro/
    steering/     product.md, tech.md, structure.md
    specs/        one folder per spec: core first, then forge-app, then playground
    hooks/        created with Kiro's hook tool, never by hand
  core/           the library: ADF and Markdown with locked tokens, the guard, tests
  app/            the Forge app: manifest.yml, src/ (issue action, MCP tools)
  playground/     the static page that runs core/ on sample documents
  docs/           evidence, decisions and check records
  README.md, LICENSE, package.json
```

- **`core/` imports nothing from `app/` or `playground/`.**
- **`app/` and `playground/` import `core/`;** they never copy it.
- **Each spec's tasks end with a check that ran,** such as tests, a deploy or a page in a browser, and record its result in `docs/`.
- **Sample ADF documents for tests and the playground** are written by hand. They never come from a real customer site.
