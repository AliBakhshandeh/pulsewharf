---
title: "0008. Tests from the widget stay on their site"
sidebar:
  order: 8
---
Status: accepted · 2026-12-24

## Before

The extension and `pulsewharf serve` checked that a page asks for an address of its own origin. They did not look at where that address led. A hostile page could redirect the test to another site, and the click for INP was then a real click there, with the user's login.

## Decision

While such a test runs, every document of the main frame waits in Chrome (`Fetch.enable`, documents only) until its address is checked. One of another origin is refused, before a request is sent. Checking the address after loading was not taken: the page can still leave between the check and the click. Frames are not checked, because a site can refuse to be framed.

A user who types an address into the command line chose it, so there redirects are still followed.

## After

- A page that redirects to another origin, also from `http` to `https`, cannot be tested from the widget under its old address. The message names the new one.
- Each document waits a few milliseconds more for its answer. Other files do not wait.
