import type { OutputInfo } from '../shared/api';
import { coversDisplay, shownDisplaySize, type PixelSize } from '../shared/output-size';

export type { PixelSize };

/**
 * Grid cell of the setup test pattern: CSS's 96 px per inch. The test pattern
 * checks the window covers the display, so it deliberately ignores the table
 * calibration (the map and its grid use it; see the calibration wizard).
 */
export const UNCALIBRATED_PX_PER_INCH = 96;

export const TEXT_OK = '#e8dcc4';
export const TEXT_MISMATCH = '#ff3b30';

export interface PatternText {
  lines: string[];
  /** Fullscreen: true if the canvas is exactly the display's size; null in simulation/unknown. */
  sizeOk: boolean | null;
}

/** Text of the test pattern. Sizes are real device pixels (not Windows-scaled). */
export function testPatternText(info: OutputInfo | null, canvas: PixelSize): PatternText {
  const lines = ['TEST PATTERN'];
  let sizeOk: boolean | null = null;
  const canvasText = `Canvas ${canvas.widthPx} × ${canvas.heightPx} px`;
  if (info?.mode === 'fullscreen') {
    sizeOk = coversDisplay(info, canvas);
    const display = shownDisplaySize(info, canvas);
    lines.push(info.displayName);
    lines.push(
      `Display ${display.widthPx} × ${display.heightPx} px · Windows scale ${Math.round(info.scaleFactor * 100)} %`,
    );
    lines.push(`${canvasText} — ${sizeOk ? 'matches the display' : 'DOES NOT MATCH THE DISPLAY'}`);
  } else {
    if (info?.mode === 'simulation') lines.push('Simulation window');
    lines.push(canvasText);
  }
  lines.push('Grid: 96 px per inch (ignores the table calibration)');
  return { lines, sizeOk };
}

/**
 * Draws the setup test pattern: a 1-inch grid, a border on the very edge
 * pixels, centre cross-hairs and the display name, the display's size and the
 * canvas's measured size in device pixels. The size text turns red if the two
 * don't match (the window is not exactly covering the display).
 *
 * `size` is the canvas's exact device-pixel size (from `devicePixelContentBoxSize`).
 */
export function drawTestPattern(
  canvas: HTMLCanvasElement,
  info: OutputInfo | null,
  size: PixelSize,
  visible = true,
): PatternText {
  const dpr = window.devicePixelRatio || 1;
  const w = size.widthPx;
  const h = size.heightPx;
  const text = testPatternText(info, size);
  if (!visible) return text;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return text;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);

  // 1-inch grid from the top-left corner, in device pixels.
  const cell = UNCALIBRATED_PX_PER_INCH * dpr;
  ctx.strokeStyle = '#707070';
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

  const { lines, sizeOk } = text;
  const fontPx = Math.max(14, Math.round(Math.min(w, h) / 22));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const y0 = h / 2 - cell - lines.length * fontPx * 0.75;
  lines.forEach((line, i) => {
    ctx.font = `${i === 0 ? 600 : 400} ${i === 0 ? fontPx : Math.round(fontPx * 0.7)}px "Segoe UI", system-ui, sans-serif`;
    const y = y0 + i * fontPx * 1.3;
    const metrics = ctx.measureText(line);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(
      w / 2 - metrics.width / 2 - fontPx / 3,
      y - fontPx * 0.6,
      metrics.width + (fontPx * 2) / 3,
      fontPx * 1.2,
    );
    const isSizeLine = /^(Display|Canvas) /.test(line);
    ctx.fillStyle = i === 0 ? '#d9a441' : sizeOk === false && isSizeLine ? TEXT_MISMATCH : TEXT_OK;
    ctx.fillText(line, w / 2, y);
  });
  return text;
}
