import { beforeEach, describe, expect, it } from 'vitest';
import type { DisplayPanelState } from '../shared/api';
import {
  DisplayManager,
  RECONCILE_DELAY_MS,
  WATCHDOG_INTERVAL_MS,
  type DisplayLike,
  type PlayerDisplaySettings,
  type PlayerWindowEvents,
  type PlayerWindowSpec,
  type Rect,
  type ScreenEvent,
} from './display-manager';

const DM: DisplayLike = {
  id: 1,
  label: 'Dell U2720Q',
  bounds: { x: 0, y: 0, width: 2560, height: 1440 },
  size: { width: 2560, height: 1440 },
  scaleFactor: 1.5,
};
const PROJECTOR: DisplayLike = {
  id: 2,
  label: 'BenQ Projector',
  bounds: { x: 2560, y: 0, width: 1920, height: 1080 },
  size: { width: 1920, height: 1080 },
  scaleFactor: 1,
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

function make(initial: PlayerDisplaySettings = { selected: null, simulation: false }) {
  let timerId = 0;
  const m = new DisplayManager({
    screen,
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
    });
    expect(saved.at(-1)).toEqual({
      selected: { id: 2, name: 'BenQ Projector', widthPx: 1920, heightPx: 1080 },
      simulation: false,
    });
    expect(lastStatus()).toBe('fullscreen');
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
});
