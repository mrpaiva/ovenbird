import { approvalStep, type Flow, hasProof, isApproving } from './flow.ts';
import type { RunEvent } from './journal.ts';
import { countStall, resumesStall, type Stall, stopsRun } from './state.ts';

/** Quanto um passo levou. `checks` são os testes do projeto na base, que não são de nenhum passo; `prepared`, o preparo do ticket. */
export type Stage = {
  name: string;
  kind: 'step' | 'checks' | 'prepared';
  visits: number;
  seconds: number;
  /** Ainda está rodando. */
  running?: true;
  /** O condutor caiu no meio, e só se sabe até quando ele escreveu. */
  at_least?: true;
};
/** `waiting` é o tempo esperando a pessoa; `queued`, em segundos, o da fila de vagas, que só existe quando houve fila; `waiting_dependency`, o da espera por outra execução. Nenhum deles entra no `total`. */
export type Times = { stages: Stage[]; total: number; waiting: number; queued?: number; waiting_dependency?: number };

/** Até quando contar: agora, numa execução viva, ou a última escrita em disco, numa que caiu. Uma parada espera pela pessoa. */
export type Until = { at: number; state: 'running' | 'waiting' | 'died' };

const CHECKS = '(checks)';
const STOPS: ReadonlySet<string> = new Set(['resumed', 'failed', 'paused', 'ended']);

/**
 * O tempo de cada passo, só a partir dos eventos. Cada intervalo entre dois eventos é do passo do segundo, menos o que vem
 * depois de uma pergunta, uma pausa ou uma falha que para a execução: esse é da pessoa. A primeira travada de um passo não
 * para a execução, então o que vem depois dela é do passo, e não espera pela pessoa. O que vem depois de `waiting_on` do ticket
 * é da espera por outra execução; o de um agente fica no passo dele, e a espera que ele aponta conta a partir do evento.
 */
export function measureTimes(flow: Flow, events: readonly RunEvent[], until?: Until): Times {
  const stages = new Map<string, Stage>();
  const stageOf = (key: string): Stage => {
    const found = stages.get(key);
    if (found !== undefined) return found;
    const stage: Stage = key === CHECKS ? { name: key, kind: 'checks', visits: 1, seconds: 0 } : { name: key, kind: 'step', visits: 0, seconds: 0 };
    stages.set(key, stage);
    return stage;
  };
  let waiting = 0;
  let queued = 0;
  let dependency = 0;
  let isWaiting = false;
  /** O evento anterior abriu uma fila: o intervalo até o próximo evento é da fila, e de nenhuma etapa. */
  let inQueue = false;
  /** O evento anterior abriu uma espera por outra execução. */
  let inDependency = false;
  let last: string | undefined;
  let before = events[0] === undefined ? 0 : Date.parse(events[0].at);
  /** O relógio da máquina pode ter sido atrasado, e nenhum tempo é negativo. */
  const spent = (from: number, to: number): number => Math.max(0, to - from) / 1000;
  /** Os testes do projeto na base ainda vão rodar: a cada ticket aprovado, e a cada base nova. A vaga de prova conta como eles. */
  let owesChecks = false;
  let ended = false;
  /** As travadas seguidas de um passo, contadas como o estado conta. */
  let stall: Stall | undefined;

  for (const event of events) {
    stall = countStall(stall, event);
    if (ended) {
      // Depois do fim só uma reabertura conta: o tempo entre a entrega e ela não é de nenhuma etapa.
      if (event.type !== 'reopened') continue;
      ended = false;
      before = Date.parse(event.at);
      last = event.step;
      owesChecks = hasProof(flow);
      continue;
    }
    const at = Date.parse(event.at);
    // Se eles param no meio, por queda, falha ou cancelamento, o evento seguinte fala do passo que esperava por eles.
    const proofWait = (event.type === 'queued' || event.type === 'slot_granted') && event.slot === 'proof';
    const own = event.type === 'baseline' || (owesChecks && (STOPS.has(event.type) || proofWait)) ? CHECKS : 'step' in event ? event.step : last;
    const died = 'died_at' in event && event.died_at !== undefined ? Date.parse(event.died_at) : undefined;
    // Uma pergunta, ou o fim, é do passo que levou até ela.
    const owner = event.type === 'asked' || (event.type === 'ended' && !owesChecks) ? last : own;
    if (inQueue) {
      // Se o condutor caiu na fila, ela vai até a última escrita; o resto é espera pela pessoa.
      queued += spent(before, died ?? at);
      if (died !== undefined) waiting += spent(Math.max(before, died), at);
    } else if (isWaiting || resumesStall(event)) waiting += spent(before, at); // O `resumed` prova que ela estava parada, também num registro em que a primeira travada parava.
    else if (inDependency || (event.type === 'waiting_on' && event.by === 'ticket') || event.type === 'wait_over') {
      // Quem espera outra execução não espera a pessoa. Se o condutor caiu, o resto até agora é da pessoa.
      dependency += spent(before, died ?? at);
      if (died !== undefined) waiting += spent(Math.max(before, died), at);
    } else if (owner !== undefined) {
      const stage = stageOf(owner);
      stage.seconds += spent(before, died ?? at);
      if (died !== undefined) {
        stage.at_least = true;
        waiting += spent(Math.max(before, died), at);
      }
    }
    if (event.type === 'step_started' && !event.interrupted) stageOf(event.step).visits++;
    if (event.type === 'baseline' || event.type === 'probing' || event.type === 'step_started') owesChecks = false;
    // Uma vaga de agente só sai depois de os testes da base terem rodado: eles já não estão devidos.
    if (event.type === 'queued' && event.slot === 'agent') owesChecks = false;
    const isApproved = event.type === 'answered' && isApproving(event.verdict) && event.step === approvalStep(flow);
    if (isApproved || (event.type === 'step_finished' && event.verdict === 'base_changed')) owesChecks = hasProof(flow);
    // Esperar outra execução não cria etapa: o que vem antes e depois dela não tem passo em que contar.
    if (event.type === 'answered' || event.type === 'waiting_on' || event.type === 'wait_over') last = undefined;
    else if (event.type !== 'asked' && own !== undefined) last = own;
    isWaiting = event.type === 'asked' || event.type === 'paused' || (event.type === 'failed' && stopsRun(event, stall));
    inQueue = event.type === 'queued';
    inDependency = event.type === 'waiting_on';
    ended = event.type === 'ended';
    before = at;
  }
  if (until !== undefined && !ended && events.length > 0) {
    if (inQueue) queued += spent(before, until.at);
    else if (inDependency) dependency += spent(before, until.at);
    else if (until.state === 'waiting' || isWaiting) waiting += spent(before, until.at);
    else {
      const now = owesChecks ? CHECKS : last;
      if (now !== undefined) Object.assign(stageOf(now), { seconds: stageOf(now).seconds + spent(before, until.at), ...(until.state === 'running' ? { running: true } : { at_least: true }) });
    }
  }
  const found = [...stages.values()].map((stage) => ({ ...stage, visits: Math.max(1, stage.visits), seconds: Math.round(stage.seconds) }));
  const prepared = events[0]?.type === 'run_created' ? events[0].prepared : undefined;
  if (prepared !== undefined) found.unshift({ name: '(prepared)', kind: 'prepared', visits: 1, seconds: Math.round(prepared.seconds) });
  const queuedSeconds = Math.round(queued);
  const dependencySeconds = Math.round(dependency);
  return {
    stages: found,
    total: found.reduce((sum, { seconds }) => sum + seconds, 0),
    waiting: Math.round(waiting),
    ...(queuedSeconds > 0 ? { queued: queuedSeconds } : {}),
    ...(dependencySeconds > 0 ? { waiting_dependency: dependencySeconds } : {}),
  };
}

/** `15 min 54 s`, `1 h 2 min`. */
export function duration(seconds: number): string {
  const whole = Math.round(seconds);
  const [h, min, s] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60];
  if (h > 0) return `${h} h${min === 0 ? '' : ` ${min} min`}`;
  return min > 0 ? `${min} min${s === 0 ? '' : ` ${s} s`}` : `${s} s`;
}

/** Dois itens se juntam com ` e `; três ou mais, com vírgula e ` e ` antes do último. */
export function joinItems(items: readonly string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}

export function timeLines({ stages, total, waiting, queued, waiting_dependency: dependency }: Times, clean: (text: string) => string): string[] {
  if (stages.length === 0 && dependency === undefined) return [];
  const isLoose = stages.some(({ at_least: loose }) => loose === true);
  const outside = [
    ...(queued === undefined ? [] : [`${duration(queued)} na fila`]),
    ...(waiting === 0 ? [] : [`${duration(waiting)} esperando você`]),
    ...(dependency === undefined ? [] : [`${duration(dependency)} esperando outra execução`]),
  ];
  return [
    'tempo por etapa:',
    ...stages.map(({ name, kind, visits, seconds, running, at_least: loose }) => {
      const what = kind === 'checks' ? 'testes do projeto, antes de começar' : kind === 'prepared' ? 'preparo do ticket' : `${clean(name)}${visits > 1 ? ` (${visits} vezes)` : ''}`;
      return `  ${what}: ${loose === true ? 'ao menos ' : ''}${duration(seconds)}${running === true ? ' até agora' : ''}`;
    }),
    `  total: ${isLoose ? 'ao menos ' : ''}${duration(total)}${outside.length === 0 ? '' : `, fora ${joinItems(outside)}`}`,
  ];
}
