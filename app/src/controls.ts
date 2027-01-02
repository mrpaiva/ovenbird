import type { Board } from '../../src/board/index.ts';
import type { PanelProblem, RunPanel } from '../../src/window/index.ts';
import type { Order as Asked, Outcome } from './order.ts';

/** As três ordens que a página pode dar à janela. Nenhuma outra existe. */
const ORDERS = ['minimize', 'toggleMaximize', 'close'] as const;
export type Order = (typeof ORDERS)[number];

export const ORDER_CHANNEL = 'window-order';
export const MAXIMIZED_CHANNEL = 'window-maximized';
export const READING_CHANNEL = 'reading';
/** A página pede uma execução pelo identificador, ou diz com `null` que fechou o painel. */
export const OPEN_CHANNEL = 'open-run';
export const RUN_CHANNEL = 'run-reading';
/** A página faz um pedido e recebe o que o motor respondeu. */
export const ASK_CHANNEL = 'ask';

/** O que a página mostra de um leitor: o que ele escreveu, com o aviso de que pode estar velho, se for o caso, ou a frase que fica no lugar. */
export type Shown<S> = (S & { stale?: string }) | { error: string };
export type Reading = Shown<{ board: Board }>;
/** `id` é a execução que a página pediu: uma notícia da anterior pode chegar depois de ela pedir outra. */
export type RunReading = { id: string; reading: Shown<{ run: RunPanel | PanelProblem }> };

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
  /** Pede a leitura de uma execução que o quadro mostrou. Só há uma por vez: a anterior termina. */
  openRun(run: string): void;
  closeRun(): void;
  /** Avisa a cada notícia da execução aberta. Devolve como parar de avisar. */
  onRun(listener: (reading: RunReading) => void): () => void;
  /** Pede ao motor uma das respostas que o painel ofereceu. Sempre responde, também quando o pedido é recusado aqui. */
  ask(order: Asked): Promise<Outcome>;
};

declare global {
  interface Window {
    ovenbird: Controls;
  }
}
