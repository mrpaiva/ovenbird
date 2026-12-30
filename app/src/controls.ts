import type { Board } from '../../src/board.ts';

/** As três ordens que a página pode dar à janela. Nenhuma outra existe. */
const ORDERS = ['minimize', 'toggleMaximize', 'close'] as const;
export type Order = (typeof ORDERS)[number];

export const ORDER_CHANNEL = 'window-order';
export const MAXIMIZED_CHANNEL = 'window-maximized';
export const READING_CHANNEL = 'reading';

/** O que o leitor disse por último: um quadro, ou por que não há mais nenhum. */
export type Reading = { board: Board } | { error: string };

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
  /** Avisa agora, se o leitor já respondeu, e a cada resposta. Devolve como parar de avisar. */
  onReading(listener: (reading: Reading) => void): () => void;
};

declare global {
  interface Window {
    ovenbird: Controls;
  }
}
