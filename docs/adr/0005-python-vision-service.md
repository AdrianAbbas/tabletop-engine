# ADR-0005 — Computer vision in a separate Python/OpenCV process

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Context

Tracking needs camera capture with manual exposure/focus control, lens
calibration, ArUco/AprilTag detection, structured-light calibration, filtering
and later ML segmentation and depth cameras. It must never stall the 60 fps
renderer and the app must work fully with it stopped.

## Decision

A separate **Python 3.12 process** (`services/vision`) using OpenCV
(opencv-contrib for ArUco/ChArUco/structured light), NumPy, and later
ONNX Runtime for ML models. It talks to the engine over a **localhost-only
WebSocket** using versioned JSON messages defined in `packages/protocol`
(mirrored as Python dataclasses/pydantic; both sides test `PROTOCOL_VERSION`).

- The engine starts, monitors (heartbeat) and restarts the service; if it dies, tracked tokens freeze at last known positions with a "tracking lost" state and manual control continues.
- Camera frames never cross to the app at full rate; diagnostics get a downscaled JPEG preview stream (~5–10 fps) on request.
- On Windows the service is shipped frozen (PyInstaller "onedir", decided finally in step 6.3) inside the app's resources — the DM installs no Python.
- A **simulated camera** source (synthetic renders + replay of recorded clips in `fixtures/recordings/`) gives repeatable tests; results from it are labelled *simulated*.

## Alternatives considered

| Option | Why rejected |
| --- | --- |
| OpenCV.js / WASM in a renderer worker | No reliable camera exposure/white-balance/focus control through `getUserMedia` on Windows; WASM OpenCV lacks parts of contrib (structured light); ML via ONNX Runtime Web is possible but slower; harder to plug in depth-camera SDKs (Intel RealSense, Orbbec) which have Python bindings. |
| Native C++ addon in Node | Fast but crashes take down the engine; Windows build toolchain on every change; slower iteration. |
| Rust service | Good fit technically, but the CV/ML ecosystem (and examples for procam calibration) is overwhelmingly Python/C++. |
| gRPC / ZeroMQ instead of WebSocket | Extra dependencies with no benefit at our message rates (≤ 60 msg/s, small payloads). |

## Consequences

- Two runtimes to package and test (already in CI since 0.1).
- Windows Defender/SmartScreen may flag an unsigned frozen Python exe; code signing is a 6.3 concern.
- Latency budget includes one localhost hop (< 1 ms).
