# ADR-0013 — Preload hints to the player window

**Status:** Accepted · **Date:** 2026-12-05 (step 1.6)

## Context

Roadmap 1.6 asks for a preloaded scene switch in under 200 ms. On the table
PC, a large map image takes hundreds of milliseconds to read, decode and
upload to the GPU, and a video takes longer. The only way to make a switch
fast is for the player window to load the next scene's map files before the
DM publishes it.

The invariant from ADR-0003 is that the player window only ever receives the
published, filtered view. Anything sent ahead of time is, strictly, about an
unpublished scene.

## Decision

The engine may send the player window a **preload hint** (`player:preload`):
a list of `{ asset, loop }` and nothing else.

- `asset` is the content-addressed file id (`<sha256>.<ext>`). It carries no
  name, note, position, size, layer or scene id.
- Only maps that would be **published** are included (`publishScene`):
  hidden maps and maps on hidden layers never appear.
- The list covers at most two scenes: the one the DM is editing (it is usually
  published next) and the scene after the one on the table.
- The player loads these files off screen and paused. Nothing is drawn
  until a published payload shows them.

The DM preview gets the same kind of list for the scenes before and after
the one being edited.

## Alternatives considered

- *No preloading:* simple, but misses the 200 ms target for any real map.
- *Load in the main process and hand over decoded images:* the GPU upload
  would still happen in the player window, and decoded 8K images are hundreds
  of MB to copy over IPC.

## Consequences

- The e2e test "the player window never receives DM-only data" checks that
  preload hints hold only `asset` and `loop`, contain no DM text, and list
  only visible maps.
- Off-screen media are limited (6 maps, 2 videos) and dropped least recently
  used first, so preloading cannot fill the RTX 2060's 6 GB of video memory.
