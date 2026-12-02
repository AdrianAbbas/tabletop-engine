# ADR-0001 — Electron + TypeScript + React as the desktop shell

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

The app needs two independent windows on two displays (DM monitor + projector/TV),
borderless fullscreen on a display chosen by ID, GPU-accelerated 2D rendering
at 60 fps, hardware video decoding for animated maps (MP4/WebM incl. 4K loops),
audio, local file access, and a polished, themeable UI. The table PC runs
Windows 10/11 x64. The developer is an AI coding agent working in Linux
containers; the DM installs nothing but the built app. Step 0.1 already
scaffolded Electron 45 + Vite + React 19 + TypeScript and the Windows build
was confirmed to open.

## Decision

Electron (Chromium + Node) with TypeScript everywhere, React for the DM UI,
Vite via electron-vite for builds, electron-builder for Windows packaging.

## Alternatives considered

| Option | Why rejected |
| --- | --- |
| **Tauri 2** (Rust + system WebView) | On Windows the WebView is WebView2 (Chromium), so rendering would be similar, but: multi-window fullscreen-on-a-given-monitor and video codec support depend on the system WebView version; Rust backend raises the cost of every engine change; Linux WebKitGTK (used in CI/dev) behaves differently from WebView2, so Linux e2e tests would not represent Windows. Smaller installer is not a priority for a single-PC install. |
| **Qt 6 / QML (C++ or PySide)** | Excellent native performance and multi-screen support, but the fantasy-themed, highly custom UI, particle/shader FX and video-as-texture pipeline would all be hand-built; Python/PySide distribution on Windows is fiddly; LGPL obligations with static linking. Testing tooling (Playwright-style screenshot tests) is weaker. |
| **Godot 4 / Unity** | Strong renderers and particles, but app-style UI (inspectors, libraries, mixers, keyboard remapping) is laborious; Unity licence terms change; Godot's multi-window + per-monitor fullscreen works but video playback is limited (Theora only in Godot core — no MP4/WebM H.264/VP9 without plugins), which fails the map-format requirement. |
| **Native C++/Rust + wgpu/Skia** | Best possible performance, highest cost and slowest iteration; no off-the-shelf UI toolkit with the required polish. |
| **Plain browser app (PWA)** | Cannot reliably open a borderless fullscreen window on a chosen second display without user gestures, cannot spawn the vision process, file-system access is limited. |

## Consequences

- One language (TypeScript) for engine, UI, renderer and protocol types; Python only for vision.
- Chromium's hardware video decode (H.264, VP9, AV1; HEVC where the GPU/driver supports it) and WebGL2/WebGPU come for free.
- Memory footprint ~300–500 MB is acceptable on a dedicated table PC.
- Electron major versions must be kept current for security (we load only local content, no remote URLs).
- Playwright can drive the real Electron app in CI on Linux and Windows (already done in 0.1).
