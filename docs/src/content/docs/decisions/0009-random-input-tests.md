---
title: "0009. Tests with random input"
sidebar:
  order: 9
---
Status: accepted · 2026-12-26

## Before

Every test used input that somebody thought of. The code that keeps secrets out of reports, checks addresses and reads sitemaps gets its input from pages we do not know.

## Decision

Tests in `src/core/fuzz.test.ts` state a rule, such as "no query of an address survives `redact()`", and [fast-check](https://fast-check.dev) looks for input that breaks it. It is a development dependency: nothing of it is in the package.

A fuzzer that is guided by coverage, such as Jazzer.js, was not taken. It needs its own runs and a stored set of inputs, and most of this code is short. Our own random generator was not taken either: fast-check reduces a failure to the smallest input, and OpenSSF Scorecard recognizes it.

## After

- The first runs found two ways in which part of a query stayed in a report. Both are fixed.
- Each rule is tried 1000 times in `npm run check`, which takes under a second.
- The input is new on every run, so a check can fail on a change that did not cause it. The failure is still a real one: it prints the input and a seed to repeat it.
