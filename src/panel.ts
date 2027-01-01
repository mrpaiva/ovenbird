// O cabeçalho do painel de uma execução, como o leitor o escreve. Só funções puras: quem chama lê o disco e diz a hora; aqui não se
// lê nada, e o relógio não entra.
import { footParts, projectOf, type Seen } from './board.ts';
import { oneLine } from './errors.ts';
import type { RunState } from './state.ts';
import { readTicket } from './ticket.ts';

/** A linha do cabeçalho de uma execução que pode ser lida. `summary` falta quando não há o primeiro parágrafo do ticket. */
export type RunPanel = { v: 1; type: 'run'; at: string; run: string; seen: number; project: string; title: string; summary?: string; chips: string[] };

/** O que o painel mostra no lugar do cabeçalho quando a execução não existe, ou não pode ser lida. `why` é o erro do motor, numa linha. */
export type PanelProblem = { v: 1; type: 'problem'; text: string; why?: string };

/** Decide a linha do painel de uma execução. `ticket` é o texto guardado do ticket, ou nada se ele não pôde ser lido. */
export function panel(one: Seen | undefined, at: string, ticket?: string): RunPanel | PanelProblem {
  if (one === undefined) return { v: 1, type: 'problem', text: 'Esta execução não existe mais.' };
  const { flow, state } = one;
  if (flow === undefined || state === undefined) {
    const why = one.problem === undefined ? '' : oneLine(one.problem);
    return { v: 1, type: 'problem', text: 'Não consigo ler esta execução.', ...(why === '' ? {} : { why }) };
  }
  const summary = summaryOf(ticket);
  const tag = tagOf(state);
  return {
    v: 1,
    type: 'run',
    at,
    run: one.run,
    seen: state.lastSeq,
    project: projectOf(one.project).name,
    title: one.title === '' ? one.run : one.title,
    ...(summary === undefined ? {} : { summary }),
    chips: [...(tag === undefined ? [] : [tag]), ...footParts(one)],
  };
}

/** O primeiro parágrafo de `## Problem`, numa linha só. Um texto que não pode ser lido tira só o campo. */
function summaryOf(ticket: string | undefined): string | undefined {
  if (ticket === undefined) return undefined;
  try {
    const { problem } = readTicket(ticket);
    if (problem === undefined) return undefined;
    const first = oneLine(problem.split(/\n[^\S\n]*\n/)[0]!);
    return first === '' ? undefined : first;
  } catch {
    return undefined;
  }
}

/** A primeira etiqueta: a tentativa, se há uma; senão, a versão do ticket que espera ou que voltou. Sem ticket, ou com a versão 1 aprovada, nada. */
function tagOf(state: RunState): string | undefined {
  if (state.attempts.length > 0) return `${state.attempts.length}ª tentativa`;
  if (state.ticket === undefined) return undefined;
  if (state.ticket.version > 1) return `Ticket, versão ${state.ticket.version}`;
  if (!state.ticket.approved) return 'Ticket novo';
  return undefined;
}
