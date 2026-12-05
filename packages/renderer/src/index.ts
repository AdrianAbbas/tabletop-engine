/**
 * PixiJS v8 table renderer, shared by the DM preview and the player output
 * (ARCHITECTURE §3.3). Step 1.3: background / map / foreground layers with
 * image, GIF and seamlessly looping video maps; grid (1.4); manual fog of war (1.5).
 */
export { VERSION as PIXI_VERSION } from 'pixi.js';
export * from './view';
export * from './media';
export * from './video-loop';
export * from './frame-stats';
export * from './frame-pacer';
export * from './benchmark-loop';
export { MAX_CACHED_MAPS, MAX_CACHED_VIDEOS, TableRenderer } from './table-renderer';
export type { CalibrationOverlay } from './calibration-overlay';
export type {
  PreloadMedia,
  RenderScene,
  RendererStats,
  SwitchStats,
  TableRendererOptions,
  ToolOverlay,
} from './table-renderer';
export { DM_FOG_STYLE, PLAYER_FOG_STYLE, type FogStyle } from './fog-layer';
export { measureMedia } from './media-dom';
