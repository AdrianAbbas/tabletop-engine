import { useEffect, useState } from 'react';
import type { DisplayOption, DisplayPanelState, PlayerStatus, SavedDisplay } from '../shared/api';

function describeDisplay(d: DisplayOption): string {
  const extra = [d.primary ? 'primary' : null, d.hasDmWindow ? 'DM window is here' : null].filter(
    Boolean,
  );
  return `${d.name} — ${d.widthPx} × ${d.heightPx}${extra.length ? ` (${extra.join(', ')})` : ''}`;
}

function describeSaved(d: SavedDisplay): string {
  return `${d.name} — ${d.widthPx} × ${d.heightPx}`;
}

function statusText(status: PlayerStatus): string {
  switch (status.kind) {
    case 'off':
      return 'Player window off. Choose a display, or turn on simulation mode.';
    case 'fullscreen':
      return `Player window fullscreen on ${describeDisplay(status.display)}.`;
    case 'waiting':
      return `${describeSaved(status.saved)} is not connected. The player window will open when it is plugged back in.`;
    case 'blocked-dm-display':
      return `The DM window is on ${status.display.name}, so the player window won't cover it. Move this window to another display, or use simulation mode.`;
    case 'closed-by-user':
      return 'The player window was closed.';
    case 'simulation':
      return 'Simulation: the player output is shown in a normal window.';
  }
}

export function PlayerDisplayPanel() {
  const [state, setState] = useState<DisplayPanelState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const api = window.tabletop.displays;
    const off = api.onState(setState);
    void api.getState().then(setState);
    return off;
  }, []);

  const run = (action: Promise<DisplayPanelState>) => {
    action.then(
      (s) => {
        setState(s);
        setError(null);
      },
      (e: unknown) =>
        setError(e instanceof Error ? e.message.replace(/^.*Error: /, '') : String(e)),
    );
  };

  if (!state) return null;
  const selectedConnected =
    state.selected && state.displays.some((d) => d.id === state.selected!.id);
  const value = state.selected ? String(state.selected.id) : '';

  return (
    <section
      className="panel"
      aria-labelledby="player-display-heading"
      data-testid="player-display-panel"
    >
      <h2 id="player-display-heading" className="panel-title">
        Player display
        {state.simulation && (
          <span className="badge" data-testid="simulation-badge">
            SIMULATION
          </span>
        )}
      </h2>

      <label className="field">
        <span>Show the player window on</span>
        <select
          value={value}
          onChange={(e) =>
            run(
              window.tabletop.displays.select(
                e.target.value === '' ? null : Number(e.target.value),
              ),
            )
          }
        >
          <option value="">None</option>
          {state.displays.map((d) => (
            <option key={d.id} value={String(d.id)} disabled={d.hasDmWindow}>
              {describeDisplay(d)}
            </option>
          ))}
          {state.selected && !selectedConnected && (
            <option value={String(state.selected.id)} disabled>
              {describeSaved(state.selected)} (not connected)
            </option>
          )}
        </select>
      </label>

      <label className="field field-inline">
        <input
          type="checkbox"
          checked={state.simulation}
          onChange={(e) => {
            const on = e.target.checked;
            // Show the click at once (the main process confirms a moment later),
            // so the controlled checkbox doesn't flip back while waiting.
            setState((s) => (s ? { ...s, simulation: on } : s));
            run(window.tabletop.displays.setSimulation(on));
          }}
        />
        <span>
          Simulation mode — show the player output in a normal window (no second display needed)
        </span>
      </label>

      <p
        className="status"
        role="status"
        data-testid="player-status"
        data-status={state.status.kind}
      >
        {statusText(state.status)}
      </p>

      {state.output && (
        <p
          className={state.output.ok === false ? 'status error' : 'status'}
          data-testid="output-size"
          data-ok={state.output.ok === null ? 'unknown' : String(state.output.ok)}
        >
          Display {state.output.expected.widthPx} × {state.output.expected.heightPx} px ·{' '}
          {state.output.measured
            ? `player canvas ${state.output.measured.widthPx} × ${state.output.measured.heightPx} px — ${
                state.output.ok ? 'exact fit' : 'does NOT match the display'
              }`
            : 'measuring the player canvas…'}
        </p>
      )}

      {state.status.kind === 'closed-by-user' && (
        <button type="button" onClick={() => run(window.tabletop.displays.reopenPlayer())}>
          Reopen player window
        </button>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
