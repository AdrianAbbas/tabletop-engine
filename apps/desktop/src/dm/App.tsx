import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { publishScene, type FogOperation } from '@tabletop/core';
import type { RenderScene } from '@tabletop/renderer';
import { CalibrationPanel } from './CalibrationPanel';
import { CampaignBar, useCampaignInfo } from './CampaignBar';
import { CalibrationWizard } from './CalibrationWizard';
import {
  BRUSH_MAX_IN,
  BRUSH_MIN_IN,
  DEFAULT_FOG_TOOL,
  FogPanel,
  type FogTool,
  type FogToolKind,
} from './FogPanel';
import { GridPanel } from './GridPanel';
import { useDisplayState, useEngineSnapshot } from './hooks';
import { MapViewport } from './MapViewport';
import { PlayerDisplayPanel } from './PlayerDisplayPanel';
import { PlayerToolsPanel } from './PlayerToolsPanel';
import { ScenePanel } from './ScenePanel';
import { ScenesPanel } from './ScenesPanel';

export function App() {
  const snapshot = useEngineSnapshot();
  const displays = useDisplayState();
  const campaignInfo = useCampaignInfo();
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const [mapErrors, setMapErrors] = useState<Record<string, string>>({});
  const [wizardOpen, setWizardOpen] = useState(false);
  const fullscreen = displays?.status.kind === 'fullscreen' ? displays.status.display : null;
  // The wizard needs the fullscreen output; it closes if that goes away (e.g. display unplugged).
  const showWizard = wizardOpen && fullscreen !== null;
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
    return {
      backgroundColor: p.backgroundColor,
      layers: p.layers,
      maps: p.maps,
      grid: p.grid,
      fog: p.fog,
    };
  }, [scene]);

  const [fogTool, setFogTool] = useState<FogTool>(DEFAULT_FOG_TOOL);
  const sceneId = scene?.id ?? null;
  const onFogOperation = useCallback(
    (operation: FogOperation) =>
      sceneId
        ? window.tabletop.engine.execute({ type: 'fog.addOperation', sceneId, operation })
        : Promise.reject(new Error('no scene')),
    [sceneId],
  );

  // Keyboard shortcuts (not while typing in a box or while the calibration wizard has the keys).
  const keys = useRef({ fogTool, showWizard, hasScene: scene !== null, fogOn: scene?.fog.enabled });
  useLayoutEffect(() => {
    keys.current = { fogTool, showWizard, hasScene: scene !== null, fogOn: scene?.fog.enabled };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      const t = e.target as HTMLElement | null;
      const typing =
        t?.tagName === 'TEXTAREA' ||
        t?.tagName === 'SELECT' ||
        (t?.tagName === 'INPUT' && ['text', 'number'].includes((t as HTMLInputElement).type));
      if (typing || k.showWizard || !k.hasScene) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void window.tabletop.engine.undo();
      } else if (ctrl && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        void window.tabletop.engine.redo();
      } else if (!ctrl && !e.altKey && k.fogOn) {
        const tools: Record<string, FogToolKind | null> = {
          v: null,
          b: 'brush',
          r: 'rect',
          c: 'circle',
          p: 'polygon',
        };
        const tool = k.fogTool;
        if (key in tools) setFogTool({ ...tool, kind: tools[key]! });
        else if (key === 'x')
          setFogTool({ ...tool, mode: tool.mode === 'reveal' ? 'hide' : 'reveal' });
        else if (key === '[' || key === ']') {
          const step = key === ']' ? 0.25 : -0.25;
          const b = Math.min(BRUSH_MAX_IN, Math.max(BRUSH_MIN_IN, tool.brushInches + step));
          setFogTool({ ...tool, brushInches: b });
        } else return;
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Fog off (or no scene): back to panning.
  const activeTool: FogTool = scene?.fog.enabled ? fogTool : { ...fogTool, kind: null };

  return (
    <main className="dm-shell" data-testid="dm-window">
      <header className="dm-header">
        <h1 className="dm-title">Tabletop Engine</h1>
        <CampaignBar info={campaignInfo} />
      </header>
      <div className="dm-body">
        {displays && showWizard && fullscreen && displays.calibration.geometry && (
          <CalibrationWizard
            output={{ widthPx: fullscreen.widthPx, heightPx: fullscreen.heightPx }}
            displayName={fullscreen.name}
            start={displays.calibration.geometry}
            activeName={
              displays.calibration.profiles.find((p) => p.id === displays.calibration.activeId)
                ?.name ?? null
            }
            onClose={() => setWizardOpen(false)}
          />
        )}
        {displays && !showWizard && (
          <MapViewport
            scene={renderScene}
            tableMm={displays.tableMm}
            paused={benchmarkRunning}
            maxFps={displays.dmRefreshHz}
            onMapError={onMapError}
            fogTool={activeTool}
            onFogOperation={onFogOperation}
            preload={snapshot?.neighbourMedia ?? []}
          />
        )}
        <aside className="dm-sidebar">
          {snapshot && <ScenesPanel snapshot={snapshot} />}
          {snapshot && scene && (
            <FogPanel snapshot={snapshot} scene={scene} tool={activeTool} onTool={setFogTool} />
          )}
          {snapshot && displays && (
            <ScenePanel
              snapshot={snapshot}
              scene={scene}
              tableMm={displays.tableMm}
              mapErrors={mapErrors}
            />
          )}
          {scene && <GridPanel scene={scene} />}
          <PlayerDisplayPanel />
          {displays && (
            <CalibrationPanel
              displays={displays}
              wizardOpen={showWizard}
              onOpenWizard={() => setWizardOpen(true)}
            />
          )}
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
