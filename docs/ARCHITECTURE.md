# Tabletop Engine — Architecture

**Status:** Approved by the DM on 2026-12-02 (roadmap step 0.2) · **Date:** 2026-12-02

The DM's answers to the open questions are recorded in [§10](#10-open-questions-for-the-dm);
the hardware the plan assumes is the [minimal setup in §8.0](#80-minimal-setup-what-the-plan-assumes).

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
| Animated maps MP4/WebM, seamless loop (§3) | ✅🔧 | Chromium hardware-decodes H.264/HEVC/VP9, and AV1 only on GPUs that support it (the minimum-target RTX 2060 does **not**, see §8.0). A visible hitch at the loop point is common with plain `loop`; we use two alternating video elements/WebCodecs if needed. 4K60 decode depends on the table PC's GPU. |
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
| **1 — Foundation** | Two windows, maps, grid, manual fog, storage, DM shell | Low | Player payload never contains DM-only data (automated test); player window survives display unplug/replug (🔧); screenshot tests per map format; 4K video loop ≥ 58 fps median on the **minimum-target PC (Aurora R8, RTX 2060)** via in-app benchmark (🔧); 12 squares = 12 in ± 1 mm on the table (🔧); fog save/load pixel-identical; crash recovery loses ≤ 5 s; preloaded scene switch < 200 ms; every common action ≤ 2 clicks; no dead buttons. |
| **2 — Dynamic tabletop** | Walls, tokens, visibility, dynamic fog, lighting, basic FX | Low–medium (performance) | Geometric fixture tests for visibility; 200 walls × 6 viewers < 4 ms; door toggle updates fog in the next frame; 6 tokens + 10 lights + 2 FX + 200 walls ≥ 58 fps on the minimum-target PC (🔧). |
| **3 — Physical integration** | Vision service, calibration, tracking, masking, diagnostics | **High** | *Simulated:* position error < 2 mm on synthetic data, recorded-fixture regression tests, app keeps running when the service is killed. *Physical (🔧 DM):* position error ≤ 5 mm, move → update < 150 ms, a hand passing over a mini doesn't drop it, mask edge within 3 mm of a 25 mm base. |
| **4 — Immersion & combat** | AoE, spells, effect editor, initiative, audio, transitions, indicators | Low | AoE sizes exact to the grid (tests); audio crossfade without clicks (manual check); 10 simultaneous effects ≥ 55 fps on the minimum-target PC (🔧). |
| **5 — Advanced CV** | Click-to-track, markerless, depth, parallax | **Very high / research** | Each feature has a simulated benchmark and a 🔧 physical test; features that don't meet them stay labelled *experimental* in the UI or are not shipped. |
| **6 — Production** | Performance, 4 h soak, installer, docs, backup, compatibility matrix | Medium | 4 h soak with no memory growth > 10 % and no crash; installer upgrade keeps data; restore from backup verified; compatibility matrix filled with real devices (🔧). |

**Roadmap additions — approved by the DM on 2026-12-02 and applied to `docs/ROADMAP.md`:**

1. **1.4** (applied there): add an *output warp* (4-corner perspective correction of the player output) and a *rear-projection mirror* option — the spec lists perspective correction and rear projection in §14, and without the warp a projector that isn't perfectly square to the table can't meet ±1 mm.
2. **1.3** (applied): add an in-app **benchmark scene** (fixed 4K video + grid + fog) that logs fps percentiles to a file, because CI machines have no GPU and their fps numbers mean nothing. All fps acceptance checks then use this benchmark on the minimum-target PC (Aurora R8, §8.0).
3. **Milestone 3 ordering** (applied): design of 3.4 waits for the hardware spike result (visible markers vs IR vs IR-LED bases). 3.1–3.3 can start regardless.
4. **3.6** (applied): split into 3.6a planar masks (homography only, ✅🔧) and 3.6b height-aware masks (needs 3.3 phase 2, 🧪🔧), so the simple version ships even if procam calibration disappoints.

---

## 6. Risk register

Likelihood/impact: H = high, M = medium, L = low.

| # | Risk | L | I | Mitigation | Fallback |
| --- | --- | --- | --- | --- | --- |
| R1 | **Minis hide their own markers** from an overhead camera (the mini stands on the base where the marker would be). | H | H | Spike tests marker placement: wider bases/base rings with the marker around the mini, a small marker "flag" or tile, markers on mini tops for some figures; AprilTag/ArUco variants that tolerate partial occlusion are limited, so placement matters most. | IR-LED bases (Material Plane approach); manual positions. |
| R2 | **Projected (animated) imagery hides markers** — low contrast, colours, moving content, flicker between projector refresh and camera exposure. | H | H | Engine projects a neutral/white patch under each last-known marker position; lock camera exposure; IR camera + 850 nm filter + IR illuminator so the projection mostly vanishes from the camera image. | Pause/dim animation under minis; manual mode. |
| R3 | **Webcam auto-exposure/focus/white balance** can't be locked or drifts (common on cheap webcams under Windows' Media Foundation/DirectShow). | M | H | Choose cameras with UVC manual controls (hardware list); vision service sets and re-asserts controls; diagnostics show the current values. | Use the recommended camera model. |
| R4 | **Mask misalignment on tall objects** (parallax ≈ 12 mm for a 30 mm mini at the table edge). | H | M | Height-aware masks from a calibrated projector model (ADR-0007); per-object height; adjustable margin. | Planar masks + larger margin (slightly bigger black halos). |
| R5 | **Black isn't black** — projector contrast means masked minis still get some light; LCD projectors are worse than DLP/laser, and the DM's ~$100 budget projector (§8.0) is almost certainly LCD with weak blacks, so masks will *dim* minis rather than black them out. | Certain | M | A higher-contrast projector is an optional upgrade (§8.2); mask feathering; mask opacity 100 %; lower overall map brightness near minis optional. | Accept as physical limitation (spec acknowledges it). |
| R6 | **Latency** > 150 ms feels laggy (projector input lag is out of our control). | M | M | Game-mode projector, 60 fps camera at 720p for tracking, MJPEG, lean pipeline, measure each stage in diagnostics. | Accept higher latency for tracking; masks with extra margin while moving. |
| R7 | **Hands and arms** over the table cause false detections or lost minis. | H | M | Occlusion hold (keep last pose N s), confidence states, ignore detections that jump implausibly; large-blob detection to know "a hand is here". | DM "freeze tracking" hotkey. |
| R8 | **Table PC too slow** for 4K video + lighting + FX at 60 fps. Targets must be met on the weaker PC, the Aurora R8 (RTX 2060 6 GB, 16 GB RAM), which also has **no AV1 hardware decode**. | M | M | Benchmark on the Aurora R8, not the main PC; warn when an AV1 video map is imported; quality presets (resolution scale, FX density, shadow quality); benchmark scene. | 1080p output, fewer FX. |
| R9 | **Seamless video looping** hitches at the loop point. | M | L | Two alternating video elements or WebCodecs frame loop; recommend re-encoding guidance (closed GOP). | Accept tiny hitch. |
| R10 | **Projector mounting** (the DM's setup: a budget projector pointing down from a tripod or arm, §8.0 — a tipping tripod or a projector overheating when pointed down are the main concerns): lamp projectors must not point straight down (e.g. BenQ TH671ST: max 15° tilt); short-throw projectors must hang 80–130 cm above the table (§8.1); a heavy mount over the table is a safety issue. | H | H | Prefer laser projectors rated for 360° operation; otherwise mount the projector level and use a front-surface mirror; fix the mount into ceiling joists and add a safety cable; manage cables. | Short-throw on a side stand at an angle + output warp. |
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
- **Performance:** CPU micro-benchmarks in Vitest (indicative); GPU fps only via the in-app benchmark on the minimum-target PC, the Aurora R8 (🔧). The DM's main PC (RX 7800 XT) is faster and is used for day-to-day testing; passing there is not enough.
- **Physical (🔧):** checklists in `docs/testing/` that the DM runs with the CI-built Windows app, results recorded in the repo.

---

## 8. Hardware and costs

### 8.0 Minimal setup (what the plan assumes)

This is the DM's actual hardware (answers to §10, 2026-12-02). **Every roadmap
step must work with it. Nothing in the plan may require extra hardware**; the
rest of §8 is optional upgrades only.

| Part | What the DM has |
| --- | --- |
| Projector | A budget projector, about $100, pointing straight down from a tripod or arm |
| Camera | The DM's existing webcam, mounted overhead |
| Table | The DM's existing table (play area size not decided yet; the plan keeps the ≈ 150 × 90 cm default) |
| Table PC — **minimum target** | **Alienware Aurora R8**: Intel Core i7, **NVIDIA RTX 2060 6 GB**, 16 GB RAM, Windows 11. May become the dedicated table PC. |
| Main PC (testing now) | AMD Ryzen 7 7700X, **AMD Radeon RX 7800 XT 16 GB**, 32 GB RAM, Windows 11 |
| Markers | Printed ArUco/AprilTag markers (paper). IR LEDs only if the spike says they're needed. |

**Performance targets must be met on the Aurora R8**, the weaker PC. The main PC
is much faster, so a pass there does not count. All fps acceptance checks use
the in-app benchmark scene (roadmap 1.3) run on the Aurora R8.

**Video codecs and the RTX 2060.** The RTX 2060 (Turing) hardware-decodes
H.264, HEVC and VP9 but has **no AV1 hardware decoder** (AV1 decode arrived
with the RTX 30 series). Chromium then decodes AV1 on the CPU, which is likely
to drop frames for 4K video maps on the Aurora R8's CPU. The RX 7800 XT decodes
AV1 in hardware, so AV1 maps can look fine on the main PC and stutter on the
table PC. **The app warns when an AV1 video map is imported** (roadmap 1.3):
"AV1 video isn't hardware-decoded on some GPUs (e.g. RTX 20 series) and may
stutter; use H.264 (MP4) or VP9 (WebM) for best results." The warning is
advisory; the map is still imported.

#### What to expect from a ~$100 projector

These are typical for the price class, not measurements of the DM's unit; the
milestone 1 hardware test (roadmap 1.8) measures the real thing.

- **Brightness:** real output is usually around 100–300 ANSI lumens, whatever
  the box says ("9,000 lumens" and "lux" figures on budget listings are not
  ANSI lumens). Spread over about a square metre of table, this is fine in a
  **darkened room** and washed out with the lights on. Plan sessions with the
  room lights dimmed; a small lamp aimed away from the table is OK.
- **Native resolution:** usually **1280×720 or 1920×1080 native**. "4K
  supported" / "1080p supported" on these models means the *input* it accepts,
  not what it shows. The app always renders at the projector's native
  resolution, so set Windows to that resolution for the projector display.
  - 1080p over a 120 cm wide image ≈ 0.63 mm per pixel (≈ 40 px per inch) — sharp grid.
  - 720p over 120 cm ≈ 0.94 mm per pixel (≈ 27 px per inch) — grid and maps still fine, small text soft.
- **Throw distance:** budget projectors are standard throw, typically a throw
  ratio of about 1.2–1.5 (image width = lens-to-table distance ÷ throw ratio).
  From a tripod or arm with the lens about 1.5 m above the table, expect an
  image roughly 100–125 cm wide; covering the full 150 cm default play area
  needs about 1.8–2.3 m. **That's fine:** the grid is calibrated to real inches
  (roadmap 1.4), so a smaller image just shows a smaller part of the map, and
  the DM pans it. Digital "zoom" on these projectors throws away resolution —
  leave it at 100 %.
- **Weaker blacks (masking):** these are almost always single-panel LCD with
  real contrast of a few hundred to one. "Black" is a visible dark grey, so
  projection masks (milestone 3) will **dim** the light falling on a mini, not
  remove it. Light leaking around the image edges is also visible. Mask
  settings (opacity, margin, feathering) still help; true black needs a better
  projector (optional upgrade).
- **Keystone and focus:** turn **off** the projector's auto/digital keystone —
  it lowers sharpness. Point the projector as squarely down as possible and let
  the app's 4-corner output warp (roadmap 1.4) fix the rest. Focus is manual
  and often softer in the corners; focus on the middle-to-edge area.
- **Pointing down:** many cheap projectors don't say whether they may point
  straight down. LED light sources tolerate it better than lamps, but keep the
  vents clear (not against the tripod head) and check the case doesn't get very
  hot in the first long session. Use the projector's "ceiling"/"rear" image-flip
  setting or the app's rotate/mirror option to get the image the right way up.
- **Input lag and fan noise:** often 50–100 ms or more and not published. This
  adds directly to tracking latency (risk R6); the 150 ms move-to-update target
  in milestone 3 may not be reachable with this projector and will be measured,
  not assumed.
- **Uniformity and colour:** corners are dimmer and colours less accurate than
  in the middle. Fine for battle maps.
- **Mounting safety:** a 1–2 kg projector on a tripod or arm over the table
  must not be able to tip: weight the tripod legs (sandbag) or clamp the arm,
  keep the cables taped down and out of the walking path.

#### Checklist for choosing (or checking) the projector

1. **HDMI input** — not wireless/casting-only.
2. **Native resolution 1920×1080** in the spec table (720p native is acceptable). Ignore "4K supported".
3. **Brightness in ANSI lumens** if listed, or reviews that measured it; ignore inflated "lumens"/"lux" numbers.
4. **Throw ratio or distance chart:** at your mount height, width ≈ distance ÷ throw ratio. Lower throw ratio = bigger image from the same height.
5. **Tripod socket (1/4"-20) or mounting holes**, and a manual that doesn't forbid pointing down (or at least has a ceiling-mount / image-flip mode).
6. **Vents on the sides or back**, not on the lens face, so they stay clear when pointing down.
7. **Auto/digital keystone can be switched off**; manual focus that stays put.
8. **"Game mode" or low input lag** if mentioned (nice to have).
9. **Easy returns** — test it pointing down over the table in the first week.

#### Camera and table

- **Webcam:** the existing webcam, on the same tripod/arm as the projector if
  possible (so the two can't drift apart), looking straight down. Tracking
  works best if the webcam lets focus, exposure and white balance be locked;
  the weekend spike (`docs/testing/hardware-spike.md`) and later the in-app
  diagnostics show whether it can. With a 1080p webcam the spike's 20–25 mm
  markers are the likely minimum (§8.1 camera maths). The app works fully
  without any camera.
- **Table:** the existing table. A plain, light, matte surface (or a white
  sheet/vinyl mat on top) gives the brightest, most even image.

---

## Optional upgrades (§8.1–§8.3)

**Everything from here to the end of §8 is an optional upgrade.** The plan does
not depend on any of it: no roadmap step requires buying hardware beyond the
minimal setup above. It stays here as a reference in case the DM later wants
brighter, sharper or better-contrast output, or IR tracking if the spike shows
visible markers fail.

**Prices are in CAD, before tax. Searched on 2026-12-02 from retailers that ship to Ontario.**
Honesty note: the build environment's network blocks most Canadian retailer
sites (bestbuy.ca, staples.ca, canadacomputers.com and others), so **no price
below was read from the product page itself**. Each one comes from search-engine
results for that retailer's listing, and some of those may be out of date.
Treat totals as ±15 % and check the live page before buying. Ontario HST (13 %)
is added in the totals. Orders from outside Canada (Arducam, Commonlands) may
add shipping, duties and broker fees.

### 8.1 Optional upgrades — room geometry for short-throw projectors

These numbers drive the projector choice more than brand or price.

- **Image size:** to cover a 150 × 90 cm play area with a 16:9 image you need about 160 × 90 cm.
- **Throw distance** = throw ratio × image width.

  | Throw ratio | Lens-to-table distance for 160 cm wide |
  | --- | --- |
  | 0.5 (ultra-compact short throw) | ≈ 80 cm |
  | 0.69–0.83 (short throw with zoom) | ≈ 110–133 cm |
  | ≈ 1.5 (standard projector) | ≈ 240 cm |

  With a 2.4 m ceiling and a 75 cm table there are only about 165 cm above the table.
  - A **standard-throw projector can't be ceiling-mounted pointing down**. It would need a 45° front-surface mirror and a horizontal projector.
  - A **short-throw projector must hang *below* the ceiling** on a drop pole or extending mount, roughly 80–130 cm above the table. Mounted higher, the image spills off the table.
  - Short-throw projectors throw the image *offset* from the lens, so the projector hangs near one end of the table rather than over the middle. This also means fewer heads in the beam.
- **Pointing straight down:** lamp projectors usually forbid it. The BenQ TH671ST manual limits tilt to 15° front-to-back, because of lamp damage and heat. Laser projectors are often rated for "360°" operation. Check this for any model before buying.
- **Resolution on the table:**
  - 1080p over 160 cm gives 0.83 mm per pixel, about 30 px per inch. That is plenty for maps and the grid.
  - 4K gives 0.42 mm/px, which makes sharper text and finer mask edges.
- **Camera resolution vs marker size:** the camera views about 160 cm wide.
  - 1080p camera (0.83 mm/px):
    - a 15 mm ArUco 4×4 marker is about 18 px across, about 3 px per cell. That is marginal.
    - 20 mm is about 24 px, which is OK.
  - 4K camera (0.42 mm/px):
    - 15 mm is about 36 px, which is comfortable.
  - The weekend spike measures this for real.

### 8.2 Optional upgrades — parts list

The ✔ column says what the price is based on: **S** = search result for that retailer listing (not confirmed on the page), **E** = my estimate where no listing price was found.

**Projector**

| Setup | Product | Key specs | CAD | Retailer / link | ✔ |
| --- | --- | --- | --- | --- | --- |
| Budget | BenQ TH671ST + 45° front-surface mirror | 1080p DLP, lamp, 3,000 lm, throw 0.69–0.83 with zoom. **Must be mounted level**, so it needs the mirror. | $1,049.99 (Walmart.ca ≈ $1,048) + mirror ≈ $100–150 | [Staples.ca](https://www.staples.ca/products/2864740-en-benq-th671st-1080p-3000-lumens-short-throw-projector-with-accurate-colours) | S / E (mirror) |
| **Recommended** | **Optoma GT2000HDR** | 1080p DLP, **laser**, 3,500 lm, throw 0.5 (no zoom), **360° operation listed by Optoma** | ≈ $1,555 (Best Buy, sale; also seen $1,379 Amazon.ca, $1,748 Visions) | [Best Buy](https://www.bestbuy.ca/en-ca/product/optoma-gt2000hdr-ultra-compact-short-throw-full-hd-home-laser-projector/19789407) · [Amazon.ca](https://www.amazon.ca/Optoma-GT2000HDR-Compact-Theater-Projector/dp/B0C5BBCXRK) | S |
| Alternative | ViewSonic LS711HD | 1080p, laser, 4,200 lm, throw 0.49, 360° projection per ViewSonic | ≈ $1,850–2,665 (stock varies) | [Canada Computers](https://www.canadacomputers.com/en/business-projectors/283472/viewsonic-ls711hd-dlp-1920-x-1080-3-000-000-1-4200-lm-ls711hd.html) · [PG Tech](https://pgtech.ca/en/products/viewsonic-ls711hd) | S |
| 4K upgrade | BenQ TK710STi | 4K UHD, laser, 3,200 lm, throw 0.69–0.83. **Down-facing (360°) support not confirmed**: ask BenQ Canada first. | $2,599.99 | [Best Buy](https://www.bestbuy.ca/en-ca/product/benq-4k-hdr-gaming-short-throw-laser-projector-tk710sti/18170242) | S |
| Not suitable | BenQ TH575, Epson HC 880, ViewSonic PX749-4K | Standard throw and lamp: needs about 2.4 m plus a mirror | $700–1,600 | e.g. [Newegg.ca TH575](https://www.newegg.ca/p/N82E16824014935) | S |

DLP and laser models have better black levels than LCD. That matters for masking (risk R5).

**Camera**

| Setup | Product | Key specs | CAD | Retailer / link | ✔ |
| --- | --- | --- | --- | --- | --- |
| Budget | Logitech C920s / C920x HD Pro | 1080p30. Focus and exposure can be locked over UVC. | ≈ $70–110 (regular $99.99) | [Logitech.ca](https://www.logitech.com/fr-ca/shop/p/c920s-pro-hd-webcam.960-001257) · [Best Buy](https://www.bestbuy.ca/en-ca/product/logitech-c920x-hd-pro-webcam/19704072) | S |
| **Recommended** | **Logitech Brio 4K** | 4K30 / 1080p60. 4K lets markers be smaller (§8.1). | $199.99–249.99 | [Logitech.ca](https://www.logitech.com/en-ca/shop/p/brio-4k) · [Best Buy](https://www.bestbuy.ca/en-ca/product/logitech-brio-4k-ultra-hd-webcam-black/11980780) | S |
| Machine-vision option | Arducam 2.3 MP AR0234 global-shutter USB 3 (M12 lens) | 1920×1200 global shutter, interchangeable M12 lens | ≈ $221 (out of stock) | [RobotShop Canada](https://ca.robotshop.com/products/arducam-23mp-ar0234-color-global-shutter-usb-30-camera-module-w-encolsure) | S |

**IR option (only if the spike says visible-light markers fail).** No ready-made product was found. These are parts to assemble.

| Part | Candidate | CAD | Link | ✔ |
| --- | --- | --- | --- | --- |
| Camera **without IR-cut filter** | Arducam OV9281 1 MP mono global-shutter USB camera, M12 lens (the listing says no IR filter). Check the exact SKU's datasheet: many Arducam/ELP models *do* have an IR-cut filter. | ≈ $120 | [Newegg.ca](https://www.newegg.ca/p/3C6-005Y-00866) | S |
| 850 nm pass filter | Commonlands CBP850 M12 bandpass (fits M12 lenses) | ≈ $15–45 incl. shipping (US$9) | [Commonlands](https://commonlands.com/products/850nm-bandpass-filter) | S (USD) |
| 850 nm IR illuminator | Tendelux AI4 850 nm 4-LED, 90°, or a generic 12 V 850 nm LED flood | ≈ $35–80 | [Best Buy](https://www.bestbuy.ca/en-ca/product/tendelux-ai4-ir-illuminator-for-security-camera-90-wide-angle-850nm-4-led-night-vision-infrared-illuminator-with/19606506) | E |
| **IR add-on total** | | **≈ $170 (range $100–275)** | | E |

**Mounting and cables**

| Setup | Product | CAD | Link | ✔ |
| --- | --- | --- | --- | --- |
| Both | VIVO VP01 extending ceiling projector mount, with a drop pole to reach 80–130 cm above the table. Fix it into a ceiling joist. Its ±15° tilt may need an extra plate to point straight down. | ≈ $35–60 (+ bracket ≈ $30 E) | [Best Buy](https://www.bestbuy.ca/en-ca/product/vivo-universal-adjustable-white-ceiling-projector-projection-mount-extending-arms-mount-vp01w/16544866) | E |
| Budget | Neewer DS001 tabletop overhead camera arm | $39.99 | [Neewer CA](https://ca.neewer.com/collections/20-off-selected-products/products/neewer-ds001-tabletop-overhead-camera-mount-arm-66602218) | S |
| Recommended | Neewer DS023 overhead desk stand (reaches 115 cm) | $75.99 | [Neewer CA](https://ca.neewer.com/products/neewer-ds023-45-5-overhead-camera-desk-stand-66607768) | S |
| Alternative | One DIY ceiling rail (80/20 or Unistrut) holding both projector and camera, so they can't drift apart | not priced | — | — |
| Budget | 10 m active USB 3 extension (Plugable USB3-10M-D) | ≈ $53–103 | [Fleetnetwork](https://fleetnetwork.ca/products/usb3-10m-d/) | S |
| Recommended | 10 m active USB 3 (Tripp Lite U330-10M) | $73–117 | [DigiKey.ca](https://www.digikey.ca/en/products/detail/eaton-tripp-lite/U330-10M-1/16161464) | S |
| Both | 10 m fibre HDMI (RØDE HDMI-10; generic ≈ $40–70) | $96.99 | [AVShop.ca](https://www.avshop.ca/wire-amp-cable-video-cables-hdmi/rode-premium-fibre-optic-hdmi-cable-10m) | S |

**Table PC (optional — the DM already has two suitable PCs, see §8.0).** Reference spec for a new one:
- Windows 11 x64, 6–8 modern cores, 16 GB RAM (32 GB better)
- **two display outputs** (DM monitor + projector)
- 2+ USB 3 ports
- SSD

Integrated graphics (Radeon 780M class) should handle 1080p maps, fog and a few effects. A **discrete GPU** is recommended for 4K, video maps under lighting plus several FX, and later ML tracking. This is a judgement, to be confirmed by the benchmark scene (§5).

| Setup | Product | Specs | CAD | Link | ✔ |
| --- | --- | --- | --- | --- | --- |
| Budget | Minisforum UM870 Slim | Ryzen 7 8745H (Radeon 780M), 32 GB, 1 TB, HDMI + 2× USB4 | $999 | [Best Buy](https://www.bestbuy.ca/en-ca/product/minisforum-um870-slim-mini-pc-amd-ryzen-7-8745h-32gb-ram-1tb-nvme-ssd/19206575) | S |
| **Recommended** | Acer Nitro N60 (i5-14400F, **RTX 5060**, 16 GB, 1 TB). Add 16 GB RAM later if needed. | Discrete GPU with HDMI + DP | $1,199.99 | [Best Buy RTX 5060 desktops](https://www.bestbuy.ca/en-ca/s/gaming-pc-rtx-5060) (category page; exact listing not captured) | S |

### 8.3 Optional upgrades — totals (DM monitor not included)

| | Budget | Recommended |
| --- | --- | --- |
| Projector | TH671ST + mirror ≈ $1,175 | GT2000HDR ≈ $1,555 |
| Camera | C920s ≈ $100 | Brio 4K ≈ $250 |
| Projector mount (+ bracket) | ≈ $45 | ≈ $75 |
| Camera arm | $40 | $76 |
| 10 m active USB | ≈ $60 | ≈ $117 |
| 10 m HDMI | ≈ $60 | $97 |
| Table PC | $999 | $1,200 |
| **Subtotal** | **≈ $2,480** | **≈ $3,370** |
| **With 13 % HST** | **≈ $2,800** | **≈ $3,810** |
| Optional IR add-on (+HST) | + ≈ $190 | + ≈ $190 |
| Optional 4K projector instead (TK710STi, +HST) | — | + ≈ $1,180 |

**If upgrading later:** buy the **cameras first** (C920s about $100 *and*, if the budget allows, a Brio). Run the weekend spike (`docs/testing/hardware-spike.md`) with whatever projector or TV you have, *then* buy the projector and mount. The spike decides whether IR parts are needed at all. The budget setup's mirror is extra DIY work and a safety concern over a table. If the budget stretches, the laser short-throw route (GT2000HDR) is simpler and safer.

---

## 9. Open-source VTT survey

### 9.1 How licences were checked

- Each repository was shallow-cloned on 2026-12-02 and its **licence file was read from the HEAD commit** of the default branch. The table gives the file path and its first line.
- Where no licence file exists, the source file headers and README were read instead, and that is stated.
- README badges and GitHub's sidebar were not relied on.
- Activity = date of the last commit on the default branch.
- Policy for what we may do with each (ADR-0012):
  - **Reuse** = use as a dependency, or copy code while keeping the notice.
  - **Learn** = study ideas, algorithms and UX only. Never copy code.

Not verifiable:
- The Red Blob Games "2D visibility" article (the site is blocked from the build environment). Treated as **learn only**; we implement from the published algorithm.
- Proprietary products (Foundry VTT, Arkenforge, TaleSpire, Encounter+, Fantasy Grounds, Shmeppy) have no source licence. **Learn only, from their public behaviour and docs.**

### 9.2 Virtual tabletops

| Project | Licence (file read → first line) | Last commit | Verdict | What it's good for |
| --- | --- | --- | --- | --- |
| [Foundry VTT](https://github.com/foundryvtt/foundryvtt) (issue tracker repo) | **No licence file**; product is proprietary | 2026-11 | **Learn** | The benchmark UX for walls, doors, vision and lighting. Its code is not available. |
| [Owlbear Rodeo 1.0 Legacy](https://github.com/owlbear-rodeo/owlbear-rodeo-legacy) | **No licence file**; README "License": *"This project is for **personal** use only."* | 2023-12 (archived in practice) | **Learn** (source-available, not open source) | Simple, friendly fog and map UX |
| [Owlbear Rodeo SDK](https://github.com/owlbear-rodeo/sdk) | `LICENSE` → "MIT License" | 2024-12 | Reuse (MIT) | Model for a future plugin/extension API |
| [MapTool](https://github.com/RPTools/maptool) | `LICENSE` → "GNU AFFERO GENERAL PUBLIC LICENSE Version 3" | 2026-12 | **Learn** (AGPL) | Mature vision, lighting, fog and grid logic (Java) |
| [dungeon-revealer](https://github.com/dungeon-revealer/dungeon-revealer) | `LICENSE` → "ISC License (ISC)" | 2023-03 (dormant) | **Reuse** (ISC) | Closest concept to ours: DM screen + player screen + fog reveal |
| [PlanarAlly](https://github.com/Kruptein/PlanarAlly) | `LICENSE` → "MIT License" (© 2018 Darragh Van Tichelen) | 2026-11 | **Reuse** (MIT) | Best permissive reference for vision blockers, lighting and fog. TypeScript client + Python server. |
| [Tabletop Club](https://github.com/drwhut/tabletop-club) | `LICENSE` → "MIT License" (assets licensed per item in CREDITS) | 2026-08 | Reuse code (MIT); check each asset | 3D Godot table, so mostly a design reference |
| [Mythic Table](https://gitlab.com/mythicteam/mythictable) | `LICENSE` → "Copyright 2019-2021 Mythic Table / Licensed under the Apache License, Version 2.0" | 2026-11 | Reuse (Apache-2.0: keep licence + NOTICE) | Vue/.NET, so mostly a design reference |
| [Ogres](https://github.com/samcf/ogres) | `LICENSE` → "GNU AFFERO GENERAL PUBLIC LICENSE Version 3" | 2026-10 | **Learn** (AGPL) | Lightweight VTT with a separate player window |
| [Fari](https://github.com/farirpgs/fari-app) | `LICENSE` → "GNU AFFERO GENERAL PUBLIC LICENSE Version 3" | 2026-01 | **Learn** (AGPL) | — |
| [AboveVTT](https://github.com/cyruzzo/AboveVTT) | `LICENSE` → "GNU AFFERO GENERAL PUBLIC LICENSE Version 3" | 2026-12 | **Learn** (AGPL) | — |
| [Improved Initiative](https://github.com/cynicaloptimist/improved-initiative) | `license` → "Copyright (c) 2015 Evan Bailey / Permission is hereby granted…" (MIT text) | 2026-11 | **Reuse** (MIT) | Initiative tracker and condition timers (roadmap 4.4) |

### 9.3 Projector tables, tracking and calibration

| Project | Licence (file read) | Last commit | Verdict | What it's good for |
| --- | --- | --- | --- | --- |
| [Material Plane](https://github.com/MaterialFoundry/MaterialPlane) (+ `_Foundry`, `_Hardware`, `_Sensor` repos) | **No licence file** in any of the four repos. Only bundled third-party libraries in the firmware carry their own licences. | 2025-06 / 2026-06 | **Learn** | **Closest prior art for tracking physical minis:** IR-LED bases + IR sensor above the table, for Foundry VTT. Its docs on sensor placement and calibration are valuable design input for our IR fallback. |
| [AR-Projection-Mapping](https://github.com/ddelago/AR-Projection-Mapping) | **No licence file** | 2019-08 | **Learn** | ChArUco camera–projector calibration + perspective transform: the same approach as our phase 1 |
| [ARTT](https://github.com/SWiT/ARTT) | `LICENSE.md` → "GNU GENERAL PUBLIC LICENSE Version 3" | 2025-03 | **Learn** (GPL) | Projector + webcam AR table |
| [table-top-down](https://github.com/brownian-motion/table-top-down) | `LICENSE.md` → "GNU GENERAL PUBLIC LICENSE Version 3" | 2022-08 | **Learn** (GPL) | — |
| [PapARt](https://github.com/natar-io/PapARt) | `LICENSE` → "GNU LESSER GENERAL PUBLIC LICENSE Version 3" | 2023-08 | **Learn** (LGPL, Java/Processing; not practical as a dependency) | Projector–camera tabletop AR toolkit, research-grade |
| [ProCamTracker](https://github.com/bytedeco/procamtracker) | `LICENSE.txt` → "GNU GENERAL PUBLIC LICENSE Version 2" | 2023-06 | **Learn** (GPL) | Tracking in projector–camera systems |
| [procam-calibration](https://github.com/kamino410/procam-calibration) | `LICENSE` → "MIT License" (© 2019 kamino410) | 2022-03 | **Reuse** (MIT) | **Gray-code projector–camera calibration in Python/OpenCV**: a direct starting point for roadmap 3.3 phase 2 |

### 9.4 Libraries we plan to depend on

| Library | Licence (file read) | Verdict / use |
| --- | --- | --- |
| [PixiJS](https://github.com/pixijs/pixijs) | `LICENSE` → "The MIT License" | Dependency: renderer |
| [pixi-viewport](https://github.com/davidfig/pixi-viewport) | `LICENSE` → "The MIT License (MIT)"; peer `pixi.js >=8` | Dependency candidate: pan/zoom in the DM view |
| [particle-emitter](https://github.com/pixijs-userland/particle-emitter) | `LICENSE` → "The MIT License (MIT)" | **Not usable**: peer dependencies `@pixi/core >=6.0.4 <8.0.0` (no PixiJS v8). Use PixiJS v8's own particle container and borrow config ideas. |
| [Electron](https://github.com/electron/electron) | `LICENSE` → "Copyright (c) Electron contributors … Permission is hereby granted" (MIT) | Dependency. Ship Chromium's third-party notices. |
| [electron-builder](https://github.com/electron-userland/electron-builder) | `LICENSE` → "The MIT License (MIT)" | Dependency: packaging |
| [zod](https://github.com/colinhacks/zod) | `LICENSE` → "MIT License" | Dependency: schemas |
| [yazl](https://github.com/thejoshwolfe/yazl) 3.3.1 | `LICENSE` → "The MIT License (MIT)" (read 2026-12-05, with its dependency buffer-crc32 1.0.0: "The MIT License") | Dependency: writing campaign/scene .zip (step 1.6) |
| [yauzl](https://github.com/thejoshwolfe/yauzl) 3.4.0 | `LICENSE` → "The MIT License (MIT)" (read 2026-12-05, with its dependencies buffer-crc32 1.0.0 and pend 1.2.0: "The MIT License (Expat)") | Dependency: reading .zip on import; rejects entry names outside the zip (step 1.6) |
| [Howler.js](https://github.com/goldfire/howler.js) | `LICENSE.md` → "Copyright (c) 2013-2020 James Simpson and GoldFire Studios … Permission is hereby granted" (MIT) | Optional dependency (ADR-0010) |
| [visibility-polygon-js](https://github.com/byronknoll/visibility-polygon-js) | **No licence file.** `visibility_polygon.js` header: *"This code is released into the public domain - attribution is appreciated but not required."* | Reuse: port to TypeScript in `packages/core` with attribution (roadmap 2.3) |
| [polygon-clipping](https://github.com/mfogel/polygon-clipping) | `LICENSE.md` → "The MIT License (MIT)" (includes w8r/martinez portions) | Dependency candidate: union of vision polygons |
| [martinez](https://github.com/w8r/martinez) | `LICENSE` → "MIT License" | Alternative to the above |
| [Clipper2](https://github.com/AngusJohnson/Clipper2) | `LICENSE` → "Boost Software License - Version 1.0" | Reference / C++ (also usable in Python) |
| [js-angusj-clipper](https://github.com/xaviergonz/js-angusj-clipper) | `LICENSE` → "MIT License" | Alternative (WASM Clipper 1) |
| [clipper-lib](https://github.com/junmer/clipper-lib) | **No licence file**; `clipper.js` header: *"subject to Boost Software License Ver 1"* | Usable but stale (2019); prefer the above |
| [earcut](https://github.com/mapbox/earcut) | `LICENSE` → "ISC License" | Already a PixiJS dependency (triangulation) |
| [rot.js](https://github.com/ondras/rot.js) | `license.txt` → "Copyright (c) 2012-now(), Ondrej Zara … Redistribution and use … permitted" (BSD-3 text) | Learn/reuse: grid shadowcasting (we need continuous geometry, so mostly a reference) |
| [OneEuroFilter](https://github.com/casiez/OneEuroFilter) | **No root licence file.** `typescript/src/OneEuroFilter.ts` header: "Copyright 2019 Inria / BSD License https://opensource.org/licenses/BSD-3-Clause" | Reuse (BSD-3, keep Inria notice) for tracking smoothing, Python and TS |
| [OpenCV](https://github.com/opencv/opencv) | `LICENSE` → "Apache License Version 2.0" | Dependency. ArUco is in the main `objdetect` module. |
| [opencv_contrib](https://github.com/opencv/opencv_contrib) | `LICENSE` → "Apache License Version 2.0" | Dependency for `structured_light` (Gray code) |
| [opencv-python](https://github.com/opencv/opencv-python) | `LICENSE.txt` MIT (packaging); `LICENSE-3RD-PARTY.txt` → "OpenCV library is redistributed within opencv-python package…" | Dependency. Review the bundled third-party notices before shipping (6.3). |
| [AprilTag](https://github.com/AprilRobotics/apriltag) | `LICENSE.md` → "BSD 2-Clause License" | Dependency option |
| [pupil-apriltags](https://github.com/pupil-labs/apriltags) | `LICENSE` → "Original Apriltag code is: BSD-2-Clause …" | Dependency option (Python bindings) |

### 9.5 Strategy

1. **Don't fork a VTT.** None of the permissive ones has the architecture we need: a separate player process with engine-side filtering, table-mm coordinates and a vision pipeline. The copyleft ones (MapTool, Ogres) would force their licence on us. We build our own engine on permissive libraries.
2. **Reuse code (with attribution) from:**
   - visibility-polygon-js (line of sight)
   - OneEuroFilter (smoothing)
   - procam-calibration (Gray-code calibration)
   - PlanarAlly and dungeon-revealer, for specific algorithms if useful
3. **Study but never copy:**
   - MapTool and Foundry, for the vision/lighting rule set and UX
   - Material Plane, for the IR tracking fallback
   - Owlbear Legacy, for simple UX
   - ARTT/ProCamTracker/PapARt, for procam ideas
4. **Attribution:** keep the notices in copied files; from 6.3 the installer ships a generated `THIRD_PARTY_NOTICES`.

---

## 10. Open questions for the DM

Answered by the DM on 2026-12-02. Where the DM isn't sure yet, the default in
brackets stays in effect and can be changed later without rework (all scene
data is in table-mm).

| # | Question | DM's answer | What the plan assumes |
| --- | --- | --- | --- |
| 1 | Table play area size? | Not sure yet — keep the default. | [≈ 150 × 90 cm, i.e. 5 × 3 ft of 1-inch squares]. The usable area is whatever the projector covers (likely smaller with the budget projector, §8.0). |
| 2 | Ceiling height and projector mounting? | A ~$100 budget projector pointing down from a tripod or arm, the existing webcam and the existing table. | The minimal setup in §8.0. Nothing in the plan may need extra hardware; everything else in §8 is an optional upgrade. |
| 3 | Base sizes of your minis? | Not sure yet — keep the default. | [mostly 25 mm round, some 50 mm] |
| 4 | Table PC? | Two Windows 11 PCs: **Alienware Aurora R8** (Intel i7, RTX 2060 6 GB, 16 GB RAM) is the **minimum target** and may become the dedicated table PC; **Ryzen 7 7700X / RX 7800 XT 16 GB / 32 GB** is the main PC used for testing now. | Performance targets must be met on the Aurora R8. The RTX 2060 has no AV1 hardware decode → the app warns when an AV1 video map is imported (§8.0, roadmap 1.3). |
| 5 | Markers on bases, or IR LEDs? | Markers first; IR LEDs only if the spike says they're needed. | [markers first] (ADR-0006) |
