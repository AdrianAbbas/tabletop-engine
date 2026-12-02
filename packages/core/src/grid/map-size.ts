import type { Grid } from '../schema/grid';
import type { MapItem, MapPatch } from '../schema/map';

/**
 * Sizing maps in real units (roadmap 1.4). Battle maps are drawn with their
 * own grid ("5 ft squares"); on the table one of those squares must be one
 * cell of the scene's grid (usually 1 inch). The DM says how many squares
 * the map is wide — or how many of the file's pixels make one square — and
 * the map is scaled so its squares match the table grid.
 */

/** How many grid cells the map is wide now. */
export function mapSquaresWide(map: MapItem, grid: Grid): number {
  return map.widthMm / grid.sizeMm;
}

/** The file's pixels per grid square at the current size (null if its pixel size is unknown). */
export function mapPxPerSquare(map: MapItem, grid: Grid): number | null {
  return map.sourceWidthPx ? map.sourceWidthPx / mapSquaresWide(map, grid) : null;
}

/**
 * Resizes the map to `squaresWide` grid cells across, keeping its aspect
 * ratio. On a square grid it is also moved (by less than half a cell) so its
 * top-left corner sits on a grid corner and its squares line up with the
 * grid's lines; on hex grids and gridless scenes it keeps its centre.
 */
export function sizeMapInSquares(map: MapItem, grid: Grid, squaresWide: number): MapPatch {
  if (!(squaresWide > 0) || !Number.isFinite(squaresWide)) {
    throw new Error('the number of squares must be more than 0');
  }
  const aspect =
    map.sourceWidthPx && map.sourceHeightPx
      ? map.sourceHeightPx / map.sourceWidthPx
      : map.heightMm / map.widthMm;
  const widthMm = squaresWide * grid.sizeMm;
  const heightMm = widthMm * aspect;
  let centerMm = { ...map.centerMm };
  if (grid.type === 'square') {
    const s = grid.sizeMm;
    const snap = (v: number, o: number) => o + Math.round((v - o) / s) * s;
    const left = snap(map.centerMm.x - widthMm / 2, grid.originMm.x);
    const top = snap(map.centerMm.y - heightMm / 2, grid.originMm.y);
    centerMm = { x: left + widthMm / 2, y: top + heightMm / 2 };
  }
  return { widthMm, heightMm, centerMm };
}

/** Resizes the map so that `pxPerSquare` of the file's pixels make one grid cell. */
export function sizeMapByPxPerSquare(map: MapItem, grid: Grid, pxPerSquare: number): MapPatch {
  if (!map.sourceWidthPx) throw new Error("the map file's pixel size is unknown");
  if (!(pxPerSquare > 0)) throw new Error('pixels per square must be more than 0');
  return sizeMapInSquares(map, grid, map.sourceWidthPx / pxPerSquare);
}
