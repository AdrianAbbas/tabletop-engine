import { useState } from 'react';
import type { DisplayPanelState } from '../shared/api';
import { errorText } from './hooks';

interface Props {
  displays: DisplayPanelState;
  wizardOpen: boolean;
  onOpenWizard(): void;
}

/**
 * Table calibration (roadmap 1.4): which saved calibration the chosen
 * display uses, and the wizard to make one. Needs the fullscreen player
 * output (a projector, TV or second monitor), not simulation.
 */
export function CalibrationPanel({ displays, wizardOpen, onOpenWizard }: Props) {
  const [error, setError] = useState<string | null>(null);
  const cal = displays.calibration;
  const fullscreen = displays.status.kind === 'fullscreen' ? displays.status.display : null;
  const active = cal.profiles.find((p) => p.id === cal.activeId) ?? null;
  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    fn().catch((e: unknown) => setError(errorText(e)));
  };

  return (
    <section
      className="panel"
      aria-labelledby="calibration-heading"
      data-testid="calibration-panel"
    >
      <h2 id="calibration-heading" className="panel-title">
        Table calibration
      </h2>
      {!fullscreen && (
        <p className="hint">
          Choose the table display (projector, TV or second monitor) under Player display to
          calibrate it. Simulation mode is not calibrated.
        </p>
      )}
      {fullscreen && (
        <>
          <label className="field">
            <span>Calibration for {fullscreen.name}</span>
            <select
              value={cal.activeId ?? ''}
              disabled={wizardOpen}
              onChange={(e) =>
                run(() => window.tabletop.calibration.select(e.target.value || null))
              }
            >
              <option value="">None (96 px per inch, not to scale)</option>
              {cal.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.displayName && p.displayName !== fullscreen.name
                    ? ` (made on ${p.displayName})`
                    : ''}
                </option>
              ))}
            </select>
          </label>
          <p className="status" data-testid="calibration-status">
            {active
              ? `1 inch = ${active.pxPerInch.toFixed(1)} px` +
                (active.warped ? ' · corners adjusted' : '') +
                (active.rotationDeg ? ` · rotated ${active.rotationDeg}°` : '') +
                (active.mirror ? ' · mirrored (rear projection)' : '')
              : 'Not calibrated: 1 inch on the grid is not 1 inch on the table yet.'}
          </p>
          <div className="button-row">
            <button type="button" disabled={wizardOpen} onClick={onOpenWizard}>
              {active ? 'Recalibrate…' : 'Calibrate…'}
            </button>
            {active && (
              <button
                type="button"
                disabled={wizardOpen}
                onClick={() => {
                  if (window.confirm(`Delete the calibration "${active.name}"?`)) {
                    run(() => window.tabletop.calibration.delete(active.id));
                  }
                }}
              >
                Delete calibration
              </button>
            )}
          </div>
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
