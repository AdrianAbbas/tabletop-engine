import {
  defaultOutputGeometry,
  isIdentityWarp,
  tableAreaMm,
  type CalibrationDisplay,
  type OutputCalibration,
  type OutputGeometry,
} from '@tabletop/core';
import type {
  CalibrationPanelState,
  CalibrationPreview,
  CalibrationSummary,
  DisplayOption,
  DisplayPanelState,
  MeasuredOutput,
  OutputCheck,
  OutputInfo,
  PlayerEventChannel,
  TableArea,
  PlayerStatus,
  SavedDisplay,
} from '../shared/api';
import { coversDisplay, displayPixelSize, shownDisplaySize } from '../shared/output-size';
import { sanitizeRefreshHz } from '@tabletop/renderer/frame-pacer';
import { OutputFitter } from './output-fit';

/**
 * Chooses where the player window lives and keeps it there.
 *
 * Safety rule (ARCHITECTURE R16): the player window must never end up on the
 * DM's monitor. When the chosen display disappears the window is closed at
 * once (not moved), and it is reopened when that display comes back. A
 * watchdog also closes it if the OS moves it off its display.
 *
 * No Electron imports: the screen and the window are injected so all of this
 * is unit-tested with fakes (`display-manager.test.ts`).
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The parts of Electron's `Display` this module uses. */
export interface DisplayLike {
  id: number;
  label: string;
  bounds: Rect;
  size: { width: number; height: number };
  scaleFactor: number;
  /** Refresh rate in Hz as the OS reports it (0 or missing if unknown). */
  displayFrequency?: number;
}

export type ScreenEvent = 'display-added' | 'display-removed' | 'display-metrics-changed';

/** The parts of Electron's `screen` this module uses. */
export interface ScreenLike {
  getAllDisplays(): DisplayLike[];
  getPrimaryDisplay(): DisplayLike;
  on(event: ScreenEvent, listener: () => void): void;
  off(event: ScreenEvent, listener: () => void): void;
}

export type PlayerWindowSpec =
  | { mode: 'fullscreen'; display: DisplayLike; outputInfo: OutputInfo }
  | { mode: 'simulation'; near: DisplayLike; outputInfo: OutputInfo };

export interface PlayerWindowEvents {
  /** The window was closed by something other than `handle.close()`. */
  onClosedExternally(): void;
  /** The window moved or resized (the OS may do this when displays change). */
  onBoundsChanged(): void;
}

export interface PlayerWindowHandle {
  readonly webContentsId: number;
  getBounds(): Rect;
  /** Fullscreen only: fit the window to the display again (after a resolution or scale change). */
  place(display: DisplayLike, outputInfo: OutputInfo): void;
  /** Fullscreen only: leave and re-enter fullscreen on the display. */
  refit(display: DisplayLike): void;
  /** Fullscreen only: cover the display without OS fullscreen, shrunk by `shrinkPx` device px. */
  cover(display: DisplayLike, shrinkPx: { dx: number; dy: number }): void;
  send(channel: PlayerEventChannel, data: unknown): void;
  close(): void;
}

export type PlayerWindowFactory = (
  spec: PlayerWindowSpec,
  events: PlayerWindowEvents,
) => PlayerWindowHandle;

export interface PlayerDisplaySettings {
  selected: SavedDisplay | null;
  simulation: boolean;
}

export interface DisplayManagerDeps {
  screen: ScreenLike;
  createWindow: PlayerWindowFactory;
  /** Id of the display that holds most of the DM window, or null if unknown. */
  getDmDisplayId(): number | null;
  initial: PlayerDisplaySettings;
  save(settings: PlayerDisplaySettings): void;
  onChange(state: DisplayPanelState): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  /**
   * Test hook (e2e only, never in the packaged app): allow fullscreen on the
   * display that holds the DM window, so CI machines with one screen can check
   * the fullscreen size.
   */
  allowDmDisplay?: boolean;
  /** Test hook (e2e only): pretend every display refreshes at this rate. */
  refreshHzOverride?: number;
  /** Saved output calibration profiles (roadmap 1.4); none if omitted. */
  calibrations?: CalibrationSource;
}

/** Where calibration profiles come from (`CalibrationStore` in the app). */
export interface CalibrationSource {
  list(): OutputCalibration[];
  /** The profile to use on this display, if any. */
  forDisplay(display: CalibrationDisplay): OutputCalibration | null;
}

export function summarizeCalibration(p: OutputCalibration): CalibrationSummary {
  return {
    id: p.id,
    name: p.name,
    displayName: p.display?.name ?? null,
    widthPx: p.display?.widthPx ?? null,
    heightPx: p.display?.heightPx ?? null,
    pxPerInch: p.geometry.pxPerMm * 25.4,
    warped: !isIdentityWarp(p.geometry),
    mirror: p.geometry.mirror,
    rotationDeg: p.geometry.rotationDeg,
  };
}

/** Wait for the OS to settle display changes before reopening the window. */
export const RECONCILE_DELAY_MS = 500;
/** How often the watchdog checks the player window is still on its display. */
export const WATCHDOG_INTERVAL_MS = 1000;
/** Wait for the player's size to settle (fullscreen transitions resize in steps) before refitting. */
export const FIT_CHECK_DELAY_MS = 300;
/** Uncalibrated scale: CSS's 96 px per inch. */
const MM_PER_CSS_PX = 25.4 / 96;
/** Table area assumed when no player display is chosen (a 1920 × 1080 screen at 100 %). */
export const DEFAULT_TABLE_MM: TableArea = {
  width: 1920 * MM_PER_CSS_PX,
  height: 1080 * MM_PER_CSS_PX,
};

interface Current {
  handle: PlayerWindowHandle;
  mode: 'fullscreen' | 'simulation';
  displayId: number | null;
  fitter: OutputFitter;
  measured: MeasuredOutput | null;
  /** `displayKey()` of the display geometry the window was last fitted to. */
  fittedFor: string | null;
}

function displayKey(d: DisplayLike): string {
  const b = d.bounds;
  return [b.x, b.y, b.width, b.height, d.size.width, d.size.height, d.scaleFactor].join(',');
}

export function geometry(d: DisplayLike) {
  return { dipWidth: d.size.width, dipHeight: d.size.height, scaleFactor: d.scaleFactor };
}

/** The display's real resolution in device pixels (best guess; see shared/output-size.ts). */
export function nativeSize(d: DisplayLike): { widthPx: number; heightPx: number } {
  return displayPixelSize(geometry(d));
}

function center(r: Rect) {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

function contains(r: Rect, p: { x: number; y: number }) {
  return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
}

export class DisplayManager {
  readonly #deps: DisplayManagerDeps;
  #settings: PlayerDisplaySettings;
  #closedByUser = false;
  #current: Current | null = null;
  #status: PlayerStatus = { kind: 'off' };
  #timer: unknown = null;
  #watchdog: unknown = null;
  #fitTimer: unknown = null;
  #testPattern = false;
  /** The calibration wizard's draft and pattern, shown on the fullscreen output. */
  #preview: CalibrationPreview | null = null;
  readonly #onScreenChange = () => this.#scheduleReconcile();
  readonly #onDisplayRemoved = () => {
    // Close first, ask questions later: never give the OS a chance to park
    // the fullscreen window on the DM's monitor.
    this.#closeIfOffDisplay();
    this.#reconcile();
  };

  constructor(deps: DisplayManagerDeps) {
    this.#deps = deps;
    this.#settings = { ...deps.initial };
  }

  start(): void {
    const { screen } = this.#deps;
    screen.on('display-added', this.#onScreenChange);
    screen.on('display-metrics-changed', this.#onScreenChange);
    screen.on('display-removed', this.#onDisplayRemoved);
    this.#watchdog = this.#deps.setInterval(() => this.#closeIfOffDisplay(), WATCHDOG_INTERVAL_MS);
    this.#reconcile();
  }

  dispose(): void {
    const { screen } = this.#deps;
    screen.off('display-added', this.#onScreenChange);
    screen.off('display-metrics-changed', this.#onScreenChange);
    screen.off('display-removed', this.#onDisplayRemoved);
    if (this.#timer !== null) this.#deps.clearTimeout(this.#timer);
    if (this.#watchdog !== null) this.#deps.clearInterval(this.#watchdog);
    this.#cancelFitCheck();
    this.#closeCurrent();
  }

  getState(): DisplayPanelState {
    return {
      displays: this.listDisplays(),
      selected: this.#settings.selected,
      simulation: this.#settings.simulation,
      status: this.#status,
      output: this.#outputCheck(),
      testPattern: this.#testPattern,
      tableMm: this.tableMm(),
      dmRefreshHz: this.#refreshHz(this.#dmDisplay()),
      calibration: this.#calibrationState(),
    };
  }

  #calibrationState(): CalibrationPanelState {
    const active = this.#activeCalibration();
    const d = this.#fullscreenDisplay();
    return {
      profiles: (this.#deps.calibrations?.list() ?? []).map(summarizeCalibration),
      activeId: active?.id ?? null,
      geometry: d ? (active?.geometry ?? defaultOutputGeometry(d.scaleFactor)) : null,
      previewing: this.#preview !== null,
    };
  }

  /** The chosen player display, if it is connected. */
  #selectedDisplay(): DisplayLike | null {
    const saved = this.#settings.selected;
    if (!saved) return null;
    return this.#deps.screen.getAllDisplays().find((x) => x.id === saved.id) ?? null;
  }

  /** The display the fullscreen player window is on, if it is open. */
  #fullscreenDisplay(): DisplayLike | null {
    return this.#current?.mode === 'fullscreen' ? this.#currentDisplay() : null;
  }

  /** The chosen display as calibration profiles identify it (name + resolution). */
  calibrationDisplay(): CalibrationDisplay | null {
    const d = this.#selectedDisplay();
    if (!d) return null;
    const option = this.listDisplays().find((o) => o.id === d.id);
    return { name: option?.name ?? d.label, ...nativeSize(d) };
  }

  /** The calibration profile in use on the chosen display. */
  #activeCalibration(): OutputCalibration | null {
    const d = this.calibrationDisplay();
    return d ? (this.#deps.calibrations?.forDisplay(d) ?? null) : null;
  }

  /** Shows the wizard's draft and pattern on the fullscreen player output (null = stop). */
  previewCalibration(preview: CalibrationPreview | null): DisplayPanelState {
    if (preview && !this.#fullscreenDisplay()) {
      throw new Error(
        'Choose the table display first: calibration needs the fullscreen player output.',
      );
    }
    this.#preview = preview;
    this.calibrationChanged();
    return this.getState();
  }

  /** Call after profiles were saved, chosen or deleted: the player output and table area follow. */
  calibrationChanged(): void {
    const info = this.outputInfo();
    if (info) this.sendToPlayer('player:outputInfo', info);
    this.#deps.onChange(this.getState());
  }

  /** A display's refresh rate (60 if the OS doesn't say): the frame cap for windows on it. */
  #refreshHz(d: DisplayLike | null | undefined): number {
    const o = this.#deps.refreshHzOverride;
    if (o !== undefined && Number.isFinite(o) && o > 0) return o;
    return sanitizeRefreshHz(d?.displayFrequency);
  }

  /** The table area the chosen display covers, through its calibration (see `TableArea`). */
  tableMm(): TableArea {
    const d = this.#selectedDisplay();
    if (!d) return { ...DEFAULT_TABLE_MM };
    const geometry = this.#activeCalibration()?.geometry ?? defaultOutputGeometry(d.scaleFactor);
    return tableAreaMm(geometry, nativeSize(d));
  }

  /** Show the setup test pattern on the player output instead of the map. */
  setTestPattern(on: boolean): DisplayPanelState {
    this.#testPattern = on;
    const info = this.outputInfo();
    if (info) this.sendToPlayer('player:outputInfo', info);
    this.#deps.onChange(this.getState());
    return this.getState();
  }

  /** True while a player window (fullscreen or simulation) is open. */
  hasPlayerWindow(): boolean {
    return this.#current !== null;
  }

  /** Fullscreen: expected (display) vs measured (player canvas) size, in device pixels. */
  #outputCheck(): OutputCheck | null {
    const cur = this.#current;
    if (!cur || cur.mode !== 'fullscreen') return null;
    const d = this.#currentDisplay();
    if (!d) return null;
    return {
      expected: shownDisplaySize(geometry(d), cur.measured),
      measured: cur.measured,
      ok: cur.measured ? coversDisplay(geometry(d), cur.measured) : null,
    };
  }

  #currentDisplay(): DisplayLike | null {
    const id = this.#current?.displayId;
    return this.#deps.screen.getAllDisplays().find((d) => d.id === id) ?? null;
  }

  /**
   * The player page reports the canvas size it actually got. If a fullscreen
   * window doesn't exactly cover its display, fit it again (see output-fit.ts).
   */
  reportMeasured(webContentsId: number, measured: MeasuredOutput): void {
    const cur = this.#current;
    if (!cur || cur.handle.webContentsId !== webContentsId) return;
    cur.measured = { ...measured };
    this.#deps.onChange(this.getState());
    if (cur.mode !== 'fullscreen') return;
    this.#cancelFitCheck();
    this.#fitTimer = this.#deps.setTimeout(() => {
      this.#fitTimer = null;
      this.#checkFit();
    }, FIT_CHECK_DELAY_MS);
  }

  #cancelFitCheck(): void {
    if (this.#fitTimer !== null) this.#deps.clearTimeout(this.#fitTimer);
    this.#fitTimer = null;
  }

  #checkFit(): void {
    const cur = this.#current;
    const display = this.#currentDisplay();
    if (!cur || cur.mode !== 'fullscreen' || !cur.measured || !display) return;
    const action = cur.fitter.decide(geometry(display), cur.measured);
    if (action.kind === 'refit') cur.handle.refit(display);
    else if (action.kind === 'cover') cur.handle.cover(display, action.shrinkPx);
    else if (action.kind === 'give-up') {
      console.warn(
        `player window is ${cur.measured.widthPx} × ${cur.measured.heightPx}, display is ` +
          `${nativeSize(display).widthPx} × ${nativeSize(display).heightPx}; giving up refitting`,
      );
    }
  }

  listDisplays(): DisplayOption[] {
    const primaryId = this.#deps.screen.getPrimaryDisplay().id;
    const dmId = this.#deps.getDmDisplayId();
    return this.#deps.screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      name: d.label.trim() || `Display ${i + 1}`,
      ...nativeSize(d),
      scaleFactor: d.scaleFactor,
      primary: d.id === primaryId,
      hasDmWindow: d.id === dmId && !this.#deps.allowDmDisplay,
    }));
  }

  /** Choose the player display (or `null` for none). Remembered between launches. */
  select(displayId: number | null): DisplayPanelState {
    if (displayId === null) {
      this.#settings = { ...this.#settings, selected: null };
    } else {
      const option = this.listDisplays().find((d) => d.id === displayId);
      if (!option) throw new Error(`display ${displayId} is not connected`);
      if (option.hasDmWindow) {
        throw new Error('the DM window is on that display; use simulation mode instead');
      }
      const { id, name, widthPx, heightPx } = option;
      this.#settings = { ...this.#settings, selected: { id, name, widthPx, heightPx } };
    }
    this.#closedByUser = false;
    this.#deps.save(this.#settings);
    this.#reconcile();
    return this.getState();
  }

  setSimulation(on: boolean): DisplayPanelState {
    this.#settings = { ...this.#settings, simulation: on };
    this.#closedByUser = false;
    this.#deps.save(this.#settings);
    this.#reconcile();
    return this.getState();
  }

  reopen(): DisplayPanelState {
    this.#closedByUser = false;
    this.#reconcile();
    return this.getState();
  }

  /** Call when the DM window moves: the display it is on can't host the player window. */
  dmWindowMoved(): void {
    this.#scheduleReconcile();
  }

  isPlayerSender(webContentsId: number): boolean {
    return this.#current?.handle.webContentsId === webContentsId;
  }

  outputInfo(): OutputInfo | null {
    if (!this.#current) return null;
    if (this.#current.mode === 'simulation') return this.#simulationInfo();
    const d = this.#deps.screen.getAllDisplays().find((x) => x.id === this.#current?.displayId);
    return d ? this.#fullscreenInfo(d) : null;
  }

  sendToPlayer(channel: PlayerEventChannel, data: unknown): void {
    this.#current?.handle.send(channel, data);
  }

  /** Finds the saved display among the connected ones (id first, then unique name + resolution). */
  #resolveSelected(): DisplayLike | null {
    const saved = this.#settings.selected;
    if (!saved) return null;
    const all = this.#deps.screen.getAllDisplays();
    const byId = all.find((d) => d.id === saved.id);
    if (byId) return byId;
    // Windows can renumber a display after it is replugged into another port.
    const byName = all.filter((d) => {
      const size = nativeSize(d);
      return (
        d.label.trim() !== '' &&
        d.label.trim() === saved.name &&
        size.widthPx === saved.widthPx &&
        size.heightPx === saved.heightPx
      );
    });
    if (byName.length !== 1) return null;
    const match = byName[0]!;
    this.#settings = { ...this.#settings, selected: { ...saved, id: match.id } };
    this.#deps.save(this.#settings);
    return match;
  }

  #simulationInfo(): OutputInfo {
    return {
      mode: 'simulation',
      testPattern: this.#testPattern,
      tableMm: this.tableMm(),
      // The simulation window opens on the DM's display.
      refreshHz: this.#refreshHz(this.#dmDisplay()),
    };
  }

  #fullscreenInfo(d: DisplayLike): OutputInfo {
    const option = this.listDisplays().find((o) => o.id === d.id);
    return {
      mode: 'fullscreen',
      displayName: option?.name ?? d.label,
      ...nativeSize(d),
      dipWidth: d.size.width,
      dipHeight: d.size.height,
      scaleFactor: d.scaleFactor,
      testPattern: this.#testPattern,
      tableMm: this.tableMm(),
      refreshHz: this.#refreshHz(d),
      ...this.#outputGeometry(d),
    };
  }

  #outputGeometry(d: DisplayLike): {
    geometry: OutputGeometry;
    calibrationName: string | null;
    overlay: CalibrationPreview['overlay'];
  } {
    const active = this.#activeCalibration();
    if (this.#preview) {
      return {
        geometry: this.#preview.geometry,
        calibrationName: 'calibrating',
        overlay: this.#preview.overlay,
      };
    }
    return {
      geometry: active?.geometry ?? defaultOutputGeometry(d.scaleFactor),
      calibrationName: active?.name ?? null,
      overlay: null,
    };
  }

  #scheduleReconcile(): void {
    if (this.#timer !== null) this.#deps.clearTimeout(this.#timer);
    this.#timer = this.#deps.setTimeout(() => {
      this.#timer = null;
      this.#reconcile();
    }, RECONCILE_DELAY_MS);
  }

  /** Closes a fullscreen player window that is no longer fully on its display. */
  #closeIfOffDisplay(): void {
    const cur = this.#current;
    if (!cur || cur.mode !== 'fullscreen') return;
    const target = this.#deps.screen.getAllDisplays().find((d) => d.id === cur.displayId);
    if (!target || !contains(target.bounds, center(cur.handle.getBounds()))) {
      this.#closeCurrent();
      this.#setStatus(this.#computeStatus().status);
      this.#scheduleReconcile();
    }
  }

  #computeStatus(): { status: PlayerStatus; target: DisplayLike | null } {
    const saved = this.#settings.selected;
    if (this.#closedByUser) return { status: { kind: 'closed-by-user', saved }, target: null };
    if (this.#settings.simulation) return { status: { kind: 'simulation' }, target: null };
    if (!saved) return { status: { kind: 'off' }, target: null };
    const display = this.#resolveSelected();
    if (!display)
      return { status: { kind: 'waiting', saved: this.#settings.selected! }, target: null };
    const option = this.listDisplays().find((o) => o.id === display.id)!;
    if (option.hasDmWindow)
      return { status: { kind: 'blocked-dm-display', display: option }, target: null };
    return { status: { kind: 'fullscreen', display: option }, target: display };
  }

  #reconcile(): void {
    const { status, target } = this.#computeStatus();
    const cur = this.#current;

    if (status.kind === 'simulation') {
      if (cur?.mode !== 'simulation') {
        this.#closeCurrent();
        this.#open({
          mode: 'simulation',
          near: this.#dmDisplay(),
          outputInfo: this.#simulationInfo(),
        });
      }
    } else if (target) {
      const info = this.#fullscreenInfo(target);
      if (cur?.mode === 'fullscreen' && cur.displayId === target.id) {
        const key = displayKey(target);
        if (cur.fittedFor !== key) {
          // Resolution, position or scale changed: fit again and restart the size check.
          cur.fittedFor = key;
          cur.fitter.reset();
          cur.handle.place(target, info);
        } else {
          cur.handle.send('player:outputInfo', info);
        }
      } else {
        this.#closeCurrent();
        this.#open({ mode: 'fullscreen', display: target, outputInfo: info });
      }
    } else {
      this.#closeCurrent();
    }
    this.#setStatus(status);
  }

  #dmDisplay(): DisplayLike {
    const id = this.#deps.getDmDisplayId();
    return (
      this.#deps.screen.getAllDisplays().find((d) => d.id === id) ??
      this.#deps.screen.getPrimaryDisplay()
    );
  }

  #open(spec: PlayerWindowSpec): void {
    let current: Current | null = null;
    const handle = this.#deps.createWindow(spec, {
      onClosedExternally: () => {
        if (this.#current !== current) return;
        this.#current = null;
        if (spec.mode === 'simulation') {
          // Closing the simulation window switches simulation off.
          this.#settings = { ...this.#settings, simulation: false };
          this.#deps.save(this.#settings);
        } else {
          this.#closedByUser = true;
        }
        this.#reconcile();
      },
      onBoundsChanged: () => {
        if (this.#current === current) this.#closeIfOffDisplay();
      },
    });
    current = {
      handle,
      mode: spec.mode,
      displayId: spec.mode === 'fullscreen' ? spec.display.id : null,
      fitter: new OutputFitter(),
      measured: null,
      fittedFor: spec.mode === 'fullscreen' ? displayKey(spec.display) : null,
    };
    this.#current = current;
  }

  #closeCurrent(): void {
    this.#cancelFitCheck();
    const cur = this.#current;
    this.#current = null;
    cur?.handle.close();
  }

  #setStatus(status: PlayerStatus): void {
    // The wizard's patterns only make sense on the fullscreen output.
    if (status.kind !== 'fullscreen') this.#preview = null;
    this.#status = status;
    this.#deps.onChange(this.getState());
  }
}
