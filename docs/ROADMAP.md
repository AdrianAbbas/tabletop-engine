# Tabletop Engine — Roadmap

Physical–digital D&D table: projector + overhead camera + DM screen.
Full requirements: `docs/SPEC.md` (the original project brief).

**How to use this file:** each `Step` is one Claude Code session (sometimes two).
Start a session with: *"Read CLAUDE.md and docs/ROADMAP.md. Do step X.Y."*
A step is only ticked when its acceptance check passes. Anything marked 🔧 also
needs a physical test by the DM before the milestone is closed.

Legend: ✅ straightforward · 🧪 experimental · 🔧 needs physical hardware to validate

---

## Milestone 0 — Repo, decisions, skeleton

- [x] **0.1 Scaffold the monorepo** ✅
  pnpm workspaces; Electron + Vite + React + TypeScript; PixiJS v8; Vitest;
  Playwright (Electron mode); Python `services/vision` with uv + pytest;
  GitHub Actions running lint + both test suites.
  *Accept:* `pnpm dev` opens an empty DM window; `pnpm test` and `pytest` pass locally and in CI.
- [ ] **0.2 Architecture document** ✅
  Write `docs/ARCHITECTURE.md` covering the spec's §19 items: feasibility,
  stack justification (with rejected alternatives), process/data-flow diagram,
  repo structure, hardware list with *current* prices (look them up),
  risk register, and an open-source VTT survey. **Verify every license by
  reading the project's actual LICENSE file**; note what can be reused vs only studied.
  Record key choices as ADRs in `docs/adr/`.
  *Accept:* DM approves the doc before Milestone 1 starts.

### Parallel hardware spike (DM does this, ~1 weekend) 🔧
Before Milestone 3 is designed in detail, answer with real hardware:
1. Print 4 ArUco markers (sizes 10/15/20/25 mm). Lay them on the table under a
   projected **animated** map. Run the step 0.3 spike script. Do they detect?
2. Put a miniature on/near a marker — how much does the mini hide it from overhead?
3. Repeat with an IR setup (camera without IR-cut filter + 850 nm pass filter +
   850 nm IR flood light). Does the projected map disappear from the camera image?
- [ ] **0.3 Spike script** 🔧 — tiny Python tool: live camera view, ArUco/AprilTag
  detection overlay, detection rate per marker, saves short recordings to `fixtures/recordings/`.
  *Accept:* DM runs it and records results in `docs/testing/spike-results.md`.

---

## Milestone 1 — Functional tabletop foundation

- [ ] **1.1 Core scene model** ✅ — `packages/core`: versioned zod schemas
  (campaign, scene, map, grid, fog, layers), command pattern with undo/redo,
  table coordinates in millimetres. No DOM imports.
  *Accept:* unit tests for every command incl. undo/redo round-trips.
- [ ] **1.2 Engine + two windows** ✅ — main-process engine owns state; DM window;
  player window chosen by display ID, borderless fullscreen, no cursor/menus;
  "simulation" mode shows player output in a normal window.
  `publish()` builds the player payload and strips DM-only data.
  *Accept:* test asserts the player payload never contains DM notes, hidden
  tokens or unpublished edits; player window survives display unplug/replug.
- [ ] **1.3 Map rendering** ✅ — `packages/renderer` (shared by DM preview and
  player output): PNG/JPEG/WebP/GIF/MP4/WebM, seamless video loop, layers
  (background / map / foreground), pan/zoom/rotate.
  *Accept:* Playwright screenshot tests per format; 4K looping video at
  ≥ 58 fps median on the dev machine (logged, not guessed).
- [ ] **1.4 Grid + physical calibration** ✅🔧 — square, hex, gridless; colour,
  opacity, size; calibrate px-per-inch on the real surface (drag a square to
  match a ruler, then fine-tune).
  *Accept:* automated math tests; 🔧 DM measures 12 squares = 12 in ± 1 mm.
- [ ] **1.5 Manual fog of war** ✅ — brush/eraser (adjustable), rect/circle/polygon
  reveal, re-fog, hide/reveal all, undo/redo, DM sees fog semi-transparent,
  player sees it opaque.
  *Accept:* fog survives save/load pixel-identical (test); 60 fps while painting.
- [ ] **1.6 Campaign storage** ✅ — campaign = folder (`campaign.json`, `scenes/*.json`,
  `assets/`); import copies assets in; autosave + crash recovery; scene folders,
  duplicate, import/export (zip); preload next scene.
  *Accept:* kill the process mid-edit → relaunch recovers ≤ 5 s of work;
  preloaded scene switch < 200 ms.
- [ ] **1.7 DM interface shell** ✅ — dark fantasy theme, panels from the concept
  (scene library, toolbar, inspector, player-output preview, status bar),
  keyboard shortcuts with a remap screen.
  *Accept:* every common action ≤ 2 clicks (checklist in PR); no dead buttons —
  unbuilt features are hidden, not stubbed.
- [ ] **1.8 Milestone 1 hardware test** 🔧 — `docs/testing/M1-physical.md` checklist; DM runs it on the projector.

## Milestone 2 — Dynamic tabletop

- [ ] **2.1 Wall/door editor** ✅ — walls, doors (open/closed/locked), secret doors,
  windows (block movement, not sight), terrain, vision blockers; snapping; elevation tags.
- [ ] **2.2 Characters & tokens** ✅ — profiles (name, portrait, PC/NPC, speed,
  vision, conditions, HP DM-only); manual positioning; hidden tokens.
- [ ] **2.3 Visibility engine** ✅ — visibility polygons from walls (angular sweep)
  in a worker; doors update instantly.
  *Accept:* geometric fixture tests; 200 wall segments × 6 viewers < 4 ms/frame.
- [ ] **2.4 Dynamic fog** ✅ — normal vision, darkvision, range, directional cones,
  individual vs shared party vision, blindness, magical darkness; explored-area memory (dimmed).
- [ ] **2.5 Lighting** ✅ — light sources (colour, intensity, radius, falloff,
  flicker, animation, shadows) into a lightmap; global ambient + day/night; kept
  separate from vision (vision decides *what can be seen*, light decides *how it looks*).
- [ ] **2.6 Attached lights** ✅ — lights follow tokens (later: tracked minis).
- [ ] **2.7 Basic environment FX** ✅ — rain, snow, fog/mist on GPU; global or
  region-limited; respects fog of war.
  *Milestone accept:* 6 tokens + 10 lights + 2 FX + 200 walls ≥ 58 fps on the table PC.

## Milestone 3 — Physical tabletop integration

- [ ] **3.1 Vision service + protocol** ✅ — Python process, WebSocket on
  localhost, versioned message schema in `packages/protocol`; heartbeat;
  app keeps working if the service dies. Simulated camera source (synthetic
  renders + replay of recordings).
- [ ] **3.2 Camera lens calibration** ✅🔧 — ChArUco board wizard; saved profiles.
- [ ] **3.3 Camera↔projector calibration** 🧪🔧 — project patterns, solve table-plane
  homography; then Gray-code structured light to calibrate the projector as an
  inverse camera (needed for height/parallax later).
- [ ] **3.4 Marker tracking** 🧪🔧 — ArUco/AprilTag (or IR approach, per spike);
  marker → character assignment; smoothing (One-Euro filter); hand-occlusion
  hold (keep last pose for N seconds); confidence states.
- [ ] **3.5 Tracked positions drive tokens** ✅ — manual override always wins; per-token "tracking on/off".
- [ ] **3.6 Projection masking** 🧪🔧 — final render layer only; per-object masks
  with margin, opacity, feathering; height-aware footprint (cylinder model
  projected from the projector's viewpoint); manual terrain masks.
- [ ] **3.7 Diagnostics** ✅ — camera view with overlays, latency, fps, detection
  rate, recording tool for regression fixtures.
  *Sim accept:* recorded-fixture tests, position error < 2 mm on synthetic data.
  *🔧 Physical accept (DM):* error ≤ 5 mm, move-to-update < 150 ms, a hand
  passing over a mini doesn't drop it, mask edge within 3 mm of a 25 mm base.

## Milestone 4 — Immersion & combat

- [ ] **4.1 AoE templates** ✅ — circle, cone, line, cube, ring; snap to grid; private DM preview → trigger.
- [ ] **4.2 Spell effects** ✅ — built-in set (fireball, lightning bolt, healing…) + transparent WebM import.
- [ ] **4.3 Effect editor** ✅ — compose particles/shaders/video/sound into saved homebrew effects.
- [ ] **4.4 Initiative tracker** ✅ — rounds, turns, hidden enemies, delays, condition timers, concentration; optional player strip.
- [ ] **4.5 Audio engine** ✅ — layered music/ambience/SFX, fades, crossfades, links to effects & scenes.
- [ ] **4.6 Scene transitions + advanced FX** ✅ — fades/wipes; ash, embers, smoke, lightning, cloud shadows, ripples.
- [ ] **4.7 Base indicators** ✅ — rings, movement/spell range, threat, turn, health; each toggleable.

## Milestone 5 — Advanced computer vision

- [ ] **5.1 Click-to-track** 🧪🔧 — DM selects an object, tracker follows it.
- [ ] **5.2 Markerless detection/segmentation** 🧪🔧 — learned model, local only.
- [ ] **5.3 Depth camera adapter** 🧪🔧 — optional; height-above-table segmentation.
- [ ] **5.4 Height & parallax correction** 🧪🔧 — true silhouette masks from projector viewpoint.

## Milestone 6 — Production readiness

- [ ] **6.1 Performance pass** · **6.2 Soak test (4 h session)** · **6.3 Installer**
  (electron-builder + bundled vision service) · **6.4 Docs & hardware guide** ·
  **6.5 Backup/restore** · **6.6 Hardware compatibility matrix** 🔧
