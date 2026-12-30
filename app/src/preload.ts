import { contextBridge, ipcRenderer } from 'electron';
import { type Controls, MAXIMIZED_CHANNEL, type Order, ORDER_CHANNEL } from './controls.ts';

let maximized = false;
const listeners = new Set<(maximized: boolean) => void>();
ipcRenderer.on(MAXIMIZED_CHANNEL, (_, now: boolean) => {
  maximized = now;
  for (const listener of listeners) listener(now);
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
};
contextBridge.exposeInMainWorld('ovenbird', controls);
