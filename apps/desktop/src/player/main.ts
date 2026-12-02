import type { PlayerPayload } from '@tabletop/core';
import type { OutputInfo } from '../shared/api';
import { drawTestPattern, testPatternLines } from './test-pattern';

const canvas = document.getElementById('output') as HTMLCanvasElement | null;
if (!canvas) throw new Error('#output canvas missing from index.html');

let info: OutputInfo | null = null;
// Kept for the map renderer (roadmap 1.3). Until then the player shows only
// the test pattern.
let payload: PlayerPayload | null = null;

function render() {
  drawTestPattern(canvas!, info);
  // Text of the pattern for automated tests (not visible).
  canvas!.dataset['label'] = testPatternLines(info, canvas!.width, canvas!.height).join(' | ');
  canvas!.dataset['revision'] = String(payload?.revision ?? -1);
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
new ResizeObserver(render).observe(canvas);
window
  .matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
  .addEventListener('change', render);
render();
