---
status: accepted
date: 2026-12-08
---

# Use Chromium on desktop and Next.js for the hosted editor

## Context

Archie needs an offline desktop editor and a private hosted editor. The original evaluation compared a shared Chromium application with a Rust native and WebAssembly design.

## Decision

Electron hosts the offline editor and Next.js serves the web editor. Both use the React and SVG editor and the TypeScript model library. Browser controls provide shared text composition, focus, and keyboard behaviour across the two editions. See the [current architecture](../architecture.md).

## Consequences

Archie distributes and patches Chromium with the desktop app. Print and export fidelity require checks on supported targets. A binding desktop footprint limit or new evidence about native text, accessibility, and export support could warrant revisiting the decision.
