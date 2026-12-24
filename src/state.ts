import { type Flow, isTerminal, own, type Terminal } from './flow.ts';
import { type RunEvent, UnreadableJournal } from './journal.ts';

export type Result = { step: string; verdict: string; summary: string; data: unknown; failure?: string };
export type Answer = { step: string; verdict: string; text: string; at: string };

export type RunState = {
  status: 'running' | 'waiting' | 'failed' | Terminal;
  /** Passo em andamento, ou o próximo a executar. Vira um fim quando o fluxo acaba. */
  current: string;
  /** O passo atual já começou e não terminou: a próxima execução dele é uma repetição. */
  started: boolean;
  reason?: string;
  detail?: string;
  visits: Map<string, number>;
  results: Map<string, Result>;
  previous: Result | null;
  answers: Answer[];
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
      return;
    case 'step_started':
      if (!state.started) state.visits.set(event.step, visitsOf(state, event.step) + 1);
      state.started = true;
      return;
    case 'step_finished': {
      finish(state, {
        step: event.step,
        verdict: event.verdict,
        summary: event.summary ?? '',
        data: event.data ?? {},
        ...(event.failure === undefined ? {} : { failure: event.failure }),
      });
      state.current = destination(flow, event.step, event.verdict);
      return;
    }
    case 'failed':
      state.status = 'failed';
      state.reason = event.reason;
      state.detail = event.detail;
      return;
    case 'ended':
      state.status = event.state;
      return;
  }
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
