// The app's CSP forbids eval; this makes Pixi use precompiled shader/uniform code.
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics, Sprite, Texture, VideoSource } from 'pixi.js';
import { GifSource, GifSprite } from 'pixi.js/gif';
import type { Grid, Layers, LayerId, PublishedMap } from '@tabletop/core';
import { FramePacer } from './frame-pacer';
import { mapFileKind } from './media';
import { DEFAULT_VIEW, screenToWorld, type View } from './view';
import { SeamlessLoop, type LoopStats, type LoopVideo } from './video-loop';

/**
 * What the renderer draws: the player payload's scene shape (the DM preview
 * builds the same shape from its working scene). Everything is in table-mm.
 */
export interface RenderScene {
  backgroundColor: string;
  layers: Layers;
  /** In draw order (bottom first) within each layer. */
  maps: PublishedMap[];
  grid: Grid;
}

export interface TableRendererOptions {
  /** The element the canvas fills. */
  container: HTMLElement;
  /** URL of a map asset (e.g. `tabletop-asset://session/<name>`). */
  assetUrl(asset: string): string;
  /**
   * Draw the scene's grid. Grid display and settings are roadmap step 1.4;
   * in 1.3 only the benchmark scene draws it.
   */
  showGrid?: boolean;
  /** Called when a map's asset can't be loaded or played. */
  onMapError?(mapId: string, message: string): void;
  /**
   * Most frames per second to draw: the refresh rate of the display the
   * canvas is on (see `frame-pacer.ts`). `null` = uncapped (benchmark only).
   * Default 60.
   */
  maxFps?: number | null;
  /** Called after each drawn frame (diagnostics and tests). */
  onFrame?(renders: number): void;
  /** Size of the drawing area in CSS px and the device-pixel ratio. */
  width: number;
  height: number;
  resolution: number;
}

export interface VideoQuality {
  widthPx: number;
  heightPx: number;
  droppedFrames: number;
  totalFrames: number;
}

export interface RendererStats {
  /** Maps whose asset has finished loading. */
  loadedMaps: number;
  /** Per video map: loop statistics. */
  videoLoops: Record<string, LoopStats>;
  /** Per video map: decoder statistics (all copies added up). */
  videoQuality: Record<string, VideoQuality>;
  /** Frames actually drawn since the renderer started. */
  renders: number;
  /** The frame cap in use (null = uncapped). */
  maxFps: number | null;
  /** Something animated (video, GIF) is on screen, so frames keep being drawn. */
  animating: boolean;
}

const LAYER_ORDER: LayerId[] = ['background', 'map', 'foreground'];

/** A map on the table: a container (placement) holding the sprite for its media. */
class MapNode {
  /** Position, rotation and opacity; the media sprite inside is sized in mm. */
  readonly display = new Container();
  #map: PublishedMap;
  #sprite: Sprite | null = null;
  #loop: SeamlessLoop | null = null;
  #videos: HTMLVideoElement[] = [];
  #textures: Texture[] = [];
  #destroyed = false;
  #animated = false;
  loaded = false;

  constructor(
    map: PublishedMap,
    private readonly url: string,
    private readonly onError: (message: string) => void,
    private readonly onLoaded: () => void,
    /** Something visible changed (e.g. the loop switched video copies). */
    private readonly onChanged: () => void,
  ) {
    this.#map = map;
    this.update(map);
    void this.#load().catch((e: unknown) => {
      if (!this.#destroyed) this.onError(e instanceof Error ? e.message : String(e));
    });
  }

  get asset(): string {
    return this.#map.asset;
  }

  get loop(): boolean {
    return this.#map.loop;
  }

  /** A loaded video or GIF: frames must keep being drawn. */
  get animated(): boolean {
    return this.loaded && this.#animated;
  }

  get loopStats(): LoopStats | null {
    return this.#loop?.stats ?? null;
  }

  get videoQuality(): VideoQuality | null {
    if (this.#videos.length === 0) return null;
    const q = { widthPx: 0, heightPx: 0, droppedFrames: 0, totalFrames: 0 };
    for (const v of this.#videos) {
      const p = v.getVideoPlaybackQuality();
      q.droppedFrames += p.droppedVideoFrames;
      q.totalFrames += p.totalVideoFrames;
      q.widthPx = v.videoWidth;
      q.heightPx = v.videoHeight;
    }
    return q;
  }

  update(map: PublishedMap): void {
    this.#map = map;
    const d = this.display;
    d.position.set(map.centerMm.x, map.centerMm.y);
    d.rotation = (map.rotationDeg * Math.PI) / 180;
    d.alpha = map.opacity;
    this.#applySize();
  }

  #applySize(): void {
    const s = this.#sprite;
    if (!s) return;
    s.width = this.#map.widthMm;
    s.height = this.#map.heightMm;
  }

  #setSprite(sprite: Sprite): void {
    sprite.anchor.set(0.5);
    this.#sprite = sprite;
    this.display.addChild(sprite);
    this.#applySize();
  }

  #show(texture: Texture): void {
    if (this.#destroyed || !this.#sprite) return;
    this.#sprite.texture = texture;
    this.#applySize();
    this.onChanged();
  }

  async #load(): Promise<void> {
    const kind = mapFileKind(this.#map.asset);
    if (kind === 'image') await this.#loadImage();
    else if (kind === 'gif') await this.#loadGif();
    else if (kind === 'video') await this.#loadVideo();
    else throw new Error(`unsupported map file: ${this.#map.asset}`);
    if (this.#destroyed) return;
    this.loaded = true;
    this.onLoaded();
  }

  async #loadImage(): Promise<void> {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = this.url;
    await img.decode();
    if (this.#destroyed) return;
    const tex = Texture.from(img);
    this.#textures.push(tex);
    this.#setSprite(new Sprite(tex));
  }

  async #loadGif(): Promise<void> {
    const res = await fetch(this.url);
    if (!res.ok) throw new Error(`could not load the GIF (${res.status})`);
    const source = GifSource.from(await res.arrayBuffer());
    if (this.#destroyed) {
      source.destroy();
      return;
    }
    this.#animated = true;
    this.#setSprite(new GifSprite({ source, autoPlay: true, loop: true }));
  }

  async #loadVideo(): Promise<void> {
    const copies = this.#map.loop ? 2 : 1;
    for (let i = 0; i < copies; i++) this.#videos.push(createVideo(this.url));
    await Promise.all(this.#videos.map(waitForFirstFrame));
    if (this.#destroyed) return;
    const textures = new Map<LoopVideo, Texture>();
    for (const v of this.#videos) {
      const tex = new Texture({
        source: new VideoSource({ resource: v, autoPlay: false, autoLoad: true }),
      });
      this.#textures.push(tex);
      textures.set(v, tex);
    }
    const first = this.#videos[0]!;
    this.#animated = true;
    this.#setSprite(new Sprite(textures.get(first)!));
    if (this.#map.loop) {
      this.#loop = new SeamlessLoop([first, this.#videos[1]!], (v) => this.#show(textures.get(v)!));
      this.#loop.start();
    } else {
      void first.play().catch(() => {});
    }
  }

  destroy(): void {
    this.#destroyed = true;
    this.#loop?.stop();
    for (const v of this.#videos) {
      v.pause();
      v.removeAttribute('src');
      v.load(); // releases the decoder
    }
    this.display.destroy({ children: true });
    for (const t of this.#textures) t.destroy(true);
    this.#videos = [];
    this.#textures = [];
  }
}

function createVideo(url: string): HTMLVideoElement {
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.loop = false;
  v.src = url;
  return v;
}

function waitForFirstFrame(v: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (v.readyState >= 2) return resolve();
    const done = () => {
      v.removeEventListener('loadeddata', done);
      v.removeEventListener('error', fail);
      resolve();
    };
    const fail = () => {
      v.removeEventListener('loadeddata', done);
      v.removeEventListener('error', fail);
      const code = v.error?.code;
      reject(
        new Error(
          code === 4
            ? 'this video format or codec is not supported'
            : `could not load the video (${v.error?.message || `error ${code}`})`,
        ),
      );
    };
    v.addEventListener('loadeddata', done);
    v.addEventListener('error', fail);
  });
}

/**
 * The table renderer (ARCHITECTURE §3.3 layers 1–3 + grid), shared by the DM
 * preview and the player output. Draws a `RenderScene` through a `View`.
 */
export class TableRenderer {
  readonly app: Application;
  readonly #opts: TableRendererOptions;
  readonly #world = new Container();
  readonly #layers: Record<LayerId, Container>;
  readonly #grid = new Graphics();
  readonly #nodes = new Map<string, MapNode>();
  #scene: RenderScene | null = null;
  #view: View = DEFAULT_VIEW;
  #size = { width: 0, height: 0 };
  #loadedCount = 0;
  #showGrid: boolean;
  readonly #pacer: FramePacer;
  #raf = 0;
  #destroyed = false;

  private constructor(app: Application, opts: TableRendererOptions) {
    this.app = app;
    this.#opts = opts;
    this.#showGrid = opts.showGrid ?? false;
    this.#layers = {
      background: new Container({ label: 'background' }),
      map: new Container({ label: 'map' }),
      foreground: new Container({ label: 'foreground' }),
    };
    for (const id of LAYER_ORDER) this.#world.addChild(this.#layers[id]);
    this.#world.addChild(this.#grid);
    app.stage.addChild(this.#world);
    this.#size = { width: opts.width, height: opts.height };
    this.#pacer = new FramePacer(opts.maxFps);
    this.#applyView();
    // Pixi's own ticker would draw on every animation frame; we pace frames ourselves.
    app.ticker.stop();
    const frame = (now: number) => {
      if (this.#destroyed) return;
      if (this.#pacer.shouldRender(now)) {
        app.render();
        this.#opts.onFrame?.(this.#pacer.renders);
      }
      this.#raf = requestAnimationFrame(frame);
    };
    this.#raf = requestAnimationFrame(frame);
  }

  static async create(opts: TableRendererOptions): Promise<TableRenderer> {
    const app = new Application();
    await app.init({
      width: Math.max(1, opts.width),
      height: Math.max(1, opts.height),
      resolution: opts.resolution,
      autoDensity: true,
      antialias: true,
      background: '#000000',
      preference: 'webgl',
      powerPreference: 'high-performance',
      hello: false,
      autoStart: false,
    });
    const canvas = app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    opts.container.appendChild(canvas);
    return new TableRenderer(app, opts);
  }

  get view(): View {
    return this.#view;
  }

  get size(): { width: number; height: number } {
    return { ...this.#size };
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  stats(): RendererStats {
    const videoLoops: Record<string, LoopStats> = {};
    const videoQuality: Record<string, VideoQuality> = {};
    for (const [id, n] of this.#nodes) {
      const s = n.loopStats;
      if (s) videoLoops[id] = s;
      const q = n.videoQuality;
      if (q) videoQuality[id] = q;
    }
    const p = this.#pacer.state;
    return {
      loadedMaps: this.#loadedCount,
      videoLoops,
      videoQuality,
      renders: p.renders,
      maxFps: p.maxFps,
      animating: p.animating,
    };
  }

  /** Frame cap: the refresh rate of the display the canvas is on; `null` = uncapped (benchmark only). */
  setMaxFps(maxFps: number | null): void {
    this.#pacer.setMaxFps(maxFps);
  }

  /** Stop drawing (e.g. while something else covers the canvas). */
  setPaused(paused: boolean): void {
    this.#pacer.setPaused(paused);
  }

  /** Draw again on the next allowed frame. */
  invalidate(): void {
    this.#pacer.invalidate();
  }

  #updateAnimating(): void {
    let animating = false;
    for (const n of this.#nodes.values()) {
      if (n.animated) {
        animating = true;
        break;
      }
    }
    this.#pacer.setAnimating(animating);
    this.#pacer.invalidate();
  }

  /** Draw the grid (step 1.3: benchmark only; grid settings arrive in 1.4). */
  setShowGrid(on: boolean): void {
    this.#showGrid = on;
    this.#drawGrid();
  }

  /** GPU name as WebGL reports it (e.g. "ANGLE (NVIDIA GeForce RTX 2060 …)"), if available. */
  gpuDescription(): string | null {
    const gl = (this.app.renderer as unknown as { gl?: WebGLRenderingContext }).gl;
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
  }

  resize(width: number, height: number, resolution: number): void {
    this.#size = { width, height };
    this.app.renderer.resize(Math.max(1, width), Math.max(1, height), resolution);
    // autoDensity sets a CSS size in px; keep the canvas filling its container.
    this.app.canvas.style.width = '100%';
    this.app.canvas.style.height = '100%';
    this.#applyView();
  }

  setView(view: View): void {
    this.#view = view;
    this.#applyView();
  }

  setScene(scene: RenderScene | null): void {
    this.#scene = scene;
    this.app.renderer.background.color = scene?.backgroundColor ?? '#000000';
    const wanted = new Set(scene?.maps.map((m) => m.id) ?? []);
    for (const [id, node] of this.#nodes) {
      const m = scene?.maps.find((x) => x.id === id);
      // A new asset or loop setting means new media: rebuild the node.
      if (!wanted.has(id) || !m || m.asset !== node.asset || m.loop !== node.loop) {
        if (node.loaded) this.#loadedCount--;
        node.destroy();
        this.#nodes.delete(id);
      }
    }
    for (const id of LAYER_ORDER) this.#layers[id].removeChildren();
    if (scene) {
      for (const id of LAYER_ORDER) {
        const layer = this.#layers[id];
        layer.visible = scene.layers[id].visible;
        layer.alpha = scene.layers[id].opacity;
      }
      for (const m of scene.maps) {
        let node = this.#nodes.get(m.id);
        if (node) node.update(m);
        else {
          node = new MapNode(
            m,
            this.#opts.assetUrl(m.asset),
            (msg) => this.#opts.onMapError?.(m.id, msg),
            () => {
              this.#loadedCount++;
              this.#updateAnimating();
            },
            () => this.#pacer.invalidate(),
          );
          this.#nodes.set(m.id, node);
        }
        this.#layers[m.layer].addChild(node.display);
      }
    }
    this.#drawGrid();
    this.#updateAnimating();
  }

  #applyView(): void {
    const v = this.#view;
    const w = this.#world;
    w.pivot.set(v.centerMm.x, v.centerMm.y);
    w.position.set(this.#size.width / 2, this.#size.height / 2);
    w.rotation = (v.rotationDeg * Math.PI) / 180;
    w.scale.set(v.pxPerMm);
    this.#drawGrid();
  }

  /** Square grid over the visible area (grid settings and other grid types: step 1.4). */
  #drawGrid(): void {
    const g = this.#grid;
    this.#pacer.invalidate();
    g.clear();
    const grid = this.#scene?.grid;
    if (!this.#showGrid || !grid || grid.type !== 'square') return;
    const { width, height } = this.#size;
    const corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: 0, y: height },
      { x: width, y: height },
    ].map((p) => screenToWorld(this.#view, { width, height }, p));
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const s = grid.sizeMm;
    const ox = grid.originMm.x;
    const oy = grid.originMm.y;
    const x0 = Math.floor((Math.min(...xs) - ox) / s) * s + ox;
    const x1 = Math.ceil((Math.max(...xs) - ox) / s) * s + ox;
    const y0 = Math.floor((Math.min(...ys) - oy) / s) * s + oy;
    const y1 = Math.ceil((Math.max(...ys) - oy) / s) * s + oy;
    if ((x1 - x0) / s > 2000 || (y1 - y0) / s > 2000) return; // zoomed far out
    for (let x = x0; x <= x1 + 1e-9; x += s) g.moveTo(x, y0).lineTo(x, y1);
    for (let y = y0; y <= y1 + 1e-9; y += s) g.moveTo(x0, y).lineTo(x1, y);
    g.stroke({ width: grid.lineWidthMm, color: grid.color, alpha: grid.opacity });
  }

  destroy(): void {
    this.#destroyed = true;
    cancelAnimationFrame(this.#raf);
    for (const n of this.#nodes.values()) n.destroy();
    this.#nodes.clear();
    this.app.destroy({ removeView: true }, { children: true });
  }
}
