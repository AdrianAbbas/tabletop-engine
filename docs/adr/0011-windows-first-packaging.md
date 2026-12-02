# ADR-0011 — Windows-first packaging; the CI artifact is the only thing the DM installs

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Decision

- Every push (without `[skip ci]`) builds a Windows x64 portable `.exe` on `windows-latest` and uploads it as `TabletopEngine-Windows` (in place since 0.1).
- Step 6.3 switches to an NSIS installer that bundles the frozen vision service, creates a Start-menu entry and keeps user data on upgrade.
- The build is unsigned until 6.3 (SmartScreen warning documented for the DM). Code-signing certificate cost is listed in the hardware/costs section as optional.
- Linux CI runs the full test suite; Windows CI runs Playwright e2e plus packaging, so Windows-specific breakage is caught on every push.

## Consequences

- The DM never runs developer tools (CLAUDE.md rule).
- Hardware-dependent features (multiple displays, cameras) cannot be tested in CI; they get 🔧 checklists in `docs/testing/`.
