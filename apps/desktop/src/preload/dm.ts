// The DM window's bridge to the engine. Exposes a small, typed API; the
// renderer gets no Node or Electron access. Channel names are literals here
// (preloads run sandboxed and can't share code chunks) but type-checked.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DmApi, DmEventChannel, DmInvokeChannel } from '../shared/api';

const invoke = (channel: DmInvokeChannel, ...args: unknown[]) =>
  ipcRenderer.invoke(channel, ...args);

function subscribe<T>(channel: DmEventChannel, listener: (value: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: DmApi = {
  engine: {
    getSnapshot: () => invoke('engine:getSnapshot'),
    execute: (command) => invoke('engine:execute', command),
    undo: () => invoke('engine:undo'),
    redo: () => invoke('engine:redo'),
    publish: () => invoke('engine:publish'),
    setAutoPublishFog: (on) => invoke('engine:setAutoPublishFog', on),
    onSnapshot: (l) => subscribe('engine:snapshot', l),
  },
  displays: {
    getState: () => invoke('displays:getState'),
    select: (id) => invoke('displays:select', id),
    setSimulation: (on) => invoke('displays:setSimulation', on),
    reopenPlayer: () => invoke('displays:reopenPlayer'),
    setTestPattern: (on) => invoke('displays:setTestPattern', on),
    onState: (l) => subscribe('displays:state', l),
  },
  maps: {
    importFile: () => invoke('maps:importFile'),
    importSample: (which) => invoke('maps:importSample', which),
  },
  campaign: {
    getInfo: () => invoke('campaign:getInfo'),
    onInfo: (l) => subscribe('campaign:info', l),
    create: (name, parentDir) => invoke('campaign:create', name, parentDir),
    chooseParentFolder: () => invoke('campaign:chooseParentFolder'),
    open: (dir) => invoke('campaign:open', dir),
    exportZip: () => invoke('campaign:exportZip'),
    importZip: () => invoke('campaign:importZip'),
    exportScene: (id) => invoke('campaign:exportScene', id),
    importScene: () => invoke('campaign:importScene'),
    dismissRecovery: () => invoke('campaign:dismissRecovery'),
  },
  benchmark: {
    run: () => invoke('benchmark:run'),
    showFile: (file) => invoke('benchmark:showFile', file),
  },
  calibration: {
    preview: (p) => invoke('calibration:preview', p),
    save: (name, geometry) => invoke('calibration:save', name, geometry),
    select: (id) => invoke('calibration:select', id),
    delete: (id) => invoke('calibration:delete', id),
  },
};

contextBridge.exposeInMainWorld('tabletop', api);
