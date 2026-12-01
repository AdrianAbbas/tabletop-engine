import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL'];

function createDmWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Tabletop Engine — DM',
    backgroundColor: '#14110f',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  win.once('ready-to-show', () => win.show());

  if (isDev) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL']!);
  } else {
    void win.loadFile(join(import.meta.dirname, '../dm/index.html'));
  }
  return win;
}

void app.whenReady().then(() => {
  createDmWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createDmWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
