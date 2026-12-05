// The app's CSP forbids eval; this makes Pixi use precompiled shader/uniform code.
import 'pixi.js/unsafe-eval';
import {
  Application,
  Container,
  Graphics,
  Mesh,
  MeshGeometry,
  RenderTexture,
  Sprite,
  Text,
  Texture,
  VideoSource,
} from 'pixi.js';
import { GifSource, GifSprite } from 'pixi.js/gif';
import {
  gridSegments,
  quadToQuad,
  rectQuad,
  squareGridSegments,
  warpMeshVertices,
  type Fog,
  type FogOperation,
  type Grid,
  type Layers,
  type LayerId,
  type PublishedMap,
  type Quad,
  type Vec2,
} from '@tabletop/core';
import type { CalibrationOverlay } from './calibration-overlay';
import { FogLayer, PLAYER_FOG_STYLE, type FogStyle } from './fog-layer';
import { FramePacer } from './frame-pacer';
import { mapFileKind } from './media';
import { DEFAULT_VIEW, screenToWorld, worldToScreen, type View } from './view';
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
  /** Manual fog of war; drawn above the grid. */
  fog: Fog;
}

/** DM-only drawing aids for the fog tools (brush outline, shape being drawn), in table-mm. */
export interface ToolOverlay {
  circles: { centerMm: Vec2; radiusMm: number }[];
  lines: { pointsMm: Vec2[]; closed: boolean }[];
}

export interface TableRendererOptions {
  /** The element the canvas fills. */
  container: HTMLElement;
  /** URL of a map asset (e.g. `tabletop-asset://session/<name>`). */
  assetUrl(asset: string): string;
  /** Called when a map's asset can't be loaded or played. */
  onMapError?(mapId: string, message: string): void;
  /**
   * Most frames per second to draw: the refresh rate of the display the
   * canvas is on (see `frame-pacer.ts`). `null` = uncapped (benchmark only).
   * Default 60.
   */
  maxFps?: number | null;
  /** Called when a scene switch is over: every new map is on screen (diagnostics and tests). */
  onSwitch?(stats: SwitchStats): void;
  /** Called after each drawn frame (diagnostics and tests). */
  onFrame?(renders: number): void;
  /** How fog looks: opaque for players (default), semi-transparent for the DM. */
  fogStyle?: FogStyle;
  /** Size of the drawing area in CSS px and the device-pixel ratio. */
  width: number;
  height: number;
  resolution: number;
}

/** A map file to load ahead of time (roadmap 1.6 preloading). */
export interface PreloadMedia {
  asset: string;
  loop: boolean;
}

/** How the last scene switch went: time until every map was on screen. */
export interface SwitchStats {
  ms: number;
  /** Maps that had to be loaded from disk (0 = everything was preloaded). */
  freshLoads: number;
}

/** Map media kept loaded but off screen: few, because big maps use a lot of video memory. */
export const MAX_CACHED_MAPS = 6;
export const MAX_CACHED_VIDEOS = 2;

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
  /** Frames that failed to draw (each is retried on the next frame). */
  renderErrors: number;
  lastRenderError: string | null;
  /** Fog raster tiles in use. */
  fogTiles: number;
  /** Loaded map media kept off screen for a quick switch. */
  cachedMaps: number;
  /** The last scene switch (null until one finished). */
  lastSwitch: SwitchStats | null;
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

  /** Load or playback error (kept so a cached node can report it once shown). */
  error: string | null = null;
  #paused: boolean;
  #gif: GifSprite | null = null;

  constructor(
    map: PublishedMap,
    private readonly url: string,
    private readonly events: {
      error(node: MapNode, message: string): void;
      loaded(node: MapNode): void;
      /** Something visible changed (e.g. the loop switched video copies). */
      changed(): void;
    },
    /** Off screen (preloading): load, but don't play. */
    paused = false,
  ) {
    this.#map = map;
    this.#paused = paused;
    this.update(map);
    void this.#load().catch((e: unknown) => {
      if (this.#destroyed) return;
      this.error = e instanceof Error ? e.message : String(e);
      this.events.error(this, this.error);
    });
  }

  get id(): string {
    return this.#map.id;
  }

  get key(): string {
    return mediaKey(this.#map);
  }

  get isVideo(): boolean {
    return mapFileKind(this.#map.asset) === 'video';
  }

  /** The textures to upload to the GPU ahead of the first frame. */
  get textures(): readonly Texture[] {
    return this.#textures;
  }

  /** Stops playback while off screen. */
  pause(): void {
    if (this.#paused) return;
    this.#paused = true;
    this.#loop?.stop();
    for (const v of this.#videos) v.pause();
    this.#gif?.stop();
  }

  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    if (!this.loaded) return; // starts when loading finishes
    if (this.#loop) this.#loop.start();
    else void this.#videos[0]?.play().catch(() => {});
    this.#gif?.play();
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
    this.events.changed();
  }

  async #load(): Promise<void> {
    const kind = mapFileKind(this.#map.asset);
    if (kind === 'image') await this.#loadImage();
    else if (kind === 'gif') await this.#loadGif();
    else if (kind === 'video') await this.#loadVideo();
    else throw new Error(`unsupported map file: ${this.#map.asset}`);
    if (this.#destroyed) return;
    this.loaded = true;
    if (this.#paused) this.#gif?.stop();
    this.events.loaded(this);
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
    this.#gif = new GifSprite({ source, autoPlay: true, loop: true });
    this.#setSprite(this.#gif);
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
      if (!this.#paused) this.#loop.start();
    } else if (!this.#paused) {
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

/** Two maps can share loaded media when they show the same file with the same loop setting. */
function mediaKey(m: { asset: string; loop: boolean }): string {
  return `${m.loop ? 'loop' : 'once'}:${m.asset}`;
}

/** Placement for a map loaded ahead of time (replaced when it's shown). */
function preloadPlacement(m: PreloadMedia): PublishedMap {
  return {
    id: `preload:${mediaKey(m)}`,
    layer: 'map',
    media: mapFileKind(m.asset) === 'video' ? 'video' : 'image',
    asset: m.asset,
    centerMm: { x: 0, y: 0 },
    widthMm: 1,
    heightMm: 1,
    rotationDeg: 0,
    opacity: 1,
    loop: m.loop,
  };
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

/** Output warp mesh density: 64 × 36 cells stay within 0.1 px of the exact warp (calibration tests). */
const WARP_COLS = 64;
const WARP_ROWS = 36;

const OVERLAY_COLOR = 0xffffff;
const OVERLAY_ACCENT = 0xffc533;

/**
 * The table renderer (ARCHITECTURE §3.3 layers 1–3 + grid + output warp),
 * shared by the DM preview and the player output. Draws a `RenderScene`
 * through a `View`; the player output adds its calibration: warp + mirror.
 *
 * Stage: `#output` (mirror) → either `#flat` directly, or (warp on) a mesh
 * textured with `#flat` rendered offscreen. `#flat` holds the scene
 * background, the world (table-mm: layers + grid) and the calibration
 * overlay (output pixels).
 */
export class TableRenderer {
  readonly app: Application;
  readonly #opts: TableRendererOptions;
  readonly #output = new Container({ label: 'output' });
  readonly #flat = new Container({ label: 'flat' });
  readonly #background = new Graphics();
  readonly #world = new Container();
  readonly #layers: Record<LayerId, Container>;
  readonly #grid = new Graphics();
  readonly #fog: FogLayer;
  readonly #tools = new Graphics();
  #toolSpec: ToolOverlay | null = null;
  readonly #overlay = new Container({ label: 'calibration-overlay' });
  /** Maps on screen, by map id. */
  readonly #nodes = new Map<string, MapNode>();
  /** Loaded media off screen, least recently used first. */
  #cache: MapNode[] = [];
  /** Media keys asked for by the latest `preload()` (kept over older cache entries). */
  #preloadKeys = new Set<string>();
  #switch: { startedAt: number; freshLoads: number } | null = null;
  #lastSwitch: SwitchStats | null = null;
  #scene: RenderScene | null = null;
  #view: View = DEFAULT_VIEW;
  #size = { width: 0, height: 0 };
  #resolution: number;
  #mirror = false;
  /** Warp corners as fractions of the output (null = no warp). */
  #warp: Quad | null = null;
  #warpTarget: RenderTexture | null = null;
  #warpMesh: Mesh<MeshGeometry> | null = null;
  #overlaySpec: CalibrationOverlay | null = null;
  readonly #pacer: FramePacer;
  #raf = 0;
  #destroyed = false;
  #renderErrors = 0;
  #lastRenderError: string | null = null;

  private constructor(app: Application, opts: TableRendererOptions) {
    this.app = app;
    this.#opts = opts;
    this.#resolution = opts.resolution;
    this.#layers = {
      background: new Container({ label: 'background' }),
      map: new Container({ label: 'map' }),
      foreground: new Container({ label: 'foreground' }),
    };
    for (const id of LAYER_ORDER) this.#world.addChild(this.#layers[id]);
    this.#fog = new FogLayer(opts.fogStyle ?? PLAYER_FOG_STYLE);
    this.#world.addChild(this.#grid, this.#fog.container, this.#tools);
    this.#flat.addChild(this.#background, this.#world, this.#overlay);
    this.#output.addChild(this.#flat);
    app.stage.addChild(this.#output);
    this.#size = { width: opts.width, height: opts.height };
    this.#pacer = new FramePacer(opts.maxFps);
    this.#applyView();
    // Pixi's own ticker would draw on every animation frame; we pace frames ourselves.
    app.ticker.stop();
    const frame = (now: number) => {
      if (this.#destroyed) return;
      // Schedule the next frame first: one failed frame must never freeze the table.
      this.#raf = requestAnimationFrame(frame);
      if (!this.#pacer.shouldRender(now)) return;
      this.#draw();
    };
    this.#raf = requestAnimationFrame(frame);
  }

  /** Draws the stage once (output warp first, if on). Errors are counted, and retried next frame. */
  #draw(): boolean {
    try {
      if (this.#warpTarget) {
        this.app.renderer.render({ container: this.#flat, target: this.#warpTarget, clear: true });
      }
      this.app.render();
      this.#finishSwitch();
      this.#opts.onFrame?.(this.#pacer.renders);
      return true;
    } catch (e) {
      this.#renderErrors++;
      this.#lastRenderError = e instanceof Error ? e.message : String(e);
      if (this.#renderErrors <= 3) console.error('drawing a frame failed', e);
      // Try again on the next frame.
      this.#pacer.invalidate();
      return false;
    }
  }

  /**
   * Benchmark only: draws one frame right now, outside the frame pacer and the
   * display's frame clock, and waits until the GPU has finished it. The
   * benchmark calls this in its own loop to measure how fast the PC can draw
   * (not how fast the display refreshes). Pause the pacer while doing this.
   */
  drawNowAndWait(): void {
    this.#pacer.countFrame();
    if (!this.#draw()) return;
    const gl = (this.app.renderer as unknown as { gl?: WebGLRenderingContext }).gl;
    // Reading one pixel back makes the CPU wait until the GPU has drawn the frame.
    gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.#syncPixel);
  }
  readonly #syncPixel = new Uint8Array(4);

  static async create(opts: TableRendererOptions): Promise<TableRenderer> {
    const app = new Application();
    await app.init({
      width: Math.max(1, opts.width),
      height: Math.max(1, opts.height),
      resolution: opts.resolution,
      autoDensity: true,
      antialias: true,
      // Outside the (warped) output stays black: no light spills onto the table.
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
    let loadedMaps = 0;
    for (const n of this.#nodes.values()) if (n.loaded) loadedMaps++;
    return {
      loadedMaps,
      videoLoops,
      videoQuality,
      renders: p.renders,
      maxFps: p.maxFps,
      animating: p.animating,
      renderErrors: this.#renderErrors,
      lastRenderError: this.#lastRenderError,
      fogTiles: this.#fog.tileCount,
      cachedMaps: this.#cache.length,
      lastSwitch: this.#lastSwitch ? { ...this.#lastSwitch } : null,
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
    this.#resolution = resolution;
    this.app.renderer.resize(Math.max(1, width), Math.max(1, height), resolution);
    // autoDensity sets a CSS size in px; keep the canvas filling its container.
    this.app.canvas.style.width = '100%';
    this.app.canvas.style.height = '100%';
    this.#applyOutput();
    this.#applyView();
  }

  setView(view: View): void {
    this.#view = view;
    this.#applyView();
  }

  /**
   * Output calibration (player output only): `mirror` flips left-right (rear
   * projection); `warpCorners` (fractions of the output: top-left, top-right,
   * bottom-right, bottom-left) maps the output rectangle onto that shape.
   * `null` corners = no warp (no offscreen pass).
   */
  setOutputCalibration(mirror: boolean, warpCorners: Quad | null): void {
    this.#mirror = mirror;
    this.#warp = warpCorners;
    this.#applyOutput();
  }

  /** Calibration pattern shown instead of the scene (null = back to the scene). */
  setOverlay(overlay: CalibrationOverlay | null): void {
    this.#overlaySpec = overlay;
    this.#world.visible = overlay === null;
    this.#drawOverlay();
    this.#drawBackground();
  }

  setScene(scene: RenderScene | null): void {
    this.#scene = scene;
    this.#drawBackground();
    const byId = new Map(scene?.maps.map((m) => [m.id, m]) ?? []);
    for (const [id, node] of this.#nodes) {
      const m = byId.get(id);
      // Gone, or new media (asset or loop setting): take it off screen, keep it loaded.
      if (!m || mediaKey(m) !== node.key) {
        this.#nodes.delete(id);
        this.#park(node);
      }
    }
    for (const id of LAYER_ORDER) this.#layers[id].removeChildren();
    let added = 0;
    let freshLoads = 0;
    if (scene) {
      for (const id of LAYER_ORDER) {
        const layer = this.#layers[id];
        layer.visible = scene.layers[id].visible;
        layer.alpha = scene.layers[id].opacity;
      }
      for (const m of scene.maps) {
        let node = this.#nodes.get(m.id);
        if (!node) {
          added++;
          node = this.#takeCached(m) ?? undefined;
          if (node) {
            node.update(m);
            node.resume();
            if (node.error) this.#opts.onMapError?.(m.id, node.error);
          } else {
            freshLoads++;
            node = this.#createNode(m, false);
          }
          this.#nodes.set(m.id, node);
        } else node.update(m);
        this.#layers[m.layer].addChild(node.display);
      }
    }
    if (added > 0) this.#switch = { startedAt: performance.now(), freshLoads };
    this.#trimCache();
    this.#drawGrid();
    this.#fog.setFog(scene?.fog ?? null);
    this.#updateAnimating();
  }

  /**
   * Loads map files ahead of time, off screen (e.g. the next scene), so
   * switching to a scene that shows them takes no loading. Replaces the
   * previous preload list; the cache stays small (`MAX_CACHED_MAPS`).
   */
  preload(media: PreloadMedia[]): void {
    this.#preloadKeys = new Set(media.map(mediaKey));
    const have = new Set([...this.#nodes.values(), ...this.#cache].map((n) => n.key));
    for (const m of media) {
      const key = mediaKey(m);
      if (have.has(key)) {
        // Recently wanted again: move it to the end (least likely to be dropped).
        const i = this.#cache.findIndex((n) => n.key === key);
        if (i >= 0) this.#cache.push(...this.#cache.splice(i, 1));
        continue;
      }
      have.add(key);
      this.#cache.push(this.#createNode(preloadPlacement(m), true));
    }
    this.#trimCache();
  }

  /** Drops every off-screen map (e.g. the benchmark's video). The next `preload()` loads its list again. */
  clearCache(): void {
    for (const n of this.#cache) n.destroy();
    this.#cache = [];
  }

  #createNode(m: PublishedMap, offScreen: boolean): MapNode {
    return new MapNode(
      m,
      this.#opts.assetUrl(m.asset),
      {
        error: (node, msg) => {
          if (this.#nodes.get(node.id) === node) this.#opts.onMapError?.(node.id, msg);
          this.#pacer.invalidate();
        },
        loaded: (node) => {
          this.#upload(node);
          if (this.#nodes.get(node.id) === node) this.#updateAnimating();
        },
        changed: () => this.#pacer.invalidate(),
      },
      offScreen,
    );
  }

  /** Sends a loaded image to the GPU now, so the frame that first shows it doesn't wait for that. */
  #upload(node: MapNode): void {
    const textures = this.app.renderer.texture as unknown as {
      initSource?(source: Texture['source']): void;
    };
    for (const t of node.textures) {
      try {
        textures.initSource?.(t.source);
      } catch {
        // Uploaded on first draw instead.
      }
    }
  }

  #park(node: MapNode): void {
    node.pause();
    node.display.removeFromParent();
    this.#cache.push(node);
  }

  #takeCached(m: PublishedMap): MapNode | null {
    const key = mediaKey(m);
    for (let i = this.#cache.length - 1; i >= 0; i--) {
      if (this.#cache[i]!.key === key) return this.#cache.splice(i, 1)[0]!;
    }
    return null;
  }

  /** Drops the least recently used cached media beyond the limits (preload targets last). */
  #trimCache(): void {
    const over = () =>
      this.#cache.length > MAX_CACHED_MAPS ||
      this.#cache.filter((n) => n.isVideo).length > MAX_CACHED_VIDEOS;
    while (over()) {
      const videosOver = this.#cache.filter((n) => n.isVideo).length > MAX_CACHED_VIDEOS;
      const candidates = this.#cache.filter((n) => !videosOver || n.isVideo);
      const victim =
        candidates.find((n) => !this.#preloadKeys.has(n.key)) ?? candidates[0] ?? this.#cache[0]!;
      this.#cache.splice(this.#cache.indexOf(victim), 1);
      victim.destroy();
    }
  }

  /** After a drawn frame: the switch is over once every map on screen is loaded (or failed). */
  #finishSwitch(): void {
    const sw = this.#switch;
    if (!sw) return;
    for (const n of this.#nodes.values()) if (!n.loaded && n.error === null) return;
    this.#switch = null;
    this.#lastSwitch = {
      ms: Math.round((performance.now() - sw.startedAt) * 10) / 10,
      freshLoads: sw.freshLoads,
    };
    this.#opts.onSwitch?.(this.#lastSwitch);
  }

  /**
   * A fog operation the DM is still drawing (brush stroke, shape), shown on
   * top of the scene's fog until the scene contains an operation with the same
   * id (then it is dropped by itself, so the change never flickers). `null` =
   * cancel.
   */
  setFogPreview(op: FogOperation | null): void {
    this.#fog.setPreview(op);
    this.#pacer.invalidate();
  }

  /** Fog density 0 (clear) – 255 (fogged) at a table-mm point, preview included. */
  fogAt(p: Vec2): number {
    return this.#fog.valueAt(p);
  }

  /** DM drawing aids for the fog tools (null = none). */
  setToolOverlay(overlay: ToolOverlay | null): void {
    this.#toolSpec = overlay;
    this.#drawTools();
  }

  #drawTools(): void {
    const g = this.#tools;
    g.clear();
    this.#pacer.invalidate();
    const spec = this.#toolSpec;
    if (!spec) return;
    const w = 1.5 * this.#devicePxMm() * this.#resolution; // 1.5 CSS px
    for (const c of spec.circles) g.circle(c.centerMm.x, c.centerMm.y, c.radiusMm);
    for (const l of spec.lines) {
      const [first, ...rest] = l.pointsMm;
      if (!first) continue;
      g.moveTo(first.x, first.y);
      for (const p of rest) g.lineTo(p.x, p.y);
      if (l.closed) g.closePath();
    }
    g.stroke({ width: w * 2.5, color: 0x000000, alpha: 0.6 });
    for (const c of spec.circles) g.circle(c.centerMm.x, c.centerMm.y, c.radiusMm);
    for (const l of spec.lines) {
      const [first, ...rest] = l.pointsMm;
      if (!first) continue;
      g.moveTo(first.x, first.y);
      for (const p of rest) g.lineTo(p.x, p.y);
      if (l.closed) g.closePath();
    }
    g.stroke({ width: w, color: 0xffc533, alpha: 1 });
  }

  #drawBackground(): void {
    const { width, height } = this.#size;
    const color = this.#overlaySpec ? '#000000' : (this.#scene?.backgroundColor ?? '#000000');
    this.#background.clear().rect(0, 0, Math.max(1, width), Math.max(1, height)).fill(color);
    this.#pacer.invalidate();
  }

  /** Mirror and warp: the last steps before the screen. */
  #applyOutput(): void {
    const { width, height } = this.#size;
    this.#output.scale.x = this.#mirror ? -1 : 1;
    this.#output.x = this.#mirror ? width : 0;
    if (this.#warp) {
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      if (!this.#warpTarget) {
        this.#warpTarget = RenderTexture.create({
          width: w,
          height: h,
          resolution: this.#resolution,
          antialias: false,
        });
        const uvs = new Float32Array((WARP_COLS + 1) * (WARP_ROWS + 1) * 2);
        let k = 0;
        for (let j = 0; j <= WARP_ROWS; j++) {
          for (let i = 0; i <= WARP_COLS; i++) {
            uvs[k++] = i / WARP_COLS;
            uvs[k++] = j / WARP_ROWS;
          }
        }
        const indices = new Uint32Array(WARP_COLS * WARP_ROWS * 6);
        k = 0;
        for (let j = 0; j < WARP_ROWS; j++) {
          for (let i = 0; i < WARP_COLS; i++) {
            const a = j * (WARP_COLS + 1) + i;
            const b = a + 1;
            const c = a + WARP_COLS + 1;
            const d = c + 1;
            // Split along the top-right → bottom-left diagonal (as warpMeshError assumes).
            indices.set([a, b, c, b, d, c], k);
            k += 6;
          }
        }
        const geometry = new MeshGeometry({
          positions: new Float32Array(uvs.length),
          uvs,
          indices,
        });
        this.#warpMesh = new Mesh({ geometry, texture: this.#warpTarget });
      } else {
        this.#warpTarget.resize(w, h, this.#resolution);
      }
      const corners = this.#warp.map((c) => ({ x: c.x * w, y: c.y * h })) as Quad;
      const m = quadToQuad(rectQuad(w, h), corners);
      this.#warpMesh!.geometry.positions = warpMeshVertices(m, w, h, WARP_COLS, WARP_ROWS);
      if (this.#flat.parent === this.#output) this.#output.removeChild(this.#flat);
      if (this.#warpMesh!.parent !== this.#output) this.#output.addChild(this.#warpMesh!);
    } else {
      if (this.#warpMesh) {
        this.#output.removeChild(this.#warpMesh);
        this.#warpMesh.destroy();
        this.#warpMesh = null;
      }
      this.#warpTarget?.destroy(true);
      this.#warpTarget = null;
      if (this.#flat.parent !== this.#output) this.#output.addChild(this.#flat);
    }
    this.#pacer.invalidate();
  }

  #applyView(): void {
    const v = this.#view;
    const w = this.#world;
    w.pivot.set(v.centerMm.x, v.centerMm.y);
    w.position.set(this.#size.width / 2, this.#size.height / 2);
    w.rotation = (v.rotationDeg * Math.PI) / 180;
    w.scale.set(v.pxPerMm);
    this.#drawBackground();
    this.#drawGrid();
    this.#drawOverlay();
    this.#fog.setVisibleBounds(this.#visibleRect());
    this.#drawTools();
  }

  /** The visible part of the table, as an axis-aligned rectangle in table-mm. */
  #visibleRect() {
    const { width, height } = this.#size;
    const corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: 0, y: height },
      { x: width, y: height },
    ].map((p) => screenToWorld(this.#view, { width, height }, p));
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    };
  }

  /** One device pixel, in table-mm. */
  #devicePxMm(): number {
    return 1 / (this.#view.pxPerMm * this.#resolution);
  }

  /** The scene's grid (square, hex or none) over the visible area. */
  #drawGrid(): void {
    const g = this.#grid;
    this.#pacer.invalidate();
    g.clear();
    const grid = this.#scene?.grid;
    if (!grid || grid.type === 'gridless' || grid.opacity <= 0) return;
    const segs = gridSegments(grid, this.#visibleRect());
    if (!segs || segs.length === 0) return; // gridless, or zoomed out too far to see
    for (const s of segs) g.moveTo(s.a.x, s.a.y).lineTo(s.b.x, s.b.y);
    // Never thinner than one device pixel, so it stays visible on any screen.
    g.stroke({
      width: Math.max(grid.lineWidthMm, this.#devicePxMm()),
      color: grid.color,
      alpha: grid.opacity,
    });
  }

  /** Calibration patterns, drawn in output pixels (CSS px) from table-mm positions. */
  #drawOverlay(): void {
    const o = this.#overlay;
    for (const c of o.removeChildren()) c.destroy();
    this.#pacer.invalidate();
    const spec = this.#overlaySpec;
    if (!spec) return;
    const { width, height } = this.#size;
    const screen = { width, height };
    const toScreen = (p: Vec2) => worldToScreen(this.#view, screen, p);
    const px = 1 / this.#resolution; // one device pixel in CSS px
    const g = new Graphics();
    o.addChild(g);
    const label = (text: string, x: number, y: number, size = 28, color = OVERLAY_COLOR) => {
      const t = new Text({
        text,
        style: {
          fill: color,
          fontSize: size,
          fontFamily: 'Segoe UI, sans-serif',
          fontWeight: '600',
        },
      });
      t.anchor.set(0.5);
      t.position.set(x, y);
      o.addChild(t);
      return t;
    };
    const fineGrid = (gridMm: number, alpha: number) => {
      const segs = squareGridSegments(
        {
          type: 'square',
          sizeMm: gridMm,
          originMm: { x: 0, y: 0 },
          color: '#ffffff',
          opacity: 1,
          lineWidthMm: 1,
        } satisfies Grid,
        this.#visibleRect(),
      );
      for (const s of segs ?? []) {
        const a = toScreen(s.a);
        const b = toScreen(s.b);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      g.stroke({ width: px, color: OVERLAY_COLOR, alpha });
    };
    const polygon = (pts: Vec2[]) => g.poly(pts.flatMap((p) => [p.x, p.y]));

    if (spec.kind === 'square') {
      const h = spec.sizeMm / 2;
      const c = spec.centerMm;
      const pts = [
        { x: c.x - h, y: c.y - h },
        { x: c.x + h, y: c.y - h },
        { x: c.x + h, y: c.y + h },
        { x: c.x - h, y: c.y + h },
      ].map(toScreen);
      polygon(pts).fill({ color: OVERLAY_COLOR, alpha: 0.18 });
      polygon(pts).stroke({ width: Math.max(px, 1), color: OVERLAY_COLOR, alpha: 1 });
      // Centre cross, to line it up on the ruler.
      const mid = toScreen(c);
      g.moveTo(mid.x - 12, mid.y)
        .lineTo(mid.x + 12, mid.y)
        .moveTo(mid.x, mid.y - 12)
        .lineTo(mid.x, mid.y + 12);
      g.stroke({ width: Math.max(px, 1), color: OVERLAY_ACCENT });
      const bottom = Math.max(...pts.map((p) => p.y));
      label(spec.label, mid.x, Math.min(height - 24, bottom + 30), 24);
    } else if (spec.kind === 'corners') {
      fineGrid(spec.gridMm, 0.55);
      // Output border and numbered corners (1 top-left, clockwise).
      const inset = 3;
      g.rect(inset, inset, width - 2 * inset, height - 2 * inset).stroke({
        width: 4,
        color: OVERLAY_ACCENT,
      });
      const r = Math.max(26, Math.min(width, height) * 0.045);
      const spots = [
        { x: r + 14, y: r + 14 },
        { x: width - r - 14, y: r + 14 },
        { x: width - r - 14, y: height - r - 14 },
        { x: r + 14, y: height - r - 14 },
      ];
      spots.forEach((p, i) => {
        const selected = spec.selected === i;
        g.circle(p.x, p.y, r).fill({
          color: selected ? OVERLAY_ACCENT : 0x000000,
          alpha: selected ? 1 : 0.75,
        });
        g.circle(p.x, p.y, r).stroke({ width: 3, color: OVERLAY_ACCENT });
        label(String(i + 1), p.x, p.y, r * 1.1, selected ? 0x000000 : OVERLAY_ACCENT);
      });
    } else {
      fineGrid(spec.gridMm, 0.4);
      // A row of numbered squares on the grid's middle row, like a ruler.
      const n = spec.squares;
      const s = spec.gridMm;
      const x0 = -Math.floor(n / 2) * s;
      for (let i = 0; i < n; i++) {
        const pts = [
          { x: x0 + i * s, y: 0 },
          { x: x0 + (i + 1) * s, y: 0 },
          { x: x0 + (i + 1) * s, y: s },
          { x: x0 + i * s, y: s },
        ].map(toScreen);
        polygon(pts).fill({ color: i % 2 === 0 ? OVERLAY_COLOR : OVERLAY_ACCENT, alpha: 0.85 });
      }
      for (let i = 0; i <= n; i++) {
        const a = toScreen({ x: x0 + i * s, y: -s / 2 });
        const b = toScreen({ x: x0 + i * s, y: s * 1.5 });
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        const t = toScreen({ x: x0 + i * s, y: -s });
        label(String(i), t.x, t.y, 20);
      }
      g.stroke({ width: Math.max(px, 1), color: OVERLAY_COLOR });
      const below = toScreen({ x: x0 + (n / 2) * s, y: s * 2.5 });
      label(spec.label, below.x, below.y, 24);
    }
  }

  destroy(): void {
    this.#destroyed = true;
    cancelAnimationFrame(this.#raf);
    for (const n of this.#nodes.values()) n.destroy();
    for (const n of this.#cache) n.destroy();
    this.#nodes.clear();
    this.#cache = [];
    this.#warpMesh?.destroy();
    this.#warpTarget?.destroy(true);
    this.#fog.destroy();
    this.app.destroy({ removeView: true }, { children: true });
  }
}
