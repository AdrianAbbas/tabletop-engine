import type { DmApi, PlayerApi } from './api';

declare global {
  interface Window {
    /** DM window only. */
    tabletop: DmApi;
    /** Player window only. */
    tabletopPlayer: PlayerApi;
  }
}
