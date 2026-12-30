import { spawnSync } from 'node:child_process';
import { oneLine } from './errors.ts';
import { isExample } from './stats.ts';
import { type Flow, own } from './flow.ts';
import { CHECKS_FAILING, isAwaiting, type RunState } from './state.ts';

/** O final de todo aviso que pede algo para onde ver. O corte nunca alcança ele. */
const ENDING = '; veja com ovenbird pending';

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

/**
 * Avisar é cortesia: se falhar ou travar, a execução segue como estava.
 * Todo aviso é `critical`: um `normal` passa sem ser visto atrás da pergunta que ainda está na tela.
 */
export function notify(title: string, reason: string): void {
  // Um aviso que acaba no final corta o motivo, e nunca o final. A conta é antes de escapar.
  const line = oneLine(reason);
  const ending = line.endsWith(ENDING) ? ENDING : '';
  const cut = line.slice(0, line.length - ending.length).trimEnd().slice(0, 500 - ending.length) + ending;
  // O corpo do aviso aceita marcação, então o texto que veio do fluxo ou do script é escapado.
  const body = cut.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const args = ['--app-name=Ovenbird', '--urgency=critical', '--', title, body];
  spawnSync('notify-send', args, { stdio: 'ignore', timeout: 2000, killSignal: 'SIGKILL' });
}
