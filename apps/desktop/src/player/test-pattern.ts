import type { OutputInfo } from '../shared/api';

/**
 * Size of one grid cell before calibration. CSS defines 96 px per inch; the
 * real size on the table depends on the projector and is calibrated in
 * roadmap step 1.4, so the grid is labelled "uncalibrated".
 */
export const UNCALIBRATED_PX_PER_INCH = 96;

/**
 * Draws the temporary test pattern (roadmap 1.2): a 1-inch grid, a border on
 * the very edge pixels, centre cross-hairs and a label with the display name
 * and resolution, so the DM can check the player window is on the right
 * screen and fills it. Replaced by the real map renderer in step 1.3.
 */
export function drawTestPattern(canvas: HTMLCanvasElement, info: OutputInfo | null): void {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  const w = Math.round(cssW * dpr);
  const h = Math.round(cssH * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);

  // 1-inch grid from the top-left corner, in device pixels.
  const cell = UNCALIBRATED_PX_PER_INCH * dpr;
  ctx.strokeStyle = '#3a3a3a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = cell; x < w; x += cell) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, h);
  }
  for (let y = cell; y < h; y += cell) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  ctx.stroke();

  // Edge border: if any side is missing, the image is cut off (overscan).
  const edge = Math.max(2, Math.round(4 * dpr));
  ctx.strokeStyle = '#d9a441';
  ctx.lineWidth = edge;
  ctx.strokeRect(edge / 2, edge / 2, w - edge, h - edge);

  // Centre cross-hairs.
  ctx.strokeStyle = '#d9a441';
  ctx.lineWidth = Math.max(1, dpr);
  ctx.beginPath();
  ctx.moveTo(w / 2, h / 2 - cell / 2);
  ctx.lineTo(w / 2, h / 2 + cell / 2);
  ctx.moveTo(w / 2 - cell / 2, h / 2);
  ctx.lineTo(w / 2 + cell / 2, h / 2);
  ctx.stroke();

  const lines = testPatternLines(info, w, h);
  const size = Math.max(14, Math.round(Math.min(w, h) / 22));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const y0 = h / 2 - cell - lines.length * size * 0.75;
  lines.forEach((text, i) => {
    ctx.font = `${i === 0 ? 600 : 400} ${i === 0 ? size : Math.round(size * 0.7)}px "Segoe UI", system-ui, sans-serif`;
    const y = y0 + i * size * 1.3;
    const metrics = ctx.measureText(text);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(
      w / 2 - metrics.width / 2 - size / 3,
      y - size * 0.6,
      metrics.width + (size * 2) / 3,
      size * 1.2,
    );
    ctx.fillStyle = i === 0 ? '#d9a441' : '#e8dcc4';
    ctx.fillText(text, w / 2, y);
  });
}

export function testPatternLines(
  info: OutputInfo | null,
  outputW: number,
  outputH: number,
): string[] {
  const lines = ['TEST PATTERN'];
  if (info?.mode === 'fullscreen') {
    lines.push(`${info.displayName} — ${info.widthPx} × ${info.heightPx}`);
  } else if (info?.mode === 'simulation') {
    lines.push('Simulation window');
  }
  lines.push(`Output ${outputW} × ${outputH} px · 1-inch grid (uncalibrated)`);
  return lines;
}
