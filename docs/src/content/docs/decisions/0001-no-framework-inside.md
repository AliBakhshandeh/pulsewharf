---
title: "0001. No framework inside the widget"
sidebar:
  order: 1
---
Status: accepted · 2026-12-24

## Before

The widget must work in every framework and on plain HTML. A widget written in React would add React to a Vue app, and a wrapper per framework would be many packages to keep up to date.

## Decision

The widget is one custom element, `<pulse-wharf>`, written with the DOM only and kept in a shadow root, so its styles and the page's cannot mix. `mount()` is the whole API. Only React has a small wrapper, because its re-render page needs React anyway. The element name has a hyphen because custom elements must have one.

`npm run test:frameworks` installs the packed package in a small app per framework and opens it on that framework's dev server. CI runs it for every pull request.

## After

One package for everyone, and one import or one script tag to use it. Interface code is a little longer than it would be with a framework.
