import { type Flow, own } from './flow.ts';
import { ENDING } from './system/index.ts';
import { CHECKS_FAILING, isAwaiting, type RunState } from './state.ts';
import { isExample } from './store.ts';

/** O motivo a avisar para o estado em que o condutor parou, se ele merece um aviso. */
export function reasonToNotify(flow: Flow, state: RunState): string | undefined {
  const step = own(flow.steps, state.current);
  switch (state.status) {
    case 'waiting':
      // Quem espera outra execução não espera a pessoa: ela avisa quando a outra for juntada e seguir.
      if (isAwaiting(state)) return undefined;
      if (state.reason !== undefined) return `parou no passo ${state.current} (${state.reason}): ${state.detail}${ENDING}`;
      return `espera sua resposta: ${step?.kind === 'person' ? step.question : ''}${ENDING}`;
    case 'failed':
      if (state.reason === CHECKS_FAILING) {
        // A última linha é o que fazer.
        const count = state.detail!.split('\n').length - 1;
        return `parou no passo ${state.current} (${state.reason}): ${count === 1 ? '1 item de checks já falha' : `${count} itens de checks já falham`} no código antigo${ENDING}`;
      }
      return `parou no passo ${state.current} (${state.reason}): ${state.detail}${ENDING}`;
    case 'delivered':
      // Desistir de uma nova prova não é terminar: a entrega de antes continua como estava.
      if (state.abandoned === true) return undefined;
      // O `pending` só lista a entrega de projeto que não é de exemplo, então só ela leva o final.
      return `terminou (delivered)${state.delivery === undefined ? '' : `: ${state.delivery.branch}`}${isExample(state.project) ? '' : ENDING}`;
    default:
      return undefined;
  }
}
