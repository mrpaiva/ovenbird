// O cabeçalho do painel de uma execução, como o leitor o escreve, e a lista dos passos dela. Só funções puras: quem chama lê o disco e
// diz a hora; aqui não se lê nada, e o relógio não entra.
import { columnOf, footParts, projectOf, returnReason, type Seen, stageOf } from './board.ts';
import { oneLine } from './errors.ts';
import { approvalStep, type Flow, isApproval, isApproving, isTerminal, own, type Step } from './flow.ts';
import type { RunEvent } from './journal.ts';
import type { RunState } from './state.ts';
import { duration } from './times.ts';
import { readTicket } from './ticket.ts';

/** Um passo do painel: o nome como a janela o chama, o tipo, onde ele está, e o tempo, a volta e a posição quando há. */
export type PanelStep = {
  /** O nome como o quadro o chama: a etapa, `Aprovar`, `Decidir o que apareceu` para a pergunta atual, ou o nome do passo. */
  name: string;
  /** O tipo do passo no fluxo. */
  kind: Step['kind'];
  /** `you`, no atual em "Sua vez"; `now`, no atual nos outros casos; `done`, no que já deu resultado nesta versão do ticket; `todo`, no resto. */
  state: 'you' | 'now' | 'done' | 'todo';
  /** O tempo somado de todas as visitas, como `1 min 12 s`. Só vem num passo `done` que não é de pessoa e que tem tempo. */
  time?: string;
  /** O motivo da última volta, no passo a que se voltou. É um texto vazio quando a volta não tem motivo. */
  back?: string;
  /** A posição, a partir de 0, em `steps`, do passo a que esta execução voltou por último. Só vem no passo que mandou voltar. */
  to?: number;
};

/** A linha do cabeçalho de uma execução que pode ser lida. `summary` falta quando não há o primeiro parágrafo do ticket. `steps` é a lista dos passos, e vem vazia quando não pôde ser lida. */
export type RunPanel = { v: 1; type: 'run'; at: string; run: string; seen: number; project: string; title: string; summary?: string; chips: string[]; steps: PanelStep[] };

/** O que o painel mostra no lugar do cabeçalho quando a execução não existe, ou não pode ser lida. `why` é o erro do motor, numa linha. */
export type PanelProblem = { v: 1; type: 'problem'; text: string; why?: string };

/**
 * Decide a linha do painel de uma execução. `ticket` é o texto guardado do ticket, ou nada se ele não pôde ser lido. `events` são
 * os eventos da execução, como `readEvents` os dá; sem eles, `steps` vem vazio.
 */
export function panel(one: Seen | undefined, at: string, ticket?: string, events?: readonly RunEvent[]): RunPanel | PanelProblem {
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
    steps: stepsOf(one, flow, state, events),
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

/** Os tipos de passo que o painel conhece. Um passo de outro tipo tira a lista inteira. */
const KINDS: readonly string[] = ['person', 'agent', 'script'];

/**
 * Os passos da execução, na ordem do fluxo: os que não são de pessoa e o que aprova o ticket, e a pergunta atual, quando há, logo
 * depois do último trabalho (ou no começo, sem trabalho e sem aprovação). Sem `events`, ou com um fluxo ou um evento fora da forma,
 * a lista é vazia: a linha do cabeçalho não cai por causa dela.
 */
function stepsOf(one: Seen, flow: Flow, state: RunState, events: readonly RunEvent[] | undefined): PanelStep[] {
  if (events === undefined) return [];
  try {
    if (!Object.values(flow.steps).every((step) => KINDS.includes(step.kind))) return [];
    const current = isTerminal(state.status) || isTerminal(state.current) ? undefined : state.current;
    const now = current === undefined ? undefined : own(flow.steps, current);
    if (current !== undefined && now === undefined) return [];
    const listed = Object.keys(flow.steps).filter((name) => {
      const step = flow.steps[name]!;
      return step.kind !== 'person' || isApproval(step);
    });
    let order = listed;
    if (current !== undefined && now !== undefined && now.kind === 'person' && !isApproval(now)) {
      order = listed.toSpliced(listed.indexOf(state.lastWork?.result.step ?? approvalStep(flow) ?? '') + 1, 0, current);
    }
    const version = versionOf(flow, standingOf(events.slice(0, state.lastSeq)));
    const finished = new Set(version.flatMap((event) => (event.type === 'step_finished' ? [event.step] : [])));
    const back = lastReturn(flow, listed, current, version);
    return order.map((key) => {
      const step = flow.steps[key]!;
      let stateOf: PanelStep['state'];
      if (key === current) stateOf = columnOf(one) === 'you' ? 'you' : 'now';
      else if (isApproval(step)) stateOf = state.ticket?.approved === true ? 'done' : 'todo';
      else stateOf = finished.has(key) ? 'done' : 'todo';
      const stage = one.times?.stages.find((item) => item.kind === 'step' && item.name === key);
      const time = stateOf === 'done' && step.kind !== 'person' && stage !== undefined ? duration(stage.seconds) : undefined;
      let name: string;
      if (isApproval(step)) name = 'Aprovar';
      else if (step.kind === 'person') name = 'Decidir o que apareceu';
      else name = stageOf(flow, key) ?? key;
      return {
        name,
        kind: step.kind,
        state: stateOf,
        ...(time === undefined ? {} : { time }),
        ...(back?.to === key ? { back: back.reason } : {}),
        ...(back?.from === key ? { to: order.indexOf(back.to) } : {}),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Os eventos que valem agora: sem os de uma nova prova que a pessoa abandonou, do `reopened` ao `ended` cancelado. O estado
 * volta à entrega de antes, como em `giveUp`, de `state.ts`, e os passos dela têm de continuar como estavam.
 */
function standingOf(events: readonly RunEvent[]): readonly RunEvent[] {
  const kept: RunEvent[] = [];
  let reopenedAt: number | undefined;
  for (const event of events) {
    if (event.type === 'reopened') reopenedAt = kept.length;
    if (event.type === 'ended') {
      if (event.state === 'cancelled' && reopenedAt !== undefined) {
        kept.length = reopenedAt;
        reopenedAt = undefined;
        continue;
      }
      reopenedAt = undefined;
    }
    kept.push(event);
  }
  return kept;
}

/**
 * Os eventos desta versão do ticket: os que vêm depois da última resposta que trouxe um ticket, ou que aprovou o ticket. Sem
 * nenhuma, são todos. A versão nova esquece a volta e os passos da anterior.
 */
function versionOf(flow: Flow, events: readonly RunEvent[]): readonly RunEvent[] {
  const approval = approvalStep(flow);
  const start = events.findLastIndex((event) => event.type === 'answered' && (event.ticket !== undefined || (isApproving(event.verdict) && event.step === approval)));
  return start === -1 ? events : events.slice(start + 1);
}

/**
 * A última volta desta versão: o passo que mandou voltar (`from`), o passo a que se voltou (`to`) e o motivo. Uma volta conta só
 * se o destino começou depois dela, ou é o atual, e se ele vem antes na lista. Um passo de pergunta não é destino: não está na lista.
 */
function lastReturn(flow: Flow, listed: readonly string[], current: string | undefined, version: readonly RunEvent[]): { from: string; to: string; reason: string } | undefined {
  const begun = new Set<string>(current === undefined ? [] : [current]);
  for (const event of version.toReversed()) {
    if (event.type === 'step_started') {
      begun.add(event.step);
    } else if (event.type === 'step_finished') {
      const target = own(own(flow.steps, event.step)?.next ?? {}, event.verdict);
      if (target !== undefined && begun.has(target) && listed.includes(target) && listed.includes(event.step) && listed.indexOf(target) < listed.indexOf(event.step)) {
        const reason = oneLine(returnReason(flow, { step: event.step, summary: event.summary ?? '', data: event.data }));
        return { from: event.step, to: target, reason };
      }
    }
  }
  return undefined;
}
