/**
 * PixiJS v8 table renderer, shared by the DM preview and the player output
 * (ARCHITECTURE §3.3). Step 1.3: background / map / foreground layers with
 * image, GIF and seamlessly looping video maps; grid drawing for the benchmark.
 */
export { VERSION as PIXI_VERSION } from 'pixi.js';
export * from './view';
export * from './media';
export * from './video-loop';
export * from './frame-stats';
export * from './frame-pacer';
export { TableRenderer } from './table-renderer';
export type { CalibrationOverlay } from './calibration-overlay';
export type { RenderScene, RendererStats, TableRendererOptions } from './table-renderer';
export { measureMedia } from './media-dom';
