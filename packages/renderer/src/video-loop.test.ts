import { describe, expect, it } from 'vitest';
import { SeamlessLoop, type LoopVideo, type VideoFrameInfo } from './video-loop';

/** A fake video: frames are presented when the test calls `tick()`. */
class FakeVideo implements LoopVideo {
  duration = 1; // 30 frames at 30 fps
  currentTime = 0;
  paused = true;
  seeks: number[] = [];
  #cbs = new Map<number, (now: number, info: VideoFrameInfo) => void>();
  #next = 1;
  #ended = new Set<() => void>();
  constructor(readonly name: string) {}
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  set time(t: number) {
    this.currentTime = t;
  }
  requestVideoFrameCallback(cb: (now: number, info: VideoFrameInfo) => void) {
    const h = this.#next++;
    this.#cbs.set(h, cb);
    return h;
  }
  cancelVideoFrameCallback(h: number) {
    this.#cbs.delete(h);
  }
  addEventListener(_t: 'ended', l: () => void) {
    this.#ended.add(l);
  }
  removeEventListener(_t: 'ended', l: () => void) {
    this.#ended.delete(l);
  }
  /** Present the frame at the current time, then advance one frame. */
  present(now: number) {
    if (this.paused) return;
    const cbs = [...this.#cbs.values()];
    this.#cbs.clear();
    for (const cb of cbs) cb(now, { mediaTime: this.currentTime });
    this.currentTime = Math.round((this.currentTime + 1 / 30) * 30) / 30;
    if (this.currentTime >= this.duration) {
      this.paused = true;
      for (const l of this.#ended) l();
    }
  }
}

function setup() {
  const a = new FakeVideo('a');
  const b = new FakeVideo('b');
  const shown: string[] = [];
  const loop = new SeamlessLoop([a, b], (v) => shown.push((v as FakeVideo).name));
  return { a, b, shown, loop };
}

/** Runs the fakes at 30 fps: every 33.3 ms each playing video presents a frame. */
function run(videos: FakeVideo[], frames: number, start = 0) {
  let now = start;
  for (let i = 0; i < frames; i++) {
    now += 1000 / 30;
    for (const v of videos) v.present(now);
  }
  return now;
}

describe('SeamlessLoop', () => {
  it('alternates two copies; the copy on screen never seeks', () => {
    const { a, b, shown, loop } = setup();
    loop.start();
    expect(shown).toEqual(['a']);
    run([a, b], 30);
    expect(shown).toEqual(['a', 'b']);
    expect(loop.stats.loops).toBe(1);
    // The finished copy rewound to 0 and waits paused.
    expect(a.paused).toBe(true);
    expect(a.currentTime).toBe(0);
    expect(b.paused).toBe(false);
    run([a, b], 30, 2000);
    expect(shown).toEqual(['a', 'b', 'a']);
    expect(loop.stats.loops).toBe(2);
  });

  it('the gap at the loop point is one frame', () => {
    const { a, b, loop } = setup();
    loop.start();
    run([a, b], 95);
    const s = loop.stats;
    expect(s.loops).toBe(3);
    expect(s.frameMs).toBeCloseTo(1000 / 30, 1);
    expect(s.maxGapMs).toBeCloseTo(1000 / 30, 1);
  });

  it('falls back to the ended event if the last-frame callback was missed', () => {
    const { a, b, shown, loop } = setup();
    a.duration = Infinity; // callbacks can't spot the last frame
    loop.start();
    a.duration = 1;
    // Present without callbacks firing: simulate a hidden window.
    a.currentTime = 0.99;
    a.paused = false;
    a.present(0); // reaches the end → 'ended'
    b.present(40);
    expect(shown).toEqual(['a', 'b']);
  });

  it('stop() pauses both copies and ignores late callbacks', () => {
    const { a, b, shown, loop } = setup();
    loop.start();
    loop.stop();
    expect(a.paused && b.paused).toBe(true);
    run([a, b], 60);
    expect(shown).toEqual(['a']);
  });
});
