import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FogOperation, FogShape, Vec2 } from '@tabletop/core';
import {
  DM_FOG_STYLE,
  fitRect,
  panBy,
  rotateBy,
  screenToWorld,
  TableRenderer,
  worldToScreen,
  zoomAt,
  type RenderScene,
  type ToolOverlay,
  type View,
} from '@tabletop/renderer';
import type { PreloadMedia, TableArea } from '../shared/api';
import { brushRadiusMm, type FogTool } from './FogPanel';

interface Props {
  scene: RenderScene | null;
  tableMm: TableArea;
  /** Stop drawing (e.g. while the benchmark runs on the player output). */
  paused: boolean;
  /** Refresh rate of the DM's display: the preview never draws faster. */
  maxFps: number;
  onMapError(mapId: string, message: string): void;
  /** The fog tool in use (kind null = dragging pans). */
  fogTool: FogTool;
  /** A finished fog operation (stroke, shape) to add to the scene. */
  onFogOperation(op: FogOperation): Promise<unknown>;
  /** Map files of the neighbouring scenes, loaded ahead of time for a quick switch. */
  preload: PreloadMedia[];
}

/** Brush points closer than this fraction of the brush radius are skipped (smooth enough, cheap). */
const BRUSH_SPACING = 0.25;
/** Clicking within this many CSS px of the first corner closes a polygon. */
const CLOSE_POLYGON_PX = 10;

/** A fog operation being drawn with the mouse. */
type Drawing =
  | { kind: 'brush'; op: FogOperation; pointerId: number }
  | { kind: 'rect' | 'circle'; start: Vec2; op: FogOperation | null; pointerId: number }
  | { kind: 'polygon'; points: Vec2[]; id: string };

function newId(): string {
  return crypto.randomUUID();
}

const ROTATE_STEP_DEG = 15;

/**
 * The DM's map viewport: the shared table renderer drawing the working scene
 * as players would see it once published. Drag to pan, wheel to zoom,
 * buttons to rotate or fit. The gold frame is the area the player output covers.
 * The DM's camera never changes what the players see.
 */
export function MapViewport({
  scene,
  tableMm,
  paused,
  maxFps,
  onMapError,
  fogTool,
  onFogOperation,
  preload,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<TableRenderer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  /** The DM's camera; null until they move it (then it starts fitted to the table). */
  const [userView, setUserView] = useState<View | null>(null);
  const errorRef = useRef(onMapError);
  useEffect(() => {
    errorRef.current = onMapError;
  }, [onMapError]);
  const fitted =
    size.width > 0
      ? fitRect({ center: { x: 0, y: 0 }, ...tableMm }, size, userView?.rotationDeg ?? 0)
      : null;
  const view = userView ?? fitted;
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  /** Changes the camera starting from what is on screen now. */
  const setView = (f: (v: View) => View) =>
    setUserView((prev) => {
      const base = prev ?? viewRef.current;
      return base ? f(base) : prev;
    });

  // Create the renderer once.
  useEffect(() => {
    const host = hostRef.current!;
    let r: TableRenderer | null = null;
    let cancelled = false;
    void TableRenderer.create({
      container: host,
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
      resolution: window.devicePixelRatio || 1,
      assetUrl: (asset) => `tabletop-asset://campaign/${encodeURIComponent(asset)}`,
      onMapError: (id, msg) => errorRef.current(id, msg),
      // The DM sees through the fog (players see it opaque).
      fogStyle: DM_FOG_STYLE,
      // For automated tests: frames drawn (set directly, no React re-render).
      onFrame: (n) => (host.dataset['renders'] = String(n)),
      onSwitch: (sw) => {
        host.dataset['switchMs'] = String(sw.ms);
        host.dataset['switchFreshLoads'] = String(sw.freshLoads);
      },
    }).then(
      (created) => {
        if (cancelled) created.destroy();
        else {
          r = created;
          setRenderer(created);
        }
      },
      (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)),
    );
    const ro = new ResizeObserver(() =>
      setSize({ width: host.clientWidth, height: host.clientHeight }),
    );
    ro.observe(host);
    return () => {
      cancelled = true;
      ro.disconnect();
      r?.destroy();
    };
  }, []);

  useEffect(() => {
    if (!renderer || size.width === 0) return;
    renderer.resize(size.width, size.height, window.devicePixelRatio || 1);
  }, [renderer, size]);
  useEffect(() => {
    if (renderer && view) renderer.setView(view);
  }, [renderer, view]);
  useEffect(() => {
    renderer?.setScene(scene);
  }, [renderer, scene]);
  // Preload after the scene itself, and only when the list really changes.
  const preloadKey = JSON.stringify(preload);
  useEffect(() => {
    renderer?.preload(JSON.parse(preloadKey) as PreloadMedia[]);
  }, [renderer, preloadKey]);
  useEffect(() => {
    renderer?.setPaused(paused);
  }, [renderer, paused]);
  useEffect(() => {
    renderer?.setMaxFps(maxFps);
  }, [renderer, maxFps]);

  // --- Fog tools (roadmap 1.5). Pointer handlers read the latest values through refs.
  const live = useRef({ renderer, view, size, fogTool, onFogOperation });
  useLayoutEffect(() => {
    live.current = { renderer, view, size, fogTool, onFogOperation };
  });
  const drawing = useRef<Drawing | null>(null);
  const cursor = useRef<Vec2 | null>(null);
  const [polygonCorners, setPolygonCorners] = useState(0);

  const toWorld = (clientX: number, clientY: number): Vec2 | null => {
    const { view: v, size: sz } = live.current;
    const host = hostRef.current;
    if (!v || !host) return null;
    const rect = host.getBoundingClientRect();
    return screenToWorld(v, sz, { x: clientX - rect.left, y: clientY - rect.top });
  };

  /** Brush outline at the cursor, and the outline of a polygon being drawn. */
  const drawToolOverlay = () => {
    const { renderer: r, fogTool: t } = live.current;
    if (!r) return;
    const overlay: ToolOverlay = { circles: [], lines: [] };
    const c = cursor.current;
    const d = drawing.current;
    if (t.kind === 'brush' && c) overlay.circles.push({ centerMm: c, radiusMm: brushRadiusMm(t) });
    if (d?.kind === 'polygon') {
      overlay.lines.push({
        pointsMm: c ? [...d.points, c] : d.points,
        closed: d.points.length >= 2,
      });
    }
    r.setToolOverlay(overlay.circles.length || overlay.lines.length ? overlay : null);
  };

  const cancelDrawing = () => {
    drawing.current = null;
    setPolygonCorners(0);
    live.current.renderer?.setFogPreview(null);
    drawToolOverlay();
  };

  /** Sends a finished operation; it stays previewed until the engine's scene has it (no flicker). */
  const commit = (op: FogOperation) => {
    drawing.current = null;
    setPolygonCorners(0);
    live.current.onFogOperation(op).catch(() => live.current.renderer?.setFogPreview(null));
    drawToolOverlay();
  };

  const polygonPreview = (points: Vec2[], id: string): FogOperation | null =>
    points.length >= 3
      ? { id, mode: live.current.fogTool.mode, shape: { kind: 'polygon', pointsMm: points } }
      : null;

  const finishPolygon = () => {
    const d = drawing.current;
    if (d?.kind !== 'polygon') return;
    const op = polygonPreview(d.points, d.id);
    if (!op) return cancelDrawing();
    live.current.renderer?.setFogPreview(op);
    commit(op);
  };

  // Changing tool, mode or brush cancels a half-drawn shape.
  useEffect(() => {
    if (drawing.current) cancelDrawing();
    else drawToolOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fogTool.kind, fogTool.mode, fogTool.brushInches, renderer]);

  // Polygon keys: Enter finishes, Escape cancels, Backspace removes the last corner.
  useEffect(() => {
    if (polygonCorners === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const d = drawing.current;
      if (d?.kind !== 'polygon') return;
      if (e.key === 'Enter') finishPolygon();
      else if (e.key === 'Escape') cancelDrawing();
      else if (e.key === 'Backspace') {
        d.points.pop();
        if (d.points.length === 0) return cancelDrawing();
        setPolygonCorners(d.points.length);
        live.current.renderer?.setFogPreview(polygonPreview(d.points, d.id));
        drawToolOverlay();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polygonCorners]);

  const shapeFromDrag = (kind: 'rect' | 'circle', a: Vec2, b: Vec2): FogShape | null => {
    if (kind === 'rect') {
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      if (w < 1 || h < 1) return null;
      return {
        kind: 'rect',
        minMm: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
        widthMm: w,
        heightMm: h,
      };
    }
    const r = Math.hypot(b.x - a.x, b.y - a.y);
    return r < 1 ? null : { kind: 'circle', centerMm: a, radiusMm: r };
  };

  /** Returns true if the fog tool handled the event. */
  const fogPointerDown = (e: React.PointerEvent<HTMLDivElement>): boolean => {
    const { fogTool: t, renderer: r } = live.current;
    if (!t.kind || e.button !== 0 || !r) return false;
    const p = toWorld(e.clientX, e.clientY);
    if (!p) return false;
    if (t.kind === 'polygon') {
      const d = drawing.current;
      if (d?.kind === 'polygon') {
        const first = worldToScreen(live.current.view!, live.current.size, d.points[0]!);
        const here = worldToScreen(live.current.view!, live.current.size, p);
        if (
          d.points.length >= 3 &&
          Math.hypot(first.x - here.x, first.y - here.y) <= CLOSE_POLYGON_PX
        ) {
          finishPolygon();
          return true;
        }
        d.points.push(p);
      } else {
        drawing.current = { kind: 'polygon', points: [p], id: newId() };
      }
      const poly = drawing.current as Extract<Drawing, { kind: 'polygon' }>;
      setPolygonCorners(poly.points.length);
      r.setFogPreview(polygonPreview(poly.points, poly.id));
      drawToolOverlay();
      return true;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (t.kind === 'brush') {
      const op: FogOperation = {
        id: newId(),
        mode: t.mode,
        shape: { kind: 'stroke', pointsMm: [p], radiusMm: brushRadiusMm(t) },
      };
      drawing.current = { kind: 'brush', op, pointerId: e.pointerId };
      r.setFogPreview(op);
    } else {
      drawing.current = { kind: t.kind, start: p, op: null, pointerId: e.pointerId };
    }
    return true;
  };

  const fogPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = toWorld(e.clientX, e.clientY);
    cursor.current = p;
    const d = drawing.current;
    const r = live.current.renderer;
    if (p && r && d && d.kind !== 'polygon' && d.pointerId === e.pointerId) {
      if (d.kind === 'brush' && d.op.shape.kind === 'stroke') {
        const shape = d.op.shape;
        const last = shape.pointsMm[shape.pointsMm.length - 1]!;
        if (Math.hypot(p.x - last.x, p.y - last.y) >= shape.radiusMm * BRUSH_SPACING) {
          d.op = { ...d.op, shape: { ...shape, pointsMm: [...shape.pointsMm, p] } };
          r.setFogPreview(d.op);
        }
      } else if (d.kind === 'rect' || d.kind === 'circle') {
        const shape = shapeFromDrag(d.kind, d.start, p);
        d.op = shape ? { id: d.op?.id ?? newId(), mode: live.current.fogTool.mode, shape } : null;
        r.setFogPreview(d.op);
      }
    } else if (p && r && d?.kind === 'polygon') {
      const poly = d.points.length >= 2 ? [...d.points, p] : d.points;
      r.setFogPreview(polygonPreview(poly, d.id));
    }
    drawToolOverlay();
  };

  const fogPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drawing.current;
    if (!d || d.kind === 'polygon' || d.pointerId !== e.pointerId) return;
    if (d.kind === 'brush') {
      // The last stretch, even if shorter than the spacing.
      const p = toWorld(e.clientX, e.clientY);
      const shape = d.op.shape;
      if (p && shape.kind === 'stroke') {
        const last = shape.pointsMm[shape.pointsMm.length - 1]!;
        if (p.x !== last.x || p.y !== last.y) {
          d.op = { ...d.op, shape: { ...shape, pointsMm: [...shape.pointsMm, p] } };
          live.current.renderer?.setFogPreview(d.op);
        }
      }
      commit(d.op);
    } else if (d.op) {
      commit(d.op);
    } else {
      cancelDrawing();
    }
  };

  // Pan with any mouse button (fog tools: middle/right), zoom with the wheel (native listener: React's is passive).
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  useEffect(() => {
    const host = hostRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const factor = Math.exp(-e.deltaY * 0.0015);
      setUserView((prev) => {
        const base = prev ?? viewRef.current;
        return base
          ? zoomAt(base, { width: rect.width, height: rect.height }, point, factor)
          : prev;
      });
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, []);

  const frame =
    view && size.width > 0
      ? [
          { x: -tableMm.width / 2, y: -tableMm.height / 2 },
          { x: tableMm.width / 2, y: -tableMm.height / 2 },
          { x: tableMm.width / 2, y: tableMm.height / 2 },
          { x: -tableMm.width / 2, y: tableMm.height / 2 },
        ]
          .map((p) => worldToScreen(view, size, p))
          .map((p) => `${p.x},${p.y}`)
          .join(' ')
      : null;

  return (
    <section className="viewport" aria-label="Map viewport" data-testid="map-viewport">
      <div
        ref={hostRef}
        className={`viewport-canvas${fogTool.kind ? ' fog-tool' : ''}`}
        data-view={view ? JSON.stringify(view) : ''}
        data-fog-tool={fogTool.kind ?? 'pan'}
        data-polygon-corners={polygonCorners}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (fogPointerDown(e)) return;
          drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onDoubleClick={() => {
          if (drawing.current?.kind === 'polygon') finishPolygon();
        }}
        onPointerMove={(e) => {
          fogPointerMove(e);
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          drag.current = { ...d, x: e.clientX, y: e.clientY };
          setView((v) => panBy(v, dx, dy));
        }}
        onPointerLeave={() => {
          cursor.current = null;
          drawToolOverlay();
        }}
        onPointerUp={(e) => {
          fogPointerUp(e);
          drag.current = null;
        }}
        onPointerCancel={() => {
          if (drawing.current?.kind !== 'polygon' && drawing.current) cancelDrawing();
          drag.current = null;
        }}
      />
      {frame && (
        <svg className="viewport-overlay" aria-hidden="true">
          <polygon points={frame} />
        </svg>
      )}
      {failed && (
        <p className="viewport-message error">
          The map preview could not start ({failed}). Is the graphics driver up to date?
        </p>
      )}
      {!scene?.maps.length && !failed && (
        <p className="viewport-message">Add a map to see it here.</p>
      )}
      <div className="viewport-tools">
        <button type="button" onClick={() => setView((v) => rotateBy(v, -ROTATE_STEP_DEG))}>
          ⟲ Rotate left
        </button>
        <button type="button" onClick={() => setView((v) => rotateBy(v, ROTATE_STEP_DEG))}>
          ⟳ Rotate right
        </button>
        <button type="button" onClick={() => setUserView(null)}>
          Fit table
        </button>
        <span className="viewport-hint">
          {fogTool.kind
            ? 'Fog tool: left button draws · middle/right drag pans · wheel zooms'
            : 'Drag to pan · wheel to zoom · gold frame = player output'}
        </span>
      </div>
    </section>
  );
}
