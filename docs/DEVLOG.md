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
- [ ] DM UI: grid settings, calibration panel + wizard, map size in grid squares
- [ ] E2E tests, `docs/testing/M1.4-physical.md`
- [ ] Final push without `[skip ci]`; CI green; tick 1.4

---

## Handoff (for the next session)

**State:** Step **1.3 done** (map rendering), plus the fullscreen-size fix from the DM's M1.2 check. All work on
`main`. Next is **1.4 Grid + physical calibration** (or 0.3 if the DM asks). Do only the step the DM asks for.
🔧 Pending: the DM runs `docs/testing/M1.3-physical.md` (includes re-checking the fullscreen fix at different
Windows scales and the benchmark on both PCs) and sends the two `benchmark-*.json` files; record them there.
The 1.3 fps acceptance (≥ 58 fps median on the Aurora R8) is only met once that benchmark file says so.

**DM's hardware:** see CLAUDE.md / ARCHITECTURE §8.0 (budget projector, existing webcam; targets on the
Aurora R8 / RTX 2060).

**Fullscreen player window (don't regress):** `player-window-options.ts` — frameless, `thickFrame` on (real
Windows fullscreen = the monitor's exact physical rect at any scale; without it Electron fakes fullscreen with
DIP bounds) and **`resizable: true`** (`resizable: false` makes Electron pin min/max size, inflated on Windows by
the 7 px invisible borders → 1934 × 1087). Safety net: the player page reports its measured device-pixel size
(`player:measured`), `DisplayManager` + `output-fit.ts` refit/cover on mismatch (max 4 attempts), the test pattern
and DM panel show display vs canvas size (red on mismatch). `shared/output-size.ts` accepts the two neighbouring
whole pixels when DIP × scale isn't whole. Chromium's `--force-device-scale-factor` is bogus on Windows (double
scaling) — only use it on Linux.

**What 1.3 built (what 1.4 builds on):**
- `packages/renderer`: `TableRenderer.create({container, width, height, resolution, assetUrl, onMapError})`,
  `setScene(RenderScene | null)` (= published scene shape: background colour, layers, maps, grid),
  `setView({centerMm, pxPerMm, rotationDeg})`, `resize()`, `setShowGrid()`, `stats()`, `gpuDescription()`.
  World container = table-mm; layers background/map/foreground; grid Graphics above the maps (square only, drawn
  only when `showGrid` — 1.4 adds grid display/settings and should switch it on from the scene's grid).
  `view.ts` (pure maths, `UNCALIBRATED_PX_PER_MM` = 96 px/in — 1.4 replaces with calibration and adds the output
  warp/mirror as the last step), `video-loop.ts` (`SeamlessLoop`), `frame-stats.ts`, `media.ts`.
  Needs `import 'pixi.js/unsafe-eval'` (our CSP forbids eval) — already in `table-renderer.ts`.
- Table area = player display's DIP size at 96 px/in, centred on (0, 0) (`DisplayManager.tableMm()`, default
  1920 × 1080 if no display). Fullscreen player view = `DEFAULT_VIEW`; simulation fits the table area into the window.
  New maps are sized "contain" into the table area.
- Assets: `main/asset-store.ts` (session folder, random names so the payload never carries DM file names; range
  requests; `builtin` host for the benchmark video). **1.6 must move this into the campaign's `assets/` folder.**
  Map names (= original file names) stay DM-only.
- Video maps: `loop: true` on import; two `<video>` copies alternate (no seek on screen). GIFs decode all frames
  up front (`GifSource`) — very large GIF maps use a lot of memory.
- `main/video-codec.ts`: AV1/H.264/HEVC/VP9/VP8 detection; `AV1_WARNING` text.
- Benchmark: `main/benchmark.ts` (report + save), player `runBenchmark()`; DM preview pauses while it runs. Fog
  joins the benchmark scene in 1.5 (roadmap says video + grid + fog).
- DM UI: `dm/App.tsx` + `ScenePanel`, `MapViewport` (DM camera only, never published), `PlayerToolsPanel`,
  `PlayerDisplayPanel`. The e2e test `dm-window.spec.ts` lists every control by name — update it when adding one.
- Resources shipped next to the exe (`electron-builder.yml` `extraResources`): `resources/samples/`,
  `resources/benchmark/benchmark-4k.mp4` (5.6 MB). Regenerate all media with `scripts/make-media.sh`.
- E2E hooks (ignored when packaged): `TABLETOP_E2E_ALLOW_DM_DISPLAY`, `TABLETOP_E2E_BENCHMARK_MS`,
  `TABLETOP_E2E_BENCHMARK_DIR`. Map file dialog is mocked in tests via `dialog.showOpenDialog`.
  Screenshot baselines exist for Linux only (`maps.spec.ts-snapshots/`); every platform also checks pixel colours.

**Known limitations:** maps aren't real size yet (1.4); no grid on normal maps yet (1.4); imports are forgotten on
quit (1.6); GIF memory as above; fullscreen size on real mixed-scale multi-monitor setups only verified by the
unit tests until the DM's M1.3 check; the fps target is unverified until the DM's Aurora R8 benchmark.
The stray remote branch `debug-dpi-probe` (temporary CI probe) could not be deleted from this session's proxy.

**Things to know (unchanged):** DM tests only the CI artifact `TabletopEngine-Windows` (unsigned portable exe).
Electron as root needs `--no-sandbox` (e2e adds it). TS pinned ~6.0; zod v4. `PROTOCOL_VERSION` bump both sides.
Prettier ignores `*.md`/`docs/`. CI has no GPU — no fps acceptance from CI.
