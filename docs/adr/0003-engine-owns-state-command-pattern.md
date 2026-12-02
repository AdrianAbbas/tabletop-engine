# ADR-0003 — Engine owns state; command pattern; filtered publish

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

The DM edits scenes privately, then reveals them. Players must never see DM
notes, hidden tokens, HP, unpublished edits or wall data — even by inspecting
the player window's memory or devtools. Every edit needs undo/redo. Tracked
miniature positions arrive continuously from the vision service.

## Decision

- The **engine** runs in the Electron main process (heavy work in `worker_threads`) and is the single owner of campaign/scene state. Pure logic lives in `packages/core` (no DOM, no Electron), so it is fully unit-testable.
- The DM window sends **commands** (typed, zod-validated) over IPC. The engine applies them, records inverse commands for undo/redo, and broadcasts state diffs to the DM window.
- The engine keeps two scene states: **working** (what the DM edits) and **published** (what players see). `publish()` (manual, or automatic for "live" edits such as moving a token or opening a door) builds a **player payload**: a render model with visibility already resolved — fog/visibility as geometry/rasters, no walls, no hidden tokens, no notes, no HP.
- The player window receives only player payloads, has `contextIsolation`, no Node integration, a preload that exposes a single read-only subscription, and no DevTools in production builds.
- High-frequency streams (tracking updates at 30 Hz) are not commands; they update a separate "live pose" layer that the engine folds into the published view, so they don't flood the undo history.

## Alternatives considered

- *State in the DM renderer (React store) and mirror to the player:* the player window would be fed from a UI process that also holds secrets; filtering mistakes leak data; a DM window reload would lose state.
- *CRDT/multi-user sync (Yjs, Automerge):* we have one editor; not needed.
- *Database as source of truth:* see ADR-0008.

## Consequences

- An automated test (roadmap 1.2) asserts that player payloads never contain DM-only fields.
- Undo/redo is uniform across fog, walls, lights, tokens, etc.
- IPC payload size matters: diffs, not full scenes; large rasters (fog) are sent as compressed tiles.
