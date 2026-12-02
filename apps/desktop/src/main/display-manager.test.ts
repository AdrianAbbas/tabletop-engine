import { beforeEach, describe, expect, it } from 'vitest';
import { defaultOutputGeometry } from '@tabletop/core';
import type { DisplayPanelState } from '../shared/api';
import { CalibrationStore, type CalibrationFileIo } from './calibration-store';
import {
  DisplayManager,
  FIT_CHECK_DELAY_MS,
  nativeSize,
  RECONCILE_DELAY_MS,
  WATCHDOG_INTERVAL_MS,
  type CalibrationSource,
  type DisplayLike,
  type PlayerDisplaySettings,
  type PlayerWindowEvents,
  type PlayerWindowSpec,
  type Rect,
  type ScreenEvent,
} from './display-manager';
import { MAX_FIT_ATTEMPTS } from './output-fit';

const DM: DisplayLike = {
  id: 1,
  label: 'Dell U2720Q',
  bounds: { x: 0, y: 0, width: 2560, height: 1440 },
  size: { width: 2560, height: 1440 },
  scaleFactor: 1.5,
  // The DM's main PC: a fast gaming monitor next to a 59 Hz projector (M1.3 benchmark).
  displayFrequency: 240,
};
const PROJECTOR: DisplayLike = {
  id: 2,
  label: 'BenQ Projector',
  bounds: { x: 2560, y: 0, width: 1920, height: 1080 },
  size: { width: 1920, height: 1080 },
  scaleFactor: 1,
  displayFrequency: 59,
};

class FakeScreen {
  displays: DisplayLike[] = [DM, PROJECTOR];
  listeners = new Map<ScreenEvent, Set<() => void>>();
  getAllDisplays = () => this.displays;
  getPrimaryDisplay = () => this.displays[0]!;
  on = (e: ScreenEvent, l: () => void) => {
    if (!this.listeners.has(e)) this.listeners.set(e, new Set());
    this.listeners.get(e)!.add(l);
  };
  off = (e: ScreenEvent, l: () => void) => void this.listeners.get(e)?.delete(l);
  emit(e: ScreenEvent) {
    for (const l of this.listeners.get(e) ?? []) l();
  }
}

class FakeWindow {
  closed = false;
  bounds: Rect;
  sent: [string, unknown][] = [];
  placedOn: number[] = [];
  fitActions: string[] = [];
  mode: 'os-fullscreen' | 'cover' = 'os-fullscreen';
  shrink = { dx: 0, dy: 0 };
  /**
   * Extra device pixels the "OS" adds to the drawable area, per mode. The
   * M1.2 bug on Windows: 7 px invisible borders left/right/bottom → +14 × +7.
   */
  osError = { fullscreen: { dx: 0, dy: 0 }, cover: { dx: 0, dy: 0 } };
  constructor(
    readonly spec: PlayerWindowSpec,
    readonly events: PlayerWindowEvents,
    readonly webContentsId: number,
  ) {
    this.bounds =
      spec.mode === 'fullscreen'
        ? { ...spec.display.bounds }
        : { x: 100, y: 100, width: 960, height: 540 };
  }
  getBounds = () => this.bounds;
  place = (d: DisplayLike) => {
    this.bounds = { ...d.bounds };
    this.placedOn.push(d.id);
  };
  refit = (d: DisplayLike) => {
    this.mode = 'os-fullscreen';
    this.bounds = { ...d.bounds };
    this.fitActions.push('refit');
  };
  cover = (d: DisplayLike, shrinkPx: { dx: number; dy: number }) => {
    this.mode = 'cover';
    this.shrink = { ...shrinkPx };
    this.bounds = { ...d.bounds };
    this.fitActions.push(`cover ${shrinkPx.dx},${shrinkPx.dy}`);
  };
  /** What the player page would measure on display `d` right now. */
  measure(d: DisplayLike) {
    const n = nativeSize(d);
    const err = this.mode === 'cover' ? this.osError.cover : this.osError.fullscreen;
    const shrink = this.mode === 'cover' ? this.shrink : { dx: 0, dy: 0 };
    return {
      widthPx: n.widthPx + err.dx - shrink.dx,
      heightPx: n.heightPx + err.dy - shrink.dy,
      devicePixelRatio: d.scaleFactor,
    };
  }
  send = (c: string, d: unknown) => void this.sent.push([c, d]);
  close = () => {
    this.closed = true;
  };
}

let screen: FakeScreen;
let windows: FakeWindow[];
let saved: PlayerDisplaySettings[];
let states: DisplayPanelState[];
let timers: { fn: () => void; at: number; every?: number; id: number }[];
let now: number;
let dmDisplayId: number;

function advance(ms: number) {
  const end = now + ms;
  for (;;) {
    const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    now = next.at;
    if (next.every) next.at += next.every;
    else timers = timers.filter((t) => t !== next);
    next.fn();
  }
  now = end;
}

function make(
  initial: PlayerDisplaySettings = { selected: null, simulation: false },
  calibrations?: CalibrationSource,
) {
  let timerId = 0;
  const m = new DisplayManager({
    screen,
    calibrations,
    createWindow: (spec, events) => {
      const w = new FakeWindow(spec, events, 100 + windows.length);
      windows.push(w);
      return w;
    },
    getDmDisplayId: () => dmDisplayId,
    initial,
    save: (s) => saved.push(structuredClone(s)),
    onChange: (s) => states.push(s),
    setTimeout: (fn, ms) => {
      const t = { fn, at: now + ms, id: ++timerId };
      timers.push(t);
      return t;
    },
    clearTimeout: (h) => void (timers = timers.filter((t) => t !== h)),
    setInterval: (fn, ms) => {
      const t = { fn, at: now + ms, every: ms, id: ++timerId };
      timers.push(t);
      return t;
    },
    clearInterval: (h) => void (timers = timers.filter((t) => t !== h)),
  });
  m.start();
  return m;
}

const open = () => windows.filter((w) => !w.closed);
const lastStatus = () => states.at(-1)!.status.kind;
/** True if any open player window has its centre on the DM's display. */
const playerOnDmMonitor = () =>
  open().some((w) => {
    const c = { x: w.bounds.x + w.bounds.width / 2, y: w.bounds.y + w.bounds.height / 2 };
    const b = DM.bounds;
    return (
      w.spec.mode === 'fullscreen' &&
      c.x >= b.x &&
      c.x < b.x + b.width &&
      c.y >= b.y &&
      c.y < b.y + b.height
    );
  });

beforeEach(() => {
  screen = new FakeScreen();
  windows = [];
  saved = [];
  states = [];
  timers = [];
  now = 0;
  dmDisplayId = DM.id;
});

describe('DisplayManager', () => {
  it('lists displays by name and native resolution, marking the DM display', () => {
    const m = make();
    expect(m.listDisplays()).toEqual([
      {
        id: 1,
        name: 'Dell U2720Q',
        widthPx: 3840,
        heightPx: 2160,
        scaleFactor: 1.5,
        primary: true,
        hasDmWindow: true,
      },
      {
        id: 2,
        name: 'BenQ Projector',
        widthPx: 1920,
        heightPx: 1080,
        scaleFactor: 1,
        primary: false,
        hasDmWindow: false,
      },
    ]);
    expect(open()).toHaveLength(0);
    expect(lastStatus()).toBe('off');
  });

  it('names displays the OS reports no name for', () => {
    screen.displays = [DM, { ...PROJECTOR, label: '' }];
    expect(make().listDisplays()[1]!.name).toBe('Display 2');
  });

  it('opens fullscreen on the selected display and remembers the choice', () => {
    const m = make();
    m.select(2);
    expect(open()).toHaveLength(1);
    expect(open()[0]!.spec).toMatchObject({ mode: 'fullscreen', display: { id: 2 } });
    expect(open()[0]!.spec.outputInfo).toEqual({
      mode: 'fullscreen',
      displayName: 'BenQ Projector',
      widthPx: 1920,
      heightPx: 1080,
      dipWidth: 1920,
      dipHeight: 1080,
      scaleFactor: 1,
      testPattern: false,
      tableMm: { width: expect.closeTo(508, 6), height: expect.closeTo(285.75, 6) },
      refreshHz: 59,
      geometry: defaultOutputGeometry(1),
      calibrationName: null,
      overlay: null,
    });
    expect(saved.at(-1)).toEqual({
      selected: { id: 2, name: 'BenQ Projector', widthPx: 1920, heightPx: 1080 },
      simulation: false,
    });
    expect(lastStatus()).toBe('fullscreen');
  });

  it("frame caps: the player output gets its own display's refresh rate, not the DM monitor's", () => {
    const m = make();
    m.select(2);
    expect(m.outputInfo()).toMatchObject({ mode: 'fullscreen', refreshHz: 59 });
    // The DM preview is capped at the DM monitor's rate.
    expect(m.getState().dmRefreshHz).toBe(240);
    // Simulation opens on the DM's display, so it uses that rate.
    m.setSimulation(true);
    expect(m.outputInfo()).toMatchObject({ mode: 'simulation', refreshHz: 240 });
  });

  it('frame caps: an unknown refresh rate counts as 60 Hz', () => {
    screen.displays = [
      { ...DM, displayFrequency: 0 },
      { ...PROJECTOR, displayFrequency: undefined },
    ];
    const m = make();
    m.select(2);
    expect(m.outputInfo()).toMatchObject({ refreshHz: 60 });
    expect(m.getState().dmRefreshHz).toBe(60);
  });

  it('reopens on the remembered display at startup', () => {
    make({
      selected: { id: 2, name: 'BenQ Projector', widthPx: 1920, heightPx: 1080 },
      simulation: false,
    });
    expect(open()).toHaveLength(1);
    expect(open()[0]!.spec).toMatchObject({ mode: 'fullscreen', display: { id: 2 } });
  });

  it('refuses to put the player window on the DM display', () => {
    const m = make();
    expect(() => m.select(1)).toThrow(/DM window/);
    expect(() => m.select(99)).toThrow(/not connected/);
    expect(open()).toHaveLength(0);
  });

  it('closes the window when the DM window moves onto the player display', () => {
    const m = make();
    m.select(2);
    dmDisplayId = 2;
    m.dmWindowMoved();
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(0);
    expect(lastStatus()).toBe('blocked-dm-display');
    dmDisplayId = 1;
    m.dmWindowMoved();
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(1);
  });

  it('unplug: closes the window immediately (never moves it to the DM monitor) and waits', () => {
    const m = make();
    m.select(2);
    screen.displays = [DM];
    screen.emit('display-removed');
    expect(open()).toHaveLength(0);
    expect(lastStatus()).toBe('waiting');
    advance(10_000);
    expect(open()).toHaveLength(0);
    // The choice is still remembered.
    expect(m.getState().selected?.id).toBe(2);
  });

  it('replug: reopens on the same display once it is back', () => {
    make().select(2);
    screen.displays = [DM];
    screen.emit('display-removed');
    screen.displays = [DM, PROJECTOR];
    screen.emit('display-added');
    expect(open()).toHaveLength(0); // waits for the OS to settle
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(1);
    expect(open()[0]!.spec).toMatchObject({ mode: 'fullscreen', display: { id: 2 } });
    expect(lastStatus()).toBe('fullscreen');
  });

  it('replug under a new id: matches by unique name + resolution', () => {
    const m = make();
    m.select(2);
    screen.displays = [DM];
    screen.emit('display-removed');
    screen.displays = [DM, { ...PROJECTOR, id: 7 }];
    screen.emit('display-added');
    advance(RECONCILE_DELAY_MS);
    expect(open()[0]!.spec).toMatchObject({ display: { id: 7 } });
    expect(m.getState().selected?.id).toBe(7);
  });

  it('replug: never matches by name if the name is ambiguous or the resolution differs', () => {
    make().select(2);
    screen.displays = [DM];
    screen.emit('display-removed');
    screen.displays = [DM, { ...PROJECTOR, id: 7, size: { width: 1280, height: 720 } }];
    screen.emit('display-added');
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(0);
    screen.displays = [
      DM,
      { ...PROJECTOR, id: 7 },
      { ...PROJECTOR, id: 8, bounds: { ...PROJECTOR.bounds, x: 5000 } },
    ];
    screen.emit('display-added');
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(0);
  });

  it('if the OS moves the window onto the DM monitor first, it is closed at once', () => {
    make().select(2);
    const w = open()[0]!;
    // Windows relocates the window before any display event arrives.
    w.bounds = { ...DM.bounds };
    w.events.onBoundsChanged();
    expect(w.closed).toBe(true);
    expect(playerOnDmMonitor()).toBe(false);
  });

  it('watchdog: closes the window if it ends up off its display without any event', () => {
    make().select(2);
    const w = open()[0]!;
    w.bounds = { x: 0, y: 0, width: 1920, height: 1080 };
    advance(WATCHDOG_INTERVAL_MS);
    expect(w.closed).toBe(true);
    // The display is still there, so it is reopened in the right place.
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(1);
    expect(open()[0]!.bounds).toEqual(PROJECTOR.bounds);
  });

  it('never leaves a fullscreen player window on the DM monitor through many unplug/replug cycles', () => {
    make().select(2);
    for (let i = 0; i < 25; i++) {
      screen.displays = [DM];
      // Half the time the OS moves the window before telling us.
      if (i % 2 && open()[0]) {
        open()[0]!.bounds = { ...DM.bounds };
        open()[0]!.events.onBoundsChanged();
      }
      screen.emit('display-removed');
      expect(playerOnDmMonitor()).toBe(false);
      advance(RECONCILE_DELAY_MS * 3);
      expect(open()).toHaveLength(0);
      screen.displays = [DM, PROJECTOR];
      screen.emit('display-added');
      advance(RECONCILE_DELAY_MS);
      expect(open()).toHaveLength(1);
      expect(playerOnDmMonitor()).toBe(false);
    }
  });

  it('resolution change: refits the existing window', () => {
    make().select(2);
    const w = open()[0]!;
    screen.displays = [
      DM,
      {
        ...PROJECTOR,
        bounds: { ...PROJECTOR.bounds, width: 1280, height: 720 },
        size: { width: 1280, height: 720 },
      },
    ];
    screen.emit('display-metrics-changed');
    advance(RECONCILE_DELAY_MS);
    expect(open()).toEqual([w]);
    expect(w.placedOn).toContain(2);
    expect(w.bounds.width).toBe(1280);
  });

  it('simulation: normal window on the DM display, remembered; closing it turns simulation off', () => {
    const m = make();
    m.select(2);
    m.setSimulation(true);
    expect(open()).toHaveLength(1);
    expect(open()[0]!.spec).toMatchObject({ mode: 'simulation', near: { id: 1 } });
    expect(saved.at(-1)?.simulation).toBe(true);
    expect(lastStatus()).toBe('simulation');
    // Simulation keeps working with no second display at all.
    screen.displays = [DM];
    screen.emit('display-removed');
    advance(RECONCILE_DELAY_MS);
    expect(open()).toHaveLength(1);
    open()[0]!.closed = true;
    windows[windows.length - 1]!.events.onClosedExternally();
    expect(m.getState().simulation).toBe(false);
    expect(saved.at(-1)?.simulation).toBe(false);
    expect(lastStatus()).toBe('waiting');
  });

  it('a player window closed by hand stays closed until the DM reopens it', () => {
    const m = make();
    m.select(2);
    const w = open()[0]!;
    w.closed = true;
    w.events.onClosedExternally();
    advance(10_000);
    expect(open()).toHaveLength(0);
    expect(lastStatus()).toBe('closed-by-user');
    m.reopen();
    expect(open()).toHaveLength(1);
  });

  it('selecting none closes the window and forgets the display', () => {
    const m = make();
    m.select(2);
    m.select(null);
    expect(open()).toHaveLength(0);
    expect(saved.at(-1)).toEqual({ selected: null, simulation: false });
  });

  it('routes payloads to the current window only', () => {
    const m = make();
    m.select(2);
    m.sendToPlayer('player:payload', { x: 1 });
    expect(open()[0]!.sent).toEqual([['player:payload', { x: 1 }]]);
    expect(m.isPlayerSender(open()[0]!.webContentsId)).toBe(true);
    expect(m.isPlayerSender(12345)).toBe(false);
  });

  describe('fullscreen size check (M1.2: window was 1934 × 1087 on a 1920 × 1080 screen)', () => {
    /** Player page reports its canvas; let the fit check run; repeat until nothing changes. */
    function settle(m: DisplayManager, w: FakeWindow, d: DisplayLike) {
      for (let i = 0; i < 10; i++) {
        const before = w.fitActions.length;
        m.reportMeasured(w.webContentsId, w.measure(d));
        advance(FIT_CHECK_DELAY_MS);
        if (w.fitActions.length === before) return;
      }
      throw new Error('fit check never settled');
    }
    const output = () => states.at(-1)!.output;

    it('exact fit: reports ok and does nothing else', () => {
      const m = make();
      m.select(2);
      const w = open()[0]!;
      expect(output()).toEqual({
        expected: { widthPx: 1920, heightPx: 1080 },
        measured: null,
        ok: null,
      });
      settle(m, w, PROJECTOR);
      expect(w.fitActions).toEqual([]);
      expect(output()).toMatchObject({
        measured: { widthPx: 1920, heightPx: 1080 },
        ok: true,
      });
    });

    it('Windows adds 14 × 7 px in fullscreen: refits, then covers the display exactly', () => {
      const m = make();
      m.select(2);
      const w = open()[0]!;
      w.osError.fullscreen = { dx: 14, dy: 7 };
      m.reportMeasured(w.webContentsId, w.measure(PROJECTOR));
      expect(output()).toMatchObject({ measured: { widthPx: 1934, heightPx: 1087 }, ok: false });
      settle(m, w, PROJECTOR);
      expect(w.fitActions).toEqual(['refit', 'cover 0,0']);
      expect(output()).toMatchObject({ measured: { widthPx: 1920, heightPx: 1080 }, ok: true });
    });

    it('if covering adds the frame too, the measured error is subtracted', () => {
      const m = make();
      m.select(2);
      const w = open()[0]!;
      w.osError = { fullscreen: { dx: 14, dy: 7 }, cover: { dx: 14, dy: 7 } };
      settle(m, w, PROJECTOR);
      expect(w.fitActions).toEqual(['refit', 'cover 0,0', 'cover 14,7']);
      expect(output()!.ok).toBe(true);
    });

    for (const [dmScale, playerScale] of [
      [1, 1],
      [1.5, 1],
      [1, 1.25],
      [1.25, 1.5],
      [1.75, 1.25],
    ] as const) {
      it(`expected size is the real pixel size: DM at ${dmScale * 100} %, player at ${playerScale * 100} %`, () => {
        const dm = {
          ...DM,
          scaleFactor: dmScale,
          size: { width: 2560 / dmScale, height: 1440 / dmScale },
        };
        const proj: DisplayLike = {
          ...PROJECTOR,
          scaleFactor: playerScale,
          size: { width: 1920 / playerScale, height: 1080 / playerScale },
          bounds: { ...PROJECTOR.bounds, width: 1920 / playerScale, height: 1080 / playerScale },
        };
        screen.displays = [dm, proj];
        const m = make();
        m.select(2);
        const w = open()[0]!;
        expect(w.spec.outputInfo).toMatchObject({
          widthPx: 1920,
          heightPx: 1080,
          scaleFactor: playerScale,
        });
        w.osError.fullscreen = { dx: 14, dy: 7 };
        settle(m, w, proj);
        expect(output()).toMatchObject({ expected: { widthPx: 1920, heightPx: 1080 }, ok: true });
      });
    }

    it('gives up after a few attempts and keeps showing the mismatch (no endless refitting)', () => {
      const m = make();
      m.select(2);
      const w = open()[0]!;
      // An OS that ignores every size we set.
      w.measure = () => ({ widthPx: 1934, heightPx: 1087, devicePixelRatio: 1 });
      settle(m, w, PROJECTOR);
      expect(w.fitActions).toHaveLength(MAX_FIT_ATTEMPTS);
      advance(60_000);
      expect(w.fitActions).toHaveLength(MAX_FIT_ATTEMPTS);
      expect(output()!.ok).toBe(false);
      expect(open()).toEqual([w]);
    });

    it('a resolution change starts the size check over', () => {
      const m = make();
      m.select(2);
      const w = open()[0]!;
      w.measure = () => ({ widthPx: 1934, heightPx: 1087, devicePixelRatio: 1 });
      settle(m, w, PROJECTOR);
      expect(w.fitActions).toHaveLength(MAX_FIT_ATTEMPTS);
      const small: DisplayLike = {
        ...PROJECTOR,
        bounds: { ...PROJECTOR.bounds, width: 1280, height: 720 },
        size: { width: 1280, height: 720 },
      };
      screen.displays = [DM, small];
      screen.emit('display-metrics-changed');
      advance(RECONCILE_DELAY_MS);
      expect(output()!.expected).toEqual({ widthPx: 1280, heightPx: 720 });
      m.reportMeasured(w.webContentsId, { widthPx: 1294, heightPx: 727, devicePixelRatio: 1 });
      advance(FIT_CHECK_DELAY_MS);
      expect(w.fitActions.at(-1)).toBe('refit');
    });

    it('ignores sizes reported by anything but the current player window', () => {
      const m = make();
      m.select(2);
      m.reportMeasured(999, { widthPx: 1, heightPx: 1, devicePixelRatio: 1 });
      advance(FIT_CHECK_DELAY_MS);
      expect(open()[0]!.fitActions).toEqual([]);
      expect(output()!.measured).toBeNull();
    });

    it('simulation windows are never refitted and have no size check', () => {
      const m = make();
      m.setSimulation(true);
      const w = open()[0]!;
      m.reportMeasured(w.webContentsId, { widthPx: 960, heightPx: 540, devicePixelRatio: 1 });
      advance(FIT_CHECK_DELAY_MS);
      expect(w.fitActions).toEqual([]);
      expect(output()).toBeNull();
    });
  });

  it('test pattern toggle goes to the player window and is not remembered', () => {
    const m = make();
    m.select(2);
    const w = open()[0]!;
    expect(states.at(-1)!.testPattern).toBe(false);
    m.setTestPattern(true);
    expect(w.sent.at(-1)).toEqual([
      'player:outputInfo',
      expect.objectContaining({ testPattern: true }),
    ]);
    expect(states.at(-1)!.testPattern).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('testPattern');
  });

  it('table area: the chosen display at 96 px per inch, else a 1920 × 1080 screen', () => {
    const m = make();
    expect(m.tableMm()).toEqual({
      width: expect.closeTo(508, 6),
      height: expect.closeTo(285.75, 6),
    });
    screen.displays = [DM, { ...PROJECTOR, size: { width: 1280, height: 720 } }];
    m.select(2);
    expect(m.tableMm().width).toBeCloseTo(338.667, 3);
    expect(m.tableMm().height).toBeCloseTo(190.5, 6);
  });

  describe('output calibration (step 1.4)', () => {
    const memoryIo = (): CalibrationFileIo & { text: string | null } => {
      const io = {
        text: null as string | null,
        read: () => io.text,
        write: (t: string) => void (io.text = t),
      };
      return io;
    };
    const projectorDisplay = { name: 'BenQ Projector', widthPx: 1920, heightPx: 1080 };
    const calibrated = { ...defaultOutputGeometry(), pxPerMm: 2, mirror: true };

    it('without a profile the output is 96 px per inch (times the Windows scale)', () => {
      const m = make();
      m.select(2);
      expect(m.getState().calibration).toMatchObject({ activeId: null, previewing: false });
      expect(m.getState().calibration.geometry).toEqual(defaultOutputGeometry(1));
      expect(m.tableMm()).toEqual({
        width: expect.closeTo(508, 6),
        height: expect.closeTo(285.75, 6),
      });
    });

    it("uses the display's saved profile: player geometry and table area follow it", () => {
      const store = new CalibrationStore(memoryIo(), () => 'p1');
      store.save({ name: 'Projector', display: projectorDisplay, geometry: calibrated });
      const m = make({ selected: null, simulation: false }, store);
      m.select(2);
      expect(m.outputInfo()).toMatchObject({
        mode: 'fullscreen',
        geometry: calibrated,
        calibrationName: 'Projector',
        overlay: null,
      });
      // 1920 × 1080 px at 2 px/mm.
      expect(m.tableMm()).toEqual({ width: 960, height: 540 });
      expect(m.getState().calibration.activeId).toBe('p1');
      expect(m.getState().calibration.profiles[0]).toMatchObject({
        id: 'p1',
        name: 'Projector',
        pxPerInch: 50.8,
        mirror: true,
        warped: false,
      });
    });

    it('a profile made on another display is not used automatically', () => {
      const store = new CalibrationStore(memoryIo(), () => 'p1');
      store.save({
        name: 'TV',
        display: { name: 'Living-room TV', widthPx: 3840, heightPx: 2160 },
        geometry: calibrated,
      });
      const m = make({ selected: null, simulation: false }, store);
      m.select(2);
      expect(m.getState().calibration.activeId).toBeNull();
      expect(m.getState().calibration.profiles).toHaveLength(1);
    });

    it('the wizard preview is shown on the fullscreen output only, and ends when it closes', () => {
      const m = make();
      expect(() => m.previewCalibration({ geometry: calibrated, overlay: null })).toThrow(
        /table display/,
      );
      m.select(2);
      const overlay = { kind: 'corners' as const, gridMm: 25.4, selected: 0 };
      m.previewCalibration({ geometry: calibrated, overlay });
      const w = open()[0]!;
      expect(w.sent.at(-1)).toEqual([
        'player:outputInfo',
        expect.objectContaining({ geometry: calibrated, overlay, calibrationName: 'calibrating' }),
      ]);
      expect(m.getState().calibration.previewing).toBe(true);
      // Unplugging the display ends the preview.
      screen.displays = [DM];
      screen.emit('display-removed');
      expect(m.getState().calibration.previewing).toBe(false);
    });

    it('stopping the preview goes back to the saved calibration', () => {
      const m = make();
      m.select(2);
      m.previewCalibration({ geometry: calibrated, overlay: null });
      m.previewCalibration(null);
      expect(m.outputInfo()).toMatchObject({ geometry: defaultOutputGeometry(1), overlay: null });
    });
  });
});
