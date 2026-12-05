/**
 * Types shared by the main process, the preloads and the renderers.
 * Type-only on purpose: preloads run sandboxed and must not share code chunks.
 */
import type { CampaignState, OutputGeometry, PlayerPayload } from '@tabletop/core';
import type { CalibrationOverlay } from '@tabletop/renderer';

/** What the DM window sees of the engine. */
/** One scene in the library list (the DM window gets only the edited scene in full). */
export interface SceneSummary {
  id: string;
  name: string;
  folderId: string | null;
  maps: number;
}

/** A map file to load ahead of time: its content-addressed asset id and loop setting only. */
export interface PreloadMedia {
  asset: string;
  loop: boolean;
}

export interface EngineSnapshot {
  /** The campaign; `scenes` holds only the scene being edited (`campaign.activeSceneId`). */
  state: CampaignState;
  /** Every scene, in library order. */
  library: SceneSummary[];
  /** The scene the players see (last published), if any. */
  publishedSceneId: string | null;
  /** Visible maps of the scenes just before and after the edited one (DM preview preloads them). */
  neighbourMedia: PreloadMedia[];
  canUndo: boolean;
  canRedo: boolean;
  /** True when the working state differs from what the players last received. */
  hasUnpublishedChanges: boolean;
  /** Revision of the last payload sent to the players. */
  publishedRevision: number;
  /** Live play: fog changes are sent to the players at once (everything else still needs Publish). */
  autoPublishFog: boolean;
}

/** A connected display as listed in the DM window. */
export interface DisplayOption {
  id: number;
  /** Name reported by the OS (e.g. "BenQ TH575"), or "Display N" if it reports none. */
  name: string;
  /** Native resolution in physical pixels. */
  widthPx: number;
  heightPx: number;
  scaleFactor: number;
  primary: boolean;
  /** The DM window is on this display, so the player window may not cover it. */
  hasDmWindow: boolean;
}

/** The display the DM picked, as remembered between launches. */
export interface SavedDisplay {
  id: number;
  name: string;
  widthPx: number;
  heightPx: number;
}

export type PlayerStatus =
  /** No display chosen and simulation off. */
  | { kind: 'off' }
  /** Borderless fullscreen on the chosen display. */
  | { kind: 'fullscreen'; display: DisplayOption }
  /** Chosen display is not connected; the player window is closed until it returns. */
  | { kind: 'waiting'; saved: SavedDisplay }
  /** Chosen display currently holds the DM window; refusing to cover it. */
  | { kind: 'blocked-dm-display'; display: DisplayOption }
  /** The player window was closed by hand; it stays closed until reopened. */
  | { kind: 'closed-by-user'; saved: SavedDisplay | null }
  /** Simulation: the player output in a normal resizable window. */
  | { kind: 'simulation' };

export interface DisplayPanelState {
  displays: DisplayOption[];
  selected: SavedDisplay | null;
  simulation: boolean;
  status: PlayerStatus;
  /** Fullscreen only: does the player window's drawable area exactly match the display? */
  output: OutputCheck | null;
  /** The player shows the setup test pattern instead of the map (DM toggle; not remembered). */
  testPattern: boolean;
  /** Size of the table area the player output covers, in mm (through the display's calibration). */
  tableMm: TableArea;
  /** Refresh rate of the display the DM window is on: the DM preview's frame cap. */
  dmRefreshHz: number;
  calibration: CalibrationPanelState;
}

/** A saved output calibration profile, as listed in the DM window. */
export interface CalibrationSummary {
  id: string;
  name: string;
  /** The display it was made on. */
  displayName: string | null;
  widthPx: number | null;
  heightPx: number | null;
  /** Device pixels per inch on the table. */
  pxPerInch: number;
  warped: boolean;
  mirror: boolean;
  rotationDeg: number;
}

export interface CalibrationPanelState {
  profiles: CalibrationSummary[];
  /** The profile in use on the chosen player display; null = not calibrated (96 px per inch). */
  activeId: string | null;
  /** What the fullscreen player output uses now (profile or default); null without a fullscreen display. */
  geometry: OutputGeometry | null;
  /** The calibration wizard is showing its patterns on the player output. */
  previewing: boolean;
}

/** While the wizard runs: the draft calibration and the pattern to show. */
export interface CalibrationPreview {
  geometry: OutputGeometry;
  overlay: CalibrationOverlay | null;
}

/**
 * The part of the table the player output covers, in table-mm, centred on
 * (0, 0). Until calibration (roadmap 1.4) it assumes 96 px per inch at the
 * display's Windows-scaled size; without a chosen display, a 1920 × 1080 one.
 */
export interface TableArea {
  width: number;
  height: number;
}

/** Shown by the player test pattern so the DM can tell which screen it is on. */
export type OutputInfo =
  | {
      mode: 'fullscreen';
      displayName: string;
      /** The display's real resolution in device pixels. */
      widthPx: number;
      heightPx: number;
      /** Size in DIP (Windows-scaled pixels) as Electron reports it. */
      dipWidth: number;
      dipHeight: number;
      /** Windows scale setting of that display (1.25 = 125 %). */
      scaleFactor: number;
      testPattern: boolean;
      tableMm: TableArea;
      /** The display's refresh rate: the player output never draws faster than this. */
      refreshHz: number;
      /** Table-mm → display pixels: the active calibration (or the wizard's draft, or 96 px/in). */
      geometry: OutputGeometry;
      /** Name of the calibration profile in use; null = not calibrated. */
      calibrationName: string | null;
      /** Calibration wizard pattern shown instead of the map. */
      overlay: CalibrationOverlay | null;
    }
  | { mode: 'simulation'; testPattern: boolean; tableMm: TableArea; refreshHz: number };

/** A map file copied into the session (see main/asset-store.ts). */
export interface MapImport {
  asset: string;
  /** URL both windows load it from. */
  url: string;
  fileName: string;
  media: 'image' | 'video';
  codec: string | null;
  /** E.g. the AV1 warning. The map is imported anyway. */
  warnings: string[];
}

export type SampleMap = 'image' | 'video';

/** Sent to the player to run the benchmark scene. */
export interface BenchmarkRequest {
  videoUrl: string;
  /** How long to measure, after a short warm-up. */
  durationMs: number;
  warmupMs: number;
}

/** What the player measured (the main process adds system info and saves it). */
export interface BenchmarkMeasurement {
  ok: boolean;
  error?: string;
  frameTimesMs: number[];
  video: {
    widthPx: number;
    heightPx: number;
    loops: number;
    maxLoopGapMs: number | null;
    frameMs: number | null;
    droppedFrames: number;
    totalFrames: number;
  } | null;
  /** The benchmark's fog: fixed operations plus a brush stroke painted live (one point per frame). */
  fog: { operations: number; tiles: number; brushPointsPainted: number } | null;
  output: {
    cssWidth: number;
    cssHeight: number;
    devicePixelRatio: number;
    widthPx: number;
    heightPx: number;
  };
  gpu: string | null;
  pixiVersion: string;
}

export interface BenchmarkOutcome {
  /** The saved results file. */
  file: string;
  fpsMedian: number;
  fps1Low: number;
  passed: boolean;
}

/** The player canvas's drawable size as measured by the player page, in device pixels. */
export interface MeasuredOutput {
  widthPx: number;
  heightPx: number;
  devicePixelRatio: number;
}

/** Fullscreen size check: expected = the display's real pixels, measured = the player canvas. */
export interface OutputCheck {
  expected: { widthPx: number; heightPx: number };
  measured: MeasuredOutput | null;
  /** null until the player page has reported its size. */
  ok: boolean | null;
}

/** The open campaign and the recent list (roadmap 1.6). */
export interface CampaignInfo {
  open: { name: string; dir: string } | null;
  /** Most recent first; `dir` is the campaign folder. */
  recent: { name: string; dir: string }[];
  /** Changes recovered from the journal when the campaign was opened (after a crash). */
  recovered: number;
  /** Problems found (and repaired) when the campaign was opened. */
  warnings: string[];
  /** Autosave: ok, or the last error (e.g. the disk is full). */
  save: { ok: true } | { ok: false; error: string };
  /** Where new campaigns go by default (Documents → Tabletop Engine → Campaigns). */
  campaignsRoot: string;
}

/** Result of an export: where it went, and map files that couldn't be found. */
export interface ExportResult {
  file: string;
  missingAssets: string[];
}

/** `window.tabletop` in the DM window. */
export interface DmApi {
  engine: {
    getSnapshot(): Promise<EngineSnapshot>;
    /** Validated in the main process; rejects with the validation/apply error. */
    execute(command: unknown): Promise<EngineSnapshot>;
    undo(): Promise<EngineSnapshot>;
    redo(): Promise<EngineSnapshot>;
    /** Sends the current working state (filtered) to the players. */
    publish(): Promise<EngineSnapshot>;
    /** Live play: send fog changes to the players without Publish. */
    setAutoPublishFog(on: boolean): Promise<EngineSnapshot>;
    onSnapshot(listener: (snapshot: EngineSnapshot) => void): () => void;
  };
  displays: {
    getState(): Promise<DisplayPanelState>;
    select(displayId: number | null): Promise<DisplayPanelState>;
    setSimulation(on: boolean): Promise<DisplayPanelState>;
    reopenPlayer(): Promise<DisplayPanelState>;
    setTestPattern(on: boolean): Promise<DisplayPanelState>;
    onState(listener: (state: DisplayPanelState) => void): () => void;
  };
  maps: {
    /** Opens a file picker; null if the DM cancelled. */
    importFile(): Promise<MapImport | null>;
    importSample(which: SampleMap): Promise<MapImport>;
  };
  campaign: {
    getInfo(): Promise<CampaignInfo>;
    onInfo(listener: (info: CampaignInfo) => void): () => void;
    /** New campaign named `name` in `parentDir` (null = the default campaigns folder). */
    create(name: string, parentDir: string | null): Promise<CampaignInfo>;
    /** Folder picker for "New campaign → Change…"; null if cancelled. */
    chooseParentFolder(): Promise<string | null>;
    /** Opens a campaign folder: a recent one by its folder, or (null) one picked in a dialog. */
    open(dir: string | null): Promise<CampaignInfo>;
    /** Save as .zip (asks where); null if cancelled. */
    exportZip(): Promise<ExportResult | null>;
    /** Opens a campaign .zip as a new campaign (asks which file). */
    importZip(): Promise<CampaignInfo | null>;
    exportScene(sceneId: string): Promise<ExportResult | null>;
    /** Adds a scene from a .zip to this campaign (asks which file); returns its id. */
    importScene(): Promise<string | null>;
    dismissRecovery(): Promise<CampaignInfo>;
  };
  benchmark: {
    /** Runs the 60 s benchmark scene on the player window and saves the results. */
    run(): Promise<BenchmarkOutcome>;
    showFile(file: string): Promise<void>;
  };
  calibration: {
    /** Shows the wizard's draft + pattern on the player output (null = stop). */
    preview(preview: CalibrationPreview | null): Promise<DisplayPanelState>;
    /** Saves the draft as a named profile for the chosen display and uses it. */
    save(name: string, geometry: OutputGeometry): Promise<DisplayPanelState>;
    /** Use a saved profile (or none) on the chosen display. */
    select(profileId: string | null): Promise<DisplayPanelState>;
    delete(profileId: string): Promise<DisplayPanelState>;
  };
}

/** `window.tabletopPlayer` in the player window: receive-only. */
export interface PlayerApi {
  onPayload(listener: (payload: PlayerPayload) => void): () => void;
  onOutputInfo(listener: (info: OutputInfo) => void): () => void;
  /** Reports the canvas's measured size so the main process can check the window fits the display. */
  reportMeasuredSize(size: MeasuredOutput): void;
  onBenchmark(listener: (request: BenchmarkRequest) => void): () => void;
  reportBenchmark(result: BenchmarkMeasurement): void;
  /** Map files to load ahead of time (the scene likely to be published next). */
  onPreload(listener: (media: PreloadMedia[]) => void): () => void;
}

/** IPC channel names. Preloads repeat them as literals checked against these types. */
export type DmInvokeChannel =
  | 'engine:getSnapshot'
  | 'engine:execute'
  | 'engine:undo'
  | 'engine:redo'
  | 'engine:publish'
  | 'engine:setAutoPublishFog'
  | 'displays:getState'
  | 'displays:select'
  | 'displays:setSimulation'
  | 'displays:reopenPlayer'
  | 'displays:setTestPattern'
  | 'maps:importFile'
  | 'maps:importSample'
  | 'benchmark:run'
  | 'benchmark:showFile'
  | 'calibration:preview'
  | 'calibration:save'
  | 'calibration:select'
  | 'calibration:delete'
  | 'campaign:getInfo'
  | 'campaign:create'
  | 'campaign:chooseParentFolder'
  | 'campaign:open'
  | 'campaign:exportZip'
  | 'campaign:importZip'
  | 'campaign:exportScene'
  | 'campaign:importScene'
  | 'campaign:dismissRecovery';
export type DmEventChannel = 'engine:snapshot' | 'displays:state' | 'campaign:info';
export type PlayerInvokeChannel = 'player:hello';
/** Player → main, fire-and-forget. Carries only the canvas size. */
export type PlayerSendChannel = 'player:measured' | 'player:benchmarkResult';
export type PlayerEventChannel =
  'player:payload' | 'player:outputInfo' | 'player:benchmark' | 'player:preload';

export interface PlayerHello {
  payload: PlayerPayload;
  outputInfo: OutputInfo | null;
  preload: PreloadMedia[];
}
