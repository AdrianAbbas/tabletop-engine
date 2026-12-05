import { useState } from 'react';
import type { BenchmarkOutcome, DisplayPanelState } from '../shared/api';
import { errorText } from './hooks';

interface Props {
  displays: DisplayPanelState;
  running: boolean;
  setRunning(on: boolean): void;
}

const BENCHMARK_SECONDS = 60;

/** Setup helpers for the player output: test pattern and the fps benchmark. */
export function PlayerToolsPanel({ displays, running, setRunning }: Props) {
  const [result, setResult] = useState<BenchmarkOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const playerOpen = displays.status.kind === 'fullscreen' || displays.status.kind === 'simulation';

  // No ticking "N s" counter while it runs: on Windows every DM-window repaint shares the
  // compositor with the player output, and a once-per-second repaint showed up in the M1.5
  // benchmark as a regular hitch. The DM window stays completely still during the benchmark.
  const runBenchmark = () => {
    setRunning(true);
    setError(null);
    setResult(null);
    window.tabletop.benchmark.run().then(
      (r) => {
        setResult(r);
        setRunning(false);
      },
      (e: unknown) => {
        setError(errorText(e));
        setRunning(false);
      },
    );
  };

  return (
    <section className="panel" aria-labelledby="tools-heading" data-testid="player-tools">
      <h2 id="tools-heading" className="panel-title">
        Player output tools
      </h2>
      <label className="field field-inline">
        <input
          type="checkbox"
          checked={displays.testPattern}
          onChange={(e) => void window.tabletop.displays.setTestPattern(e.target.checked)}
        />
        <span>Show test pattern (instead of the map, for setting up the projector)</span>
      </label>

      <div className="publish-row">
        <button type="button" disabled={running || !playerOpen} onClick={runBenchmark}>
          {running
            ? `Benchmark running (about ${BENCHMARK_SECONDS} s)…`
            : `Run benchmark (${BENCHMARK_SECONDS} s)`}
        </button>
        {!playerOpen && !running && (
          <span className="status">
            Open the player window first (choose a display or simulation).
          </span>
        )}
      </div>
      <p className="hint">
        Plays a fixed 4K video with a grid on the player output for {BENCHMARK_SECONDS} seconds and
        saves the frame rates to a file you can send. Don&apos;t touch the PC while it runs.
      </p>
      {result && (
        <div className="status" data-testid="benchmark-result">
          <p>
            Median {result.fpsMedian.toFixed(1)} fps · 1 % low {result.fps1Low.toFixed(1)} fps —{' '}
            {result.passed ? 'meets the 58 fps target' : 'below the 58 fps target'}.
          </p>
          <p className="file-path">Saved to {result.file}</p>
          <button
            type="button"
            onClick={() => void window.tabletop.benchmark.showFile(result.file)}
          >
            Show file
          </button>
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
