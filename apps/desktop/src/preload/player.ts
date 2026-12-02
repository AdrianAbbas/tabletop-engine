// The player window's bridge: receive-only for scene data. It can ask for the
// current published payload and listen for new ones; it cannot send commands
// or read any DM state. The main process only ever sends it `publish()`
// output. Its only outgoing messages are its own canvas size (fullscreen
// check) and benchmark measurements.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  BenchmarkRequest,
  OutputInfo,
  PlayerApi,
  PlayerEventChannel,
  PlayerHello,
  PlayerInvokeChannel,
  PlayerSendChannel,
} from '../shared/api';
import type { PlayerPayload } from '@tabletop/core';

let payload: PlayerPayload | null = null;
let outputInfo: OutputInfo | null = null;
const payloadListeners = new Set<(p: PlayerPayload) => void>();
const infoListeners = new Set<(i: OutputInfo) => void>();

function setPayload(p: PlayerPayload) {
  // Drop anything older than what we already show.
  if (payload && p.revision < payload.revision) return;
  payload = p;
  for (const l of payloadListeners) l(p);
}
function setInfo(i: OutputInfo) {
  outputInfo = i;
  for (const l of infoListeners) l(i);
}

const payloadChannel: PlayerEventChannel = 'player:payload';
const infoChannel: PlayerEventChannel = 'player:outputInfo';
const helloChannel: PlayerInvokeChannel = 'player:hello';
const measuredChannel: PlayerSendChannel = 'player:measured';
const benchmarkChannel: PlayerEventChannel = 'player:benchmark';
const benchmarkResultChannel: PlayerSendChannel = 'player:benchmarkResult';
const benchmarkListeners = new Set<(r: BenchmarkRequest) => void>();
ipcRenderer.on(benchmarkChannel, (_e: IpcRendererEvent, r: BenchmarkRequest) => {
  for (const l of benchmarkListeners) l(r);
});
ipcRenderer.on(payloadChannel, (_e: IpcRendererEvent, p: PlayerPayload) => setPayload(p));
ipcRenderer.on(infoChannel, (_e: IpcRendererEvent, i: OutputInfo) => setInfo(i));
void ipcRenderer.invoke(helloChannel).then((hello: PlayerHello) => {
  setPayload(hello.payload);
  if (hello.outputInfo) setInfo(hello.outputInfo);
});

const api: PlayerApi = {
  onPayload(listener) {
    payloadListeners.add(listener);
    if (payload) listener(payload);
    return () => payloadListeners.delete(listener);
  },
  onOutputInfo(listener) {
    infoListeners.add(listener);
    if (outputInfo) listener(outputInfo);
    return () => infoListeners.delete(listener);
  },
  reportMeasuredSize(size) {
    ipcRenderer.send(measuredChannel, {
      widthPx: Number(size.widthPx),
      heightPx: Number(size.heightPx),
      devicePixelRatio: Number(size.devicePixelRatio),
    });
  },
  onBenchmark(listener) {
    benchmarkListeners.add(listener);
    return () => benchmarkListeners.delete(listener);
  },
  reportBenchmark(result) {
    ipcRenderer.send(benchmarkResultChannel, result);
  },
};

contextBridge.exposeInMainWorld('tabletopPlayer', api);
