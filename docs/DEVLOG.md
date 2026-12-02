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
- [ ] Pushed on its own; CI green

---

## Handoff (for the next session)

**State:** Step **1.2 done** (engine + two windows), ticked after green CI (run 46819249237). All work on
`main`. Next is **1.3 Map rendering** (or 0.3 if the DM asks). Do only the step the DM asks for.
🔧 Pending: the DM runs `docs/testing/M1.2-physical.md` with the projector/TV; record results there.

**DM's hardware:** see CLAUDE.md / ARCHITECTURE §8.0 (budget projector, existing webcam; targets on the
Aurora R8 / RTX 2060).

**What 1.2 built (what 1.3 builds on):**
- `packages/core/src/publish.ts`: `publish(state, revision) → PlayerPayload`. Allow-list copy of the active
  scene (id, background colour, grid, layers, visible maps on visible layers without names, fog), validated by
  the strict `PlayerPayloadSchema`. Stripped: scene name + notes, map names, hidden maps, maps on hidden layers,
  other scenes. `publish.test.ts` has `ALLOWED_PATHS` — a new payload field must be added there on purpose.
  **Milestone 2 tokens/walls/lights must go through this same filter** (hidden tokens, HP, walls-as-data stay out).
- `apps/desktop/src/main/engine.ts` (`Engine`, no Electron imports): owns `History`; `execute()` zod-validates
  untrusted commands from IPC; edits change the working state only; `publish()` sends to players. Each launch
  starts with an empty "Untitled campaign" (storage is 1.6).
- `apps/desktop/src/main/display-manager.ts` (`DisplayManager`, no Electron imports): display list (name +
  native resolution), selection saved in `<userData>/settings.json` (`settings.ts`, atomic write), statuses
  off/fullscreen/waiting/blocked-dm-display/closed-by-user/simulation. Unplug → window closed at once; replug
  → reopened after 500 ms settle; saved display matched by id, then by unique name + resolution; watchdog (1 s)
  and move/resize events close the window if it leaves its display. Simulation window wins over the display
  choice; closing it turns simulation off. `player-window.ts` is the Electron side (borderless, `setFullScreen`,
  `showInactive`, `backgroundThrottling: false`, no menu, DevTools off when packaged).
- IPC (`src/shared/api.ts` types; channels checked by sender): DM preload `window.tabletop` = `engine.*`
  (getSnapshot/execute/undo/redo/publish/onSnapshot) + `displays.*`; player preload `window.tabletopPlayer` =
  `onPayload` / `onOutputInfo` only (receive-only). Two preloads (`out/preload/dm.cjs`, `player.cjs`) — they must
  not share runtime code (sandboxed preloads can't load chunks); share types only.
- Renderer build: root `src`, pages `out/renderer/dm/` and `out/renderer/player/`.
- Player page (`src/player/`) currently draws only the **test pattern** (canvas 2D, 96 px "uncalibrated" inch
  grid, edge border, display name/resolution). It already receives and keeps the payload (`data-revision` on the
  canvas for tests). **1.3 replaces the test pattern with the PixiJS renderer drawing the payload.**
- The DM UI has no scene editing or Publish button yet (no dead buttons); e2e drives `window.tabletop.engine`.
- E2E: `tests/e2e/helpers.ts` launches with `TABLETOP_USER_DATA=<tmp dir>` (isolated settings). The payload
  test spies on `webContents.send` of the player window in the main process.

**Known limitations:** real multi-display/unplug behaviour unverified until the DM's 🔧 check; if Windows moves
the window onto the DM monitor before any event arrives, it can show there for a split second before closing
(only player content, never DM data). Map asset file names of *visible* maps are sent to the player (needed to load them).

**Things to know (unchanged):** DM tests only the CI artifact `TabletopEngine-Windows` (unsigned portable exe).
Electron as root needs `--no-sandbox` (e2e adds it). TS pinned ~6.0; zod v4. `PROTOCOL_VERSION` bump both sides.
Prettier ignores `*.md`/`docs/`. CI has no GPU — no fps acceptance from CI.
