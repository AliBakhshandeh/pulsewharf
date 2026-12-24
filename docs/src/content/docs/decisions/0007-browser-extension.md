---
title: "0007. Tests inside the browser extension"
sidebar:
  order: 7
---
Status: accepted · 2026-12-24

## Before

The widget had to be added to a project. Tests as mobile or desktop needed `pulsewharf serve`, and only worked on local pages.

## Decision

An extension adds the same widget to any page when its toolbar button is pressed, and only then. In Chrome it runs the tests with `chrome.debugger`, which can slow the network and CPU of one tab. The page is loaded in a window of its own, because a page in a hidden tab never paints. It uses the measuring code of the command line, so the numbers mean the same.

The widget lives in the page, so the page can send the same messages as the widget. That is why a test needs a real click or key press just before it, and only tests the site that asks.

## After

- Chrome shows a warning bar while a test runs. It cannot be hidden.
- The tests use the reader's own browser, with their logins and other extensions. The command line uses a clean Chrome and stays the reference.
- Firefox has no such interface for extensions. There the tests still need `pulsewharf serve`, and a local page.
