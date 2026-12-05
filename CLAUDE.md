# CLAUDE.md — Tabletop Engine

Physical–digital D&D table: an overhead projector shows battle maps on a real
table with painted miniatures and terrain; an overhead camera tracks the minis;
the DM controls everything from a separate monitor.
Requirements: `docs/SPEC.md`. Plan and progress: `docs/ROADMAP.md`.

**Target platform: the table computer runs Windows (10/11, x64).** Everything
must work there: display selection, fullscreen player window, camera access,
the bundled vision service and the installer. Development and CI also run on
Linux, but Windows is the platform that ships.

**DM's hardware (ARCHITECTURE §8.0 "Minimal setup"):** a ~$100 budget
projector pointing down from a tripod or arm, the DM's existing webcam and
existing table, printed markers (IR only if the hardware spike says so).
**Never plan anything that needs extra hardware**; the rest of §8 is optional
upgrades. Expect a dim, low-contrast (LCD) image of 720p–1080p native: masks
dim minis rather than black them out, and the projector's own keystone stays
off (the app's output warp corrects perspective).

**Performance targets are met on the weaker PC:** Alienware Aurora R8
(Intel i7, RTX 2060 6 GB, 16 GB RAM, Windows 11) — the minimum target and
likely dedicated table PC. The DM's main PC (Ryzen 7 7700X, RX 7800 XT 16 GB,
32 GB) is used for testing now; passing there doesn't count. The RTX 2060 has
no AV1 hardware decode → the app warns when an AV1 video map is imported.

**The DM is not a programmer and installs no dev tools.** All testing on the
table PC happens with the Windows build that CI produces (see Commands → CI).
Never ask the DM to run `pnpm`, `uv`, `git` or a terminal.

**Session log:** `docs/DEVLOG.md` holds a running checklist and a handoff
section for the next session. Read it at the start, keep it updated as you go.

## Working rules (non-negotiable)

1. **One roadmap step per session.** Read `docs/ROADMAP.md`, do the step asked
   for, then stop. Don't start the next step unasked.
2. **No placeholders presented as features.** If something isn't implemented,
   it doesn't appear in the UI. No dead buttons, no "TODO" handlers behind real controls.
3. **A step is done only when its acceptance check passes.** Run the tests and
   paste the results in your summary. Tick the box in ROADMAP.md only then.
4. **Simulation ≠ hardware.** Results from simulated/recorded camera input are
   labelled "simulated". Never claim tracking, masking or calibration is
   accurate until the DM has tested it physically (🔧 steps).
5. **End every step with:** what changed, test results, known limitations, and
   a short "how to test this yourself" for anything visual or physical.
6. Fix critical bugs before moving on. Small commits, conventional messages.

## Architecture invariants

- **Canonical coordinates = table plane in millimetres.** Maps, grid, fog,
  walls, tokens, lights and tracking all live in table-mm. Only the renderer
  converts table-mm → screen/projector pixels via the active calibration.
- **The engine (Electron main process + workers) owns scene state.** The DM UI
  sends commands; the engine applies them (undo/redo) and broadcasts.
- **The player window only ever receives the published, filtered view.**
  DM notes, hidden tokens, HP, unpublished edits and walls-as-data never cross
  to it. Visibility is computed engine-side. The one exception is preload
  hints: file ids of maps that would be published, nothing else (ADR-0013).
- **Computer vision runs in a separate Python process** (`services/vision`)
  and talks over a local WebSocket using `packages/protocol` schemas. It must
  never block rendering; the app must work fully with it stopped.
- **Projection masking is the last render layer.** It never changes fog,
  lighting, visibility or token positions.
- `packages/core` is pure TypeScript (no DOM, no Pixi, no Electron) so it's fully unit-testable.
- Everything runs offline. No cloud services.

## Layout

```
apps/desktop/          Electron: main (engine, windows, IPC, storage), preload, dm/ (React), player/
packages/core/         schemas, commands/undo, grid math, geometry, visibility
packages/renderer/     PixiJS v8 layers: map, grid, fog, lighting, fx, tokens, indicators, mask
packages/protocol/     app ↔ vision-service message types
services/vision/       Python: capture, calibration, tracking, mask geometry, simulated camera
tests/e2e/             Playwright (Electron) incl. screenshot baselines
fixtures/              sample maps, recorded camera clips
docs/                  SPEC, ROADMAP, ARCHITECTURE, adr/, testing/
```

## Commands

Setup (developers / Claude only — the DM never runs these): Node 22+, pnpm 10
(`corepack enable`), uv. Then `pnpm install` at the root and `uv sync` in
`services/vision`. Electron downloads its own binary on first launch.

| What | Command (repo root unless noted) |
| --- | --- |
| Run the app in dev mode (DM window) | `pnpm dev` |
| Build the app (→ `apps/desktop/out/`) | `pnpm build` |
| Lint (ESLint + Prettier check) | `pnpm lint` |
| Auto-format + fix lint | `pnpm format` |
| Typecheck all packages | `pnpm typecheck` |
| Unit tests (Vitest) | `pnpm test` |
| E2E tests (Playwright, Electron) — needs `pnpm build` first | `pnpm test:e2e` (on headless Linux: `xvfb-run -a pnpm test:e2e`) |
| Windows app (portable `.exe` → `apps/desktop/dist/`) — run on Windows | `pnpm dist:win` |
| Vision service lint | `uv run ruff check && uv run ruff format --check` (in `services/vision`) |
| Vision service tests | `uv run pytest` (in `services/vision`) |

**CI** (`.github/workflows/ci.yml`) runs on every push except commits whose
message contains `[skip ci]`: lint, typecheck, Vitest and Playwright on Linux;
ruff + pytest for the vision service; Playwright on Windows; then packages the
Windows app and uploads it as the build artifact **TabletopEngine-Windows**
(kept 30 days). That artifact is what the DM tests on the table PC. Check runs
with `gh run list` / `gh run view <id> --log-failed`.
