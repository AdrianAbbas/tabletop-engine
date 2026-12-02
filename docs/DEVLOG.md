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
- [ ] Part 3 — display manager: pick display (name + resolution), remembered; borderless fullscreen player; unplug/replug handling; simulation window
- [ ] Part 4 — DM window controls, player test pattern, e2e tests (payload over real IPC, simulation window)
- [ ] `docs/testing/M1.2-physical.md`
- [ ] Final push without `[skip ci]`; CI green
- [ ] Tick 1.2 in the roadmap; handoff updated

---

## Handoff (for the next session)

**State:** Step 0.2 **approved** by the DM and ticked. Step **1.1 done** (core scene model), CI green.
All work is on `main` (no feature branches). Next is **1.2 Engine + two windows** — or 0.3 (spike tool,
delivered inside the Windows app) if the DM asks for it first. Do only the step the DM asks for.

**DM's hardware (new, see ARCHITECTURE §8.0 and CLAUDE.md):** ~$100 budget projector pointing down from a
tripod/arm, existing webcam and table, printed markers. Never plan anything needing extra hardware.
Performance targets are met on the **Aurora R8 (RTX 2060 6 GB, 16 GB)**; the main PC (RX 7800 XT) is only for
testing. RTX 2060 has no AV1 decode → AV1 import warning is part of roadmap 1.3. Output warp + rear-projection
mirror is now part of 1.4; benchmark scene part of 1.3; 3.6 split into 3.6a/3.6b; 3.4 waits for the spike.

**Core model (`packages/core`) — what 1.2 builds on:**
- State = `CampaignState { campaign, scenes: Record<id, Scene> }`; everything in table-mm. Schemas are
  `strictObject` (unknown fields rejected) with `schemaVersion: 1`; load files via `parseSceneDocument` /
  `parseCampaignDocument` (runs `SCENE_MIGRATIONS` / `CAMPAIGN_MIGRATIONS`, refuses newer versions).
- Commands are plain serialisable objects (`CommandSchema`, zod-validated — safe to receive over IPC).
  `applyCommand(state, cmd)` never mutates; returns `{ state, inverse }`. `History` does execute/undo/redo
  (limit 500). `batch` = one undo step, all-or-nothing.
- Commands: `campaign.update`, `scene.create|delete|update|move|setActive`, `grid.update`, `layer.update`,
  `map.add|remove|update|move`, `fog.setEnabled|addOperation|removeOperation|reset|replace`, `batch`.
  Adding a command: add its schema in `commands/schema.ts`, a case in `commands/apply.ts`, and a round-trip
  test using `cmd({...})` in `commands.test.ts` — the coverage test fails otherwise.
- Fog is a vector operation list (reveal/hide rect/circle/polygon/brush-stroke) over an initial
  hidden/revealed state. Step 1.5 rasterises it; a later schema version may add a raster snapshot to
  compact long lists (needs a migration).
- `Scene.notes` is DM-only — 1.2's `publish()` must strip it (along with hidden tokens etc. later).
- Not in 1.1 by design: tokens, walls, lights (Milestone 2), calibration profiles (1.4), live poses (M3).
- `packages/core` has no DOM/Node lib types (`types: []`): no `structuredClone`/`crypto` there; ids are
  supplied by the caller. Tests use `clone()` from `src/test-fixtures.ts`.

**Things to know:**
- Target OS is Windows. The DM tests only the CI artifact `TabletopEngine-Windows`
  (portable `.exe`, unsigned — SmartScreen shows "Windows protected your PC" → More info → Run anyway).
- Electron 45 fetches its binary lazily on first launch; nothing to approve in pnpm.
- TypeScript pinned to ~6.0 until typescript-eslint supports TS 7. zod is v4 (`zod@^4.6`).
- Running Electron as root (cloud containers) needs `--no-sandbox`; the e2e test
  adds it on Linux, and `electron-vite dev --noSandbox` works for dev.
- `packages/protocol` and `services/vision` each test that their `PROTOCOL_VERSION`
  matches the other's; bump both together.
- Prettier ignores `*.md` and `docs/`, so doc-only commits can't break lint.
- CI has no GPU (SwiftShader): never use CI fps numbers as acceptance; see ARCHITECTURE §5/§7.
