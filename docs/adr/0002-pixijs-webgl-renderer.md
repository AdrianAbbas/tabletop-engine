# ADR-0002 — PixiJS v8 (WebGL2, WebGPU later) as the 2D renderer

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

Both the DM preview and the player output must render the same scene: large
static or video maps, grids, fog, lights, particle FX, tokens, base indicators
and finally the projection mask, at 60 fps on a mid-range Windows PC, and
render identically in tests.

## Decision

PixiJS v8 in `packages/renderer`, used by both windows. WebGL2 backend by
default; PixiJS's WebGPU backend is an opt-in setting once it proves stable on
the table PC's GPU/driver. Custom effects (fog blur, lightmap compositing,
feathered masks, FX) are written as PixiJS filters/shaders. The final output
goes through a render-to-texture → perspective-warp pass (see ADR-0007).

## Alternatives considered

| Option | Why rejected |
| --- | --- |
| Raw WebGL2 / WebGPU | Full control but we would re-implement scene graph, texture management, text, batching, video textures and filters that PixiJS already provides and tests. We can still drop to raw shaders inside PixiJS where needed. |
| three.js / Babylon.js | 3D engines; 2D sprites, text and filter chains are less ergonomic; heavier. Useful only if we later want 3D terrain previews. |
| Canvas 2D | Not fast enough for lighting/fog compositing and particles at 4K. |
| Konva / Fabric | Editing-oriented canvas libraries, not real-time GPU pipelines. |

## Consequences

- MIT licence — free to depend on.
- CI runners have no GPU (Chromium falls back to SwiftShader software rendering): screenshot tests are deterministic but **frame-rate numbers from CI are meaningless**. Performance acceptance is measured by an in-app benchmark on the minimum-target table PC, the Aurora R8 with an RTX 2060 (see ARCHITECTURE §8.0).
- The renderer is pure presentation: it receives a render model computed by the engine and never decides visibility (ADR-0003, ADR-0009).
