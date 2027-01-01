import { contextBridge, ipcRenderer } from 'electron';
import { ASK_CHANNEL, type Controls, MAXIMIZED_CHANNEL, OPEN_CHANNEL, type Order, ORDER_CHANNEL, type Reading, READING_CHANNEL, RUN_CHANNEL, type RunReading } from './controls.ts';

let maximized = false;
const listeners = new Set<(maximized: boolean) => void>();
ipcRenderer.on(MAXIMIZED_CHANNEL, (_, now: boolean) => {
  maximized = now;
  for (const listener of listeners) listener(now);
});

let reading: Reading | undefined;
const readers = new Set<(reading: Reading) => void>();
ipcRenderer.on(READING_CHANNEL, (_, now: Reading) => {
  reading = now;
  for (const reader of readers) reader(now);
});

const runReaders = new Set<(reading: RunReading) => void>();
ipcRenderer.on(RUN_CHANNEL, (_, now: RunReading) => {
  for (const reader of runReaders) reader(now);
});

const order = (name: Order) => (): void => ipcRenderer.send(ORDER_CHANNEL, name);

// Só estas funções passam para a página, e nunca o `ipcRenderer`, que daria a ela qualquer canal.
const controls: Controls = {
  minimize: order('minimize'),
  toggleMaximize: order('toggleMaximize'),
  close: order('close'),
  onMaximized(listener) {
    listeners.add(listener);
    listener(maximized);
    return () => void listeners.delete(listener);
  },
  onReading(listener) {
    readers.add(listener);
    if (reading !== undefined) listener(reading);
    return () => void readers.delete(listener);
  },
  openRun: (run) => ipcRenderer.send(OPEN_CHANNEL, String(run)),
  closeRun: () => ipcRenderer.send(OPEN_CHANNEL, null),
  onRun(listener) {
    runReaders.add(listener);
    return () => void runReaders.delete(listener);
  },
  ask: (asked) => ipcRenderer.invoke(ASK_CHANNEL, asked),
};
contextBridge.exposeInMainWorld('ovenbird', controls);
