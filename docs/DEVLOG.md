# Dev log

Running log of Claude Code sessions. Each session updates its checklist as it
works and rewrites the **Handoff** section at the end of the file before stopping.

---

## Session — Step 0.1 Scaffold the monorepo (2026-12-01)

Branch: `step-0.1-scaffold`

- [x] Move `SPEC.md` and `ROADMAP.md` into `docs/` (they were at the repo root)
- [x] Record target OS (Windows) in `CLAUDE.md`
- [x] Create this dev log
- [x] pnpm workspace: `apps/desktop`, `packages/core`, `packages/renderer`, `packages/protocol`
- [x] Electron + Vite + React + TypeScript DM window (empty)
- [x] Vitest unit tests
- [x] Playwright (Electron mode) e2e test: DM window opens
- [x] Python `services/vision` with uv + pytest
- [x] Lint: ESLint + Prettier (TS), Ruff (Python)
- [x] GitHub Actions: lint + all tests on every push; Windows app build uploaded as artifact
- [x] Fill in `CLAUDE.md` → Commands
- [x] CI green on GitHub (run 46772951987: Linux app ✓, vision ✓, Windows e2e + build ✓)
- [x] Tick 0.1 in `docs/ROADMAP.md`

---

### Notes

- Electron 45 has no install script: it downloads its binary on first launch
  (`pnpm dev`, the e2e test, or `electron-builder`).
- TypeScript is pinned to 6.0.x because typescript-eslint does not support TS 7 yet.
- Local results: typecheck ✓, lint ✓, Vitest 5/5 ✓, Playwright e2e 1/1 ✓ (Linux, xvfb),
  ruff ✓, pytest 2/2 ✓. `pnpm dev` opens the DM window (checked under xvfb).
- No `[skip ci]` → CI produces `TabletopEngine-Windows` artifact containing
  `TabletopEngine-<version>-portable.exe` (unsigned, so Windows SmartScreen warns).

---

## Session — Step 0.2 Architecture document (2026-12-02)

Branch: `main` (step-0.1-scaffold fast-forward merged into `main`; work directly on `main` from now on)

- [x] Merge `step-0.1-scaffold` into `main` and push
- [x] `docs/ARCHITECTURE.md`: feasibility, stack, architecture, repo structure, milestone plan + acceptance, risks
- [x] `docs/adr/` — ADRs for the key decisions
- [x] Hardware list with current CAD prices (Ontario-shipping retailers, links)
- [x] Open-source VTT survey with licenses verified from each LICENSE file
- [x] `docs/testing/hardware-spike.md` — plain-English weekend camera test guide
- [x] Final push without `[skip ci]`; CI green (run 46812996341: Linux app ✓, vision ✓, Windows e2e + build ✓)
- [x] Handoff updated. **0.2 stays unticked in the roadmap until the DM approves the doc.**

---

### Notes (step 0.2)

- CI on `main` after the merge: run 46812039923 green. Local: lint ✓, Vitest 5/5 ✓ (docs-only change).
- Hardware prices: the container's network blocks bestbuy.ca, staples.ca, canadacomputers.com etc., so every
  price is from search results for that retailer's listing, **not confirmed on the product page**. Marked as such in
  ARCHITECTURE §8. A future session with those hosts allowed could re-check them.
- Licences: every repo was shallow-cloned and its LICENSE file read at HEAD; the first lines were re-checked
  in a second pass. Red Blob Games could not be reached → treated as learn-only.
- Key geometry finding: with a ~2.4 m ceiling, standard-throw projectors can't point down at the table; short-throw
  ones must hang 80–130 cm above it; lamp projectors (e.g. BenQ TH671ST) forbid pointing down → mirror or laser.
- `@pixi/particle-emitter` does not support PixiJS v8 — don't plan on it.
- ARCHITECTURE §5 proposes four roadmap additions (output warp, benchmark scene, 3.4 waits for spike, split 3.6).
  **Not applied to ROADMAP.md** — they need DM approval.

---

## Session — Step 0.2 approval + Step 1.1 Core scene model (2026-12-02)

Branch: `main`

**Part 1 — step 0.2 approved by the DM**
- [x] ADRs 0001–0012 → Accepted (and `docs/adr/README.md`)
- [x] Tick 0.2 in `docs/ROADMAP.md`
- [x] Apply the four approved roadmap additions (output warp + mirror → 1.4; benchmark scene → 1.3;
      3.4 waits for the spike; 3.6 split into 3.6a/3.6b)
- [x] Record the DM's answers to ARCHITECTURE §10; add §8.0 "Minimal setup" (budget projector,
      existing webcam/table, two PCs); rest of §8 labelled optional upgrades; AV1 warning noted
      (§8.0 + roadmap 1.3); fps targets now on the Aurora R8 (RTX 2060)
- [x] `CLAUDE.md`: DM hardware + minimum-target PC
- [x] Pushed with `[skip ci]` (docs only)

**Part 2 — step 1.1 core scene model**
- [x] Versioned zod schemas: campaign, scene, map, grid, fog, layers (table-mm) + migration runner
- [x] Command pattern with undo/redo (`applyCommand` returns new state + inverse; `History`)
- [x] Commands for every editable part of the model (18 types incl. `batch`)
- [x] Unit tests for every command incl. undo/redo round-trips (a coverage test fails if a command type has none)
- [x] Local: lint ✓, typecheck ✓, Vitest 71/71 ✓
- [x] Push without `[skip ci]`; CI green (run 46816126278: Linux app ✓, vision ✓, Windows e2e + build ✓)
- [x] Tick 1.1 in the roadmap (after CI green); handoff updated; final push without `[skip ci]`

---

## Session — Step 1.2 Engine + two windows (2026-12-02)

Branch: `main`

- [x] Part 1 — `publish()` in `packages/core`: allow-listed, strict-schema player payload + leak tests
- [x] Part 2 — engine in the main process (owns state, undo/redo, publish) + typed IPC + separate DM/player preloads
- [x] Part 3 — display manager: pick display (name + resolution), remembered; borderless fullscreen player; unplug/replug handling; simulation window
- [x] Part 4 — DM window controls, player test pattern, e2e tests (payload over real IPC, simulation window)
- [x] `docs/testing/M1.2-physical.md`
- [x] Final push without `[skip ci]`; CI green (run 46819249237: Linux app ✓, vision ✓, Windows e2e 4/4 + build ✓, no flakes)
- [x] Tick 1.2 in the roadmap; handoff updated

---

### Notes (step 1.2)

- Local: lint ✓, typecheck ✓, Vitest 103/103 ✓ (new: publish 6, engine 6, display manager 18, settings 2),
  Playwright e2e 4/4 ✓ (Linux, xvfb).
- Xvfb can't fake a second monitor, so fullscreen-on-another-display and unplug/replug are covered by
  `display-manager.test.ts` with a fake screen/window, and physically by `docs/testing/M1.2-physical.md` (🔧).
- CI run 46818634930 was green but Windows e2e had 1 flaky test: two Playwright workers both downloaded
  Electron's lazy binary at once ("Process failed to launch!"). Fixed with `tests/e2e/global-setup.ts`,
  which resolves (= downloads) the binary once before workers start.
- The DM's own display is not selectable (a cursorless fullscreen window would cover the DM screen);
  on a single-screen PC use simulation mode.

---

## Session — M1.2 fullscreen-size fix + Step 1.3 Map rendering (2026-12-02)

Branch: `main`

**Part 1 — fix from the DM's M1.2 physical check**
- [x] Record the M1.2 results in `docs/testing/M1.2-physical.md` (3 and 4 failed: 1934 × 1087 on a 1920 × 1080 screen;
      Windows scale values were left blank in the report)
- [x] Cause (Electron 45 source): `resizable: false` → Electron pins min/max size to the window size and on
      Windows enlarges those limits by the invisible resize-border insets (7 + 7 wide, 7 tall) → 1934 × 1087.
      Fix: fullscreen window stays `resizable: true` + default `thickFrame` (real fullscreen = exact physical
      monitor rect at any scale). First attempt (`thickFrame: false`) failed Windows CI at 150 %: without the
      thick frame Electron fakes fullscreen with DIP bounds (±1 px at fractional scales, taskbar not hidden).
- [x] Safety net: player page measures its canvas (`devicePixelContentBoxSize`) → main refits / covers with
      compensation (`output-fit.ts`); DM window + test pattern show display vs canvas size, red on mismatch
- [x] Regression tests: unit (options, fitter, mixed-scale displays, fractional sizes) + e2e: real fullscreen and
      exact size on Windows CI; size reporting at 100/125/150 % on Linux (forced scale factors are bogus on Windows)
- [x] Pushed on its own; CI green (run 46828008014 on `fb379d4`; Windows e2e: real fullscreen, exact size. One rerun:
      the first Windows attempt died installing pnpm — registry timeout, before any of our code ran)

**Part 2 — step 1.3 map rendering**
- [x] `packages/renderer`: `TableRenderer` (PixiJS v8) — background / map / foreground layers, image (PNG/JPEG/WebP),
      animated GIF (`pixi.js/gif`), MP4/WebM video maps; view maths (pan/zoom/rotate, table-mm ↔ screen);
      square grid (benchmark only until 1.4)
- [x] Seamless video loop: two alternating `<video>` copies (`video-loop.ts`), measured gap at the loop point
      = one frame (33 ms at 30 fps, e2e)
- [x] Map files: `AssetStore` copies imports to `<userData>/session-assets/<uuid>.<ext>` (cleared each launch until
      1.6), served as `tabletop-asset://` with HTTP range + CORS
- [x] AV1 detection (MP4 `stsd` / WebM `CodecID`) → warning on import, map still imported
- [x] Player: renders the published payload; DM toggle "Show test pattern"; simulation window shows the whole table area
- [x] DM window: Add map… / sample image / sample video, map list (layer, remove), layer visibility, Publish,
      map viewport (drag pan, wheel zoom, rotate ±15°, Fit table, gold frame = player output)
- [x] Benchmark: 60 s fixed 4K H.264 loop + 1-inch grid on the player output → JSON in Documents\Tabletop Engine\benchmarks
- [x] Sample maps made here (procedural dungeon JPEG, 4 s seamless water-loop VP9) + test fixtures (`scripts/make-media.sh`)
- [x] Tests: Vitest 168, Playwright 20 locally (per-format pixel checks + Linux screenshot baselines, layers, AV1, loop,
      samples, test pattern, viewport, benchmark)
- [x] `docs/testing/M1.3-physical.md`
- [x] Pushed with `[skip ci]` (`47833eb`)
- [x] Final push without `[skip ci]`; CI green (run 46828997401: Linux app ✓ (e2e 20/20), vision ✓, Windows e2e 18/18 +
      build ✓, no flakes; loop gap 31–33 ms on both)
- [x] Tick 1.3 in the roadmap (🔧 benchmark on the Aurora R8 still pending)

---

## Session — M1.3 results + frame cap fix + Step 1.4 Grid + physical calibration (2026-12-02)

Branch: `main`

**Part 1 — M1.3 physical results + frame cap**
- [x] Record the DM's M1.3 results in `docs/testing/M1.3-physical.md` (all checks OK on the main PC, 1920 × 1080
      second screen) and the main-PC benchmark as `docs/testing/benchmarks/main-pc-2026-12-02.json`
      (238.1 fps median, PASSED; Aurora R8 still pending)
- [x] Frame cap: player + DM windows draw at most at their display's refresh rate and nothing while nothing changes;
      only the benchmark runs uncapped (`packages/renderer/src/frame-pacer.ts`)
- [x] Tests: `frame-pacer.test.ts` (240 Hz clock → ≤ 60 fps on a 59 Hz display, idle = 0 frames, benchmark uncapped),
      display-manager refresh-rate tests, e2e `frame-rate.spec.ts`
- [x] Pushed without `[skip ci]`; CI green (run 46848436392: Linux ✓, vision ✓, Windows e2e + build ✓. The first run,
      46847465944, failed: the e2e read a 250 ms-stale frame counter and CI's software frame clock ran at 6–10 Hz, so
      the test now counts frames exactly and uses 3 Hz / 1 Hz caps)

**Part 2 — step 1.4 grid + physical calibration**
- [x] Core: grid geometry (square / hex-flat / hex-pointy / gridless; each hex edge drawn once), homography + output
      calibration chain (scale → rotate → 4-corner warp → mirror), profile schema; tests incl. 12 squares = 12 in
      through a simulated keystoned projector
- [x] Renderer: grid from the scene's settings (≥ 1 device px lines), output warp (offscreen pass + 64 × 36 mesh,
      ≤ 0.1 px from the exact homography), mirror, calibration patterns (square / corners / check)
- [x] Main: `calibration.json` profiles (`CalibrationStore`), the display's profile loads automatically,
      table area follows the calibration, wizard preview over IPC (validated)
- [x] DM UI: grid panel, table calibration panel + 4-step wizard (square/ruler → corners + rotate + mirror → 12-square
      check → save as named profile), map size in grid squares / pixels per square
- [x] E2E `calibration.spec.ts` (grid types measured in player pixels; wizard → profile → auto-load on relaunch; warp,
      mirror, cancel; map sizing); `docs/testing/M1.4-physical.md`
- [x] Pushed parts with `[skip ci]` (`21d43e6`, `3e922aa`)
- [x] Final push without `[skip ci]`; CI green (run 46852361893: Linux ✓, vision ✓, Windows e2e + build ✓. The run
      before, 46851769584, failed one Windows check: the runner's screen fits fewer than 13 grid lines at 100 px, so the
      12-square measurement now uses as many squares as fit)
- [x] Tick 1.4 in the roadmap (🔧 ruler check by the DM pending)
- [x] Flake fix: run 46852361893 passed with 2 Linux tests green only on retry — the "Simulation mode" checkbox is
      controlled by state that arrives over IPC, so right after a click React showed it unchecked again and
      Playwright's `check()` failed. The checkbox now shows the click at once (`PlayerDisplayPanel.tsx`)
- [x] Run 46853829566 failed once on Windows: during the benchmark the player drew 1–5 frames in 2 s while the page's
      frame clock ran at 35–58 Hz. Not reproduced since (Linux ×4 locally, then CI). The symptom matches a real bug:
      the render loop scheduled its next frame *after* drawing, so a single exception while drawing would have
      stopped the table output for good. Fixed: next frame scheduled first, errors caught, counted and logged
      (`data-render-errors`); the e2e prints mode/animating/errors. **If it shows up again, read that line.**
- [x] Final CI green: run 46854776256 (Linux e2e 26/26, Windows e2e 24/24 + build, vision ✓, no flaky retries)

---

### Notes (frame cap + step 1.4)

- Local: lint ✓, typecheck ✓, Vitest 225/225 ✓ (new: frame pacer 8, grid geometry 13, calibration 16, map size 6,
  calibration store 7, display manager +7), Playwright e2e 26/26 ✓ (Linux, xvfb).
- **Frame cap:** Chromium drives `requestAnimationFrame` from one monitor's vsync (on the DM's PC apparently the fast
  main monitor), so the player ran at 238 fps on a 59 Hz projector. `TableRenderer` now runs its own frame loop with
  `FramePacer`: at most the window's display refresh rate (`OutputInfo.refreshHz` / `DisplayPanelState.dmRefreshHz`,
  from Electron's `displayFrequency`, 60 if unknown; 10 % jitter tolerance), nothing while nothing changes (videos and
  GIFs keep it going), uncapped only during the benchmark. Pixi's app ticker is stopped; `Ticker.shared` still runs
  (GIF frames), videos update via `requestVideoFrameCallback`. E2E hook `TABLETOP_E2E_REFRESH_HZ`.
- **Output calibration chain** (`packages/core/src/calibration/output.ts`): table-mm × `pxPerMm` (device px) → rotate
  0/90/180/270 about the output centre → 4-corner homography warp (corners as fractions of the output) → mirror
  left-right. The renderer does scale + rotation in the view, then (warp on) renders the flat output to a
  RenderTexture drawn through a 64 × 36 mesh (≤ 0.1 px from the exact warp, tested), then mirrors the whole stage.
  Outside the warped picture stays black. Warp corners are in "as seen on the table" space (before the mirror), so
  the wizard's handles match what the DM sees even with rear projection.
- **Profiles:** `<userData>/calibration.json` (`CalibrationStore`): profiles + the profile last used per display
  (key = display name + resolution; `''` = the DM chose None). A display with no remembered choice gets the newest
  profile made on a display with the same name and resolution. Simulation mode is never calibrated.
- **Table area** (`DisplayManager.tableMm()`) now comes from the chosen display's calibration; new maps are sized
  "contain" into it as before. The DM viewport's gold frame follows.
- **Grid:** always drawn from the scene (`showGrid` is gone); lines never thinner than 1 device px. Hex: each cell
  draws 3 of its 6 edges so semi-transparent lines aren't doubled. The setup test pattern ignores the calibration
  on purpose (it checks the window fit) and says so.
- `MapItem` gained optional `sourceWidthPx/sourceHeightPx` (set on import; DM-only, not published; no schema bump —
  optional fields keep old data valid).

---

## Session — M1.4 results + Step 1.5 Manual fog of war (2026-12-05)

Branch: `main`

**Part 0 — M1.4 physical results**
- [x] Record the DM's M1.4 results in `docs/testing/M1.4-physical.md` (231PQPY 23" 1080p monitor: every check OK;
      the 6-inch square was already right before adjusting because the monitor is ~96 px/in, so calibration accuracy is
      **not** really tested — the projector run is still pending). UI note for 1.7: the Grid panel is easy to miss
      below the map list.

**Part 1 — fog raster, renderer, engine, DM tools** (`792bf49`, `[skip ci]`)
- [x] Core `fog/raster.ts`: deterministic sparse raster (0.5 mm pixels, 256 px = 128 mm tiles), all four shapes with
      1-px anti-aliased edges, incremental append, partial rebuild on undo, live stroke preview
- [x] Renderer `fog-layer.ts`: fog in `#world` above the grid (warped with the map), opaque black for players,
      semi-transparent navy for the DM; seam-free quads; brush/polygon outline overlay (DM)
- [x] Engine: "Auto-publish fog" sends only the fog of the published scene (other edits still wait for Publish)
- [x] DM: Fog panel (fog on/off, Pan/Brush/Rectangle/Circle/Polygon, Reveal/Hide, brush size, Hide all, Reveal all,
      Undo/Redo, auto-publish) + shortcuts (V B R C P, X, [ ], Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z)
- [x] Benchmark scene: fixed fog (rooms + corridors + re-fogged spots) and a 1-inch brush painting one point per frame;
      report gets a `fog` block
- [x] Unit tests: raster 18 (incl. save/load pixel-identical), engine fog 6, benchmark report

**Part 2 — e2e + default** (`bcd8404`, `[skip ci]`)
- [x] New scenes start with fog **off** (`createDefaultFog`), so an added map shows on the table at once
- [x] `tests/e2e/fog.spec.ts` (5 tests): opaque/see-through + publish rule; every tool, hide, undo/redo, hide/reveal
      all; auto-publish never sends a stroke while it is painted; **every fogged player pixel exactly black** (simulation,
      and through warp + rotation + mirror); benchmark e2e checks the fog block

**Part 3 — docs**
- [x] `docs/testing/M1.5-physical.md` (plain numbered steps)
- [x] Handoff updated
- [x] Fix: CI run 47476969715 failed one Linux e2e (`frame-rate.spec.ts`, also on retry): the page's frame clock ran at
      2.7 Hz, below the 4.5 Hz the test needs before it can judge a 3 Hz cap — CPU contention on the 2-core runner
      while the new fog e2e tests scanned full-screen screenshots in parallel (fog is off in that test's scene, the app
      does no extra per-frame work). Fix: the test measures again (up to 5×, 2 s apart) while the clock is too slow
      instead of failing. Windows e2e + build and vision were green.
- [x] CI green: run 47477477997 (Linux e2e 31/31, Windows e2e 29/29 + build, vision ✓, no flaky retries)
- [x] Tick 1.5 in the roadmap
- [x] The docs-only push after it (run 47477963870) still failed: Windows `frame-rate.spec.ts` "only the benchmark
      runs uncapped" (both attempts), plus two tests green only on retry (Windows GIF map: adding it took > 5 s;
      Linux 150 % fullscreen size). Cause: the benchmark now also paints fog every frame, which CI's *software*
      renderer draws ~2–3× slower (the fog raster itself is cheap: ~0.07 ms and ~1.3 tile uploads per frame), so the
      5 s e2e benchmark ended before the test's 2 s measurement started (log: `mode=map`), and the 4K software
      rendering starved tests running beside it. Fix: that test runs a 20 s benchmark and checks it measured during
      it; the frame-rate tests now run in their own Playwright project (`timing`) after all other tests, one at a
      time (`playwright.config.ts`; screenshot baselines keep their names via `snapshotPathTemplate`).
- [x] CI green: run 47478785777 (Linux e2e 31/31 incl. `timing` project, Windows e2e 29/29 + build, vision ✓, no
      retries). Final push (this devlog line) without `[skip ci]`

---

### Notes (step 1.5)

- Local: lint ✓, typecheck ✓, Vitest 249/249 ✓, Playwright e2e 31/31 ✓ (Linux, xvfb).
- **Pixel-identical save/load** (roadmap acceptance) is tested in `packages/core/src/fog/raster.test.ts`: a scene with
  80 busy operations → JSON text → `parseSceneDocument` → raster compared byte for byte. The raster uses only
  + − × ÷ √ (exactly rounded in IEEE 754), so it is the same on every machine. Storage itself is step 1.6; it only
  has to save the operation list (already in the scene schema).
- **Why a CPU raster:** byte-exact and unit-testable without a GPU (CI has none), and incremental: appending an
  operation only rasterises it; undo rebuilds only the tiles the removed operation touched, replaying every
  operation clipped to each tile (always equal to a fresh build — tested). A long brush stroke while painting costs
  only its new segments. Measured here: a 100-point 1.6-inch stroke ≈ 12 ms to rasterise from scratch; extending a
  stroke is well under 1 ms per point.
- **No seams:** each fog tile is its own quad with its own texture, plain quads cover untouched fog; all corners are
  multiples of 128 mm and every quad is batched (same CPU transform), so neighbours share bit-identical screen
  corners. The e2e tests check every pixel of the player output.
- **Players never see painting:** the player only gets fog through a payload (Publish or auto-publish). Auto-publish
  fires on *finished* operations (mouse up, shape closed, undo/redo, hide/reveal all), never mid-stroke. The DM's
  stroke preview lives only in the DM renderer (`setFogPreview`); it is dropped by itself when the engine's scene
  contains the operation's id, so the DM view doesn't flicker either.
- "60 fps while painting" can't be measured in CI (no GPU, software frame clock 5–10 Hz). It is part of the benchmark
  now (the brush paints every frame) → the DM's Aurora R8 run decides it (🔧).
- Auto-publish is not remembered between launches (off at every start, on purpose: a session choice).
- Undo/redo is the engine's global history: it undoes the last change of any kind (fog, grid, maps…), shown in the
  Fog panel for now; 1.7 may move it to the toolbar.

## Session — M1.5 results + benchmark fixes + Step 1.6 Campaign storage (2026-12-05)

Branch: `main`

**Part 1 — M1.5 physical results + two benchmark fixes** (pushed on its own, without `[skip ci]`)
- [x] Record the DM's M1.5 results in `docs/testing/M1.5-physical.md` (all fog checks OK on the monitor; projector
      step 30 not run) and the main-PC benchmark as `docs/testing/benchmarks/main-pc-2026-12-05-fog.json`
      (median 59.88 fps, 1 % low 30.03, 62 slow frames, 20 dropped video frames — numbers transcribed, raw file not attached)
- [x] **Hitch once per second** — cause (most likely; there is no GPU here to reproduce it): during the benchmark the DM
      window repainted its "Benchmark running… N s" counter once per second (`PlayerToolsPanel.tsx`, 500 ms interval).
      On Windows the DM window and the player output share one compositor/GPU process; in 1.3 the DM preview was drawing
      constantly (no frame cap yet) so the shared clock never changed, and since 1.4's frame cap the DM window is idle
      except for that one repaint per second — each one cost the player a frame (33 ms every ~60 frames). Ruled out by
      measurement/reading: fog brush + tile upload work (~0.3 ms/frame, no tile is created or destroyed while painting —
      new unit tests), Pixi's GC systems (every 10–30 s), the video loop (8 s) and keyframes (2 s), the display watchdog
      (also in 1.3, which had 0 slow frames), autosave (doesn't exist yet). Fix: the DM window shows a static
      "Benchmark running (about 60 s)…" and nothing in it changes while the benchmark runs; the player only writes its
      test-hook attributes when they change.
- [x] **Benchmark capped at the refresh** — cause: the benchmark timed `requestAnimationFrame`, which is always paced by
      a display's vsync. In 1.3 that clock happened to run at the 240 Hz main monitor's rate (238 fps — never truly
      uncapped); now it ran at the ~60 Hz player display. Fix: `runUncappedLoop` (`packages/renderer/src/benchmark-loop.ts`)
      draws frames back to back via `TableRenderer.drawNowAndWait()` (render + 1-pixel read-back = wait for the GPU),
      hopping through a `MessageChannel` between frames, never an animation frame. The paced loop is paused meanwhile.
      Normal use is unchanged (capped by `FramePacer`). Report: new `pacing` field; `frames.hitches` (`findHitches`) and a
      verdict note when slow frames repeat regularly.
- [x] Tests: `benchmark-loop.test.ts` (2 ms frames → ~500 fps, no rAF used), `findHitches` (the M1.5 pattern is flagged,
      random slow frames are not), report note, `benchmark-scene.test.ts` (brush cost per frame has no periodic spike,
      no tile allocation), e2e `frame-rate.spec.ts`: player rAF slowed to 1 Hz → benchmark still > 1.5 fps (6.2 here);
      **the DM window has zero DOM mutations and zero preview frames for 3 s mid-benchmark** (catches the hitch source)
- [x] Local: lint ✓, typecheck ✓, Vitest 256/256 ✓, Playwright e2e 32/32 ✓
- [x] CI run 47483444938 green (Linux e2e 32/32, Windows 29 + build, vision ✓; benchmark with a 1 Hz frame clock:
      6.4 fps Linux / 7.1 fps Windows in software rendering). One Windows retry: the new e2e's 8 s benchmark ended
      before its 3 s DM-window watch did (video load was slow) → the test now runs a 20 s benchmark

---

## Handoff (for the next session)

**State:** Step **1.5 done** (manual fog of war). All work on `main`. Next is **1.6 Campaign storage** (or 0.3 if the
DM asks). Do only the step the DM asks for.
🔧 Pending from the DM: `docs/testing/M1.5-physical.md` (fog on the TV, later the projector, plus the benchmark with
fog); `docs/testing/M1.4-physical.md` **on the projector** (the TV run passed but the monitor is ~96 px/in, so
calibration accuracy is untested; acceptance 12 squares = 12 in ± 1 mm); the **Aurora R8 benchmark** (1.3 fps target
and now 1.5 "60 fps while painting" are unverified until then; main PC: 238.1 fps median before fog was added).
**UI note for 1.7:** the DM found the Grid panel easy to miss below the map list; the Fog panel now sits at the top
of the sidebar. Plan the panel layout with that in mind.

**DM's hardware:** see CLAUDE.md / ARCHITECTURE §8.0 (budget projector, existing webcam; targets on the
Aurora R8 / RTX 2060).

**Rendering loop (don't regress):** `TableRenderer` draws only through `FramePacer` (`frame-pacer.ts`): capped at
the display refresh, idle when nothing changes, uncapped only for the benchmark (`setMaxFps(null)`). Anything that
changes what's on screen must call `invalidate()` (setScene/setView/resize/overlay/grid/fog already do); animated media
set `animating`. Don't restart Pixi's app ticker. `onFrame` reports drawn frames (`data-renders` in tests).

**Fullscreen player window (unchanged, don't regress):** `player-window-options.ts` — frameless, `thickFrame` on,
**`resizable: true`**; safety net `output-fit.ts`. See the 1.2/1.3 notes above.

**What 1.5 built (what 1.6+ builds on):**
- Fog model unchanged (`schema/fog.ts`: `enabled`, `initial`, ordered `operations` of rect/circle/polygon/stroke in
  table-mm; commands `fog.addOperation/removeOperation/reset/replace/setEnabled`). `createDefaultFog()` is now
  **enabled: false**. **1.6 storage only needs to save the scene JSON** — the raster is rebuilt from it, identically.
  A long campaign could accumulate many strokes; if load time grows, compact with a raster snapshot (new schema
  version) — not needed yet.
- `packages/core/src/fog/raster.ts`: `FogRaster` (`setFog` → changed tile keys, `setPreview`, `tile`, `valueAt`),
  `rasterizeFog`, `fogRastersEqual`, constants `FOG_PX_MM` 0.5 / `FOG_TILE_PX` 256 / `FOG_TILE_MM` 128. Pixel value =
  fog density (255 fogged). Dynamic fog (2.4) can combine its visibility mask with this raster (e.g. explored memory
  as another raster with the same tiling).
- `packages/renderer`: `RenderScene.fog` (required), `TableRendererOptions.fogStyle` (`PLAYER_FOG_STYLE` default,
  `DM_FOG_STYLE`), `setFogPreview(op)`, `fogAt(p)`, `setToolOverlay({circles, lines})`, `stats().fogTiles`.
  `fog-layer.ts` explains the seam-free quad layout — keep corners on the 128 mm lattice and quads batched.
- Engine: `setAutoPublishFog(on)`, `EngineSnapshot.autoPublishFog`; `#publishFog()` replaces only the published
  scene's fog in the last payload (still schema-validated), then recomputes `hasUnpublishedChanges`.
- DM: `FogPanel.tsx` (tool state `FogTool` lives in `App.tsx`, not in the scene), painting in `MapViewport.tsx`
  (left button draws with a fog tool; middle/right pans), shortcuts in `App.tsx` (ignored while typing in a box or
  while the calibration wizard is open). Benchmark fog + live brush: `player/main.ts` (`benchmarkFog`, `benchmarkBrush`).

**Known limitations:** fog edges are crisp (1 fog pixel = 0.5 mm anti-aliasing; no soft/feathered brush); fog is
forgotten on quit like maps (1.6); undo is global (not fog-only); no "show the players' view" toggle in the DM
window (the DM sees fog semi-transparent always); the grid origin still can't be moved; with a projector mounted
upside down the wizard's miniature is upside down; lens distortion isn't corrected. Calibration accuracy and fog
painting fps on real hardware are **unverified until the DM's physical checks** (only simulated here). The stray
remote branch `debug-dpi-probe` (temporary CI probe) could not be deleted from this session's proxy.

**Things to know (unchanged):** DM tests only the CI artifact `TabletopEngine-Windows` (unsigned portable exe).
Electron as root needs `--no-sandbox` (e2e adds it). TS pinned ~6.0; zod v4. `PROTOCOL_VERSION` bump both sides.
Prettier ignores `*.md`/`docs/`. CI has no GPU — no fps acceptance from CI; its software frame clock can be as slow
as ~5 Hz, so frame-rate e2e tests use very low caps. Checkboxes driven by IPC state must show a click at once
(Playwright's `check()` fails otherwise — see `PlayerDisplayPanel.tsx`, `FogPanel.tsx`).
