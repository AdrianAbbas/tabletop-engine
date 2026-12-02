import { useEffect, useRef, useState } from 'react';
import {
  fitRect,
  panBy,
  rotateBy,
  TableRenderer,
  worldToScreen,
  zoomAt,
  type RenderScene,
  type View,
} from '@tabletop/renderer';
import type { TableArea } from '../shared/api';

interface Props {
  scene: RenderScene | null;
  tableMm: TableArea;
  /** Stop drawing (e.g. while the benchmark runs on the player output). */
  paused: boolean;
  /** Refresh rate of the DM's display: the preview never draws faster. */
  maxFps: number;
  onMapError(mapId: string, message: string): void;
}

const ROTATE_STEP_DEG = 15;

/**
 * The DM's map viewport: the shared table renderer drawing the working scene
 * as players would see it once published. Drag to pan, wheel to zoom,
 * buttons to rotate or fit. The gold frame is the area the player output covers.
 * The DM's camera never changes what the players see.
 */
export function MapViewport({ scene, tableMm, paused, maxFps, onMapError }: Props) {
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
      assetUrl: (asset) => `tabletop-asset://session/${encodeURIComponent(asset)}`,
      onMapError: (id, msg) => errorRef.current(id, msg),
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
  useEffect(() => {
    renderer?.setPaused(paused);
  }, [renderer, paused]);
  useEffect(() => {
    renderer?.setMaxFps(maxFps);
  }, [renderer, maxFps]);
  // For automated tests: how many frames the preview has drawn (set directly, no React re-render).
  useEffect(() => {
    if (!renderer) return;
    const host = hostRef.current!;
    const t = setInterval(() => (host.dataset['renders'] = String(renderer.stats().renders)), 250);
    return () => clearInterval(t);
  }, [renderer]);

  // Pan with any mouse button, zoom with the wheel (native listener: React's is passive).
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
        className="viewport-canvas"
        data-view={view ? JSON.stringify(view) : ''}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          drag.current = { ...d, x: e.clientX, y: e.clientY };
          setView((v) => panBy(v, dx, dy));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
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
          Drag to pan · wheel to zoom · gold frame = player output
        </span>
      </div>
    </section>
  );
}
