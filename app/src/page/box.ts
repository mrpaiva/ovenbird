// O que a caixa de "Sua vez" diz de um pedido, e quando ela para de aceitar cliques. Funções puras: sem React, sem relógio e sem
// `window`. Quem conta os 10 s e desenha a caixa é a parte 2-4.
import type { RunPanel } from '../../../src/window/index.ts';
import type { Outcome } from '../order.ts';

/** O que `sending` guarda num pedido de cancelar. Não é um texto: um fluxo pode ter uma resposta chamada `cancel` que leva a outro passo. */
export const CANCEL: unique symbol = Symbol.for('ovenbird.cancel');
/** O que um clique pede: uma das respostas, ou cancelar. */
export type Wanted = string | typeof CANCEL;

/**
 * A caixa de uma mensagem. `run` é a que a pessoa vê; `latest` é a última que chegou. `isOff` desliga os botões; `notes` são os textos
 * para mostrar; `canLook` liga "Ver o que mudou"; `sending` é a resposta do pedido a caminho. `awaits` é a leitura que falta: `change`,
 * depois de gravado, uma de outro `seen`; `reading`, sem saber a resposta, qualquer uma que venha depois.
 */
export type Box = { run: RunPanel; latest: RunPanel; isOff: boolean; notes: string[]; canLook: boolean; sending: Wanted | null; awaits: 'change' | 'reading' | null };
/** O que acontece com a caixa: uma leitura, um pedido mandado, os 10 s sem resposta, a resposta do motor, ou "Ver o que mudou". */
export type BoxEvent = { type: 'read'; run: RunPanel } | { type: 'sent'; option: Wanted } | { type: 'slow' } | { type: 'answered'; outcome: Outcome } | { type: 'look' };

const CHANGED = 'A execução mudou.';
const WAITING = 'Ainda estou esperando o motor. Não precisa clicar de novo.';
const SAVED = 'Gravado. O Ovenbird segue daqui.';
const REFUSED = 'O Ovenbird não aceitou:';

/** A caixa de uma mensagem recém-aberta: nada a caminho, nenhuma frase, `run` e `latest` iguais. */
export function openBox(run: RunPanel): Box {
  return { run, latest: run, isOff: false, notes: [], canLook: false, sending: null, awaits: null };
}

/** A caixa travada: os botões param, "Ver o que mudou" liga e a frase vai para o fim, sem apagar o que havia. */
function lock(box: Box): Box {
  return { ...box, isOff: true, canLook: true, sending: null, awaits: null, notes: [...box.notes, CHANGED] };
}

/** Uma mensagem espera a pessoa quando traz `stop`. */
const isWaiting = (run: RunPanel): boolean => run.stop !== undefined;

/** Uma leitura que chega. Com um pedido a caminho, ou travada, só troca `latest`; o resto segue as regras do critério 1. Depois de gravado, só uma leitura de outro `seen` abre a caixa de novo; uma de mesmo `seen` não chega às regras do critério 1. */
function onRead(box: Box, run: RunPanel): Box {
  const next: Box = { ...box, latest: run };
  if (box.sending !== null || box.canLook) return next;
  const same = run.seen === box.run.seen;
  if (box.awaits === 'change') return same ? { ...next, run } : openBox(run);
  if (box.awaits === 'reading') return same || !isWaiting(run) ? { ...next, run, isOff: false, awaits: null } : lock(next);
  if (!isWaiting(box.run) && isWaiting(run)) return openBox(run);
  if (same || !isWaiting(box.run)) return { ...next, run };
  return lock(next);
}

/** A resposta do motor. Sem pedido a caminho, não muda nada. Uma recusa troca as frases; uma resposta que não se sabe espera outra leitura. */
function onAnswer(box: Box, outcome: Outcome): Box {
  if (box.sending === null) return box;
  const same = box.latest.seen === box.run.seen;
  if ('refused' in outcome) {
    const next: Box = { ...box, sending: null, notes: [REFUSED, ...outcome.refused] };
    return same ? { ...next, run: box.latest, isOff: false } : lock(next);
  }
  if ('unknown' in outcome) {
    const note = `Não sei se o pedido foi gravado: ${outcome.unknown}. Confira abaixo como a execução ficou.`;
    return { ...box, sending: null, awaits: 'reading', notes: [note] };
  }
  return same ? { ...box, sending: null, awaits: 'change', notes: [SAVED] } : openBox(box.latest);
}

/** A caixa seguinte. Não muda `box` nem `event`: cada lista nova sai de um literal. Um evento que não se aplica devolve a mesma caixa. */
export function nextBox(box: Box, event: BoxEvent): Box {
  switch (event.type) {
    case 'read':
      return onRead(box, event.run);
    case 'sent':
      return box.isOff || !isWaiting(box.run) ? box : { ...box, sending: event.option, isOff: true, notes: [] };
    case 'slow':
      return box.sending === null ? box : { ...box, notes: [WAITING] };
    case 'answered':
      return onAnswer(box, event.outcome);
    case 'look':
      return box.canLook ? openBox(box.latest) : box;
  }
}
