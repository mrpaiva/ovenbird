import { CHECKS_FAILING, isApproval, isAwaiting, own, type RunView } from '../run/index.ts';
import type { WavePart, WaveState } from './state.ts';

/** O próximo ato de uma onda: o que o condutor faz agora. Uma parte por vez. */
export type WaveAct =
  | { do: 'start'; part: string }
  | { do: 'wait'; part: string; run: string }
  | { do: 'approve'; part: string; run: string }
  | { do: 'join'; part: string; run: string; commit: string }
  | { do: 'end'; state: 'finished' }
  | { do: 'aside'; part: string; run: string; reason: string }
  | { do: 'pause'; part: string; run: string; reason: string; detail: string };

/** Só o que a decisão lê de uma execução: o fluxo, o estado e o motivo de ele não ter sido lido. */
type View = Pick<RunView, 'flow' | 'state' | 'problem'>;
type Flow = NonNullable<View['flow']>;
type State = NonNullable<View['state']>;

/** Os motivos que param a onda inteira, e não só a parte. */
const PAUSES: ReadonlySet<string> = new Set(['usage_limit', 'paid_credits', 'free_limit', CHECKS_FAILING, 'agent_unavailable']);

/**
 * O próximo ato da onda, a partir do estado dela e das execuções que ela usa. Não lê nem grava nada. Uma parte que está
 * `running` decide sozinha; senão, começa a primeira, na ordem do arquivo, cujas dependências já entraram.
 */
export function nextWaveAct(wave: WaveState, views: ReadonlyMap<string, View>): WaveAct | undefined {
  if (wave.status === 'finished' || wave.status === 'cancelled') return undefined;
  const running = wave.parts.find((part) => part.status === 'running');
  if (running !== undefined) return partAct(running, views);
  const next = wave.parts.find((part) => part.status === 'waiting' && part.after.every((id) => {
    // Uma issue de `after` que não está na onda já foi conferida, e conta como pronta.
    const other = wave.parts.find((one) => one.issue === id);
    return other === undefined || other.status === 'joined';
  }));
  if (next !== undefined) return { do: 'start', part: partId(next) };
  return { do: 'end', state: 'finished' };
}

/** A issue sem o `#` inicial: `"46"`. */
function partId({ issue }: WavePart): string {
  return issue.slice(1);
}

/** O ato de uma parte que está `running`, pelo que a execução dela faz agora. */
function partAct(part: WavePart, views: ReadonlyMap<string, View>): WaveAct {
  const id = partId(part);
  const run = part.run ?? '';
  const aside = (reason: string): WaveAct => ({ do: 'aside', part: id, run, reason });
  const view = views.get(run);
  if (view === undefined) return aside('a execução não existe mais');
  const { flow, state, problem } = view;
  if (flow === undefined || state === undefined) return aside(`a execução não pode ser lida: ${problem ?? ''}`);
  // O `status` vem antes do `reason`: na fila, a execução está `running` com o `reason` `agent_slot`.
  if (state.status === 'running') return { do: 'wait', part: id, run };
  if (state.status === 'delivered') {
    return state.delivery === undefined
      ? aside('a execução terminou sem entrega')
      : { do: 'join', part: id, run, commit: state.delivery.commit };
  }
  if (state.status === 'cancelled') return aside('a execução foi cancelada');
  if (isAwaiting(state)) return aside(`espera outra execução: ${state.awaits?.reason ?? ''}`);
  if (state.reason !== undefined && PAUSES.has(state.reason)) {
    return { do: 'pause', part: id, run, reason: state.reason, detail: state.detail ?? '' };
  }
  if (state.reason !== undefined) {
    // Sem `detail`, o motivo termina no parêntese.
    const detail = state.detail ? `: ${state.detail}` : '';
    return aside(`parou no passo ${state.current} (${state.reason})${detail}`);
  }
  return ask(id, run, flow, state, aside);
}

/** A execução espera uma resposta: se é a aprovação do ticket, aprova; senão, a pergunta fica de lado. */
function ask(id: string, run: string, flow: Flow, state: State, aside: (reason: string) => WaveAct): WaveAct {
  const step = own(flow.steps, state.current);
  if (step !== undefined && isApproval(step)) {
    // Um ticket que já se sabe que não passa não é aprovado de novo.
    const errors = state.ticket?.errors;
    if (errors !== undefined && errors.length > 0) return aside(`o ticket não passa mais: ${errors.join('; ')}`);
    if (state.ticket?.lastApproved === undefined) return { do: 'approve', part: id, run };
  }
  return aside(`espera uma resposta no passo ${state.current}: ${step?.kind === 'person' ? step.question : ''}`);
}
