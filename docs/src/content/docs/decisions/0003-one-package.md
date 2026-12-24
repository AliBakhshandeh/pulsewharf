---
title: "0003. The command line is in the same package"
sidebar:
  order: 3
---
Status: accepted · 2026-12-24

## Before

The command line needs `playwright-core`, which is large. The widget needs nothing.

## Decision

One package. The widget's files are bundled and import none of the command line's dependencies. The options not taken were a second package, which must be released in step because both share one report format, and an optional peer dependency, which would break `npx pulsewharf`.

## After

`npx pulsewharf` works without setup. Installing the package downloads `playwright-core` (not a browser), also for people who only use the widget. Nothing of it reaches a page.
