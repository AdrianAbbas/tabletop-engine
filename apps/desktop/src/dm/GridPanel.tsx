import { useEffect, useRef, useState } from 'react';
import { MM_PER_INCH, type Grid, type GridType, type Scene } from '@tabletop/core';
import { errorText } from './hooks';

const GRID_TYPES: { value: GridType; label: string }[] = [
  { value: 'square', label: 'Squares' },
  { value: 'hex-flat', label: 'Hexes (flat top)' },
  { value: 'hex-pointy', label: 'Hexes (pointy top)' },
  { value: 'gridless', label: 'No grid' },
];

interface Props {
  scene: Scene;
}

/**
 * The scene's grid (roadmap 1.4): type, cell size, colour, opacity, line
 * width. Like every scene edit it reaches the players with Publish.
 */
export function GridPanel({ scene }: Props) {
  const grid = scene.grid;
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<Grid>, then?: () => void) => {
    setError(null);
    window.tabletop.engine
      .execute({ type: 'grid.update', sceneId: scene.id, patch })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(then);
  };

  // Colour and opacity change continuously while dragging: send the last value after a pause.
  const pending = useRef<{ patch: Partial<Grid>; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  );
  const updateSoon = (patch: Partial<Grid>) => {
    const merged = { ...(pending.current?.patch ?? {}), ...patch };
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = {
      patch: merged,
      timer: setTimeout(() => {
        pending.current = null;
        update(merged, () => setDraft({}));
      }, 200),
    };
  };
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current.timer);
    },
    [],
  );

  // While dragging: what the control shows until the change has been applied.
  const [draft, setDraft] = useState<{ opacity?: number; color?: string }>({});
  const opacity = draft.opacity ?? Math.round(grid.opacity * 100);
  const color = draft.color ?? grid.color;

  const hex = grid.type === 'hex-flat' || grid.type === 'hex-pointy';
  const drawn = grid.type !== 'gridless';

  return (
    <section className="panel" aria-labelledby="grid-heading" data-testid="grid-panel">
      <h2 id="grid-heading" className="panel-title">
        Grid
      </h2>
      <label className="field">
        <span>Grid type</span>
        <select value={grid.type} onChange={(e) => update({ type: e.target.value as GridType })}>
          {GRID_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <NumberField
        label={hex ? 'Hex size (inches, side to side)' : 'Square size (inches)'}
        value={grid.sizeMm / MM_PER_INCH}
        min={0.1}
        max={10}
        step={0.05}
        onCommit={(inches) => update({ sizeMm: inches * MM_PER_INCH })}
      />
      {!drawn && (
        <p className="hint">
          No grid is drawn; the size above is still one square for map sizes and distances.
        </p>
      )}
      {drawn && (
        <>
          <div className="field-row">
            <label className="field field-inline">
              <span>Grid colour</span>
              <input
                type="color"
                value={color}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, color: e.target.value }));
                  updateSoon({ color: e.target.value });
                }}
              />
            </label>
            <NumberField
              label="Line width (mm)"
              value={grid.lineWidthMm}
              min={0.1}
              max={5}
              step={0.1}
              onCommit={(mm) => update({ lineWidthMm: mm })}
            />
          </div>
          <label className="field">
            <span>Grid opacity: {opacity} %</span>
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDraft((d) => ({ ...d, opacity: v }));
                updateSoon({ opacity: v / 100 });
              }}
            />
          </label>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit(value: number): void;
}

/** A number box that sends its value on Enter or when it loses focus (not on every key). */
export function NumberField({ label, value, min, max, step, onCommit }: NumberFieldProps) {
  const shown = String(Math.round(value * 1000) / 1000);
  // What the DM is typing; null = show the current value.
  const [typing, setTyping] = useState<string | null>(null);
  const text = typing ?? shown;
  const commit = () => {
    setTyping(null);
    const v = Number(text.replace(',', '.'));
    if (!Number.isFinite(v) || v < min || v > max) return;
    if (Math.abs(v - value) > 1e-9) onCommit(v);
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(e) => setTyping(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
    </label>
  );
}
