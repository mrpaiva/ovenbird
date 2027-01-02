import { type BaselineCheck, itemsBy, type Kept, type NewResult, type OldResult, type Pending, type PlanRule, type Prefixes, type Proof, type ReviewResult } from './results.ts';
import { APPROVED_SHORT, AS_IS, approvalStep, type Flow, hasProof, isApproval, isApproving, isDeliver, isProve, isRecord, isTerminal, offersShort, own, proveStep, type Terminal, usesCopy } from './flow.ts';
import { AFTER_END, type CaseRecord, type PointingRole, type Slot, type Compared, type Pause, type RunEvent, type TicketVersion, UnreadableJournal, type Usage, type WaitsOn, type WaveOfRun } from './journal.ts';
import { STOP_REASONS, type StopReason } from './runtime.ts';

/** Por que a fábrica chamou a pessoa: um motivo com nome, ou o passo e o que ele respondeu, ou o limite que ele esgotou. */
export type Stop = { reason: StopReason | Pause } | { step: string; verdict: string };
/** O veredito de uma pergunta que abre o fluxo, sem nenhum passo antes. */
export const FLOW_START = '(start)';
/** Parou porque um item de `checks` já falha inteiro no código de partida. */
export const CHECKS_FAILING = 'checks_failing';

export type Result = { step: string; verdict: string; summary: string; data: unknown; failure?: string };
export type Answer = { step: string; verdict: string; text: string; at: string };

/** A versão atual do ticket. Só existe em fluxo com passo de aprovação. */
export type TicketState = TicketVersion & {
  /** Arquivo original, de onde o ticket foi lido. */
  source: string;
  approved: boolean;
  /** Última versão aprovada, que pode ser uma anterior à atual. */
  lastApproved?: number;
  /** O que o ticket deixou de passar na conferência com a base nova, depois de uma espera. Some quando ele muda. */
  errors?: string[];
};

/** Como fazer, escrito pelo planejador. Uma revisão nova substitui a anterior, que fica nos eventos. */
export type Plan = {
  revision: number; reason: string; files: string[]; steps: string[]; avoid: string[];
  /** O que já existe pronto, ou onde se procurou sem achar. */
  reuse: { project: string; platform: string; dependencies: string };
  /** As regras do repositório que valem para a mudança. Ausente num plano de antes delas. */
  rules?: PlanRule[];
};

/** Por que o agente parou e o que ele já tinha tentado. Sem `reason` quando foi o plano que não funcionou. */
export type Halt = { reason?: StopReason; tried: string[] };
/** A parada de quem chamou a pessoa: o motivo com o texto dele, e o que foi tentado. `reason` e `text` faltam quando a parada não tem um motivo da lista. */
export type HaltInfo = { reason?: StopReason; text?: string; tried: string[] };
/** Uma escolha pequena que um agente fez por conta própria. */
export type Decision = { step: string; text: string };

/** Como o condutor começa a linha do resumo que lista o que ele desfez. */
export const FORBIDDEN_NOTES = {
  undone: 'arquivos protegidos mudados, e já desfeitos',
  planted: '.git criado dentro da pasta de trabalho, e já apagado',
} as const;

/** Uma visita do implementador, e o último script que rodou depois dela. Sem `result`, foi interrompida. */
export type Attempt = { step: string; result?: Result; halt?: Halt; check?: Result };

/** A prova atual e o que ela mostrou. Uma prova refeita começa sem nenhum resultado. */
export type ProofState = {
  proof: Proof;
  /** Já havia código do implementador quando ela foi escrita. */
  late: boolean;
  /** Foi escrita com o modelo do caminho curto. */
  short?: true;
  old?: OldResult & { verdict: string };
  now?: NewResult & { verdict: string; tree: string };
  /** O que a pessoa aceitou sem prova. Cai quando o código muda. */
  accepted?: { cases: string[]; checks: string[]; at: string };
  /** Falhou e depois passou, com a mesma prova e o mesmo código. */
  flaky: string[];
};

/** Os dois caminhos de um ticket. O curto usa os modelos de `short` e uma revisão que só olha o que mudou. */
export type PathChoice = 'short' | 'full';

/** Uma branch anunciada antes de ser criada: ela pode não existir. */
export type Announced = { branch: string; commit: string; base: string };
/** `old`: a cópia mudou depois dela, e outra entrega vem no lugar. `reopened`: é de antes de uma reabertura, e nenhuma tentativa a aproveita. `abandoned`: nasceu numa nova prova que a pessoa abandonou. */
type Made = Announced & { old?: true; reopened?: true; abandoned?: true };
/** O que o passo de entrega deixou no repositório da pessoa. `from` é a branch de onde a execução partiu. */
export type Delivery = Announced & {
  from?: string; moved?: Moved; attention: Attention[];
  /** O resumo do `pr.md`, como foi gravado. Ausente numa entrega de antes dele, em que o PR leva o `entrega.md`. */
  pull_text?: string;
  /** O que o modelo de PR ainda pede à pessoa. */
  pending?: Pending;
  /** Um modelo de PR que o repositório tem e não serviu. */
  unused_template?: { file: string; problem: string };
};
/** O que aconteceu com a branch de partida desde a prova. Sem `conflicts`, não deu para saber se a mudança entra nela. */
export type Moved = { how: 'ahead' | 'rewritten' | 'gone'; commits?: number; conflicts?: string[] };
/** Um arquivo mudado que pede cuidado, e por quê. */
export type Attention = { file: string; why: string };

/** Gasto de um papel, ou dos pedidos mínimos, que não têm ciclos. */
export type Share = { usd: number; seconds: number; cycles?: number };

/** Gasto de todos os agentes da execução, em todas as versões do ticket. */
export type TotalUsage = {
  usd: number;
  seconds: number;
  models: string[];
  /** Uma queda levou junto o gasto de algum trecho: o total é "ao menos". */
  incomplete: boolean;
  byRole: Map<string, Share>;
};

/** Uma recusa ou um defeito, que fica em aberto até ter `case`. */
export type Item = { seq: number; kind: 'refusal' | 'defect'; text: string; at: string; commit?: string; case?: CaseRecord };

/** O que a pessoa registrou da entrega, sem o que ela retirou. O número de cada registro é o `seq` do evento. */
export type Review = {
  /** `compared` é ausente num aceite de antes da comparação. */
  accepted?: { seq: number; text: string; compared?: Compared };
  items: Item[];
};
export type ReviewState = 'unreviewed' | 'accepted' | 'defective' | 'refused';
/** Uma entrega que já foi reaberta: a de antes, e os PRs e textos que ela tinha. A posição é o número da pasta em `deliveries/`. */
export type Earlier = { delivery: Delivery; published: RunState['published'] };

/** Um trecho da conversa do planejador, com o `seq` do `step_started` que o abriu, a árvore dele e se o gasto do trecho já foi dito. */
export type TalkPiece = { seq: number; tree?: string; told: boolean };
/** A conversa da última resposta do planejador, com a base, a prova, o caminho e a versão do ticket daquela hora. `waited`: depois dela, o planejador apontou uma espera. `stalled`: a última visita dele travou, e essa conversa não é continuada. */
export type Replied = { session: string; base?: string; proof?: number; path?: PathChoice; version?: number; waited?: true; stalled?: true };

export type RunState = {
  project: string;
  createdAt: string;
  /** A onda e a parte de que a execução é. Ausente fora de uma onda. */
  wave?: WaveOfRun;
  /** Algum passo que não é de pessoa já começou, ou a execução pausou no pedido mínimo, que vem antes dele. */
  worked: boolean;
  /** Toda vez que chamou a pessoa, fora a aprovação do ticket. */
  stops: Stop[];
  status: 'running' | 'waiting' | 'failed' | Terminal;
  /** Passo em andamento, ou o próximo a executar. Vira um fim quando o fluxo acaba. */
  current: string;
  /** O passo atual já começou e não terminou: a próxima execução dele é uma repetição. */
  started: boolean;
  reason?: string;
  detail?: string;
  /** A vaga que a execução espera agora, se está na fila. */
  queued?: Slot;
  /** De quem a execução espera, enquanto a espera dura: as que o ticket cita em `after`, ou as que um agente apontou. Uma espera apontada por agente continua aqui depois de `failed` e de `resumed`, até o `wait_over`. */
  awaits?: { by: 'ticket' | PointingRole; reason: string; on: WaitsOn[] };
  /** As dependências que a pessoa mandou seguir sem esperar. Nada as tira: nem uma aprovação nova. */
  released: WaitsOn[];
  /** Esta versão do ticket já passou da espera: algo começou depois dela, ou ela não era preciso. */
  pastWait?: true;
  visits: Map<string, number>;
  /** Execuções extras que as respostas de pessoas, e o `resume` de uma travada, deram a cada passo, além de `max_visits`. */
  extra: Map<string, number>;
  /** Quantas vezes seguidas cada passo devolveu a mesma falha. */
  streaks: Map<string, { verdict: string; failure: string; count: number }>;
  results: Map<string, Result>;
  previous: Result | null;
  answers: Answer[];
  ticket?: TicketState;
  /** O caminho de agora, num fluxo que oferece o curto. Só passa do curto ao completo. */
  path?: PathChoice;
  /** Por que a execução saiu do curto, e em que passo. Com `risky`, a prova é refeita. */
  widened?: { step: string; reasons: string[]; risky: boolean };
  /** Commit de onde parte a cópia de trabalho. */
  base?: string;
  /** A mudança já levada para uma base nova, que ainda não foi escrita na cópia. */
  carried?: string;
  /** A mudança com que a cópia de agora nasceu, se a base mudou nesta versão do ticket. */
  laid?: string;
  /** De onde a última troca de base saiu, enquanto os testes do projeto não rodaram na base nova. */
  before?: { step: string; base: string; tree: string; laid?: string; baseline?: RunState['baseline']; copied: boolean };
  /** Um commit da base em que os testes do projeto não rodaram, e quantas vezes isso já foi visto. */
  broken?: { base: string; times: number };
  /** O trabalho da última versão trocada do ticket. Com `carried`, a mudança ainda não tinha sido escrita na cópia. */
  older?: { version: number; carried?: string; laid?: string;
    /** O trabalho desta versão já foi guardado no fim de uma espera, e a cópia que sobrou na pasta só pode ser apagada, nunca comparada com a base nova. */
    saved?: true };
  /** Quantas vezes a base mudou nesta versão do ticket, e a prova foi refeita. */
  moves: number;
  /** O código que a pessoa mandou entregar na base em que foi provado, mesmo com outra adiante. */
  asIs?: string;
  /** A branch que apontava para ele, como `refs/heads/main`. */
  from?: string;
  /** Como o repositório começa o nome das branches, visto no `run`. */
  prefixes?: Prefixes;
  /** Todas as que foram anunciadas, em ordem e sem repetir o nome. */
  branches: Made[];
  /** A entrega que vale. Cai se a cópia mudar antes do fim. */
  delivery?: Delivery;
  plan?: Plan;
  proof?: ProofState;
  /** Quantas provas e quantas revisões já foram guardadas, em todas as versões do ticket: o número nunca se repete. */
  proofs: number;
  reviews: number;
  /** Os testes do projeto no código de partida. `seq` dá nome à evidência. */
  baseline?: { checks: BaselineCheck[]; seq: number };
  /** A execução já parou, nesta versão do ticket, por um item de `checks` que falha inteiro no código de partida. */
  toldFailing?: true;
  /** O código que a última revisão viu. */
  reviewed?: string;
  /** O implementador mexeu no código, e ninguém o provou ainda. */
  touched: boolean;
  /** Os defeitos que o Ovenbird já confirmou nesta versão do ticket. Todos são rodados de novo a cada volta à revisão. */
  confirmed: Kept[];
  /** Quando a pessoa respondeu pela última vez com um defeito confirmado à vista. Cai quando o revisor aponta outra vez. */
  answeredDefect?: string;
  /** Uma regra do repositório já voltou ao planejador nesta versão do ticket. */
  returned?: true;
  /** A mudança que ela levou de volta já tinha passado na prova, e está guardada. */
  kept?: true;
  /** Do que foi decidido desde a aprovação, e as tentativas feitas. */
  decisions: Decision[];
  attempts: Attempt[];
  /** Um passo chegou ao limite, `repeated` ou `exhausted`, e nenhum agente rodou nem a pessoa respondeu desde então. */
  limited: boolean;
  /** O passo dono do último limite que desviou o caminho. Só vale com `limited`. */
  limit?: { step: string; verdict: 'repeated' | 'exhausted' };
  /** O que faltou na última resposta do agente, que foi recusada. */
  rejected?: string;
  /** O mesmo, quando a visita já recomeçou: só vale se o agente ainda não respondeu nada desde então. */
  untold?: string;
  /** O último passo que não é de pessoa, e as respostas dadas desde então. */
  lastWork?: { result: Result; answers: Answer[]; halt?: Halt };
  /** Ausente enquanto nenhum agente rodou. */
  usage?: TotalUsage;
  /** Total já contado de cada conversa. */
  sessions: Map<string, number>;
  /** Os trechos de cada conversa do planejador, um por `step_started` dela, na ordem. */
  talks: Map<string, TalkPiece[]>;
  /** A conversa da última resposta do planejador nesta versão do ticket, e o que valia naquela hora. */
  replied?: Replied;
  /** Quantas vezes a pessoa liberou mais um limite igual. */
  grants: { usd: number; minutes: number };
  /** Conversa e árvore de partida da visita em andamento. */
  session?: string;
  tree?: string;
  /** As travadas seguidas do mesmo passo: a segunda para a execução. */
  stall?: Stall;
  /** Os passos cuja última chamada travou e cujo trabalho ainda vale; o valor é a `tree` de partida, só no implementador. Vale até um resultado do próprio passo ou de um implementador, a base mudar ou um ticket novo ser aprovado. */
  unfinished: Map<string, string | undefined>;
  /** Um agente começou e o gasto desse trecho ainda não foi gravado. */
  open: boolean;
  /** O que o programa do agente gravou por último ainda não virou resultado nem falha. */
  unread: boolean;
  /** De quem é o gasto em andamento: um papel, ou `probe`, o pedido mínimo. */
  spender: string;
  /** Os modelos já responderam ao pedido mínimo, que vem antes do primeiro agente. */
  probed: boolean;
  /** Algum passo já usou a cópia de trabalho desta versão do ticket, então ela está completa. */
  copied: boolean;
  resetsAt?: string;
  changes?: { state: 'saved' | 'none' | 'unsaved'; detail?: string };
  /** `seq` do último início de passo: dá nome ao log dele. */
  startedSeq?: number;
  /** `seq` do primeiro início da visita em andamento. O número da visita não serve para reconhecê-la: ele se repete quando uma nova prova é abandonada. */
  visitSeq?: number;
  startedAt?: string;
  /** Quando a execução terminou. */
  endedAt?: string;
  review: Review;
  /** Os PRs abertos com a entrega, um por repositório. */
  published: { repository: string; into: string; url: string }[];
  /** As entregas que já foram reabertas, da primeira à última. */
  earlier: Earlier[];
  /** Como a execução estava antes de ser reaberta: se a nova prova for abandonada, é para cá que ela volta. */
  reopened?: RunState;
  /** A última nova prova foi abandonada, e continua valendo a entrega de antes. */
  abandoned?: true;
  lastSeq: number;
  /** Último evento da própria execução. Uma avaliação não conta: ela não mexe na ordem da lista. */
  lastAt: string;
  /** Último evento de todos. */
  writtenAt: string;
};

/** As duas chamadas de modelo que travam e, na primeira vez, tentam de novo sozinhas, numa conversa nova. */
const STALLS: ReadonlySet<string> = new Set(['agent_idle', 'agent_endless']);
/** Quantas travadas seguidas o passo já teve. A conta é de um passo só. */
export type Stall = { step: string; count: number };

/**
 * Conta as travadas seguidas de um passo. Um resultado de qualquer passo, uma espera que um agente apontou, uma resposta da
 * pessoa e um `resumed` depois de travada zeram a conta. Uma pausa, uma queda ou outra falha não. `measureTimes` usa esta regra.
 */
export function countStall(last: Stall | undefined, event: RunEvent): Stall | undefined {
  if (event.type === 'failed' && STALLS.has(event.reason)) return { step: event.step, count: last?.step === event.step ? last.count + 1 : 1 };
  if (event.type === 'step_finished' || event.type === 'answered' || event.type === 'reopened') return undefined;
  if (event.type === 'waiting_on' && event.by !== 'ticket') return undefined;
  if (resumesStall(event)) return undefined;
  return last;
}

/** Se este `resumed` veio depois de uma travada que parou a execução. Num registro antigo, a primeira já parava. */
export function resumesStall(event: RunEvent): boolean {
  return event.type === 'resumed' && STALLS.has(event.reason);
}

/** A travada para a execução quando é a segunda seguida do mesmo passo. Qualquer outra falha para, como sempre. `measureTimes` usa esta regra. */
export function stopsRun(event: RunEvent & { type: 'failed' }, stall: Stall | undefined): boolean {
  return !STALLS.has(event.reason) || (stall?.count ?? 0) > 1;
}

export type Action =
  | { do: 'run'; step: string; visit: number; interrupted: boolean }
  | { do: 'ask'; step: string }
  | { do: 'end'; state: Terminal };

/** Calcula o estado da execução só a partir do fluxo e dos eventos. */
export function computeState(flow: Flow, events: readonly RunEvent[]): RunState {
  const state: RunState = {
    project: '',
    createdAt: '',
    worked: false,
    stops: [],
    status: 'running',
    current: flow.start,
    started: false,
    visits: new Map(),
    extra: new Map(),
    streaks: new Map(),
    unfinished: new Map(),
    results: new Map(),
    previous: null,
    answers: [],
    decisions: [],
    attempts: [],
    released: [],
    proofs: 0,
    reviews: 0,
    touched: false,
    confirmed: [],
    branches: [],
    published: [],
    earlier: [],
    moves: 0,
    limited: false,
    spender: 'probe',
    sessions: new Map(),
    talks: new Map(),
    grants: { usd: 0, minutes: 0 },
    open: false,
    unread: false,
    probed: false,
    copied: false,
    review: { items: [] },
    lastSeq: 0,
    lastAt: '',
    writtenAt: '',
  };
  if (events[0]?.type !== 'run_created') throw new UnreadableJournal('events.jsonl não começa com run_created');
  for (const event of events) {
    apply(flow, state, event);
    state.lastSeq = event.seq;
    state.writtenAt = event.at;
    if (!AFTER_END.includes(event.type)) state.lastAt = event.at;
  }
  return state;
}

/** A execução espera outra, que o ticket cita ou um agente apontou. Só o condutor dela mantém isso; sem ele, a execução está interrompida. */
export function isAwaiting(state: Pick<RunState, 'status' | 'reason'>): boolean {
  return state.status === 'waiting' && state.reason === 'dependency';
}

/**
 * Falta esperar as dependências. Antes do primeiro passo, é a do ticket desta versão; a que um agente apontou vem no meio
 * do trabalho, e vale até o `wait_over`, mesmo depois de a execução ter passado da espera do ticket.
 */
export function owesWait(state: Pick<RunState, 'pastWait' | 'ticket' | 'awaits'>): boolean {
  if (state.awaits !== undefined && state.awaits.by !== 'ticket') return true;
  return state.pastWait !== true && (state.ticket === undefined || state.ticket.approved);
}

/**
 * O trabalho recomeça quando a espera que um agente apontou acaba com a base nova, ou com uma versão do ticket que não passa
 * nela. Com a mesma base e sem erros, só o passo que apontou roda de novo. A espera do ticket nunca recomeça nada. É a única
 * regra disso: `errors` conta mesmo com a base igual, porque o `change_ticket` seguinte pode mudar a base, e a cópia antiga
 * não pode estar lá para ser comparada com ela.
 */
export function startsOver(state: Pick<RunState, 'awaits' | 'base'>, { base, errors }: { base?: string; errors?: string[] }): boolean {
  if (state.awaits === undefined || state.awaits.by === 'ticket') return false;
  if (errors !== undefined) return true;
  return base !== undefined && state.base !== undefined && base !== state.base;
}

function apply(flow: Flow, state: RunState, event: RunEvent): void {
  // Qualquer evento depois da fila encerra a espera.
  if (state.queued !== undefined) {
    delete state.queued;
    delete state.reason;
  }
  // Qualquer evento depois da espera a encerra: o que vem depois não herda o motivo dela.
  if (isAwaiting(state)) {
    state.status = 'running';
    delete state.reason;
  }
  const stall = countStall(state.stall, event);
  if (stall === undefined) delete state.stall;
  else state.stall = stall;
  switch (event.type) {
    case 'queued':
      state.pastWait = true;
      state.queued = event.slot;
      state.reason = `${event.slot}_slot`;
      return;
    case 'slot_granted':
      return;
    case 'waiting_on':
      // A visita que um agente gastou para apontar não conta como tentativa: sai da conta, e o gasto fica.
      if (event.by !== 'ticket') dropVisit(flow, state, event);
      // A espera que o planejador apontou não deixa a conversa que ele tinha continuar.
      if (event.by === 'planner' && state.replied !== undefined) state.replied.waited = true;
      state.status = 'waiting';
      state.reason = 'dependency';
      state.awaits = { by: event.by, reason: event.reason, on: event.on };
      return;
    case 'wait_over': {
      // Vale antes de trocar a base e de apagar a espera: é a base de antes que o decide.
      const restarts = startsOver(state, event);
      delete state.awaits;
      state.pastWait = true;
      if (event.how === 'released') {
        const known = new Set(state.released.map((on) => JSON.stringify(on)));
        state.released = [...state.released, ...event.on.filter((on) => !known.has(JSON.stringify(on)))];
      }
      if (event.base !== undefined && state.base !== undefined) setBase(state, event.base);
      // As cópias de antes já foram salvas contra a base antiga. A marca de um recomeço fica: se uma queda deixou a cópia dele na pasta, ela ainda não pode ser comparada.
      if (state.older?.saved !== true) delete state.older;
      if (restarts) startOver(flow, state);
      if (state.ticket !== undefined) {
        state.ticket.found = event.found;
        if (event.errors !== undefined) {
          state.ticket.approved = false;
          state.ticket.errors = event.errors;
          state.current = approvalStep(flow)!;
        }
      }
      return;
    }
    case 'run_created':
      state.project = event.project;
      state.createdAt = event.at;
      if (event.wave !== undefined) state.wave = event.wave;
      if (event.ticket !== undefined) state.ticket = { ...event.ticket, approved: false };
      if (event.base !== undefined) state.base = event.base;
      if (event.from !== undefined) state.from = event.from;
      if (event.branches !== undefined) state.prefixes = event.branches;
      return;
    case 'baseline':
      state.pastWait = true;
      state.baseline = { checks: event.checks, seq: event.seq };
      delete state.before;
      return;
    case 'probing':
      state.pastWait = true;
      state.spender = 'probe';
      openUsage(state);
      return;
    case 'step_started':
      state.pastWait = true;
      state.worked = true;
      if (!state.started) {
        state.visits.set(event.step, visitsOf(state, event.step) + 1);
        state.visitSeq = event.seq;
        if (roleOf(flow, event.step) === 'implementer') {
          state.attempts.push({ step: event.step });
          delete state.proof?.accepted;
        }
      }
      state.started = true;
      state.startedSeq = event.seq;
      state.startedAt = event.at;
      if (state.carried !== undefined && usesCopy(own(flow.steps, event.step)!) && roleOf(flow, event.step) !== 'tester') {
        // Quem usa a cópia já a escreveu na base nova antes de começar. O testador não a vê.
        state.copied = true;
        delete state.carried;
      }
      startAgent(flow, state, event);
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
      // Um resultado do implementador acaba com o trabalho travado dele; o de outro passo só acaba com o dele.
      if (roleOf(flow, event.step) === 'implementer') state.unfinished.clear();
      else state.unfinished.delete(event.step);
      delete state.rejected;
      delete state.untold;
      state.lastWork = { result, answers: [] };
      noteWork(flow, state, result);
      noteProof(flow, state, result);
      if (isDeliver(own(flow.steps, event.step)!)) noteDelivery(state, result);
      if (roleOf(flow, event.step) === 'planner' && event.verdict === 'planned') state.plan = (result.data as { plan: Plan }).plan;
      // Qualquer resposta do planejador, inclusive uma pergunta, vale para decidir se a conversa continua.
      if (roleOf(flow, event.step) === 'planner' && state.session !== undefined) {
        state.replied = { session: state.session, base: state.base, proof: state.proof?.proof.number, path: state.path, version: state.ticket?.version };
      }
      const repeated = countRepetition(flow, state, event.step, event.verdict, event.failure);
      if (repeated) state.limit = { step: event.step, verdict: 'repeated' };
      const target = destination(flow, event.step, repeated ? 'repeated' : event.verdict);
      state.current = follow(flow, state, target);
      state.limited = repeated || state.current !== target || (state.limited && !isWorker(flow, event.step));
      if (state.path === 'short' || state.proof?.short === true) leaveShort(flow, state, result);
      return;
    }
    case 'branching': {
      const { branch, commit, base } = event;
      state.branches = [...state.branches.filter((other) => other.branch !== branch), { branch, commit, base }];
      return;
    }
    case 'asked':
      if (!isApproval(flow.steps[event.step]!)) {
        state.stops.push(whyAsked(state, event.step));
        state.pastWait = true;
      }
      state.status = 'waiting';
      return;
    case 'answered': {
      const { step, verdict, text, at } = event;
      state.status = 'running';
      if (event.ticket !== undefined && state.ticket !== undefined) {
        Object.assign(state.ticket, event.ticket, { approved: false });
        delete state.ticket.errors;
        delete state.kept;
        if (event.base !== undefined && state.base !== undefined) setBase(state, event.base);
      }
      if (isApproving(event.verdict) && isApproval(flow.steps[step]!)) approve(state, chosenPath(flow, event.verdict));
      state.answers.push({ step, verdict, text, at });
      state.lastWork?.answers.push({ step, verdict, text, at });
      if (state.proof !== undefined && (event.unproven !== undefined || event.unproven_checks !== undefined)) {
        state.proof.accepted = { cases: event.unproven ?? [], checks: event.unproven_checks ?? [], at };
      }
      if (Object.entries(flow.steps).some(([name]) => roleOf(flow, name) === 'reviewer' && hasDefect(state.results.get(name)))) state.answeredDefect = at;
      finish(state, { step, verdict, summary: text, data: {} });
      if (verdict === AS_IS && accepts(flow, step, 'old_base') && state.proof?.now !== undefined) state.asIs = state.proof.now.tree;
      grantExtraVisits(flow, state);
      const target = destination(flow, step, verdict);
      state.current = follow(flow, state, target);
      state.limited = state.current !== target;
      return;
    }
    case 'failed':
      noteSpoken(state, event.usage);
      addUsage(state, event.usage);
      // Se foi a cópia ou a prova que não pôde ser conferida, a resposta continua valendo: já foi paga, e está no disco.
      if (event.reason !== 'copy_broken' && event.reason !== 'proof_altered') state.unread = false;
      if (event.reason === 'invalid_verdict' && state.session !== undefined) state.rejected = event.detail;
      if (STALLS.has(event.reason)) {
        // A `tree` da visita que travou é a de partida da próxima, se era de implementador; o planejador que travou não continua a conversa.
        state.unfinished.set(event.step, roleOf(flow, event.step) === 'implementer' ? state.tree : undefined);
        if (roleOf(flow, event.step) === 'planner' && state.replied !== undefined) state.replied.stalled = true;
      }
      // A primeira travada seguida do passo tenta de novo sozinha: a visita acaba, e a execução segue como se o passo não tivesse começado.
      if (!stopsRun(event, state.stall)) {
        closeStalled(state);
        state.current = follow(flow, state, event.step);
        // Quem chegou a este passo por um limite continua assim quando ele tenta de novo: a pergunta que vier ainda fala do limite.
        if (state.current !== event.step) state.limited = true;
        return;
      }
      state.status = 'failed';
      state.reason = event.reason;
      state.detail = event.detail;
      // O que ia ser entregue não é o que foi provado: retomar é provar de novo.
      if (event.reason === 'changed_after_proof') {
        state.current = proveStep(flow, 'new')!;
        // Pode ter sido no meio da entrega, e a prova é uma visita nova.
        state.started = false;
        delete state.delivery;
        for (const made of state.branches) made.old = true;
      }
      if (event.reason === CHECKS_FAILING) {
        state.toldFailing = true;
        // Retomar roda os itens de novo, também numa execução que já tinha a base gravada.
        delete state.baseline;
      }
      // Os testes do projeto não rodam na base nova: o que já foi provado volta para onde estava, e retomar tenta entregar de novo.
      if (event.reason === 'checks_broken' && state.before !== undefined) goBack(state, state.before);
      return;
    case 'paused':
      state.stops.push({ reason: event.reason });
      state.worked = true;
      noteSpoken(state, event.usage);
      addUsage(state, event.usage);
      state.status = 'waiting';
      state.reason = event.reason;
      state.detail = event.detail;
      if (event.resets_at !== undefined) state.resetsAt = event.resets_at;
      return;
    case 'resumed':
      // `started` continua valendo: o passo que não terminou roda de novo na mesma visita. Só depois de duas travadas seguidas, a
      // visita é outra, e numa conversa nova, com a conta zerada; se as visitas do passo acabaram, ganha mais uma.
      state.status = 'running';
      if (STALLS.has(event.reason)) {
        closeStalled(state);
        // Só um registro de antes desta regra, parado na primeira travada, pode estar noutro passo aqui.
        if (state.current !== event.step) state.limited = false;
        state.current = event.step;
        if (isSpent(flow, state, event.step)) grantVisit(state, event.step);
      }
      if (event.reason === 'cost_limit') state.grants.usd++;
      if (event.reason === 'time_limit') state.grants.minutes++;
      delete state.reason;
      delete state.detail;
      delete state.resetsAt;
      return;
    case 'reopened':
      reopen(flow, state, event);
      return;
    case 'ended':
      addUsage(state, event.usage);
      if (event.state === 'cancelled' && state.reopened !== undefined) {
        giveUp(state, state.reopened);
        return;
      }
      delete state.reopened;
      state.status = event.state;
      state.endedAt = event.at;
      if (event.changes !== undefined) {
        state.changes = { state: event.changes, ...(event.detail === undefined ? {} : { detail: event.detail }) };
      }
      return;
    case 'reviewed': {
      const { seq, text, at } = event;
      if (event.result === 'accepted') state.review.accepted = { seq, text, ...(event.compared === undefined ? {} : { compared: event.compared }) };
      else {
        const kind = event.result === 'refused' ? 'refusal' : 'defect';
        state.review.items.push({ seq, kind, text, at, ...(event.commit === undefined ? {} : { commit: event.commit }) });
      }
      return;
    }
    case 'case_recorded': {
      const item = state.review.items.find(({ seq }) => seq === event.item);
      if (item !== undefined) item.case = 'none' in event ? { none: event.none } : { file: event.file, commit: event.commit };
      return;
    }
    case 'published': {
      const { repository, into, url } = event;
      state.published = [...state.published.filter((other) => other.repository.toLowerCase() !== repository.toLowerCase()), { repository, into, url }];
      return;
    }
    case 'review_withdrawn':
      if (state.review.accepted?.seq === event.review) delete state.review.accepted;
      state.review.items = state.review.items.filter(({ seq }) => seq !== event.review);
      return;
  }
}

/** Um defeito só existe depois de um aceite, e uma recusa vale mais do que ele. */
export function reviewState({ accepted, items }: Review): ReviewState {
  if (items.some(({ kind }) => kind === 'refusal')) return 'refused';
  if (accepted === undefined) return 'unreviewed';
  return items.length > 0 ? 'defective' : 'accepted';
}

/** A parada de quem chamou a pessoa: o motivo com o texto dele, e o que foi tentado. `undefined` se a pergunta não vem de uma parada, ou se o registro não se lê. */
export function toHalt({ lastWork, previous }: RunState): HaltInfo | undefined {
  // Só do passo que chamou a pessoa: depois de uma resposta, `previous` é ela.
  if (lastWork === undefined || lastWork.result !== previous) return undefined;
  const halt: unknown = lastWork.halt;
  const tried = triedOf(halt);
  if (!isRecord(halt) || tried === undefined) return undefined;
  const reason = halt.reason;
  if (reason === undefined) return { tried };
  const text = typeof reason === 'string' ? own<string>(STOP_REASONS, reason) : undefined;
  return text === undefined ? undefined : { reason: reason as StopReason, text, tried };
}

/** O `tried` de uma parada, se ele é uma lista de textos. Um registro mexido não passa. */
export function triedOf(halt: unknown): string[] | undefined {
  if (!isRecord(halt) || !Array.isArray(halt.tried) || !halt.tried.every((item) => typeof item === 'string')) return undefined;
  return halt.tried as string[];
}

function whyAsked({ limited, limit, previous, lastWork }: RunState, asking: string): Stop {
  if (limited && limit !== undefined) return limit;
  if (previous === null) return { step: asking, verdict: FLOW_START };
  const reason = lastWork?.result === previous ? lastWork.halt?.reason : undefined;
  return reason === undefined ? { step: previous.step, verdict: previous.verdict } : { reason };
}

/** A última revisão confirmou um defeito? Uma regra do repositório também volta como `defect`, e não é um. */
export function hasDefect(result: Result | undefined): boolean {
  return result?.verdict === 'defect' && (result.data as { review: ReviewResult }).review.findings.some(({ confirmed }) => confirmed);
}

function accepts(flow: Flow, name: string, what: 'unproven' | 'old_base'): boolean {
  const step = own(flow.steps, name);
  return step?.kind === 'person' && step.accepts === what;
}

function roleOf(flow: Flow, name: string): string | undefined {
  const step = own(flow.steps, name);
  return step?.kind === 'agent' ? step.role : undefined;
}

/** Guarda o que só um agente diz. O `data` de um script pode ter os mesmos nomes, com qualquer coisa dentro. */
function noteWork(flow: Flow, state: RunState, result: Result): void {
  const role = roleOf(flow, result.step);
  const attempt = state.attempts.at(-1);
  if (role === undefined) {
    // Num fluxo que prova, só o código novo diz como foi a tentativa.
    if (attempt?.result !== undefined && (!hasProof(flow) || result.step === proveStep(flow, 'new'))) attempt.check = result;
    return;
  }
  const { decisions = [], stop } = result.data as { decisions?: string[]; stop?: Halt };
  if (role === 'implementer' && attempt !== undefined) {
    attempt.result = result;
    // A pessoa também pode ter mexido na cópia antes de ele começar.
    if ((result.data as { changed?: true }).changed === true || (state.reviewed !== undefined && state.tree !== state.reviewed)) state.touched = true;
    if (stop !== undefined) attempt.halt = stop;
  }
  if (stop !== undefined) state.lastWork!.halt = stop;
  for (const text of decisions) state.decisions.push({ step: result.step, text });
}

/** Guarda a prova, o que ela mostrou em cada código e os defeitos que a revisão confirmou. */
function noteProof(flow: Flow, state: RunState, { step: name, verdict, data }: Result): void {
  const step = own(flow.steps, name)!;
  const role = roleOf(flow, name);
  if (role === 'tester' && verdict === 'proof_ready') {
    const { proof } = data as { proof: Proof };
    state.proofs = proof.number;
    state.proof = { proof, late: state.attempts.length > 0, flaky: [], ...(state.path === 'short' ? { short: true as const } : {}) };
  }
  if (role === 'reviewer' && verdict !== 'skipped') {
    delete state.answeredDefect;
    state.reviewed = state.tree!;
    const { number, findings, returned } = (data as { review: ReviewResult }).review;
    if (number === undefined) return;
    if (returned === true) {
      state.returned = true;
      if (!findings.some(({ confirmed }) => confirmed)) state.kept = true;
    }
    state.reviews = number;
    state.confirmed.push(...findings.filter(({ confirmed }) => confirmed).map((finding) => ({ finding, number })));
  }
  if (!isProve(step) || state.proof === undefined) return;
  if (step.prove === 'old') {
    state.proof.old = { ...(data as OldResult), verdict };
    return;
  }
  const result = data as NewResult;
  const { now: last } = state.proof;
  // Só vale para o mesmo código: depois de uma mudança, passar é o que se espera.
  const flaky = last?.tree === state.tree ? [...state.proof.flaky, ...itemsBy(last!, 'failed').filter((item) => itemsBy(result, 'passed').includes(item))] : [];
  state.proof.flaky = result.why === 'unchanged' ? [] : [...new Set(flaky)];
  state.proof.now = { ...result, verdict, tree: state.tree! };
  state.touched = false;
  delete state.proof.accepted;
}

/** A entrega feita, ou a base nova em que tudo precisa ser visto outra vez: o que o projeto mostrava na antiga não vale mais. */
function noteDelivery(state: RunState, { step, verdict, data }: Result): void {
  if (verdict === 'done') state.delivery = (data as { delivery: Delivery }).delivery;
  if (verdict !== 'base_changed') return;
  const { base, tree } = data as { base: string; tree: string };
  moveBase(state, step, base, tree);
}

/** A base nova em que a mudança já provada vai ser escrita de novo. A cópia de antes fica para trás, se havia uma. */
function moveBase(state: RunState, step: string, base: string, tree: string): void {
  state.before = { step, base: state.base!, tree: state.proof!.now!.tree!, laid: state.laid, baseline: state.baseline, copied: state.copied };
  setBase(state, base);
  state.carried = tree;
  state.laid = tree;
  state.copied = false;
  state.moves++;
  delete state.baseline;
}

/**
 * Pede para provar a entrega de novo na base de hoje. A entrega de antes sai do estado, e volta com `giveUp` se a nova
 * prova for abandonada. A nova prova recomeça com as voltas de base e os limites de visita zerados, como numa resposta.
 */
function reopen(flow: Flow, state: RunState, { step, base, tree }: { step: string; base: string; tree: string }): void {
  if (state.status !== 'delivered' || state.delivery === undefined) throw new UnreadableJournal('reabrir uma execução que não está entregue');
  delete state.abandoned;
  const before = structuredClone(state);
  state.earlier.push({ delivery: state.delivery, published: state.published });
  for (const made of state.branches) made.reopened = true;
  state.published = [];
  state.review = { items: [] };
  delete state.delivery;
  delete state.endedAt;
  delete state.changes;
  delete state.broken;
  delete state.asIs;
  state.copied = false;
  moveBase(state, step, base, tree);
  state.moves = 0;
  const result: Result = { step, verdict: 'base_changed', summary: '', data: { base, tree } };
  finish(state, result);
  delete state.rejected;
  delete state.untold;
  state.lastWork = { result, answers: [] };
  grantExtraVisits(flow, state);
  const target = destination(flow, step, 'base_changed');
  state.current = follow(flow, state, target);
  state.limited = state.current !== target;
  state.status = 'running';
  state.reopened = before;
}

/**
 * A nova prova foi abandonada: a execução volta a ser a entrega de antes, com a avaliação, os PRs e os textos dela. Só
 * fica de novo o que a pessoa fez depois: o gasto, as provas e as revisões já feitas, e as paradas, que foram ditas.
 * As branches da nova prova continuam listadas, marcadas como abandonadas. Os trechos das conversas também ficam: a
 * mesma conversa pode ter ganhado trechos na prova abandonada. A última resposta do planejador só fica se é desta versão do ticket.
 */
function giveUp(state: RunState, before: RunState): void {
  const { usage, sessions, grants, proofs, reviews, stops, branches, talks, replied } = state;
  for (const key of Object.keys(state) as (keyof RunState)[]) delete state[key];
  Object.assign(state, before);
  const known = new Set(before.branches.map(({ branch }) => branch));
  state.branches = [...before.branches, ...branches.filter(({ branch }) => !known.has(branch)).map((made) => ({ ...made, abandoned: true as const }))];
  if (usage !== undefined) state.usage = usage;
  Object.assign(state, { sessions, grants, proofs, reviews, stops, talks, abandoned: true as const });
  if (replied !== undefined && replied.version === state.ticket?.version) state.replied = replied;
}

/** Volta para a base em que a mudança foi provada, para tentar a entrega outra vez. */
function goBack(state: RunState, { step, base, tree, laid, baseline, copied }: NonNullable<RunState['before']>): void {
  state.broken = { base: state.base!, times: state.broken?.base === state.base ? state.broken!.times + 1 : 1 };
  // A prova não chegou a ser refeita.
  state.moves = Math.max(0, state.moves - 1);
  state.current = step;
  state.started = false;
  setBase(state, base);
  // Numa entrega reaberta a cópia de antes já foi apagada: só fica a de antes quando ela existia.
  if (state.carried !== undefined && copied) {
    // Ninguém trocou a cópia ainda: a de antes está lá, com o que foi provado.
    state.copied = true;
    delete state.carried;
    delete state.laid;
    if (laid !== undefined) state.laid = laid;
  } else {
    state.copied = false;
    state.carried = tree;
    state.laid = tree;
  }
  if (baseline !== undefined) state.baseline = baseline;
  delete state.before;
}

/** Um agente trabalhou neste passo? Um revisor desligado não. */
function isWorker(flow: Flow, name: string): boolean {
  const role = roleOf(flow, name);
  return role !== undefined && role !== 'reviewer';
}

function startAgent(flow: Flow, state: RunState, event: RunEvent & { type: 'step_started' }): void {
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
  if (state.rejected !== undefined) state.untold = state.rejected;
  delete state.rejected;
  state.spender = roleOf(flow, event.step) ?? 'probe';
  openUsage(state);
  state.unread = true;
  state.probed = true;
  if (roleOf(flow, event.step) === 'planner') {
    const pieces = state.talks.get(event.session) ?? [];
    pieces.push({ seq: event.seq, told: false, ...(event.tree === undefined ? {} : { tree: event.tree }) });
    state.talks.set(event.session, pieces);
  }
}

/**
 * Um agente apontou a espera no lugar de terminar a visita: ela sai da conta de `max_visits` e das tentativas, e o gasto
 * fica. A chave com 0 permanece, porque `canStopAt` a usa para saber que um agente já rodou e foi pago.
 * O código que ela mudou e as decisões dela também ficam: com a mesma base, o trabalho segue dali.
 */
function dropVisit(flow: Flow, state: RunState, { step, usage, changed, decisions = [] }: RunEvent & { type: 'waiting_on'; by: PointingRole }): void {
  addUsage(state, usage);
  state.unread = false;
  delete state.rejected;
  delete state.untold;
  if (!state.started) return;
  state.visits.set(step, visitsOf(state, step) - 1);
  if (roleOf(flow, step) === 'implementer') state.attempts.pop();
  if (changed === true) state.touched = true;
  for (const text of decisions) state.decisions.push({ step, text });
  state.started = false;
}

/** Se o modelo respondeu algo depois de ouvir a recusa, ela não precisa ser dita de novo. */
function noteSpoken(state: RunState, usage: Usage | undefined): void {
  if (state.spender !== 'probe' && usage !== undefined && usage.models.length > 0) delete state.untold;
}

function openUsage(state: RunState): void {
  addUsage(state, undefined);
  shareOf(state);
  state.open = true;
}

/** A parte do total que é de quem está gastando agora. */
function shareOf(state: RunState): { total: TotalUsage; share: Share } {
  const total = (state.usage ??= { usd: 0, seconds: 0, models: [], incomplete: false, byRole: new Map() });
  const share = total.byRole.get(state.spender) ?? { usd: 0, seconds: 0, ...(state.spender === 'probe' ? {} : { cycles: 0 }) };
  total.byRole.set(state.spender, share);
  return { total, share };
}

/** Fecha o trecho de agente em andamento. Se ele não trouxe o gasto, o total passa a ser "ao menos". */
function addUsage(state: RunState, usage: Usage | undefined): void {
  if (usage === undefined && !state.open) return;
  const { total, share } = shareOf(state);
  if (usage === undefined) total.incomplete = true;
  else {
    for (const sum of [total, share]) {
      sum.usd += usage.usd;
      sum.seconds += usage.seconds;
    }
    if (share.cycles !== undefined) share.cycles += usage.cycles ?? 0;
    total.incomplete ||= usage.incomplete === true;
    total.models = [...new Set([...total.models, ...usage.models])];
    if (usage.session_usd !== undefined && state.session !== undefined) {
      state.sessions.set(state.session, usage.session_usd);
      // O gasto da conversa já foi dito: o último trecho dela deixa de ser um gasto não dito.
      const last = state.talks.get(state.session)?.at(-1);
      if (last !== undefined) last.told = true;
    }
  }
  state.open = false;
}

/**
 * Aprovar recomeça o trabalho: limite gasto, prova, plano e aceite de um ticket antigo não valem para o novo.
 * O histórico inteiro continua nos eventos.
 */
function approve(state: RunState, path: PathChoice | undefined): void {
  if (state.ticket === undefined) throw new UnreadableJournal('aprovação de um ticket sem versão gravada');
  state.ticket.approved = true;
  // Uma versão aprovada espera as dependências dela de novo; as já mandadas seguir continuam mandadas.
  delete state.pastWait;
  delete state.awaits;
  // Um ticket novo ou aprovado de novo: a conversa da resposta de antes não vale mais.
  delete state.replied;
  const { carried, laid } = state;
  // Antes de `clearWork`, que apaga o que diz se há uma cópia.
  if (state.copied || carried !== undefined) state.older = { version: state.ticket.lastApproved ?? 1, ...(carried === undefined ? {} : { carried }), ...(laid === undefined ? {} : { laid }) };
  state.ticket.lastApproved = state.ticket.version;
  clearWork(state);
  state.answers = [];
  delete state.toldFailing;
  if (path !== undefined) state.path = path;
}

/** Limpa o que deixa de valer com um ticket novo, ou com uma base nova: visitas, prova, plano, tentativas, cópia e defeitos. O histórico continua nos eventos. */
function clearWork(state: RunState): void {
  for (const map of [state.visits, state.extra, state.streaks, state.unfinished, state.results]) map.clear();
  state.decisions = [];
  state.attempts = [];
  state.confirmed = [];
  state.touched = false;
  state.copied = false;
  state.moves = 0;
  delete state.carried;
  delete state.laid;
  delete state.before;
  delete state.broken;
  delete state.asIs;
  delete state.plan;
  delete state.proof;
  delete state.baseline;
  delete state.lastWork;
  delete state.answeredDefect;
  delete state.returned;
  delete state.kept;
  delete state.widened;
  delete state.path;
}

/** O caminho que uma aprovação escolhe, num fluxo que oferece o curto. */
function chosenPath(flow: Flow, verdict: string): PathChoice | undefined {
  return offersShort(flow) ? (verdict === APPROVED_SHORT ? 'short' : 'full') : undefined;
}

/**
 * O trabalho recomeça do primeiro passo depois da aprovação, sem outra aprovação: a resposta dela, o caminho e o gasto
 * continuam; a prova, o plano e a cópia da base antiga não valem mais. Sem aprovação no fluxo, volta ao começo dele.
 */
function startOver(flow: Flow, state: RunState): void {
  clearWork(state);
  // Quem tem a cópia de antes já a salvou com a espera; o que sobrou na pasta só é apagado.
  state.older = { version: state.ticket?.lastApproved ?? 1, saved: true };
  state.limited = false;
  const approval = state.answers.find(({ step, verdict }) => step === approvalStep(flow) && isApproving(verdict));
  if (approval === undefined) {
    state.started = false;
    state.previous = null;
    state.current = flow.start;
    return;
  }
  const path = chosenPath(flow, approval.verdict);
  if (path !== undefined) state.path = path;
  finish(state, { step: approval.step, verdict: approval.verdict, summary: approval.text, data: {} });
  state.current = destination(flow, approval.step, approval.verdict);
}

/**
 * Passa ao caminho completo se a mudança saiu do que o ticket previa, ou se a revisão curta confirmou um defeito. Um risco que
 * o ticket não mostrava também refaz a prova, se ela foi escrita com o modelo do curto: o código fica, e é provado de novo. Isso
 * vale também depois de sair do curto por outro motivo, porque a prova continua sendo a mesma.
 */
function leaveShort(flow: Flow, state: RunState, result: Result): void {
  const step = own(flow.steps, result.step)!;
  const { widened = [], risky = false } = isProve(step) && step.prove === 'new' ? result.data as { widened?: string[]; risky?: boolean } : {};
  const isDefect = roleOf(flow, result.step) === 'reviewer' && hasDefect(result);
  const before = state.path === 'short' ? undefined : state.widened;
  if (before === undefined ? widened.length === 0 && !isDefect : !risky) return;
  state.path = 'full';
  state.widened = { step: before?.step ?? result.step, reasons: [...new Set([...(before?.reasons ?? []), ...(isDefect ? ['a revisão confirmou um defeito'] : widened)])], risky };
  if (!risky) return;
  const tester = Object.keys(flow.steps).find((name) => roleOf(flow, name) === 'tester')!;
  // Uma prova nova tem as visitas dela, e o que a anterior gastou não a deixa no meio do caminho.
  for (const name of [tester, proveStep(flow, 'old')!]) state.visits.delete(name);
  state.streaks.delete(result.step);
  delete state.proof;
  state.current = tester;
  state.limited = false;
}

function finish(state: RunState, result: Result): void {
  state.started = false;
  state.previous = result;
  state.results.set(result.step, result);
}

/** Uma travada que tenta de novo fecha a visita: a próxima é outra, numa conversa nova. O que a visita já escreveu fica em `unfinished`. */
function closeStalled(state: RunState): void {
  state.started = false;
  delete state.session;
  delete state.rejected;
  delete state.untold;
}

/** A `tree` de partida que a próxima visita de um passo precisa ter, porque a chamada dele travou antes de terminar. `undefined` se não há. */
export function stalledTree(state: Pick<RunState, 'unfinished'>, step: string): string | undefined {
  return state.unfinished.get(step);
}

/** Troca a base. Se ela muda, o trabalho que uma travada deixou na base de antes não vale mais. */
function setBase(state: RunState, base: string): void {
  if (base !== state.base) state.unfinished.clear();
  state.base = base;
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
    state.limit = { step: target, verdict: 'exhausted' };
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
  for (const name of spent) grantVisit(state, name);
}

/** Mais uma execução de um passo, além de `max_visits`. */
function grantVisit(state: RunState, name: string): void {
  state.extra.set(name, (state.extra.get(name) ?? 0) + 1);
}

function isSpent(flow: Flow, state: RunState, name: string): boolean {
  return visitsLeft(flow, state, name) <= 0;
}

/** Quantas vezes um passo ainda pode rodar. Sem `max_visits`, sempre pode. */
export function visitsLeft(flow: Flow, state: RunState, name: string): number {
  const step = own(flow.steps, name);
  if (step === undefined || step.kind === 'person' || step.max_visits === undefined) return Infinity;
  return step.max_visits + (state.extra.get(name) ?? 0) - visitsOf(state, name);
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
