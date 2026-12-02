# Tabletop Engine — Architecture

**Status:** Draft for DM approval (roadmap step 0.2) · **Date:** 2026-12-02

This document answers the nine items of `docs/SPEC.md` §19 before Milestone 1
starts. Key decisions are recorded as ADRs in [`docs/adr/`](adr/README.md);
the step-by-step plan and its tick boxes live in [`docs/ROADMAP.md`](ROADMAP.md).

| SPEC §19 item | Where |
| --- | --- |
| 1. Technical feasibility assessment | [§1](#1-feasibility-assessment) |
| 2. Technology stack with justification | [§2](#2-technology-stack) |
| 3. Complete system architecture | [§3](#3-system-architecture) |
| 4. Repository structure | [§4](#4-repository-structure) |
| 5. Hardware requirements and costs | [§8](#8-hardware-and-costs) |
| 6. Milestone implementation plan | [§5](#5-milestone-plan) |
| 7. Technical risks and solutions | [§6](#6-risk-register) |
| 8. Acceptance criteria for every milestone | [§5](#5-milestone-plan) |
| 9. Open-source VTT strategy + licences | [§9](#9-open-source-vtt-survey) |
| Straightforward / experimental / needs hardware | [§1](#1-feasibility-assessment) |

---

## 1. Feasibility assessment

**Short version:** a reliable, good-looking projector VTT with manual control
(Milestones 1–2 and most of 4) is very achievable with mature web-graphics
technology. **Tracking painted miniatures under a projected, animated map and
masking them accurately is genuinely hard** and is where this project can
fail or need compromises. The plan therefore (a) makes everything work without
a camera first, (b) runs a cheap hardware spike early (step 0.3 + DM weekend
test) before designing Milestone 3, and (c) keeps every tracking method
behind one interface so we can switch approach without touching the rest.

Legend: ✅ straightforward · 🧪 experimental (may not reach the spec's ideal) ·
🔧 needs the DM's physical testing before it can be called working.

| Feature (spec §) | Rating | Why |
| --- | --- | --- |
| Two windows, fullscreen player on a chosen display (§2) | ✅🔧 | Electron supports it directly. Display unplug/replug and projector EDID quirks must be checked on the real hardware. |
| Static maps PNG/JPEG/WebP/GIF (§3) | ✅ | GPU textures; very large maps (> 8192 px) need tiling, which PixiJS handles with care. |
| Animated maps MP4/WebM, seamless loop (§3) | ✅🔧 | Chromium hardware-decodes H.264/VP9/AV1. A visible hitch at the loop point is common with plain `loop`; we use two alternating video elements/WebCodecs if needed. 4K60 decode depends on the table PC's GPU. |
| Pan/zoom/rotate, layers, preload (§3) | ✅ | Standard. |
| Physical grid calibration (§3, §14) | ✅🔧 | Maths is simple; ±1 mm over 12 in depends on projector focus/keystone and our output warp. DM measures with a ruler. |
| Manual fog of war (§4) | ✅ | GPU painting into a table-mm raster. |
| Walls/doors/dynamic fog/line of sight (§4) | ✅ | Well-known algorithms (angular sweep visibility polygons); fully unit-testable. |
| Darkvision, cones, shared vision, blindness, magical darkness, explored memory (§4) | ✅ | Polygon/raster combinations on top of the above. |
| Elevation (§4 "where practical") | 🧪 | Wall height tags + simple rules only; true 3D line of sight is out of scope. |
| Dynamic lighting, flicker, day/night (§7) | ✅ | GPU lightmap. Soft shadows approximate. |
| Environmental FX (§8) | ✅🔧 | GPU particles/shaders. Performance with many FX at 4K on the table PC must be measured there. |
| Spell effects, AoE templates, effect editor (§9) | ✅ | AoE geometry is simple; editor is UI work. |
| Initiative, conditions, character profiles (§10–11) | ✅ | Plain application logic. |
| Audio layers, crossfades (§12) | ✅ | Web Audio API. Multi-speaker/spatial audio 🧪 ("eventually"). |
| Campaigns, autosave, recovery, import/export (§13) | ✅ | Folder of JSON + assets, atomic writes, journal. |
| Dark fantasy UI, shortcuts (§15) | ✅ | Design effort, no technical risk. |
| Embedded TV / rear projection / dev monitor (§1, §14) | ✅🔧 | Same renderer with a different display profile; no camera needed. Rear projection = mirrored output. |
| Camera capture + lens calibration (§14) | ✅🔧 | OpenCV ChArUco calibration is routine; quality depends on the webcam (autofocus/auto-exposure must be lockable). |
| Camera ↔ projector mapping, perspective correction (§6, §14) | ✅🔧 (planar) · 🧪🔧 (full projector model) | Table-plane homography is routine. Calibrating the projector as an inverse camera with Gray-code patterns is well documented but finicky. |
| Marker tracking of minis (§5) | 🧪🔧 | Two hard problems: the projected map overlays the markers (contrast, animated content), and a mini on its base **hides the base from above**. See risks R1–R2 and the hardware spike. |
| IR tracking option | 🧪🔧 | Physically sound (projectors emit very little 850 nm light), cheap parts; depends on finding a webcam with removable IR-cut filter and IR-visible marker material. |
| Tracking latency < 150 ms, hand occlusion (§6) | 🧪🔧 | ~100–150 ms is realistic end-to-end (budget in §3.5). Projector input lag is outside our control. |
| Dynamic projection masking (§6) | 🧪🔧 | Rendering the mask is easy; putting it in the right place depends on tracking accuracy and the projector model. Black is never fully black (DLP/LCD contrast). |
| Height/parallax-correct masks (§6) | 🧪🔧 | Needs the full projector model + per-object height. Error without it: ~12 mm for a 30 mm mini near the table edge (ADR-0007). |
| Markerless tracking, segmentation, click-to-track (§5) | 🧪🔧 | Research-grade under projection. May end up "works on static/dim maps only". |
| Depth camera support (§5) | 🧪🔧 | Clean separation of objects from projection; requires buying a depth camera; consumer depth cameras have 2–5 mm noise at 1.5 m. |
| Runs offline, 60 fps (§16) | ✅🔧 | Offline by design. 60 fps depends on the table PC (see §8). |

**What would make the project fail, and the fallback:** if neither visible-light
markers nor IR give reliable detection with minis on the table, Milestone 3 falls
back to (1) manual token placement with the camera used only for calibration,
(2) DM-placed static terrain masks, and (3) optionally IR-LED bases (the
approach used by the open-source Material Plane project, see §9). Milestones
1, 2, 4 and 6 are unaffected.

---

## 2. Technology stack

| Concern | Choice | Main alternatives rejected | ADR |
| --- | --- | --- | --- |
| Desktop shell, multi-window | **Electron 45** + TypeScript 6 | Tauri 2, Qt 6, Godot/Unity, native | [0001](adr/0001-electron-typescript-desktop-shell.md) |
| DM user interface | **React 19** (+ a small component library chosen in 1.7) | Vue/Svelte (fine, but React has the largest ecosystem for panels/docking) | 0001 |
| GPU 2D rendering, particles, video textures | **PixiJS v8** (WebGL2; WebGPU opt-in) | raw WebGL/WebGPU, three.js, Canvas 2D | [0002](adr/0002-pixijs-webgl-renderer.md) |
| Real-time video playback | Chromium `<video>` → Pixi video texture (HW decode); WebCodecs if loops hitch | ffmpeg in a native addon | 0002 |
| Scene state, undo/redo | Own command pattern in `packages/core`, **zod** schemas | Redux in the UI, CRDTs | [0003](adr/0003-engine-owns-state-command-pattern.md) |
| Coordinates | Table-plane millimetres | Map pixels, grid squares | [0004](adr/0004-table-millimetre-coordinates.md) |
| Visibility / line of sight | CPU angular sweep in a `worker_thread`; polygon clipping library | GPU shadow-casting only | [0009](adr/0009-visibility-and-lighting-pipeline.md) |
| Lighting | GPU lightmap (Pixi filters/shaders) | CPU lighting | 0009 |
| Computer vision, tracking, calibration | **Python 3.12 + OpenCV (contrib) + NumPy**, later ONNX Runtime | OpenCV.js/WASM, C++ addon, Rust | [0005](adr/0005-python-vision-service.md), [0006](adr/0006-pluggable-tracking-markers-first.md) |
| App ↔ vision transport | localhost WebSocket, versioned JSON (`packages/protocol`) | gRPC, ZeroMQ, shared memory | 0005 |
| Projector geometry | Homography → Gray-code procam model; final warp pass in our renderer | Projector keystone | [0007](adr/0007-calibration-and-height-aware-masking.md) |
| Audio | Web Audio API in a hidden window | Native audio addon, audio in DM window | [0010](adr/0010-audio-in-dedicated-hidden-window.md) |
| Storage | Campaign folder of JSON + content-addressed assets | SQLite, single file | [0008](adr/0008-campaign-folder-json-storage.md) |
| Build/test | pnpm workspaces, electron-vite, Vitest, Playwright (Electron), uv + pytest + ruff, GitHub Actions (Linux + Windows) | — | [0011](adr/0011-windows-first-packaging.md) |
| Packaging | electron-builder (portable now, NSIS in 6.3), PyInstaller for the vision service | Squirrel, MSIX | 0011 |

**Why not "the easiest to prototype":** a Python/Pygame or PySide app would be
quicker for a demo but weaker at the parts that are used every session:
video maps, shader effects, a polished multi-panel UI and reliable
multi-display windows. Electron + PixiJS gives a browser-grade GPU and media
stack with a mature UI ecosystem; Python is kept only where it is clearly the
best tool (OpenCV, calibration, ML).

---

## 3. System architecture

### 3.1 Processes

```mermaid
flowchart LR
  subgraph Electron["Tabletop Engine (Electron app)"]
    direction TB
    Main["Main process — ENGINE\nscene state · commands · undo/redo\npublish() filter · storage · display mgmt\nvision supervisor"]
    Workers["worker_threads\nvisibility · fog tiles · autosave"]
    DM["DM window (renderer)\nReact UI + PixiJS DM preview"]
    Player["Player window (renderer)\nPixiJS only · fullscreen on projector/TV\nreceives filtered payload only"]
    Audio["Audio window (hidden)\nWeb Audio mixer"]
    Main <--> Workers
    DM -- "commands (IPC)" --> Main
    Main -- "state diffs (IPC)" --> DM
    Main -- "published view (IPC)" --> Player
    Main -- "audio commands" --> Audio
  end
  subgraph Vision["Vision service (Python process)"]
    Cap["Capture\n(webcam / IR cam / simulated / replay)"]
    Cal["Calibration\nlens · table plane · projector"]
    Trk["Tracker plug-ins\nArUco · AprilTag · IR · (later) ML / depth"]
    Post["Smoothing · occlusion hold\n→ table-mm detections"]
    Cap --> Trk --> Post
    Cal --> Trk
  end
  Cam[("Overhead camera")] --> Cap
  Post -- "WebSocket 127.0.0.1\npackages/protocol" --> Main
  Main -- "calibration patterns,\nmode changes" --> Vision
  Player --> Proj[("Projector / TV")]
  DM --> Mon[("DM monitor")]
  Main <--> Disk[("Campaign folder\n+ app-data calibration profiles")]
```

- **Engine (main process)** — single owner of state; applies commands; computes visibility (in workers) and the player payload; supervises the vision service (start, heartbeat, restart); owns storage and display management.
- **DM window** — React UI + PixiJS preview of the working scene with DM overlays (walls, hidden tokens, semi-transparent fog). Sends commands only.
- **Player window** — PixiJS only, no UI chrome, no Node, no DevTools in production. Renders the published view through the active display profile (projector warp, TV, dev monitor, rear-projection mirror). A "simulation" mode shows it in an ordinary window.
- **Audio window** — hidden; plays layered audio on engine commands.
- **Vision service** — independent Python process; the app works fully when it is stopped or missing.

### 3.2 Module separation (spec §16)

| Spec concern | Lives in | Boundary |
| --- | --- | --- |
| Rendering | `packages/renderer` | Takes a render model; no state ownership, no visibility decisions |
| Computer vision | `services/vision` (tracking) | Emits table-mm detections over the protocol |
| Calibration | `services/vision/calibration` + `packages/core/calibration` (profile schema, transforms) + wizard UI in `apps/desktop/dm` | Profiles stored in app-data |
| Fog of war | `packages/core/fog` (model, commands) + worker + renderer fog layer | Player gets resolved fog only |
| Lighting | `packages/core/lighting` (model) + renderer lighting layer | Never alters visibility rules |
| Environmental effects | `packages/core/fx` (model) + renderer fx layer | Region-limited, respects fog |
| Character management | `packages/core/characters`, initiative in `packages/core/combat` | Tracking only sets live positions |
| Audio | `apps/desktop/audio` (hidden window) + `packages/core/audio` (model) | Independent of display |
| Campaign storage | `apps/desktop/main/storage` + schemas/migrations in `packages/core` | Atomic writes, journal |
| DM interface | `apps/desktop/dm` | Commands only |
| Player display | `apps/desktop/player` | Published payload only |

### 3.3 Render pipeline (both windows, bottom → top)

1. Background layer (colour / far background)
2. Map layer(s) — image or video, in table-mm
3. Foreground map assets
4. Lighting — lightmap multiplied over layers 1–3 (ambient, day/night, light sources)
5. Environmental FX (rain, snow, mist…) — clipped to regions, hidden under fog
6. Grid
7. Spell/AoE effects
8. Tokens and base indicators (rings, ranges, turn, health — each toggleable)
9. Fog of war — player: opaque unexplored + dimmed explored; DM: semi-transparent
10. *(DM only)* editor overlays: walls, doors, light gizmos, hidden tokens, selection
11. **Projection mask** — black, feathered, per-object (player output only; ADR-0007)
12. **Output warp** — table-mm texture → projector pixels via calibration (player output only)

Layers 1–10 are drawn in table-mm. 11 is still in table-mm, 12 converts to
device pixels. The DM preview can show the player view (layers 1–9 with the
player payload) side by side with the working view.

### 3.4 Data flow examples

- **DM moves a token (manual):** DM UI → `MoveToken` command → engine applies, pushes undo entry → visibility worker recomputes affected viewers → engine sends diff to DM, publishes new player payload → player renders next frame.
- **Mini moved on the table:** camera frame → tracker → smoothed `Detection` in table-mm → WebSocket → engine updates the token's *live pose* (no undo entry) if tracking is on for that token and no manual override is active → visibility + mask update → player frame.
- **DM prepares a scene privately:** commands change the *working* state only; the player keeps the last published state until the DM presses Publish (or the edit type is set to "live").

### 3.5 Latency budget for tracking (target from roadmap 3.7: move → update < 150 ms)

| Stage | Typical |
| --- | --- |
| Camera exposure + readout at 30 fps (rolling shutter) | 33–50 ms |
| USB transfer + decode (MJPEG 1080p) | 5–15 ms |
| Detection + smoothing (ArUco on 1080p, CPU) | 5–15 ms |
| WebSocket + engine update + visibility | 1–5 ms |
| Render frame (60 fps) | 0–17 ms |
| Projector input lag (model dependent; "game mode" helps) | 16–60 ms |
| **Total** | **≈ 60–160 ms** |

The smoothing filter adds perceived lag; the One-Euro filter is chosen because
it adapts (smooth when still, responsive when moving). Not verifiable until 🔧.

### 3.6 Simulation mode (spec §18)

- **Display simulation:** the player window opens in an ordinary resizable window on the same monitor with a "SIMULATION" badge on the DM side only.
- **Camera simulation:** the vision service can (a) render synthetic frames — a projected map image warped by a known homography with marker sprites and noise, so ground truth is exact — or (b) replay recorded clips from `fixtures/recordings/`. All metrics from these sources are labelled *simulated* in UI and test reports.

---

## 4. Repository structure

The step 0.1 scaffold already matches this; folders marked *(later)* appear
in the step that needs them.

```
apps/desktop/
  src/main/            engine host: windows, displays, IPC, storage, vision supervisor
  src/preload/         typed, minimal bridges (separate for DM and player)
  src/dm/              React DM UI (+ PixiJS preview)
  src/player/          player window entry (later, 1.2)
  src/audio/           hidden audio window (later, 4.5)
packages/core/         pure TS: schemas, migrations, commands/undo, units, grid,
                       geometry, visibility, fog, lighting model, combat
packages/renderer/     PixiJS layers (map, grid, fog, lighting, fx, tokens,
                       indicators, mask, output warp)
packages/protocol/     app ↔ vision message types + PROTOCOL_VERSION
services/vision/
  src/tabletop_vision/ capture/, calibration/, trackers/, filters/, masks/,
                       sim/, server.py (WebSocket)
  tests/
tests/e2e/             Playwright (Electron) incl. screenshot baselines
fixtures/              sample maps (own/CC0), recordings/ (camera clips)
docs/                  SPEC, ROADMAP, ARCHITECTURE, DEVLOG, adr/, testing/
.github/workflows/     CI (Linux + Windows)
```

Dependency direction: `apps/desktop → renderer → core`, `apps/desktop → protocol`,
`core` depends on nothing UI-related. Enforced later with an ESLint import rule.

---

## 5. Milestone plan

`docs/ROADMAP.md` is the source of truth for steps and tick boxes; this
section summarises each milestone's goal, risk level and **milestone-level
acceptance criteria**, and proposes a few roadmap additions for the DM to approve.

| Milestone | Goal | Risk | Acceptance (measurable) |
| --- | --- | --- | --- |
| **0 — Decisions & skeleton** | Repo, architecture, hardware spike | Low | CI green on Linux + Windows (done in 0.1); DM approves this doc; DM records spike results in `docs/testing/spike-results.md`. |
| **1 — Foundation** | Two windows, maps, grid, manual fog, storage, DM shell | Low | Player payload never contains DM-only data (automated test); player window survives display unplug/replug (🔧); screenshot tests per map format; 4K video loop ≥ 58 fps median on the **table PC** via in-app benchmark (🔧); 12 squares = 12 in ± 1 mm on the table (🔧); fog save/load pixel-identical; crash recovery loses ≤ 5 s; preloaded scene switch < 200 ms; every common action ≤ 2 clicks; no dead buttons. |
| **2 — Dynamic tabletop** | Walls, tokens, visibility, dynamic fog, lighting, basic FX | Low–medium (performance) | Geometric fixture tests for visibility; 200 walls × 6 viewers < 4 ms; door toggle updates fog in the next frame; 6 tokens + 10 lights + 2 FX + 200 walls ≥ 58 fps on the table PC (🔧). |
| **3 — Physical integration** | Vision service, calibration, tracking, masking, diagnostics | **High** | *Simulated:* position error < 2 mm on synthetic data, recorded-fixture regression tests, app keeps running when the service is killed. *Physical (🔧 DM):* position error ≤ 5 mm, move → update < 150 ms, a hand passing over a mini doesn't drop it, mask edge within 3 mm of a 25 mm base. |
| **4 — Immersion & combat** | AoE, spells, effect editor, initiative, audio, transitions, indicators | Low | AoE sizes exact to the grid (tests); audio crossfade without clicks (manual check); 10 simultaneous effects ≥ 55 fps on the table PC (🔧). |
| **5 — Advanced CV** | Click-to-track, markerless, depth, parallax | **Very high / research** | Each feature has a simulated benchmark and a 🔧 physical test; features that don't meet them stay labelled *experimental* in the UI or are not shipped. |
| **6 — Production** | Performance, 4 h soak, installer, docs, backup, compatibility matrix | Medium | 4 h soak with no memory growth > 10 % and no crash; installer upgrade keeps data; restore from backup verified; compatibility matrix filled with real devices (🔧). |

**Proposed roadmap additions (for DM approval, not yet applied):**

1. **1.2 or 1.4:** add an *output warp* (4-corner perspective correction of the player output) and a *rear-projection mirror* option — the spec lists perspective correction and rear projection in §14, and without the warp a projector that isn't perfectly square to the table can't meet ±1 mm.
2. **1.3:** add an in-app **benchmark scene** (fixed 4K video + grid + fog) that logs fps percentiles to a file, because CI machines have no GPU and their fps numbers mean nothing. All fps acceptance checks then use this benchmark on the table PC.
3. **Milestone 3 ordering:** design of 3.4 waits for the hardware spike result (visible markers vs IR vs IR-LED bases). 3.1–3.3 can start regardless.
4. **3.6:** split into 3.6a planar masks (homography only, ✅🔧) and 3.6b height-aware masks (needs 3.3 phase 2, 🧪🔧), so the simple version ships even if procam calibration disappoints.

---

## 6. Risk register

Likelihood/impact: H = high, M = medium, L = low.

| # | Risk | L | I | Mitigation | Fallback |
| --- | --- | --- | --- | --- | --- |
| R1 | **Minis hide their own markers** from an overhead camera (the mini stands on the base where the marker would be). | H | H | Spike tests marker placement: wider bases/base rings with the marker around the mini, a small marker "flag" or tile, markers on mini tops for some figures; AprilTag/ArUco variants that tolerate partial occlusion are limited, so placement matters most. | IR-LED bases (Material Plane approach); manual positions. |
| R2 | **Projected (animated) imagery hides markers** — low contrast, colours, moving content, flicker between projector refresh and camera exposure. | H | H | Engine projects a neutral/white patch under each last-known marker position; lock camera exposure; IR camera + 850 nm filter + IR illuminator so the projection mostly vanishes from the camera image. | Pause/dim animation under minis; manual mode. |
| R3 | **Webcam auto-exposure/focus/white balance** can't be locked or drifts (common on cheap webcams under Windows' Media Foundation/DirectShow). | M | H | Choose cameras with UVC manual controls (hardware list); vision service sets and re-asserts controls; diagnostics show the current values. | Use the recommended camera model. |
| R4 | **Mask misalignment on tall objects** (parallax ≈ 12 mm for a 30 mm mini at the table edge). | H | M | Height-aware masks from a calibrated projector model (ADR-0007); per-object height; adjustable margin. | Planar masks + larger margin (slightly bigger black halos). |
| R5 | **Black isn't black** — projector contrast means masked minis still get some light; LCD projectors are worse than DLP/laser. | Certain | M | Recommend high native contrast projector; mask feathering; mask opacity 100 %; lower overall map brightness near minis optional. | Accept as physical limitation (spec acknowledges it). |
| R6 | **Latency** > 150 ms feels laggy (projector input lag is out of our control). | M | M | Game-mode projector, 60 fps camera at 720p for tracking, MJPEG, lean pipeline, measure each stage in diagnostics. | Accept higher latency for tracking; masks with extra margin while moving. |
| R7 | **Hands and arms** over the table cause false detections or lost minis. | H | M | Occlusion hold (keep last pose N s), confidence states, ignore detections that jump implausibly; large-blob detection to know "a hand is here". | DM "freeze tracking" hotkey. |
| R8 | **Table PC too slow** for 4K video + lighting + FX at 60 fps. | M | M | Recommended spec has a discrete GPU; quality presets (resolution scale, FX density, shadow quality); benchmark scene. | 1080p output, fewer FX. |
| R9 | **Seamless video looping** hitches at the loop point. | M | L | Two alternating video elements or WebCodecs frame loop; recommend re-encoding guidance (closed GOP). | Accept tiny hitch. |
| R10 | **Projector mounting**: some lamp projectors must not point straight down (heat/lamp life), heavy mounts over a table are a safety issue. | M | H | Prefer projectors rated for 360°/portrait mounting or use a front-surface mirror with the projector horizontal; rated ceiling mounts into joists; cable management. | Short-throw on a side stand at an angle + output warp. |
| R11 | **Windows packaging**: unsigned exe triggers SmartScreen; antivirus may flag the frozen Python service. | H | L | Document "More info → Run anyway"; optional code-signing certificate before 6.3. | — |
| R12 | **Camera access on Windows** from a background Python process (privacy settings, device busy if another app holds it). | M | M | Diagnostics explain Windows camera-privacy settings; exclusive-use detection; device chosen by name, not index. | — |
| R13 | **CI can't test hardware or real GPU performance.** | Certain | M | Simulation mode, recorded fixtures, 🔧 checklists, in-app benchmark; never claim accuracy from simulation (CLAUDE.md rule 4). | — |
| R14 | **Scope creep** (spec is large). | H | M | One roadmap step per session; experimental features clearly labelled; Milestone 5 is optional research. | — |
| R15 | **Licence contamination** from copying copyleft VTT code. | L | H | ADR-0012; verified licence table in §9. | Rewrite affected code. |
| R16 | **Display unplug/replug or projector sleep** moves the player window to the DM monitor (leaking the player view is fine, but showing DM content on the projector is not). | M | M | Player window only ever renders player payloads, so even if it moves nothing secret appears; display-change handler re-homes it by display ID. | — |

---

## 7. Testing strategy

- **Unit (Vitest):** all of `packages/core` (commands + undo round-trips, schema migrations, grid maths, visibility fixtures, fog raster ops, AoE geometry).
- **Vision (pytest):** calibration on synthetic images with known ground truth, tracker accuracy on synthetic + recorded fixtures, protocol conformance.
- **E2E (Playwright + Electron, Linux and Windows CI):** windows open, commands round-trip, player payload filtering, screenshot baselines per map format/feature (SwiftShader software GL → deterministic).
- **Performance:** CPU micro-benchmarks in Vitest (indicative); GPU fps only via the in-app benchmark on the table PC (🔧).
- **Physical (🔧):** checklists in `docs/testing/` that the DM runs with the CI-built Windows app, results recorded in the repo.

---

## 8. Hardware and costs

*(Added in the next commit of this step — current Canadian prices with links.)*

---

## 9. Open-source VTT survey

*(Added in a following commit of this step — licences verified from each project's LICENSE file.)*

---

## 10. Open questions for the DM

These don't block approval; defaults in brackets are what the plan assumes.

1. Table play area size? [≈ 150 × 90 cm, i.e. 5 × 3 ft of 1-inch squares]
2. Projector mounting: ceiling above the table, or a stand/side? [ceiling, pointing down, or horizontal + mirror]
3. Base sizes of your minis? [mostly 25 mm round, some 50 mm]
4. Is a discrete-GPU table PC in budget? [yes — recommended setup]
5. Will you paint/print markers on bases or prefer bases with IR LEDs if the spike shows it's needed? [markers first]
