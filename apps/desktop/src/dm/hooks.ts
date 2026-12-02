import { useEffect, useState } from 'react';
import type { DisplayPanelState, EngineSnapshot } from '../shared/api';

export function useEngineSnapshot(): EngineSnapshot | null {
  const [snap, setSnap] = useState<EngineSnapshot | null>(null);
  useEffect(() => {
    const off = window.tabletop.engine.onSnapshot(setSnap);
    void window.tabletop.engine.getSnapshot().then(setSnap);
    return off;
  }, []);
  return snap;
}

export function useDisplayState(): DisplayPanelState | null {
  const [state, setState] = useState<DisplayPanelState | null>(null);
  useEffect(() => {
    const off = window.tabletop.displays.onState(setState);
    void window.tabletop.displays.getState().then(setState);
    return off;
  }, []);
  return state;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^.*Error: /, '') : String(e);
}
