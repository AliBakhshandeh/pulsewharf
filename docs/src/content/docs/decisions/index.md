---
title: Decisions
description: Records of the decisions that are not obvious from the code.
sidebar:
  order: 0
  label: Overview
---

Each file records one decision that is not obvious from the code: what was there before, what we chose, and what it costs. They are numbered and never rewritten. If a decision changes, a new record replaces the old one, and the old one gets `Status: replaced by NNNN`.

| | Decision |
|---|---|
| [0001](/pulsewharf/decisions/0001-no-framework-inside/) | No framework inside the widget |
| [0002](/pulsewharf/decisions/0002-own-inp/) | Measure INP ourselves |
| [0003](/pulsewharf/decisions/0003-one-package/) | The command line is in the same package |
| [0004](/pulsewharf/decisions/0004-quality-checks/) | Quality checks |
| [0005](/pulsewharf/decisions/0005-checks-while-closed/) | Check accessibility and SEO while the widget is closed |
| [0006](/pulsewharf/decisions/0006-local-test-service/) | A local service for mobile and desktop tests |
| [0007](/pulsewharf/decisions/0007-browser-extension/) | Tests inside the browser extension |
| [0008](/pulsewharf/decisions/0008-tests-stay-on-their-site/) | Tests from the widget stay on their site |
| [0009](/pulsewharf/decisions/0009-random-input-tests/) | Tests with random input |

## Template

Add `docs/src/content/docs/decisions/NNNN-short-title.md` with the next number, and a row in the table above:

```md
---
title: "NNNN. Title"
sidebar:
  order: NNNN
---
Status: accepted · YYYY-MM-DD

## Before

How things worked, and the problem.

## Decision

What we do now, and the options we did not take.

## After

What changes for users and contributors, and what it costs.
```
