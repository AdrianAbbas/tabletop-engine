# Dev log

Running log of Claude Code sessions. Each session updates its checklist as it
works and rewrites the **Handoff** section at the end of the file before stopping.

---

## Session — Step 0.1 Scaffold the monorepo (2026-12-01)

Branch: `step-0.1-scaffold`

- [x] Move `SPEC.md` and `ROADMAP.md` into `docs/` (they were at the repo root)
- [x] Record target OS (Windows) in `CLAUDE.md`
- [x] Create this dev log
- [ ] pnpm workspace: `apps/desktop`, `packages/core`, `packages/renderer`, `packages/protocol`
- [ ] Electron + Vite + React + TypeScript DM window (empty)
- [ ] Vitest unit tests
- [ ] Playwright (Electron mode) e2e test: DM window opens
- [ ] Python `services/vision` with uv + pytest
- [ ] Lint: ESLint + Prettier (TS), Ruff (Python)
- [ ] GitHub Actions: lint + all tests on every push; Windows app build uploaded as artifact
- [ ] Fill in `CLAUDE.md` → Commands
- [ ] CI green on GitHub
- [ ] Tick 0.1 in `docs/ROADMAP.md`

---

## Handoff (for the next session)

_In progress — step 0.1 not finished yet._
