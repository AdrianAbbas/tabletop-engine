/**
 * Types shared by the main process, the preloads and the renderers.
 * Type-only on purpose: preloads run sandboxed and must not share code chunks.
 */
import type { CampaignState, PlayerPayload } from '@tabletop/core';

/** What the DM window sees of the engine. */
export interface EngineSnapshot {
  state: CampaignState;
  canUndo: boolean;
  canRedo: boolean;
  /** True when the working state differs from what the players last received. */
  hasUnpublishedChanges: boolean;
  /** Revision of the last payload sent to the players. */
  publishedRevision: number;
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
    }
  | { mode: 'simulation' };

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
    onSnapshot(listener: (snapshot: EngineSnapshot) => void): () => void;
  };
  displays: {
    getState(): Promise<DisplayPanelState>;
    select(displayId: number | null): Promise<DisplayPanelState>;
    setSimulation(on: boolean): Promise<DisplayPanelState>;
    reopenPlayer(): Promise<DisplayPanelState>;
    onState(listener: (state: DisplayPanelState) => void): () => void;
  };
}

/** `window.tabletopPlayer` in the player window: receive-only. */
export interface PlayerApi {
  onPayload(listener: (payload: PlayerPayload) => void): () => void;
  onOutputInfo(listener: (info: OutputInfo) => void): () => void;
  /** Reports the canvas's measured size so the main process can check the window fits the display. */
  reportMeasuredSize(size: MeasuredOutput): void;
}

/** IPC channel names. Preloads repeat them as literals checked against these types. */
export type DmInvokeChannel =
  | 'engine:getSnapshot'
  | 'engine:execute'
  | 'engine:undo'
  | 'engine:redo'
  | 'engine:publish'
  | 'displays:getState'
  | 'displays:select'
  | 'displays:setSimulation'
  | 'displays:reopenPlayer';
export type DmEventChannel = 'engine:snapshot' | 'displays:state';
export type PlayerInvokeChannel = 'player:hello';
/** Player → main, fire-and-forget. Carries only the canvas size. */
export type PlayerSendChannel = 'player:measured';
export type PlayerEventChannel = 'player:payload' | 'player:outputInfo';

export interface PlayerHello {
  payload: PlayerPayload;
  outputInfo: OutputInfo | null;
}
