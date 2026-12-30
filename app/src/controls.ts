/** As três ordens que a página pode dar à janela. Nenhuma outra existe. */
const ORDERS = ['minimize', 'toggleMaximize', 'close'] as const;
export type Order = (typeof ORDERS)[number];

export const ORDER_CHANNEL = 'window-order';
export const MAXIMIZED_CHANNEL = 'window-maximized';

export function isOrder(value: unknown): value is Order {
  return ORDERS.some((order) => order === value);
}

/** O que a página enxerga, em `window.ovenbird`. */
export type Controls = {
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  /** Avisa agora, com o estado atual, e a cada mudança. Devolve como parar de avisar. */
  onMaximized(listener: (maximized: boolean) => void): () => void;
};

declare global {
  interface Window {
    ovenbird: Controls;
  }
}
