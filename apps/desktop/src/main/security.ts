import type { WebContents } from 'electron';

/** No navigation away from the app and no pop-up windows, for both windows. */
export function hardenWebContents(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
}
