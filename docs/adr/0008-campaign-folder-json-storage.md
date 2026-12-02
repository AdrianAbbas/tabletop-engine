# ADR-0008 — Campaigns stored as a folder of versioned JSON + assets

**Status:** Accepted · **Date:** 2026-12-02 (accepted 2026-12-02 with step 0.2)

## Decision

A campaign is a folder:

```
MyCampaign/
  campaign.json          # metadata, characters, scene index/folders, settings
  scenes/<id>.json       # one file per scene (walls, lights, tokens, notes, …)
  scenes/<id>.fog.png    # manual fog raster (lossless), if any
  assets/<sha256>.<ext>  # imported maps, video, audio, portraits (content-addressed, copied in)
  .autosave/             # rolling autosave journal for crash recovery
```

- Every JSON file carries `schemaVersion`; zod schemas in `packages/core` validate on load; forward migrations are pure functions with fixture tests.
- Writes are atomic (write temp → fsync → rename). Autosave every few seconds of idle after a change plus a command journal; recovery replays the journal (target ≤ 5 s loss).
- Export = zip of the folder; import validates and migrates.
- Calibration profiles and app settings live in the user's app-data folder, not in campaigns (they belong to the room, not the story).

## Alternatives considered

- *SQLite:* robust, but opaque to the DM, harder to diff/back up/share, and blobs (videos) don't belong in it anyway.
- *One big JSON file:* slow saves for large campaigns, larger corruption blast radius.

## Consequences

- The DM can copy a campaign folder to a USB stick as a backup.
- Large video assets are not duplicated across scenes (content addressing).
