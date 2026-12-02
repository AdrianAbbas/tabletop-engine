# ADR-0004 — Canonical coordinates are table-plane millimetres

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

The same scene must line up with a physical ruler on the projector table, with
camera detections and with an embedded TV or development monitor. Map images
have arbitrary pixel sizes; the grid must be exactly 1 inch (25.4 mm) on the
table; tracking reports positions in camera pixels.

## Decision

Everything in the scene model — map placement, grid, fog, walls, tokens,
lights, FX regions, masks and tracked positions — is stored in **table-plane
millimetres**, origin at the calibrated table corner, +x right, +y towards the
players' far side as seen by the DM. Conversions happen only at the edges:

- Map image → table-mm: per-map transform (position, scale from grid calibration, rotation).
- Table-mm → output pixels: the active **display profile** (projector calibration homography + optional height model, TV px-per-mm, or dev-monitor fit).
- Camera pixels → table-mm: the vision service, using its calibration (ADR-0007). The app never sees camera pixels in the scene model.

Heights (for masking/parallax) are millimetres above the table plane.

## Consequences

- Switching projector, moving the camera or changing the TV does not alter campaign data — only the calibration profile.
- A scene prepared on the dev monitor shows at true physical size on the table.
- Unit tests can express expectations in physical units (`12 squares = 304.8 mm`).
