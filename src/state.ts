import { APPROVED, type Flow, isApproval, isTerminal, own, type Terminal } from './flow.ts';
import { type RunEvent, type TicketVersion, UnreadableJournal, type Usage } from './journal.ts';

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

/** Como fazer, escrito pelo planejador. Uma revisão nova substitui a anterior, que fica nos eventos. */
export type Plan = { revision: number; reason: string; files: string[]; steps: string[]; avoid: string[] };

/** Gasto de todos os agentes da execução, em todas as versões do ticket. */
export type TotalUsage = {
  usd: number;
  seconds: number;
  models: string[];
  /** Uma queda levou junto o gasto de algum trecho: o total é "ao menos". */
  incomplete: boolean;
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
  /** Commit de onde parte a cópia de trabalho. */
  base?: string;
  plan?: Plan;
  /** O último passo que não é de pessoa, e as respostas dadas desde então. */
  lastWork?: { result: Result; answers: Answer[] };
  /** Ausente enquanto nenhum agente rodou. */
  usage?: TotalUsage;
  /** Total já contado de cada conversa. */
  sessions: Map<string, number>;
  /** Quantas vezes a pessoa liberou mais um limite igual. */
  grants: { usd: number; minutes: number };
  /** Conversa e árvore de partida da visita em andamento. */
  session?: string;
  tree?: string;
  /** Um agente começou e o gasto desse trecho ainda não foi gravado. */
  open: boolean;
  /** O que o programa do agente gravou por último ainda não virou resultado nem falha. */
  unread: boolean;
  /** Os modelos já responderam ao pedido mínimo, que vem antes do primeiro agente. */
  probed: boolean;
  /** Algum passo já usou a cópia de trabalho desta versão do ticket, então ela está completa. */
  copied: boolean;
  resetsAt?: string;
  changes?: { state: 'saved' | 'none' | 'unsaved'; detail?: string };
  /** `seq` do último início de passo: dá nome ao log dele. */
  startedSeq?: number;
  startedAt?: string;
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
    sessions: new Map(),
    grants: { usd: 0, minutes: 0 },
    open: false,
    unread: false,
    probed: false,
    copied: false,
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
      if (event.base !== undefined) state.base = event.base;
      return;
    case 'probing':
      openUsage(state);
      return;
    case 'step_started':
      if (!state.started) state.visits.set(event.step, visitsOf(state, event.step) + 1);
      state.started = true;
      state.startedSeq = event.seq;
      state.startedAt = event.at;
      startAgent(state, event);
      return;
    case 'step_finished': {
      addUsage(state, event.usage);
      state.unread = false;
      const result = {
        step: event.step,
        verdict: event.verdict,
        summary: event.summary ?? '',
        data: event.data ?? {},
        ...(event.failure === undefined ? {} : { failure: event.failure }),
      };
      finish(state, result);
      state.lastWork = { result, answers: [] };
      if (isPlanner(flow, event.step) && event.verdict === 'planned') state.plan = (result.data as { plan: Plan }).plan;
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
      state.lastWork?.answers.push({ step, verdict, text, at });
      finish(state, { step, verdict, summary: text, data: {} });
      grantExtraVisits(flow, state);
      state.current = follow(flow, state, destination(flow, step, verdict));
      return;
    }
    case 'failed':
      addUsage(state, event.usage);
      // Se foi a cópia que não pôde ser conferida, a resposta continua valendo: já foi paga, e está no disco.
      if (event.reason !== 'copy_broken') state.unread = false;
      state.status = 'failed';
      state.reason = event.reason;
      state.detail = event.detail;
      return;
    case 'paused':
      addUsage(state, event.usage);
      state.status = 'waiting';
      state.reason = event.reason;
      state.detail = event.detail;
      if (event.resets_at !== undefined) state.resetsAt = event.resets_at;
      return;
    case 'resumed':
      // `started` continua valendo: o passo que não terminou roda de novo na mesma visita.
      state.status = 'running';
      if (event.reason === 'cost_limit') state.grants.usd++;
      if (event.reason === 'time_limit') state.grants.minutes++;
      delete state.reason;
      delete state.detail;
      delete state.resetsAt;
      return;
    case 'ended':
      addUsage(state, event.usage);
      state.status = event.state;
      if (event.changes !== undefined) {
        state.changes = { state: event.changes, ...(event.detail === undefined ? {} : { detail: event.detail }) };
      }
      return;
  }
}

function isPlanner(flow: Flow, name: string): boolean {
  const step = own(flow.steps, name);
  return step?.kind === 'agent' && step.role === 'planner';
}

function startAgent(state: RunState, event: RunEvent & { type: 'step_started' }): void {
  if (event.tree === undefined) delete state.tree;
  else {
    state.tree = event.tree;
    state.copied = true;
  }
  if (event.session === undefined) {
    delete state.session;
    return;
  }
  addUsage(state, event.usage);
  state.session = event.session;
  openUsage(state);
  state.unread = true;
  state.probed = true;
}

function openUsage(state: RunState): void {
  addUsage(state, undefined);
  state.usage ??= { usd: 0, seconds: 0, models: [], incomplete: false };
  state.open = true;
}

/** Fecha o trecho de agente em andamento. Se ele não trouxe o gasto, o total passa a ser "ao menos". */
function addUsage(state: RunState, usage: Usage | undefined): void {
  if (usage === undefined && !state.open) return;
  const total = (state.usage ??= { usd: 0, seconds: 0, models: [], incomplete: false });
  if (usage === undefined) total.incomplete = true;
  else {
    total.usd += usage.usd;
    total.seconds += usage.seconds;
    total.incomplete ||= usage.incomplete === true;
    total.models = [...new Set([...total.models, ...usage.models])];
    if (usage.session_usd !== undefined && state.session !== undefined) state.sessions.set(state.session, usage.session_usd);
  }
  state.open = false;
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
  state.copied = false;
  delete state.plan;
  delete state.lastWork;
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
