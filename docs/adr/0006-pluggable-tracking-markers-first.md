# ADR-0006 — Pluggable tracking; fiducial markers first, IR as a spike-gated option

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

The overhead camera sees the projected map — including animated maps, lighting
and FX — on top of the miniatures. Background subtraction will not work. A
miniature on its base also **hides most of the base from an overhead camera**,
so a marker printed on the base may be invisible. These two facts make
tracking the highest-risk part of the project.

## Decision

The vision service defines a `Tracker` interface: input = calibrated frames
(plus the projector's current output frame, if useful), output = a list of
`Detection { id, x_mm, y_mm, angle, confidence, kind }`. Implementations are
swappable per session:

1. **Fiducial markers (baseline, Milestone 3):** ArUco (`DICT_4X4_50`) and AprilTag (`tag36h11`) through OpenCV's `aruco` module. Markers sit where the camera can see them — candidate placements to be decided by the hardware spike: on a wider base ring/"base extender", on a small flag/tile beside the mini, or on top of terrain. Detection is helped by projecting **white (or masked-out) patches under known marker positions** — the engine can do this because it knows where tokens were last seen.
2. **Infrared (option, decided by the hardware spike):** camera without IR-cut filter + 850 nm pass filter + 850 nm illuminator. The projector emits almost no 850 nm light, so the projected map largely disappears from the camera image and markers (printed with IR-absorbing black, or retro-reflective dots) become high-contrast. Same `Tracker` interface; only the capture pipeline changes.
3. **Click-to-track, markerless, depth (Milestone 5, experimental):** OpenCV trackers / segmentation models / depth-camera height thresholding behind the same interface.

Post-processing is shared: One-Euro filter smoothing, hand-occlusion hold
(keep last pose N seconds when a marker vanishes in a region where something
large just appeared), confidence states (`tracked` / `held` / `lost`).

## Alternatives considered

- *Markerless from day one:* not robust under projected imagery; would block the milestone.
- *IR-LED bases (as in the Material Plane project) with a dedicated IR sensor:* proven approach, but requires custom electronics in every base; kept as a documented alternative if both marker approaches fail the spike.
- *Capacitive/touch overlays, RFID/NFC grids:* special hardware, contradicts "inexpensive webcam".

## Consequences

- Milestone 3 detailed design waits for the DM's spike results (`docs/testing/spike-results.md`).
- Every tracker is testable against recorded fixtures; physical accuracy is claimed only after 🔧 tests.
- Manual positioning always wins over tracking (roadmap 3.5).
