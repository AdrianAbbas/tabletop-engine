import { useCallback, useMemo, useState } from 'react';
import { publishScene } from '@tabletop/core';
import type { RenderScene } from '@tabletop/renderer';
import { useDisplayState, useEngineSnapshot } from './hooks';
import { MapViewport } from './MapViewport';
import { PlayerDisplayPanel } from './PlayerDisplayPanel';
import { PlayerToolsPanel } from './PlayerToolsPanel';
import { ScenePanel } from './ScenePanel';

export function App() {
  const snapshot = useEngineSnapshot();
  const displays = useDisplayState();
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const [mapErrors, setMapErrors] = useState<Record<string, string>>({});
  const onMapError = useCallback(
    (id: string, msg: string) => setMapErrors((e) => ({ ...e, [id]: msg })),
    [],
  );

  const activeId = snapshot?.state.campaign.activeSceneId ?? null;
  const scene = activeId ? (snapshot?.state.scenes[activeId] ?? null) : null;
  // The preview shows what players will see once published.
  const renderScene = useMemo<RenderScene | null>(() => {
    if (!scene) return null;
    const p = publishScene(scene);
    return { backgroundColor: p.backgroundColor, layers: p.layers, maps: p.maps, grid: p.grid };
  }, [scene]);

  return (
    <main className="dm-shell" data-testid="dm-window">
      <header className="dm-header">
        <h1 className="dm-title">Tabletop Engine</h1>
      </header>
      <div className="dm-body">
        {displays && (
          <MapViewport
            scene={renderScene}
            tableMm={displays.tableMm}
            paused={benchmarkRunning}
            maxFps={displays.dmRefreshHz}
            onMapError={onMapError}
          />
        )}
        <aside className="dm-sidebar">
          {snapshot && displays && (
            <ScenePanel
              snapshot={snapshot}
              scene={scene}
              tableMm={displays.tableMm}
              mapErrors={mapErrors}
            />
          )}
          <PlayerDisplayPanel />
          {displays && (
            <PlayerToolsPanel
              displays={displays}
              running={benchmarkRunning}
              setRunning={setBenchmarkRunning}
            />
          )}
        </aside>
      </div>
    </main>
  );
}
