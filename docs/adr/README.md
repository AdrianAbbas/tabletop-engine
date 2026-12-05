# Architecture Decision Records

Each file records one significant decision: the context, what we chose, what
we rejected and why, and the consequences. ADRs are not rewritten when a
decision changes — a new ADR supersedes the old one and the old one's status is
updated to point at it.

Status values: **Proposed**, **Accepted**,
**Superseded by ADR-NNNN**.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-electron-typescript-desktop-shell.md) | Electron + TypeScript + React as the desktop shell | Accepted |
| [0002](0002-pixijs-webgl-renderer.md) | PixiJS v8 (WebGL2, WebGPU later) as the 2D renderer | Accepted |
| [0003](0003-engine-owns-state-command-pattern.md) | Engine in the main process owns state; commands + undo; filtered publish to the player window | Accepted |
| [0004](0004-table-millimetre-coordinates.md) | Canonical coordinates are table-plane millimetres | Accepted |
| [0005](0005-python-vision-service.md) | Computer vision in a separate Python/OpenCV process over a localhost WebSocket | Accepted |
| [0006](0006-pluggable-tracking-markers-first.md) | Pluggable tracking; fiducial markers first, IR as a hardware-spike-gated option | Accepted |
| [0007](0007-calibration-and-height-aware-masking.md) | Calibration chain and height-aware masking as the last render layer | Accepted |
| [0008](0008-campaign-folder-json-storage.md) | Campaigns stored as a folder of versioned JSON + assets | Accepted |
| [0009](0009-visibility-and-lighting-pipeline.md) | Visibility on the CPU in a worker, lighting on the GPU, kept separate | Accepted |
| [0010](0010-audio-in-dedicated-hidden-window.md) | Audio via Web Audio in a dedicated hidden window | Accepted |
| [0011](0011-windows-first-packaging.md) | Windows-first packaging; CI artifact is the only thing the DM installs | Accepted |
| [0012](0012-third-party-code-licensing-policy.md) | Third-party code policy: permissive = reuse, copyleft/none = study only | Accepted |
| [0013](0013-player-preload-hints.md) | Preload hints (file ids of visible maps only) to the player window | Accepted |
