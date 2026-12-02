# ADR-0009 — Visibility on the CPU in a worker, lighting on the GPU, kept separate

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Decision

- **Visibility** (what a character can see): computed engine-side in a worker with an angular-sweep visibility polygon over wall segments (O(n log n)), per viewer, clipped by vision range/cone, then unioned for shared party vision (polygon clipping library, see the VTT survey for licences). Doors toggle segments instantly; windows block movement only; secret doors block until revealed.
- **Explored memory**: union of past visibility polygons, rasterised into a per-scene "explored" mask (dimmed on the player view).
- **Lighting** (how it looks): light sources produce their own visibility polygons (walls cast shadows) which the renderer draws into a lightmap texture on the GPU (additive, colour, falloff, flicker in shader), multiplied over the map with global ambient/day–night.
- **Final player visibility** = vision polygons ∩ (lit areas or darkvision range), minus magical darkness — evaluated engine-side; the player window receives only the resulting fog geometry/raster (ADR-0003).
- **Manual fog** is a raster in table-mm (default 1 px/mm, i.e. ~1500 × 900 px for a 5×3 ft table), painted on the GPU in the DM window, committed to the engine as compressed tiles for undo and persistence.

## Rationale

CPU polygons keep visibility exact, testable with geometric fixtures, and
independent of the renderer (the vision of a character is a rule, not a
pixel effect). GPU lightmaps give smooth, animated light cheaply. Keeping them
separate is a spec requirement.

## Consequences

- Performance target: 200 segments × 6 viewers < 4 ms per update (roadmap 2.3), measured in a Vitest benchmark (CPU-only, so CI numbers are indicative).
- Soft shadows/penumbra are approximated by blurring the lightmap, not physically modelled.
