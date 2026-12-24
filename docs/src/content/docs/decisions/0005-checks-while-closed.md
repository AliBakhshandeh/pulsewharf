---
title: "0005. Check accessibility and SEO while the widget is closed"
sidebar:
  order: 5
---
Status: accepted · 2026-12-24

## Before

Both checks ran when the widget was opened, to do no work on a page nobody was looking at. The closed button only knew the other issues, so it said "all good" on pages with low contrast or no description.

## Decision

Both checks run once per page, one second after it has loaded, and again after a client-side page change. The option not taken was a more careful text on the button, such as "vitals good": people would still have to open the widget on every page to learn about the rest.

## After

The button can be trusted without opening it. The cost is one extra request for the page's HTML, and a check that works in pieces of about 8 ms so that it does not become a long task. Accessibility is still checked again on every opening, because the page may have changed.
