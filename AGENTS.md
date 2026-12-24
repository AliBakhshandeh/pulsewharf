# Instructions for AI agents

These rules apply to every AI agent (Claude Code, Codex, Cursor, Copilot and others) that changes this repository. People follow the same rules through [CONTRIBUTING.md](CONTRIBUTING.md).

## Before you finish

Run `npm run check`. It must pass: lint, type-check, tests with minimum coverage, build, and the package checks (publint and attw). If you changed `docs/`, also run `npm run build` in `docs/`: it fails on broken pages.

## Documentation contract

Git already records every line that changed. Documentation records what git does not: what a user must know, and why a decision was made. For every change, do all of the steps that apply:

1. **Behavior, API, options or output changed?** Add an entry to the `## Unreleased` section of [CHANGELOG.md](CHANGELOG.md) under `Added`, `Changed`, `Fixed` or `Removed`. If users must change their code, the entry shows **Before** and **After** code.
2. **Something documented changed?** Update [README.md](README.md) and the page of the docs site in `docs/src/content/docs/` **in place**, so it describes how things work now. Do not append history to them: history belongs in the changelog.
3. **Made a decision that is not obvious from the code?** Examples: choosing between two designs, adding a dependency, changing a default, accepting a known limit. Add an ADR in [docs/src/content/docs/decisions/](docs/src/content/docs/decisions/index.md), with the state **before** the decision and the state **after** it.

CI fails a pull request that changes `src/` without changing `CHANGELOG.md`. A change with no effect on users (refactor, tests, CI, typo) gets the `no-docs` label instead, and its pull request description says why.

## Code rules

- The widget must never break or slow the page it measures, and never counts itself in the results.
- Text from the page is always added as a text node, never as HTML. Everything that reaches a report goes through `redact()`.
- The widget has no runtime dependency, and works without a framework. Do not add one without an ADR.
- Every problem the tool reports has evidence and a concrete fix. A cause that was not measured is "likely", not "measured".
- A bug fix comes with a test that fails without it. A feature comes with tests. A change in a framework guide also changes `test/frameworks/apps.ts`.
- Never put real tokens, hosts or customer data in code, tests or docs.
