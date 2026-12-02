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
- [ ] `docs/ARCHITECTURE.md`: feasibility, stack, architecture, repo structure, milestone plan + acceptance, risks
- [ ] `docs/adr/` — ADRs for the key decisions
- [ ] Hardware list with current CAD prices (Ontario-shipping retailers, links)
- [ ] Open-source VTT survey with licenses verified from each LICENSE file
- [ ] `docs/testing/hardware-spike.md` — plain-English weekend camera test guide
- [ ] Final push without `[skip ci]`; CI green
- [ ] Handoff updated. **0.2 stays unticked in the roadmap until the DM approves the doc.**

---

## Handoff (for the next session)

**State:** Step 0.1 done and ticked. Work is on branch `step-0.1-scaffold`
(not yet merged into `main`). CI is green on it.

**Next step:** 0.2 — Architecture document (`docs/ARCHITECTURE.md` + `docs/adr/`).
Do not start it unless asked.

**Things to know:**
- Target OS is Windows. The DM tests only the CI artifact `TabletopEngine-Windows`
  (portable `.exe`, unsigned — SmartScreen shows "Windows protected your PC" → More info → Run anyway).
- Electron 45 fetches its binary lazily on first launch; nothing to approve in pnpm.
- TypeScript pinned to ~6.0 until typescript-eslint supports TS 7.
- Running Electron as root (cloud containers) needs `--no-sandbox`; the e2e test
  adds it on Linux, and `electron-vite dev --noSandbox` works for dev.
- `packages/protocol` and `services/vision` each test that their `PROTOCOL_VERSION`
  matches the other's; bump both together.
- The PixiJS bundle isn't loaded by the DM window yet (renderer layers start at 1.3).
