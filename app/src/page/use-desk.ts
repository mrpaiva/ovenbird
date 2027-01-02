// Liga `desk.ts` à janela: manda o pedido, conta os 10 s sem resposta e lê a execução de novo quando não se sabe se ele foi gravado.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { type Box, CANCEL, type Wanted } from './box.ts';
import { type Desk, type DeskEvent, EMPTY_DESK, nextDesk } from './desk.ts';

/** Quanto a caixa espera a resposta do motor antes de dizer que ainda espera. */
const SLOW_MS = 10_000;

/** O que um clique na caixa faz: `CANCEL` pede para cancelar; numa parada que se retoma, qualquer outra pede para retomar; nas outras, manda a resposta oferecida, com o texto da pessoa, se houver. */
export type Send = (box: Box, option: Wanted, text?: string) => void;

export function useDesk(): { desk: Desk; tell: (event: DeskEvent) => void; send: Send } {
  const [desk, tell] = useReducer(nextDesk, EMPTY_DESK);
  // Dois cliques no mesmo instante chegam antes de a caixa se desenhar desligada: o segundo não faz nada.
  const asking = useRef(new Set<string>());
  const send = useCallback<Send>(({ run: { run, seen, stop } }, option, text = '') => {
    if (asking.current.has(run)) return;
    asking.current.add(run);
    tell({ type: 'sent', run, option });
    const slow = setTimeout(() => tell({ type: 'slow', run }), SLOW_MS);
    window.ovenbird.ask(option === CANCEL ? { run, seen, verb: 'cancel' } : stop?.act === 'resume' ? { run, seen, verb: 'resume' } : { run, seen, verb: 'answer', option, ...(text.trim() === '' ? {} : { text }) })
      .catch((error: unknown) => ({ unknown: error instanceof Error ? error.message : String(error) }))
      .then((outcome) => {
        clearTimeout(slow);
        asking.current.delete(run);
        tell({ type: 'answered', run, outcome });
      });
  }, []);
  const { opened } = desk;
  const mustRead = opened !== undefined && desk.boxes.get(opened)?.awaits === 'reading';
  // O leitor só fala quando algo muda: se o pedido não foi gravado, sem isto a caixa ficaria desligada para sempre.
  useEffect(() => {
    if (mustRead) window.ovenbird.openRun(opened);
  }, [mustRead, opened]);
  return { desk, tell, send };
}
