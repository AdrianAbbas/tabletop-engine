# ADR-0012 — Third-party code policy

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

Several open-source VTTs solve parts of our problem (fog, walls, line of
sight). Their licences differ, and Tabletop Engine's own licence is not yet
chosen (private for now; possibly permissive later).

## Decision

- **Permissive** (MIT, BSD, Apache-2.0, ISC, zlib, Boost): may be used as dependencies or copied with attribution (keep licence headers; list in `THIRD_PARTY_NOTICES` generated at build time from 6.3).
- **Weak copyleft** (LGPL, MPL-2.0): use only as unmodified dynamically-loaded dependencies; no copying of source into our files.
- **Strong copyleft** (GPL, AGPL): **study only** — read for ideas and algorithms, never copy code, never depend on it. Re-implement from the underlying papers/articles.
- **No licence file / proprietary:** all rights reserved — study only (public docs and behaviour), no code.
- Licences are verified by reading the project's actual `LICENSE`/`COPYING` file (recorded in ARCHITECTURE §10 with the path read and the date) — not from badges or package metadata.
- Assets (maps, sounds, icons) follow the same rule; sample fixtures we ship must be our own or CC0/CC-BY with attribution.

## Consequences

- Keeps the option to choose any licence for Tabletop Engine later.
- Adding a dependency requires a licence check in the PR/commit message.
