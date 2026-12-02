import { useState } from 'react';
import {
  createScene,
  LAYER_IDS,
  type Command,
  type LayerId,
  type MapItem,
  type Scene,
} from '@tabletop/core';
import { containSize, measureMedia } from '@tabletop/renderer';
import type { EngineSnapshot, MapImport, TableArea } from '../shared/api';
import { errorText } from './hooks';

const LAYER_NAMES: Record<LayerId, string> = {
  background: 'Background',
  map: 'Map',
  foreground: 'Foreground',
};

interface Props {
  snapshot: EngineSnapshot;
  scene: Scene | null;
  tableMm: TableArea;
  /** Load/playback errors from the preview, by map id. */
  mapErrors: Record<string, string>;
}

/** Maps of the active scene, layer visibility and Publish (roadmap 1.3). */
export function ScenePanel({ snapshot, scene, tableMm, mapErrors }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const engine = window.tabletop.engine;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const addMap = async (imp: MapImport | null) => {
    if (!imp) return;
    setWarnings(imp.warnings);
    // Size: as large as fits the table area, keeping the file's aspect ratio.
    const natural = await measureMedia(imp.url, imp.asset).catch(() => ({ width: 16, height: 9 }));
    const size = containSize(natural, tableMm);
    const map: MapItem = {
      id: crypto.randomUUID(),
      name: imp.fileName,
      layer: 'map',
      media: imp.media,
      asset: imp.asset,
      centerMm: { x: 0, y: 0 },
      widthMm: size.width,
      heightMm: size.height,
      rotationDeg: 0,
      opacity: 1,
      visible: true,
      loop: imp.media === 'video',
    };
    const commands: Command[] = [];
    let sceneId = scene?.id;
    if (!sceneId) {
      const created = createScene({ id: crypto.randomUUID(), name: 'Scene 1' });
      sceneId = created.id;
      commands.push({ type: 'scene.create', scene: created });
      commands.push({ type: 'scene.setActive', sceneId });
    }
    commands.push({ type: 'map.add', sceneId, map });
    await engine.execute(
      commands.length === 1 ? commands[0] : { type: 'batch', label: 'Add map', commands },
    );
  };

  return (
    <section className="panel" aria-labelledby="scene-heading" data-testid="scene-panel">
      <h2 id="scene-heading" className="panel-title">
        Maps
      </h2>

      <div className="button-row">
        <button
          type="button"
          disabled={busy}
          onClick={() => run(async () => addMap(await window.tabletop.maps.importFile()))}
        >
          Add map…
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(async () => addMap(await window.tabletop.maps.importSample('image')))}
        >
          Add sample image map
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(async () => addMap(await window.tabletop.maps.importSample('video')))}
        >
          Add sample video map
        </button>
      </div>
      <p className="hint">PNG, JPEG, WebP, GIF, MP4 or WebM. Videos loop.</p>

      {warnings.length > 0 && (
        <div className="warning" role="alert" data-testid="import-warning">
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <button type="button" onClick={() => setWarnings([])}>
            OK
          </button>
        </div>
      )}

      {scene && scene.maps.length > 0 && (
        <ul className="map-list" data-testid="map-list">
          {scene.maps.map((m) => (
            <li key={m.id}>
              <span className="map-name" title={m.name}>
                {m.media === 'video' ? '🎞 ' : '🖼 '}
                {m.name}
              </span>
              <label className="sr-only" htmlFor={`layer-${m.id}`}>
                Layer of {m.name}
              </label>
              <select
                id={`layer-${m.id}`}
                aria-label={`Layer of ${m.name}`}
                value={m.layer}
                onChange={(e) =>
                  run(() =>
                    engine.execute({
                      type: 'map.update',
                      sceneId: scene.id,
                      mapId: m.id,
                      patch: { layer: e.target.value as LayerId },
                    }),
                  )
                }
              >
                {LAYER_IDS.map((l) => (
                  <option key={l} value={l}>
                    {LAYER_NAMES[l]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label={`Remove ${m.name}`}
                onClick={() =>
                  run(() => engine.execute({ type: 'map.remove', sceneId: scene.id, mapId: m.id }))
                }
              >
                Remove
              </button>
              {mapErrors[m.id] && <p className="error map-error">{mapErrors[m.id]}</p>}
            </li>
          ))}
        </ul>
      )}

      {scene && (
        <fieldset className="layers" data-testid="layers">
          <legend>Layers</legend>
          {LAYER_IDS.map((l) => (
            <label key={l} className="field field-inline">
              <input
                type="checkbox"
                checked={scene.layers[l].visible}
                onChange={(e) =>
                  run(() =>
                    engine.execute({
                      type: 'layer.update',
                      sceneId: scene.id,
                      layer: l,
                      patch: { visible: e.target.checked },
                    }),
                  )
                }
              />
              <span>{LAYER_NAMES[l]}</span>
            </label>
          ))}
        </fieldset>
      )}

      {scene && (
        <div className="publish-row">
          <button
            type="button"
            className="primary"
            disabled={busy || !snapshot.hasUnpublishedChanges}
            onClick={() => run(() => engine.publish())}
          >
            Publish to players
          </button>
          <span className="status" data-testid="publish-status">
            {snapshot.hasUnpublishedChanges
              ? 'Changes not yet shown to players.'
              : 'Players see this scene.'}
          </span>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
