---
title: "0004. Quality checks"
sidebar:
  order: 4
---
Status: accepted · 2026-12-24

## Before

The code had unit tests and a type check, run by hand.

## Decision

The same checks as [logwharf](https://github.com/AliBakhshandeh/logwharf): Biome for linting, publint and attw for the package shape, a gzip budget for the widget, SHA-pinned actions, Dependabot, OpenSSF Scorecard, and staged publishing without a token.

Two differences:

- Coverage counts `src/core`, `src/react` and the pure parts of `src/cli`, with a minimum of 65% of lines. The rest of the code only runs in a browser, where Node's coverage cannot see it; `npm run test:browser` tests it in Chromium, Firefox and WebKit.
- Biome's `noNonNullAssertion` is off: strict TypeScript cannot follow checks such as "the list is not empty", and a needless branch would hide mistakes.

## After

`npm run check` runs everything that needs no browser. CI adds the browsers and the frameworks.
