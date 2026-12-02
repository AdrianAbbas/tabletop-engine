# ADR-0007 — Calibration chain and height-aware masking as the last render layer

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

Camera positions must map to table-mm, table-mm must map to projector pixels,
and black masks must land on the *visible silhouette* of tall objects from the
projector's point of view. The camera and projector are at different
positions, so a planar homography is only correct at table height. Example:
a 30 mm tall mini 600 mm sideways from a projector lens that is 1500 mm
above the table — light that would hit the top of the mini lands
30 × 600 / 1500 = 12 mm away on the table. A table-plane mask would be off
by about half a base width.

## Decision

Calibration chain (each step stored in a named, saved calibration profile):

1. **Camera intrinsics** — ChArUco board, OpenCV `calibrateCamera` (focal length, principal point, distortion). Roadmap 3.2.
2. **Table plane ↔ camera** — a printed ChArUco/ArUco sheet on the table gives the camera pose relative to the table (`solvePnP`), so camera pixels ↔ table-mm.
3. **Table plane ↔ projector** — first a 4-corner/grid homography (projected patterns detected by the camera, refined by the DM dragging corners). This alone is enough for maps, grid and fog. Roadmap 3.3 (phase 1).
4. **Projector as inverse camera** — Gray-code structured light (OpenCV `structured_light`) gives dense camera↔projector correspondences; with the known table plane we solve projector intrinsics + pose (procam calibration). Needed for height-aware masks. Roadmap 3.3 (phase 2), experimental.

Output geometry: the renderer draws the scene in table-mm into an offscreen
texture, then a final **warp pass** maps it to projector pixels (mesh warp from
the homography, or full projective model). We do not use the projector's
own digital keystone (it resamples and loses sharpness).

Masking (roadmap 3.6) is the **final** render layer, after the warp's input is
composed, and is computed in table-mm:

- Each tracked/manual object has a footprint (circle or polygon) and a height.
- With the projector model, the object is treated as a cylinder/extruded polygon; its silhouette as seen from the projector centre is projected onto the table plane → mask polygon.
- Margin (mm), feathering (mm), opacity per object; smoothing and hold come from the tracker.
- Masks never modify fog, lighting, visibility or positions.

## Alternatives considered

- *Homography only:* fine for maps; misaligns masks on tall objects (above).
- *Depth camera mapping:* better silhouettes; kept optional (Milestone 5).
- *Projector keystone menus:* resampling blur, no per-pixel control.

## Consequences

- Step 3 phase 2 needs the projector at a fixed position; moving it requires recalibration (wizard, ~2 min target).
- Accuracy targets (mask edge within 3 mm of a 25 mm base) are **unverified until the DM tests them physically**.
