---
title: "0006. A local service for mobile and desktop tests"
sidebar:
  order: 6
---
Status: accepted · 2026-12-24

## Before

The widget showed what the developer's own machine measured. Only the command line could test as a phone with a slow network and CPU, in another window and with another report.

## Decision

`pulsewharf serve` runs on the developer's machine, and the widget asks it to test the current page with the same code as the command line. A page cannot slow its own network or CPU, so something outside of it has to. The options not taken were a browser extension, which every developer would have to install and which only works in some browsers, and estimated numbers, which are not measured.

Any website can send requests to a local port. So the service listens on `127.0.0.1` only, refuses unknown host names, answers only to local origins, and tests only addresses of the origin that asks.

## After

One more command to run, and Chrome is needed. Without the service the widget works as before and shows the command. Dev servers on custom host names, such as `app.test`, are refused; the command line still tests them.
