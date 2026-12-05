import { useState } from 'react';
import { MM_PER_INCH, type FogMode, type Scene } from '@tabletop/core';
import type { EngineSnapshot } from '../shared/api';
import { errorText } from './hooks';

export type FogToolKind = 'brush' | 'rect' | 'circle' | 'polygon';

/** The DM's fog tool settings (not part of the scene). */
export interface FogTool {
  /** null = no fog tool: dragging the map pans it. */
  kind: FogToolKind | null;
  mode: FogMode;
  /** Brush width (diameter) in inches. */
  brushInches: number;
}

export const DEFAULT_FOG_TOOL: FogTool = { kind: null, mode: 'reveal', brushInches: 1 };
export const BRUSH_MIN_IN = 0.25;
export const BRUSH_MAX_IN = 6;

const TOOLS: { kind: FogToolKind | null; label: string; key: string }[] = [
  { kind: null, label: 'Pan', key: 'V' },
  { kind: 'brush', label: 'Brush', key: 'B' },
  { kind: 'rect', label: 'Rectangle', key: 'R' },
  { kind: 'circle', label: 'Circle', key: 'C' },
  { kind: 'polygon', label: 'Polygon', key: 'P' },
];

const HINTS: Record<FogToolKind, string> = {
  brush: 'Drag on the map to paint. [ and ] change the brush size.',
  rect: 'Drag on the map from one corner to the other.',
  circle: 'Drag on the map from the centre outwards.',
  polygon:
    'Click the corners on the map; double-click, click the first corner or press Enter to finish. Backspace removes the last corner, Esc cancels.',
};

/** Brush width in inches → brush radius in mm. */
export function brushRadiusMm(tool: FogTool): number {
  return (tool.brushInches * MM_PER_INCH) / 2;
}

interface Props {
  snapshot: EngineSnapshot;
  scene: Scene;
  tool: FogTool;
  onTool(tool: FogTool): void;
}

/**
 * Manual fog of war (roadmap 1.5): tools to reveal and hide parts of the map,
 * hide all / reveal all, undo/redo, and auto-publish for live play. Like any
 * scene edit, fog reaches the players with Publish (or at once with
 * auto-publish on). The DM sees fog semi-transparent; players see it opaque.
 */
export function FogPanel({ snapshot, scene, tool, onTool }: Props) {
  const [error, setError] = useState<string | null>(null);
  const engine = window.tabletop.engine;
  const fog = scene.fog;
  const run = (p: Promise<unknown>) => {
    setError(null);
    p.catch((e: unknown) => setError(errorText(e)));
  };
  const set = (patch: Partial<FogTool>) => onTool({ ...tool, ...patch });
  // Checkboxes show a click at once; the engine's answer arrives over IPC a moment later.
  const [clicked, setClicked] = useState<{ enabled?: boolean; auto?: boolean }>({});
  const toggle = (key: 'enabled' | 'auto', on: boolean, p: () => Promise<unknown>) => {
    setClicked((c) => ({ ...c, [key]: on }));
    run(
      p().finally(() =>
        setClicked((c) => {
          const next = { ...c };
          delete next[key];
          return next;
        }),
      ),
    );
  };
  const enabled = clicked.enabled ?? fog.enabled;
  const auto = clicked.auto ?? snapshot.autoPublishFog;

  return (
    <section className="panel" aria-labelledby="fog-heading" data-testid="fog-panel">
      <h2 id="fog-heading" className="panel-title">
        Fog of war
      </h2>
      <label className="field field-inline">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            const on = e.target.checked;
            toggle('enabled', on, () =>
              engine.execute({ type: 'fog.setEnabled', sceneId: scene.id, enabled: on }),
            );
          }}
        />
        <span>Fog of war on</span>
      </label>
      {enabled && (
        <>
          <div className="segmented" role="radiogroup" aria-label="Fog tool">
            {TOOLS.map((t) => (
              <button
                key={t.label}
                type="button"
                role="radio"
                aria-checked={tool.kind === t.kind}
                className={tool.kind === t.kind ? 'selected' : ''}
                title={`${t.label} (${t.key})`}
                onClick={() => set({ kind: t.kind })}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tool.kind && (
            <>
              <div className="segmented" role="radiogroup" aria-label="Fog tool mode">
                {(['reveal', 'hide'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={tool.mode === m}
                    className={tool.mode === m ? 'selected' : ''}
                    title={`${m === 'reveal' ? 'Reveal' : 'Hide'} (X switches)`}
                    onClick={() => set({ mode: m })}
                  >
                    {m === 'reveal' ? 'Reveal' : 'Hide'}
                  </button>
                ))}
              </div>
              {tool.kind === 'brush' && (
                <label className="field">
                  <span>Brush size: {tool.brushInches} in</span>
                  <input
                    type="range"
                    min={BRUSH_MIN_IN}
                    max={BRUSH_MAX_IN}
                    step={0.25}
                    value={tool.brushInches}
                    onChange={(e) => set({ brushInches: Number(e.target.value) })}
                  />
                </label>
              )}
              <p className="hint" data-testid="fog-hint">
                {HINTS[tool.kind]} Middle or right mouse button pans.
              </p>
            </>
          )}
          <div className="button-row">
            <button
              type="button"
              onClick={() =>
                run(engine.execute({ type: 'fog.reset', sceneId: scene.id, initial: 'hidden' }))
              }
            >
              Hide all
            </button>
            <button
              type="button"
              onClick={() =>
                run(engine.execute({ type: 'fog.reset', sceneId: scene.id, initial: 'revealed' }))
              }
            >
              Reveal all
            </button>
          </div>
        </>
      )}
      <div className="button-row">
        <button
          type="button"
          disabled={!snapshot.canUndo}
          title="Undo the last change (Ctrl+Z)"
          onClick={() => run(engine.undo())}
        >
          Undo
        </button>
        <button
          type="button"
          disabled={!snapshot.canRedo}
          title="Redo (Ctrl+Y)"
          onClick={() => run(engine.redo())}
        >
          Redo
        </button>
      </div>
      <label className="field field-inline">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            const on = e.target.checked;
            toggle('auto', on, () => engine.setAutoPublishFog(on));
          }}
        />
        <span>Auto-publish fog (live play)</span>
      </label>
      <p className="hint">
        {auto
          ? 'Players see each fog change as soon as you finish it. Other changes still need Publish.'
          : 'Players see fog changes when you press Publish.'}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
