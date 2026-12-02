/**
 * Seamless video looping (roadmap 1.3, ARCHITECTURE risk R9).
 *
 * `<video loop>` in Chromium seeks back to 0 when it reaches the end, and the
 * decoder restarts there: on big map videos that shows as a visible stall at
 * the loop point. Instead we keep two copies of the video. One plays; the
 * other waits, already decoded, on its first frame. When the playing copy
 * presents its last frame, the waiting copy starts, and as soon as it
 * presents a frame the map switches to it. The finished copy then rewinds and
 * becomes the waiting one. No seek ever happens on the copy that is on screen.
 *
 * Pure logic against a small interface (`LoopVideo`), so it is unit-tested
 * with fakes; in the app the two copies are real `HTMLVideoElement`s.
 */

export interface VideoFrameInfo {
  /** Presentation timestamp of the frame, in seconds. */
  mediaTime: number;
}

/** The parts of `HTMLVideoElement` the loop uses. */
export interface LoopVideo {
  readonly duration: number;
  currentTime: number;
  readonly paused: boolean;
  play(): Promise<void>;
  pause(): void;
  requestVideoFrameCallback(cb: (now: number, info: VideoFrameInfo) => void): number;
  cancelVideoFrameCallback(handle: number): void;
  addEventListener(type: 'ended', listener: () => void): void;
  removeEventListener(type: 'ended', listener: () => void): void;
}

export interface LoopStats {
  /** Completed loops. */
  loops: number;
  /** Time between the last frame of one pass and the first frame of the next, in ms. */
  lastGapMs: number | null;
  maxGapMs: number | null;
  /** Typical time between frames (for comparing the gap), in ms. */
  frameMs: number | null;
}

export class SeamlessLoop {
  readonly #videos: [LoopVideo, LoopVideo];
  readonly #onActiveChange: (video: LoopVideo) => void;
  #active = 0;
  #handles: (number | null)[] = [null, null];
  #lastMediaTime: number | null = null;
  #frameSec: number | null = null;
  #handingOver = false;
  #lastFrameAt: number | null = null;
  #stopped = true;
  #stats: LoopStats = { loops: 0, lastGapMs: null, maxGapMs: null, frameMs: null };
  readonly #onEnded: (() => void)[];

  /**
   * @param videos two copies of the same video, both loaded, paused and at time 0
   * @param onActiveChange called with the copy that should be on screen
   */
  constructor(videos: [LoopVideo, LoopVideo], onActiveChange: (video: LoopVideo) => void) {
    this.#videos = videos;
    this.#onActiveChange = onActiveChange;
    this.#onEnded = [0, 1].map((i) => () => {
      // Safety net: the last-frame callback was missed (e.g. the window was
      // hidden). Hand over now.
      if (i === this.#active && !this.#handingOver && !this.#stopped) this.#handOver(null);
    });
  }

  get active(): LoopVideo {
    return this.#videos[this.#active]!;
  }

  get stats(): LoopStats {
    return { ...this.#stats };
  }

  start(): void {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#videos.forEach((v, i) => v.addEventListener('ended', this.#onEnded[i]!));
    this.#onActiveChange(this.active);
    this.#watch(this.#active);
    void this.active.play().catch(() => {});
  }

  stop(): void {
    this.#stopped = true;
    this.#videos.forEach((v, i) => {
      v.removeEventListener('ended', this.#onEnded[i]!);
      const h = this.#handles[i];
      if (h !== null && h !== undefined) v.cancelVideoFrameCallback(h);
      this.#handles[i] = null;
      v.pause();
    });
  }

  #watch(i: number): void {
    const v = this.#videos[i]!;
    const h = this.#handles[i];
    if (h !== null && h !== undefined) v.cancelVideoFrameCallback(h);
    this.#handles[i] = v.requestVideoFrameCallback((now, info) => {
      this.#handles[i] = null;
      if (this.#stopped) return;
      this.#onFrame(i, now, info);
    });
  }

  #onFrame(i: number, now: number, info: VideoFrameInfo): void {
    if (i !== this.#active) {
      // The waiting copy presented its first frame: put it on screen.
      this.#finishHandOver(i, now);
      return;
    }
    if (this.#lastMediaTime !== null) {
      const d = info.mediaTime - this.#lastMediaTime;
      if (d > 0 && d < 1) {
        // Smallest step seen = the frame duration (dropped frames give bigger steps).
        this.#frameSec = this.#frameSec === null ? d : Math.min(this.#frameSec, d);
        this.#stats.frameMs = this.#frameSec * 1000;
      }
    }
    this.#lastMediaTime = info.mediaTime;
    this.#lastFrameAt = now;
    const v = this.#videos[i]!;
    const frame = this.#frameSec ?? 1 / 30;
    if (Number.isFinite(v.duration) && info.mediaTime + frame * 1.5 >= v.duration) {
      // This is the last frame of the pass.
      this.#handOver(now);
    } else {
      this.#watch(i);
    }
  }

  #handOver(lastFrameAt: number | null): void {
    if (this.#handingOver) return;
    this.#handingOver = true;
    if (lastFrameAt !== null) this.#lastFrameAt = lastFrameAt;
    const next = 1 - this.#active;
    this.#watch(next);
    void this.#videos[next]!.play().catch(() => {});
  }

  #finishHandOver(next: number, now: number): void {
    const prev = this.#active;
    this.#active = next;
    this.#handingOver = false;
    this.#lastMediaTime = null;
    this.#stats.loops++;
    if (this.#lastFrameAt !== null) {
      const gap = now - this.#lastFrameAt;
      this.#stats.lastGapMs = gap;
      this.#stats.maxGapMs = Math.max(this.#stats.maxGapMs ?? 0, gap);
    }
    this.#onActiveChange(this.active);
    // Rewind the copy that just finished; it waits on frame 0 for the next pass.
    const old = this.#videos[prev]!;
    old.pause();
    old.currentTime = 0;
    this.#watch(next);
  }
}
