import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  applyHomography,
  cornersPx,
  IDENTITY_CORNERS,
  invertMat3,
  isUsableQuad,
  MM_PER_INCH,
  moveCorner,
  outputToTable,
  pxPerMmFromSquare,
  squareSizePx,
  tableAreaMm,
  tableToFlat,
  tableToOutput,
  warpMatrix,
  type OutputGeometry,
  type PixelSize,
  type Quad,
  type Rotation,
  type Vec2,
} from '@tabletop/core';
import type { CalibrationOverlay } from '@tabletop/renderer';
import { errorText } from './hooks';

/** Rulers the DM can measure against (any ruler or tape measure works). */
export const RULERS: { id: string; label: string; mm: number }[] = [
  { id: 'in4', label: '4 inches', mm: 4 * MM_PER_INCH },
  { id: 'in6', label: '6 inches', mm: 6 * MM_PER_INCH },
  { id: 'in8', label: '8 inches', mm: 8 * MM_PER_INCH },
  { id: 'in10', label: '10 inches', mm: 10 * MM_PER_INCH },
  { id: 'in12', label: '12 inches', mm: 12 * MM_PER_INCH },
  { id: 'cm10', label: '10 cm', mm: 100 },
  { id: 'cm15', label: '15 cm', mm: 150 },
  { id: 'cm20', label: '20 cm', mm: 200 },
  { id: 'cm30', label: '30 cm', mm: 300 },
];

const STEPS = ['Size', 'Corners', 'Check', 'Save'] as const;
const CHECK_GRID_MM = MM_PER_INCH;
const CORNER_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

interface Props {
  /** The player display's real pixels. */
  output: PixelSize;
  displayName: string;
  /** Where the wizard starts: the calibration in use (or the uncalibrated default). */
  start: OutputGeometry;
  /** Name of the profile in use, if any (offered as the name to save under). */
  activeName: string | null;
  onClose(): void;
}

type Drag =
  | { kind: 'square-move'; offset: Vec2 }
  | { kind: 'square-size' }
  | { kind: 'corner'; index: number; offset: Vec2 };

/** How many 1-inch squares the check step shows: 12, or fewer if the output is smaller. */
export function checkSquares(g: OutputGeometry, out: PixelSize): number {
  const across = Math.floor(tableAreaMm(g, out).width / CHECK_GRID_MM) - 1;
  return Math.max(1, Math.min(12, across));
}

/**
 * The calibration wizard (roadmap 1.4), shown in place of the map viewport.
 * Every change is shown on the player output at once (through the draft
 * calibration), but only saved — and used for the map — on the last step.
 */
export function CalibrationWizard({ output, displayName, start, activeName, onClose }: Props) {
  const [step, setStep] = useState(0);
  const [g, setG] = useState<OutputGeometry>(start);
  const [rulerId, setRulerId] = useState('in6');
  const ruler = RULERS.find((r) => r.id === rulerId)!;
  const [center, setCenter] = useState<Vec2>({ x: 0, y: 0 });
  const [selected, setSelected] = useState(0);
  const [name, setName] = useState(activeName ?? `${displayName} calibration`);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const squares = checkSquares(g, output);
  const overlay: CalibrationOverlay = useMemo(() => {
    if (step === 0) {
      return {
        kind: 'square',
        sizeMm: ruler.mm,
        centerMm: center,
        label: `Make this square ${ruler.label} on your ruler`,
      };
    }
    if (step === 1) return { kind: 'corners', gridMm: CHECK_GRID_MM, selected };
    return {
      kind: 'check',
      gridMm: CHECK_GRID_MM,
      squares,
      label: `${squares} squares = ${squares} inches (${Math.round(squares * 25.4 * 10) / 10} mm)`,
    };
  }, [step, ruler, center, selected, squares]);

  // Show the draft on the player output (at most once per frame while dragging).
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      window.tabletop.calibration
        .preview({ geometry: g, overlay })
        .catch((e: unknown) => setError(errorText(e)));
    });
    return () => cancelAnimationFrame(id);
  }, [g, overlay]);
  // Leaving the wizard puts the map back.
  useEffect(() => {
    rootRef.current?.focus();
    return () => void window.tabletop.calibration.preview(null).catch(() => {});
  }, []);

  const sizePx = squareSizePx(ruler.mm, g.pxPerMm);
  const resize = (deltaPx: number) =>
    setG((cur) => {
      const px = Math.max(10, squareSizePx(ruler.mm, cur.pxPerMm) + deltaPx);
      return { ...cur, pxPerMm: pxPerMmFromSquare(px, ruler.mm) };
    });
  const nudgeCorner = (index: number, dx: number, dy: number) =>
    setG((cur) => {
      const next = moveCorner(cur, output, index, dx, dy);
      return isUsableQuad(cornersPx(next, output)) ? next : cur;
    });

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT') return;
    const n = e.shiftKey ? 10 : 1;
    if (step === 0 || step === 2) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') resize(n);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') resize(-n);
      else return;
    } else if (step === 1) {
      if (['1', '2', '3', '4'].includes(e.key)) setSelected(Number(e.key) - 1);
      else if (e.key === 'ArrowUp') nudgeCorner(selected, 0, -n);
      else if (e.key === 'ArrowDown') nudgeCorner(selected, 0, n);
      else if (e.key === 'ArrowLeft') nudgeCorner(selected, -n, 0);
      else if (e.key === 'ArrowRight') nudgeCorner(selected, n, 0);
      else return;
    } else return;
    e.preventDefault();
  };

  const save = () => {
    setSaving(true);
    setError(null);
    window.tabletop.calibration.save(name, g).then(onClose, (e: unknown) => {
      setError(errorText(e));
      setSaving(false);
    });
  };

  return (
    <section
      ref={rootRef}
      className="viewport wizard"
      aria-label="Calibration wizard"
      data-testid="calibration-wizard"
      data-step={STEPS[step]}
      data-px-per-mm={g.pxPerMm}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <header className="wizard-header">
        <h2>
          Calibrate the table — step {step + 1} of {STEPS.length}: {STEPS[step]}
        </h2>
        <ol className="wizard-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? 'current' : i < step ? 'done' : ''}>
              {s}
            </li>
          ))}
        </ol>
      </header>

      <div className="wizard-body">
        <div className="wizard-text">
          {step === 0 && (
            <>
              <p>
                A white square is shown on <strong>{displayName}</strong>. Lay a ruler (or tape
                measure) on the table — or hold it flat against the screen — across the square.
              </p>
              <label className="field">
                <span>Ruler length to match</span>
                <select value={rulerId} onChange={(e) => setRulerId(e.target.value)}>
                  {RULERS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <ol>
                <li>Drag the square (below) to move it onto your ruler.</li>
                <li>
                  Drag its corner handle, or press <kbd>↑</kbd>/<kbd>↓</kbd> (1 pixel;{' '}
                  <kbd>Shift</kbd> = 10), until each side is exactly {ruler.label}.
                </li>
              </ol>
              <div className="button-row">
                <button type="button" onClick={() => resize(-10)}>
                  −10 px
                </button>
                <button type="button" onClick={() => resize(-1)}>
                  Smaller
                </button>
                <button type="button" onClick={() => resize(1)}>
                  Bigger
                </button>
                <button type="button" onClick={() => resize(10)}>
                  +10 px
                </button>
              </div>
              <p className="status" data-testid="calibration-scale">
                Square: {Math.round(sizePx)} px = {ruler.label} · 1 inch ={' '}
                {(g.pxPerMm * MM_PER_INCH).toFixed(1)} px
              </p>
            </>
          )}

          {step === 1 && (
            <>
              <p>
                A grid of 1-inch squares now fills the output, with the corners numbered 1–4. If the
                projector is at an angle, the squares look stretched or the edges slant.
              </p>
              <ol>
                <li>
                  Click a corner below (or press <kbd>1</kbd>–<kbd>4</kbd>), then drag it or use the
                  arrow keys (1 pixel; <kbd>Shift</kbd> = 10).
                </li>
                <li>
                  Move the corners until the grid lines are straight and parallel to the table edges
                  and the squares are square (check with a ruler or set square).
                </li>
              </ol>
              <div className="field-row">
                <label className="field">
                  <span>Rotate the picture</span>
                  <select
                    value={g.rotationDeg}
                    onChange={(e) =>
                      setG({ ...g, rotationDeg: Number(e.target.value) as Rotation })
                    }
                  >
                    <option value={0}>No rotation</option>
                    <option value={90}>90° clockwise</option>
                    <option value={180}>180° (upside down)</option>
                    <option value={270}>90° anticlockwise</option>
                  </select>
                </label>
                <label className="field field-inline">
                  <input
                    type="checkbox"
                    checked={g.mirror}
                    onChange={(e) => setG({ ...g, mirror: e.target.checked })}
                  />
                  <span>Rear projection (mirror the picture)</span>
                </label>
              </div>
              <div className="button-row">
                <button
                  type="button"
                  onClick={() =>
                    setG({
                      ...g,
                      corners: IDENTITY_CORNERS.map((c) => ({ ...c })) as OutputGeometry['corners'],
                    })
                  }
                >
                  Reset corners
                </button>
              </div>
              <p className="status" data-testid="calibration-corner">
                Corner {selected + 1} ({CORNER_NAMES[selected]}) selected.
              </p>
            </>
          )}

          {step === 2 && (
            <>
              <p>
                Now measure: a row of {squares} numbered squares is in the middle of the output. Put
                the ruler along it.
              </p>
              <ol>
                <li>
                  From line 0 to line {squares} should be exactly {squares} inches (
                  {Math.round(squares * 25.4 * 10) / 10} mm).
                </li>
                <li>
                  A little off? Press <kbd>↑</kbd> (bigger) or <kbd>↓</kbd> (smaller) — 1 pixel at a
                  time — or go back a step.
                </li>
                <li>Measure the other way too (turn the ruler 90°) and near the edges.</li>
              </ol>
              <div className="button-row">
                <button type="button" onClick={() => resize(-1)}>
                  Smaller
                </button>
                <button type="button" onClick={() => resize(1)}>
                  Bigger
                </button>
              </div>
              <p className="status">
                1 inch = {(g.pxPerMm * MM_PER_INCH).toFixed(2)} px on this display.
              </p>
            </>
          )}

          {step === 3 && (
            <>
              <p>
                Save this calibration. It is used for <strong>{displayName}</strong> from now on and
                loaded automatically next time.
              </p>
              <label className="field">
                <span>Calibration name</span>
                <input
                  type="text"
                  value={name}
                  maxLength={200}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <p className="hint">Saving under an existing name replaces that calibration.</p>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>

        <OutputMiniature
          output={output}
          g={g}
          step={step}
          rulerMm={ruler.mm}
          center={center}
          squares={squares}
          selected={selected}
          onSelect={setSelected}
          onCenter={setCenter}
          onGeometry={(f) =>
            setG((cur) => {
              const next = f(cur);
              return isUsableQuad(cornersPx(next, output)) ? next : cur;
            })
          }
        />
      </div>

      <footer className="wizard-footer">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <span className="spacer" />
        {step > 0 && (
          <button type="button" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        {step < STEPS.length - 1 && (
          <button type="button" className="primary" onClick={() => setStep(step + 1)}>
            Next
          </button>
        )}
        {step === STEPS.length - 1 && (
          <button
            type="button"
            className="primary"
            disabled={saving || name.trim() === ''}
            onClick={save}
          >
            Save calibration
          </button>
        )}
      </footer>
    </section>
  );
}

interface MiniatureProps {
  output: PixelSize;
  g: OutputGeometry;
  step: number;
  rulerMm: number;
  center: Vec2;
  squares: number;
  selected: number;
  onSelect(i: number): void;
  onCenter(c: Vec2): void;
  onGeometry(f: (g: OutputGeometry) => OutputGeometry): void;
}

/**
 * The player output in miniature, as it lands on the table (before the
 * rear-projection mirror, i.e. as seen from the players' side). Handles here
 * move the square or the warp corners.
 */
function OutputMiniature(p: MiniatureProps) {
  const { output, g, step } = p;
  const W = output.widthPx;
  const H = output.heightPx;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  // As seen on the table = everything except the mirror.
  const seen = { ...g, mirror: false };
  const toSeen = (mm: Vec2) => tableToOutput(seen, output, mm);
  const toTable = (px: Vec2) => outputToTable(seen, output, px);
  const corners = cornersPx(g, output);
  const handle = Math.max(W, H) / 60;

  const point = (e: ReactPointerEvent): Vec2 => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  };

  const half = p.rulerMm / 2;
  const square: Quad = [
    { x: p.center.x - half, y: p.center.y - half },
    { x: p.center.x + half, y: p.center.y - half },
    { x: p.center.x + half, y: p.center.y + half },
    { x: p.center.x - half, y: p.center.y + half },
  ].map(toSeen) as Quad;

  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const pt = point(e);
    if (d.kind === 'square-move') {
      const t = toTable(pt);
      p.onCenter({ x: t.x + d.offset.x, y: t.y + d.offset.y });
    } else if (d.kind === 'square-size') {
      p.onGeometry((cur) => {
        const s = { ...cur, mirror: false };
        const flat = applyHomography(invertMat3(warpMatrix(s, output)), pt);
        const c = tableToFlat(s, output, p.center);
        const halfPx = Math.max(Math.abs(flat.x - c.x), Math.abs(flat.y - c.y), 5);
        return { ...cur, pxPerMm: pxPerMmFromSquare(2 * halfPx, p.rulerMm) };
      });
    } else {
      const x = (pt.x + d.offset.x) / W;
      const y = (pt.y + d.offset.y) / H;
      p.onGeometry((cur) => {
        const next = cur.corners.map((c, i) => (i === d.index ? { x, y } : { ...c }));
        return { ...cur, corners: next as OutputGeometry['corners'] };
      });
    }
  };

  const start = (e: ReactPointerEvent, d: Drag) => {
    e.stopPropagation();
    drag.current = d;
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const strip =
    step >= 2
      ? ([
          { x: -Math.floor(p.squares / 2) * CHECK_GRID_MM, y: 0 },
          { x: (p.squares - Math.floor(p.squares / 2)) * CHECK_GRID_MM, y: 0 },
          { x: (p.squares - Math.floor(p.squares / 2)) * CHECK_GRID_MM, y: CHECK_GRID_MM },
          { x: -Math.floor(p.squares / 2) * CHECK_GRID_MM, y: CHECK_GRID_MM },
        ].map(toSeen) as Quad)
      : null;
  const poly = (q: Quad) => q.map((c) => `${c.x},${c.y}`).join(' ');

  return (
    <div className="miniature">
      <svg
        ref={svgRef}
        viewBox={`${-W * 0.05} ${-H * 0.05} ${W * 1.1} ${H * 1.1}`}
        data-testid="calibration-miniature"
        onPointerMove={onMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <rect className="mini-output" x={0} y={0} width={W} height={H} />
        <polygon className="mini-warp" points={poly(corners)} />
        {step === 0 && (
          <>
            <polygon
              className="mini-square"
              points={poly(square)}
              data-testid="calibration-square"
              onPointerDown={(e) => {
                const t = toTable(point(e));
                start(e, {
                  kind: 'square-move',
                  offset: { x: p.center.x - t.x, y: p.center.y - t.y },
                });
              }}
            />
            <circle
              className="mini-handle"
              cx={square[2].x}
              cy={square[2].y}
              r={handle}
              aria-label="Resize the square"
              onPointerDown={(e) => start(e, { kind: 'square-size' })}
            />
          </>
        )}
        {strip && <polygon className="mini-square" points={poly(strip)} />}
        {step === 1 &&
          corners.map((c, i) => (
            <g
              key={i}
              className={`mini-corner${i === p.selected ? ' selected' : ''}`}
              data-testid={`calibration-corner-${i + 1}`}
              onPointerDown={(e) => {
                p.onSelect(i);
                const pt = point(e);
                start(e, { kind: 'corner', index: i, offset: { x: c.x - pt.x, y: c.y - pt.y } });
              }}
            >
              <circle cx={c.x} cy={c.y} r={handle * 1.6} />
              <text
                x={c.x}
                y={c.y}
                fontSize={handle * 1.8}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {i + 1}
              </text>
            </g>
          ))}
      </svg>
      <p className="hint">
        The player output ({W} × {H} px)
        {g.mirror ? ', shown as seen from the table (not mirrored)' : ''}.
      </p>
    </div>
  );
}
