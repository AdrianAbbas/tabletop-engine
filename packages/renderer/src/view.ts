/**
 * Camera maths: table-mm ↔ screen (CSS) pixels. Pure, no Pixi/DOM.
 *
 * A view looks at `centerMm` (shown in the middle of the screen), at
 * `pxPerMm` CSS pixels per table millimetre, rotated `rotationDeg` clockwise.
 * Until calibration (roadmap 1.4) the player output uses
 * `UNCALIBRATED_PX_PER_MM` (CSS's 96 px per inch).
 */
export interface Vec2 {
  x: number;
  y: number;
}

export interface View {
  centerMm: Vec2;
  pxPerMm: number;
  rotationDeg: number;
}

export interface ScreenSize {
  width: number;
  height: number;
}

export const MM_PER_INCH = 25.4;
export const UNCALIBRATED_PX_PER_MM = 96 / MM_PER_INCH;
export const MIN_PX_PER_MM = 0.01;
export const MAX_PX_PER_MM = 200;

export const DEFAULT_VIEW: View = {
  centerMm: { x: 0, y: 0 },
  pxPerMm: UNCALIBRATED_PX_PER_MM,
  rotationDeg: 0,
};

const rad = (deg: number) => (deg * Math.PI) / 180;

export function normalizeDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

export function worldToScreen(view: View, screen: ScreenSize, p: Vec2): Vec2 {
  const dx = (p.x - view.centerMm.x) * view.pxPerMm;
  const dy = (p.y - view.centerMm.y) * view.pxPerMm;
  const c = Math.cos(rad(view.rotationDeg));
  const s = Math.sin(rad(view.rotationDeg));
  return { x: screen.width / 2 + dx * c - dy * s, y: screen.height / 2 + dx * s + dy * c };
}

export function screenToWorld(view: View, screen: ScreenSize, p: Vec2): Vec2 {
  const dx = p.x - screen.width / 2;
  const dy = p.y - screen.height / 2;
  const c = Math.cos(rad(-view.rotationDeg));
  const s = Math.sin(rad(-view.rotationDeg));
  return {
    x: view.centerMm.x + (dx * c - dy * s) / view.pxPerMm,
    y: view.centerMm.y + (dx * s + dy * c) / view.pxPerMm,
  };
}

/** Drag the content by a screen-pixel delta. */
export function panBy(view: View, dxPx: number, dyPx: number): View {
  const c = Math.cos(rad(-view.rotationDeg));
  const s = Math.sin(rad(-view.rotationDeg));
  return {
    ...view,
    centerMm: {
      x: view.centerMm.x - (dxPx * c - dyPx * s) / view.pxPerMm,
      y: view.centerMm.y - (dxPx * s + dyPx * c) / view.pxPerMm,
    },
  };
}

/** Zoom by `factor`, keeping the table point under `screenPoint` fixed. */
export function zoomAt(view: View, screen: ScreenSize, screenPoint: Vec2, factor: number): View {
  const pxPerMm = Math.min(MAX_PX_PER_MM, Math.max(MIN_PX_PER_MM, view.pxPerMm * factor));
  const anchor = screenToWorld(view, screen, screenPoint);
  const zoomed = { ...view, pxPerMm };
  const moved = screenToWorld(zoomed, screen, screenPoint);
  return {
    ...zoomed,
    centerMm: {
      x: zoomed.centerMm.x + anchor.x - moved.x,
      y: zoomed.centerMm.y + anchor.y - moved.y,
    },
  };
}

/** Rotate the view about the screen centre. */
export function rotateBy(view: View, deg: number): View {
  return { ...view, rotationDeg: normalizeDeg(view.rotationDeg + deg) };
}

/** A view that shows the whole `rectMm` (centre + size) inside `screen`, with a margin. */
export function fitRect(
  rectMm: { center: Vec2; width: number; height: number },
  screen: ScreenSize,
  rotationDeg = 0,
  margin = 0.05,
): View {
  const r = rad(rotationDeg);
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  const w = rectMm.width * c + rectMm.height * s;
  const h = rectMm.width * s + rectMm.height * c;
  const usable = 1 - 2 * margin;
  const pxPerMm = Math.max(
    MIN_PX_PER_MM,
    Math.min((screen.width * usable) / w, (screen.height * usable) / h),
  );
  return { centerMm: { ...rectMm.center }, pxPerMm, rotationDeg: normalizeDeg(rotationDeg) };
}

/** Largest size with the media's aspect ratio that fits inside `box` ("contain"). */
export function containSize(
  media: { width: number; height: number },
  box: { width: number; height: number },
): { width: number; height: number } {
  const k = Math.min(box.width / media.width, box.height / media.height);
  return { width: media.width * k, height: media.height * k };
}

/** Smallest size with the media's aspect ratio that covers `box` ("cover"). */
export function coverSize(
  media: { width: number; height: number },
  box: { width: number; height: number },
): { width: number; height: number } {
  const k = Math.max(box.width / media.width, box.height / media.height);
  return { width: media.width * k, height: media.height * k };
}
