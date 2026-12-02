# ADR-0010 — Audio via Web Audio in a dedicated hidden window

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Decision

Audio runs in its own hidden Electron `BrowserWindow` using the Web Audio API
(gain nodes per layer: music, ambience, combat, SFX; crossfades via gain ramps;
looping via `AudioBufferSourceNode` for short loops and `<audio>` media
elements for long tracks). It is controlled by engine commands, so it keeps
playing if the DM or player window reloads, and it is independent of the
projector output (spec §12). Output device selection uses `setSinkId`.

## Alternatives considered

- *Audio in the DM window:* a UI reload or crash would stop the music.
- *Audio in the main process (native addon, e.g. miniaudio):* more control and multi-device routing, but native build complexity; revisit only if spatial/multi-speaker output (spec "eventually") demands it.
- *Howler.js:* convenient wrapper over Web Audio (MIT); may be used inside this window, decision deferred to 4.5.
