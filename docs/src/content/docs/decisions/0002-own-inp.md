---
title: "0002. Measure INP ourselves"
sidebar:
  order: 2
---
Status: accepted · 2026-12-24

## Before

web-vitals measures INP, but clicks on the widget would count as clicks on the page, and it cannot leave them out.

## Decision

LCP, CLS, FCP and TTFB come from web-vitals. INP is measured in `src/core/interactions.ts`, from the same browser events, without the widget's own.

## After

Using the widget does not change the numbers. The INP code is ours to maintain when browsers change.
