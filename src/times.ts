import { approvalStep, type Flow, hasProof, isApproving } from './flow.ts';
import type { RunEvent } from './journal.ts';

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
export type Times = { stages: Stage[]; total: number; waiting: number };

/** Até quando contar: agora, numa execução viva, ou a última escrita em disco, numa que caiu. Uma parada espera pela pessoa. */
export type Until = { at: number; state: 'running' | 'waiting' | 'died' };

const CHECKS = '(checks)';
const STOPS: ReadonlySet<string> = new Set(['resumed', 'failed', 'paused', 'ended']);

/**
 * O tempo de cada passo, só a partir dos eventos. Cada intervalo entre dois eventos é do passo do segundo, menos o que vem
 * depois de uma pergunta, uma pausa ou uma falha: esse é da pessoa.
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
  let isWaiting = false;
  let last: string | undefined;
  let before = events[0] === undefined ? 0 : Date.parse(events[0].at);
  /** O relógio da máquina pode ter sido atrasado, e nenhum tempo é negativo. */
  const spent = (from: number, to: number): number => Math.max(0, to - from) / 1000;
  /** Os testes do projeto na base ainda vão rodar: a cada ticket aprovado, e a cada base nova. */
  let owesChecks = false;
  let ended = false;

  for (const event of events) {
    if (ended) break;
    const at = Date.parse(event.at);
    // Se eles param no meio, por queda, falha ou cancelamento, o evento seguinte fala do passo que esperava por eles.
    const own = event.type === 'baseline' || (owesChecks && STOPS.has(event.type)) ? CHECKS : 'step' in event ? event.step : last;
    const died = 'died_at' in event && event.died_at !== undefined ? Date.parse(event.died_at) : undefined;
    // Uma pergunta, ou o fim, é do passo que levou até ela.
    const owner = event.type === 'asked' || (event.type === 'ended' && !owesChecks) ? last : own;
    if (isWaiting) waiting += spent(before, at);
    else if (owner !== undefined) {
      const stage = stageOf(owner);
      stage.seconds += spent(before, died ?? at);
      if (died !== undefined) {
        stage.at_least = true;
        waiting += spent(Math.max(before, died), at);
      }
    }
    if (event.type === 'step_started' && !event.interrupted) stageOf(event.step).visits++;
    if (event.type === 'baseline' || event.type === 'probing' || event.type === 'step_started') owesChecks = false;
    const isApproved = event.type === 'answered' && isApproving(event.verdict) && event.step === approvalStep(flow);
    if (isApproved || (event.type === 'step_finished' && event.verdict === 'base_changed')) owesChecks = hasProof(flow);
    if (event.type === 'answered') last = undefined;
    else if (event.type !== 'asked' && own !== undefined) last = own;
    isWaiting = event.type === 'asked' || event.type === 'paused' || event.type === 'failed';
    ended = event.type === 'ended';
    before = at;
  }
  if (until !== undefined && !ended && events.length > 0) {
    if (until.state === 'waiting' || isWaiting) waiting += spent(before, until.at);
    else {
      const now = owesChecks ? CHECKS : last;
      if (now !== undefined) Object.assign(stageOf(now), { seconds: stageOf(now).seconds + spent(before, until.at), ...(until.state === 'running' ? { running: true } : { at_least: true }) });
    }
  }
  const found = [...stages.values()].map((stage) => ({ ...stage, visits: Math.max(1, stage.visits), seconds: Math.round(stage.seconds) }));
  const prepared = events[0]?.type === 'run_created' ? events[0].prepared : undefined;
  if (prepared !== undefined) found.unshift({ name: '(prepared)', kind: 'prepared', visits: 1, seconds: Math.round(prepared.seconds) });
  return { stages: found, total: found.reduce((sum, { seconds }) => sum + seconds, 0), waiting: Math.round(waiting) };
}

/** `15 min 54 s`, `1 h 2 min`. */
export function duration(seconds: number): string {
  const whole = Math.round(seconds);
  const [h, min, s] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60];
  if (h > 0) return `${h} h${min === 0 ? '' : ` ${min} min`}`;
  return min > 0 ? `${min} min${s === 0 ? '' : ` ${s} s`}` : `${s} s`;
}

export function timeLines({ stages, total, waiting }: Times, clean: (text: string) => string): string[] {
  if (stages.length === 0) return [];
  const isLoose = stages.some(({ at_least: loose }) => loose === true);
  return [
    'tempo por etapa:',
    ...stages.map(({ name, kind, visits, seconds, running, at_least: loose }) => {
      const what = kind === 'checks' ? 'testes do projeto, antes de começar' : kind === 'prepared' ? 'preparo do ticket' : `${clean(name)}${visits > 1 ? ` (${visits} vezes)` : ''}`;
      return `  ${what}: ${loose === true ? 'ao menos ' : ''}${duration(seconds)}${running === true ? ' até agora' : ''}`;
    }),
    `  total: ${isLoose ? 'ao menos ' : ''}${duration(total)}${waiting === 0 ? '' : `, fora ${duration(waiting)} esperando você`}`,
  ];
}
