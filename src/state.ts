import { APPROVED, type Flow, isApproval, isTerminal, own, type Terminal } from './flow.ts';
import { type RunEvent, type TicketVersion, UnreadableJournal } from './journal.ts';

export type Result = { step: string; verdict: string; summary: string; data: unknown; failure?: string };
export type Answer = { step: string; verdict: string; text: string; at: string };

/** A versão atual do ticket. Só existe em fluxo com passo de aprovação. */
export type TicketState = TicketVersion & {
  /** Arquivo original, de onde o ticket foi lido. */
  source: string;
  approved: boolean;
  /** Última versão aprovada, que pode ser uma anterior à atual. */
  lastApproved?: number;
};

export type RunState = {
  status: 'running' | 'waiting' | 'failed' | Terminal;
  /** Passo em andamento, ou o próximo a executar. Vira um fim quando o fluxo acaba. */
  current: string;
  /** O passo atual já começou e não terminou: a próxima execução dele é uma repetição. */
  started: boolean;
  reason?: string;
  detail?: string;
  visits: Map<string, number>;
  /** Execuções extras que as respostas de pessoas deram a cada passo, além de `max_visits`. */
  extra: Map<string, number>;
  /** Quantas vezes seguidas cada passo devolveu a mesma falha. */
  streaks: Map<string, { verdict: string; failure: string; count: number }>;
  results: Map<string, Result>;
  previous: Result | null;
  answers: Answer[];
  ticket?: TicketState;
  /** `seq` do último início de passo: dá nome ao log dele. */
  startedSeq?: number;
  lastSeq: number;
  lastAt: string;
};

export type Action =
  | { do: 'run'; step: string; visit: number; interrupted: boolean }
  | { do: 'ask'; step: string }
  | { do: 'end'; state: Terminal };

/** Calcula o estado da execução só a partir do fluxo e dos eventos. */
export function computeState(flow: Flow, events: readonly RunEvent[]): RunState {
  const state: RunState = {
    status: 'running',
    current: flow.start,
    started: false,
    visits: new Map(),
    extra: new Map(),
    streaks: new Map(),
    results: new Map(),
    previous: null,
    answers: [],
    lastSeq: 0,
    lastAt: '',
  };
  if (events[0]?.type !== 'run_created') throw new UnreadableJournal('events.jsonl não começa com run_created');
  for (const event of events) {
    apply(flow, state, event);
    state.lastSeq = event.seq;
    state.lastAt = event.at;
  }
  return state;
}

function apply(flow: Flow, state: RunState, event: RunEvent): void {
  switch (event.type) {
    case 'run_created':
      if (event.ticket !== undefined) state.ticket = { ...event.ticket, approved: false };
      return;
    case 'step_started':
      if (!state.started) state.visits.set(event.step, visitsOf(state, event.step) + 1);
      state.started = true;
      state.startedSeq = event.seq;
      return;
    case 'step_finished': {
      finish(state, {
        step: event.step,
        verdict: event.verdict,
        summary: event.summary ?? '',
        data: event.data ?? {},
        ...(event.failure === undefined ? {} : { failure: event.failure }),
      });
      const repeated = countRepetition(flow, state, event.step, event.verdict, event.failure);
      state.current = follow(flow, state, destination(flow, event.step, repeated ? 'repeated' : event.verdict));
      return;
    }
    case 'asked':
      state.status = 'waiting';
      return;
    case 'answered': {
      const { step, verdict, text, at } = event;
      state.status = 'running';
      if (event.ticket !== undefined && state.ticket !== undefined) Object.assign(state.ticket, event.ticket, { approved: false });
      if (event.verdict === APPROVED && isApproval(flow.steps[step]!)) approve(state);
      state.answers.push({ step, verdict, text, at });
      finish(state, { step, verdict, summary: text, data: {} });
      grantExtraVisits(flow, state);
      state.current = follow(flow, state, destination(flow, step, verdict));
      return;
    }
    case 'failed':
      state.status = 'failed';
      state.reason = event.reason;
      state.detail = event.detail;
      return;
    case 'resumed':
      // `started` continua valendo: o passo que não terminou roda de novo na mesma visita.
      state.status = 'running';
      delete state.reason;
      delete state.detail;
      return;
    case 'ended':
      state.status = event.state;
      return;
  }
}

/**
 * Aprovar recomeça o trabalho: limite gasto, prova, plano e aceite de um ticket antigo não valem para o novo.
 * O histórico inteiro continua nos eventos.
 */
function approve(state: RunState): void {
  if (state.ticket === undefined) throw new UnreadableJournal('aprovação de um ticket sem versão gravada');
  state.ticket.approved = true;
  state.ticket.lastApproved = state.ticket.version;
  for (const map of [state.visits, state.extra, state.streaks, state.results]) map.clear();
  state.answers = [];
}

function finish(state: RunState, result: Result): void {
  state.started = false;
  state.previous = result;
  state.results.set(result.step, result);
}

function destination(flow: Flow, step: string, verdict: string): string {
  const target = own(own(flow.steps, step)?.next ?? {}, verdict);
  if (target === undefined) throw new UnreadableJournal(`o fluxo não tem destino para ${step}: ${verdict}`);
  return target;
}

/** Conta a falha e diz se ela chegou ao limite de `max_same_failure`. */
function countRepetition(flow: Flow, state: RunState, name: string, verdict: string, failure?: string): boolean {
  if (failure === undefined) {
    state.streaks.delete(name);
    return false;
  }
  const last = state.streaks.get(name);
  const count = last?.verdict === verdict && last.failure === failure ? last.count + 1 : 1;
  state.streaks.set(name, { verdict, failure, count });
  const step = own(flow.steps, name);
  return step !== undefined && step.kind !== 'person' && count >= (step.max_same_failure ?? Infinity);
}

/** Troca um passo esgotado pelo destino de `exhausted`, quantas vezes for preciso. */
function follow(flow: Flow, state: RunState, target: string): string {
  const skipped = new Set<string>();
  while (isSpent(flow, state, target)) {
    if (skipped.has(target)) throw new UnreadableJournal(`o fluxo dá voltas em ${target} sem executar nada`);
    skipped.add(target);
    target = destination(flow, target, 'exhausted');
  }
  return target;
}

/**
 * A resposta de uma pessoa libera mais uma execução de cada passo esgotado, e não só do próximo:
 * se o conserto ganhasse uma tentativa e a prova não, a tentativa nunca seria provada.
 */
function grantExtraVisits(flow: Flow, state: RunState): void {
  const spent = Object.keys(flow.steps).filter((name) => isSpent(flow, state, name));
  for (const name of spent) state.extra.set(name, (state.extra.get(name) ?? 0) + 1);
}

function isSpent(flow: Flow, state: RunState, name: string): boolean {
  const step = own(flow.steps, name);
  if (step === undefined || step.kind === 'person' || step.max_visits === undefined) return false;
  return visitsOf(state, name) >= step.max_visits + (state.extra.get(name) ?? 0);
}

function visitsOf(state: RunState, step: string): number {
  return state.visits.get(step) ?? 0;
}

/** Próximo passo de uma execução `running`. */
export function nextAction(flow: Flow, state: RunState): Action {
  if (isTerminal(state.current)) return { do: 'end', state: state.current };
  const step = own(flow.steps, state.current);
  if (step === undefined) throw new UnreadableJournal(`o fluxo não tem o passo ${state.current}`);
  if (step.kind === 'person') return { do: 'ask', step: state.current };
  const visits = visitsOf(state, state.current);
  return {
    do: 'run',
    step: state.current,
    visit: state.started ? visits : visits + 1,
    interrupted: state.started,
  };
}
