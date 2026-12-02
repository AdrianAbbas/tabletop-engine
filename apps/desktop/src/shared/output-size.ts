/**
 * Does a measured canvas size (device pixels) exactly cover a display?
 *
 * Electron reports a display's size in DIP (Windows-scaled pixels), rounded
 * to whole numbers. At 100/125/150/200 % on common resolutions the real pixel
 * size is DIP × scale exactly (1536 × 1.25 = 1920). When it isn't a whole
 * number (1024 px at 150 % = 682.67 DIP, reported as 683 → 1024.5) the real
 * size is one of the two neighbouring whole numbers, so both are accepted.
 * Anything else — such as the +14 × +7 px of Windows' invisible borders — is a
 * mismatch.
 *
 * Shared by the main process and the player page (not the preloads).
 */
export interface DisplayGeometry {
  /** DIP size as reported by Electron. */
  dipWidth: number;
  dipHeight: number;
  scaleFactor: number;
}

export interface PixelSize {
  widthPx: number;
  heightPx: number;
}

function axisRange(dip: number, scale: number): [number, number] {
  const exact = dip * scale;
  // Float noise (e.g. 1536 * 1.25) must not widen the range.
  const r = Math.round(exact);
  if (Math.abs(exact - r) < 1e-6) return [r, r];
  return [Math.floor(exact), Math.ceil(exact)];
}

/** The display's real size in device pixels as a best single guess (for listing). */
export function displayPixelSize(g: DisplayGeometry): PixelSize {
  return {
    widthPx: Math.round(g.dipWidth * g.scaleFactor),
    heightPx: Math.round(g.dipHeight * g.scaleFactor),
  };
}

export function coversDisplay(g: DisplayGeometry, m: PixelSize): boolean {
  const [w0, w1] = axisRange(g.dipWidth, g.scaleFactor);
  const [h0, h1] = axisRange(g.dipHeight, g.scaleFactor);
  return m.widthPx >= w0 && m.widthPx <= w1 && m.heightPx >= h0 && m.heightPx <= h1;
}

/** The display's size to show: the measured canvas if it covers the display (it IS the real size). */
export function shownDisplaySize(g: DisplayGeometry, m: PixelSize | null): PixelSize {
  return m && coversDisplay(g, m)
    ? { widthPx: m.widthPx, heightPx: m.heightPx }
    : displayPixelSize(g);
}
