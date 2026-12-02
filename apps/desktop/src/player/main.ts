import type { PlayerPayload } from '@tabletop/core';
import type { OutputInfo } from '../shared/api';
import { drawTestPattern, type PixelSize } from './test-pattern';

const canvas = document.getElementById('output') as HTMLCanvasElement | null;
if (!canvas) throw new Error('#output canvas missing from index.html');

let info: OutputInfo | null = null;
// Kept for the map renderer (roadmap 1.3). Until then the player shows only
// the test pattern.
let payload: PlayerPayload | null = null;
/** The canvas's exact size in device pixels, as laid out by the browser. */
let measured: PixelSize = fallbackSize();
let reported = '';

function fallbackSize(): PixelSize {
  const dpr = window.devicePixelRatio || 1;
  return {
    widthPx: Math.round(canvas!.clientWidth * dpr),
    heightPx: Math.round(canvas!.clientHeight * dpr),
  };
}

function render() {
  const { lines, sizeOk } = drawTestPattern(canvas!, info, measured);
  // For automated tests (not visible).
  canvas!.dataset['label'] = lines.join(' | ');
  canvas!.dataset['measured'] = `${measured.widthPx}x${measured.heightPx}`;
  canvas!.dataset['sizeOk'] = sizeOk === null ? 'unknown' : String(sizeOk);
  canvas!.dataset['revision'] = String(payload?.revision ?? -1);

  const key = `${measured.widthPx}x${measured.heightPx}@${window.devicePixelRatio}`;
  if (key !== reported) {
    reported = key;
    window.tabletopPlayer.reportMeasuredSize({
      ...measured,
      devicePixelRatio: window.devicePixelRatio || 1,
    });
  }
}

window.tabletopPlayer.onOutputInfo((i) => {
  info = i;
  document.title =
    i.mode === 'simulation' ? 'Tabletop Engine — Player (simulation)' : 'Tabletop Engine — Player';
  render();
});
window.tabletopPlayer.onPayload((p) => {
  payload = p;
  render();
});

const observer = new ResizeObserver((entries) => {
  const entry = entries[0];
  const box = entry?.devicePixelContentBoxSize?.[0];
  // devicePixelContentBoxSize is the exact number of device pixels the canvas
  // covers (no rounding of CSS px × scale), so it is what we compare.
  measured = box
    ? { widthPx: Math.round(box.inlineSize), heightPx: Math.round(box.blockSize) }
    : fallbackSize();
  render();
});
try {
  observer.observe(canvas, { box: 'device-pixel-content-box' });
} catch {
  observer.observe(canvas);
}
window
  .matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
  .addEventListener('change', render);
render();
