import { type DeliveryInfo, deliveryLines, toDeliveryInfo } from './delivery-report.ts';
import { oneLine, shellWord } from './errors.ts';
import { deliveryWarnings, outdatedWarnings } from './overlap.ts';
import { habitsLines, type HabitsInfo, templateWarning, toHabitsInfo } from './habits-report.ts';
import { planRuleLines, type RuleReport, ruleReportLines } from './rules.ts';
import type { PlanRule } from './results.ts';
import { workVersion } from './ending.ts';
import { APPROVED_SHORT, declaredVerdicts, deliverStep, type Flow, hasProof, isApproval, isApproving, isDeliver, isRecord, isTerminal, offersShort, own, ticketChanges } from './flow.ts';
import { type Awaited, awaitedNow, type WaitFor } from './dependency.ts';
import { suggest } from './intake.ts';
import type { CaseRecord, Compared, Pause, RunEvent } from './journal.ts';
import { type ProofInfo, proofLines, type ReviewerInfo, reviewerLines, toProofInfo, toReviewerInfo, toRuleReport } from './proof-report.ts';
import { type Candidate, pendingItems, type PendingItem, type PendingKind, releasesOf } from './pending.ts';
import { shorten } from './text.ts';
import { casesIfThere, money, runtimeIfThere, type RunUsage, toTimes, toUsage, type UsageInfo } from './figures.ts';
import { type StopReason, STOP_REASONS } from './runtime.ts';
import { readHabits } from './repository.ts';
import { isAdjusted, itemText, missingCase, newest } from './review.ts';
import { pathText, type Suggestion, suggestionLine } from './short-path.ts';
import { CHECKS_FAILING, type Decision, FLOW_START, FORBIDDEN_NOTES, isAwaiting, type Item, type PathChoice, type Result, type ReviewState, reviewState, type RunState } from './state.ts';
import { type Overall, type Stats, TARGET, type Unreadable } from './stats.ts';
import { type Queue, queueOf, queueText } from './slots.ts';
import { readEvents, readProject, type RunDir, type RunView } from './store.ts';
import { type Case, type Promised, readTicket, RISK_NAMES, type Scope, type Ticket } from './ticket.ts';
import { type Dependency, dependencyLines, describeAfter, pendingNames } from './after.ts';
import { timeLines, type Times } from './times.ts';
import { copyProblem, readCopy, type SourceState, sourceState } from './versions.ts';
import { BrokenCopy, listCopies } from './worktree.ts';

/** O ticket de uma execução com aprovação. Critérios e casos só vêm enquanto ele espera ser aprovado. */
type TicketInfo = {
  version: number;
  approved: boolean;
  path: string;
  /** Última versão aprovada, quando não é a atual. */
  approved_path?: string;
  /** Arquivo da pessoa, e se ele ainda diz o mesmo que esta versão. Ausente quando a execução terminou. */
  source: string;
  source_state?: SourceState;
  problem?: string;
  found?: Record<string, string>;
  /** O que a entrega vai dizer a quem a ler. Só num fluxo que entrega numa branch. */
  delivery?: Promised;
  /** O que o ticket deixou de passar na conferência com a base nova. Só enquanto a execução não terminou. */
  errors?: string[];
  /** O texto de `## Problem`. */
  problem_text?: string;
  /** Os arquivos previstos e o risco que o ticket declara. */
  scope?: Scope;
  /** De que o ticket depende, com o que se vê agora. Só quando o ticket tem `after`. */
  after?: Dependency[];
  /** Seções que vão aos agentes e que nada aqui mostra. */
  other_sections?: string[];
  /** Os nomes que o ticket usa e que ainda não existem, com a dependência que os traz. Só enquanto a espera dura. */
  pending_names?: string[];
} & Partial<Ticket>;

type Row = {
  id: string;
  title: string;
  state: RunState['status'];
  reason?: string;
  detail?: string;
  step: string | null;
  last_event_at: string | null;
  idle_seconds: number | null;
  ticket?: TicketInfo;
  /** O que foi feito da mudança, quando a execução terminou. `path` é o arquivo dela, ou a cópia que não foi salva. */
  changes?: { state: 'saved' | 'none' | 'unsaved'; path?: string; detail?: string };
  /** A mudança que tinha passado na prova, se a execução parou depois de uma regra a levar de volta. */
  proven_before?: string;
  /** A branch da entrega, num fluxo que cria uma. */
  delivery?: DeliveryInfo;
  /** Quando o limite do plano, ou a cota gratuita do opencode, volta. */
  resets_at?: string;
} & RunUsage;

/** O resultado de um passo numa linha. `verdict` é `null` numa visita interrompida. */
type Tried = { step: string; verdict: string | null; failure?: string; summary: string };

/** O que a pessoa achou da entrega. `number` é o do registro que vale. */
type ReviewInfo = {
  state: ReviewState; number: number | null; text: string;
  /** Como o aceite se comparou com o que foi provado. Ausente num aceite de antes da comparação. */
  compared?: Compared;
  /** O que foi registrado contra ela, do mais novo para o mais antigo. */
  items: { item: number; kind: Item['kind']; text: string; case: CaseRecord | null }[];
};

/** As palavras que a pessoa disse por uma conversa, como o agente as registrou, e a resposta em que vieram. */
type ConversationInfo = { seq: number; at: string; command: string; said: string };

/** Por que o agente parou, e o que ele já tentou. `reason` e `text` faltam quando a parada não tem um motivo da lista. */
type HaltInfo = { reason?: StopReason; text?: string; tried: string[] };

type Details = Row & {
  /** O número do último evento: é o que `--seen` confere. Ausente numa execução que não dá para ler. */
  seen?: number;
  /** O caminho inteiro da pasta da execução. */
  dir?: string;
  /** Quanto cada etapa levou, em segundos. Ausente antes da primeira. */
  times?: Times;
  /** Só numa entrega. */
  review?: ReviewInfo;
  /** O que a prova mostrou, num fluxo que prova. */
  proof?: ProofInfo;
  /** As regras do repositório que o plano diz valer para a mudança. */
  rules?: PlanRule[];
  /** As que ficaram de fora, segundo o planejador e o revisor. */
  unmet_rules?: RuleReport;
  /** O que o revisor apontou, e o que o Ovenbird confirmou. */
  reviewer?: ReviewerInfo;
  /** Casos que ainda não há quem execute. Só na aprovação. */
  screen_cases?: string[];
  /** O jeito do repositório e como a entrega vai sair. Só na aprovação. */
  repository_rules?: HabitsInfo;
  /** O caminho que o ticket pede, num fluxo que oferece o curto. Só na aprovação. */
  suggested_path?: Suggestion;
  /** Por onde a execução vai. Só depois de aprovada. */
  path?: { now: PathChoice; left_short?: { step: string; reasons: string[]; risky: boolean } };
  /** O que os agentes escolheram por conta própria desde a aprovação. */
  decisions?: Decision[];
  /** As palavras de uma conversa, na ordem do registro. Ausente quando nenhum evento as traz. */
  conversations?: ConversationInfo[];
  /** Só quando a pessoa é chamada porque algum limite acabou. */
  attempts?: (Tried & { check?: Tried })[];
  question?: string;
  options?: string[];
  previous?: RunState['previous'];
  log?: string;
  /** As respostas que carregam o texto novo do ticket. */
  ticket_changes?: string[];
  /** Quem espera numa vaga, com a posição. Só no detalhe, e só com a execução rodando. */
  queue?: Queue;
  /** De quem a execução espera, e ainda não tem. Só numa espera por outra execução. */
  waits_for?: WaitFor[];
  /** Por que o agente parou e o que tentou. Só numa pergunta que vem de uma parada. */
  halt?: HaltInfo;
  /** Para onde cada resposta de `options` leva no fluxo: o passo, ou o fim. */
  leads_to?: Record<string, string>;
  /** O que um `resume` libera, numa espera por limite de gasto ou de tempo. */
  releases?: PendingItem['releases'];
};

/** `awaited` é o que a espera por outra execução mostra; quem chama o calcula uma vez, para o texto e para o `--json`. */
function toDetails(view: RunView, awaited?: Awaited): Details {
  const { run, flow, state } = view;
  const base = toRow(view);
  if (flow === undefined || state === undefined) return { ...base, dir: run.dir };
  // Com uma versão nova do ticket à espera, a prova que há é a da versão anterior, e a aprovação começa outra.
  const shows = hasProof(flow) && state.ticket?.approved === true;
  const proof = shows ? toProofInfo(run, flow, state, ticketCases(run, state)) : undefined;
  const reviewer = shows ? toReviewerInfo(flow, state) : undefined;
  const unmet = state.ticket?.approved === true ? toRuleReport(flow, state) : undefined;
  const project = deliverStep(flow) === undefined ? undefined : readProject(run);
  const delivery = project === undefined ? undefined : toDeliveryInfo(run, flow, project, state, casesIfThere(run, state));
  const times = toTimes(run, flow, state);
  const queue = state.status === 'running' && state.queued !== undefined ? queueOf(state.queued, run.id) : undefined;
  const conversations = toConversations(readEvents(run));
  const releases = state.status === 'waiting' && state.reason !== undefined ? releasesOf(state.reason, runtimeIfThere(run)?.limits) : undefined;
  const row = {
    ...base,
    seen: state.lastSeq,
    dir: run.dir,
    ...(releases === undefined ? {} : { releases }),
    ...(state.path === undefined || state.ticket?.approved !== true ? {} : { path: { now: state.path, ...(state.widened === undefined ? {} : { left_short: state.widened }) } }),
    ...(times.stages.length === 0 && times.waiting_dependency === undefined ? {} : { times }),
    ...(awaited === undefined ? {} : { waits_for: awaited.waits_for }),
    ...(delivery === undefined ? {} : { delivery }),
    ...(proof === undefined ? {} : { proof }),
    ...((state.plan?.rules ?? []).length === 0 ? {} : { rules: state.plan!.rules! }),
    ...(reviewer === undefined ? {} : { reviewer }),
    ...(unmet === undefined || ruleReportLines(unmet, oneLine).length === 0 ? {} : { unmet_rules: unmet }),
    ...(state.decisions.length === 0 ? {} : { decisions: state.decisions }),
    ...(conversations.length === 0 ? {} : { conversations }),
    ...(state.status === 'delivered' ? { review: toReview(state) } : {}),
    ...(isLimit(state) && state.attempts.length > 0 ? { attempts: toAttempts(state) } : {}),
    ...(queue === undefined ? {} : { queue }),
  };
  const step = own(flow.steps, state.current);
  if (state.status === 'waiting' && step?.kind === 'person' && !isAwaiting(state)) {
    const changes = ticketChanges(flow, step);
    const contents: Partial<Details> = row.ticket === undefined || !isApproval(step) ? {} : withContents(run, flow, state, row.ticket);
    const screen = isApproval(step) && hasProof(flow) ? ticketCases(run, state).filter(({ level }) => level === 'screen').map(({ id }) => id) : [];
    // Com o ticket que não passa mais na base, aprovar não é uma opção.
    const refused = row.ticket?.errors !== undefined;
    // O que não vale não é uma opção.
    const options = declaredVerdicts(step).filter((verdict) => (verdict !== APPROVED_SHORT || contents.suggested_path?.locked !== true) && !(refused && isApproving(verdict)));
    const halt = toHalt(state);
    return {
      ...row,
      ...(screen.length === 0 ? {} : { screen_cases: screen }),
      ...contents,
      question: step.question,
      options,
      // Cada resposta leva ao próximo passo do fluxo, ou ao fim; o desvio por visitas esgotadas não entra aqui.
      leads_to: Object.fromEntries(options.map((verdict) => [verdict, own(step.next, verdict)!])),
      ...(halt === undefined ? {} : { halt }),
      previous: state.previous,
      ...(changes.length === 0 ? {} : { ticket_changes: changes }),
    };
  }
  // Um passo de entrega não roda nenhum programa, e não tem log.
  if (state.status === 'failed' && state.started && state.startedSeq !== undefined && (step === undefined || !isDeliver(step))) {
    return { ...row, log: run.log(state.startedSeq, state.current) };
  }
  return row;
}

/** A parada de quem chamou a pessoa: o motivo com o texto dele, e o que foi tentado. `undefined` se a pergunta não vem de uma parada, ou se o registro não se lê. */
function toHalt({ lastWork, previous }: RunState): HaltInfo | undefined {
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
function triedOf(halt: unknown): string[] | undefined {
  if (!isRecord(halt) || !Array.isArray(halt.tried) || !halt.tried.every((item) => typeof item === 'string')) return undefined;
  return halt.tried as string[];
}

/** Os casos da versão atual do ticket. Nenhum, se a cópia dela não é a que foi conferida: o aviso disso já aparece. */
function ticketCases(run: RunDir, state: RunState): Case[] {
  return casesIfThere(run, state) ?? [];
}

/** O que o ticket aprovado promete, se a cópia dele ainda é a mesma. */
export function promiseIfThere(run: RunDir, { ticket }: RunState): Promised | undefined {
  const copy = ticket === undefined ? undefined : readCopy(run, ticket);
  return copy?.state === 'ok' ? readTicket(copy.text).promise : undefined;
}

function toReview({ review }: RunState): ReviewInfo {
  const items = newest(review.items);
  const valid = items.find(({ kind }) => kind === 'refusal') ?? review.accepted;
  return {
    state: reviewState(review), number: valid?.seq ?? null, text: valid?.text ?? '',
    ...(review.accepted?.compared === undefined ? {} : { compared: review.accepted.compared }),
    items: items.map((item) => ({ item: item.seq, kind: item.kind, text: item.text, case: item.case ?? null })),
  };
}

const REVIEW_VERBS = { accepted: 'aceitaria', refused: 'recusaria', defect: 'defeito' } as const;

/** O comando que gravou o evento, como a pessoa o digita. `undefined` para um evento que não tem conversa. */
function conversationCommand(event: RunEvent): string | undefined {
  switch (event.type) {
    case 'answered': return `answer ${event.verdict}`;
    case 'resumed': return 'resume';
    case 'reviewed': return `review ${REVIEW_VERBS[event.result]}`;
    case 'case_recorded': return 'none' in event ? 'review sem-caso' : 'review caso';
    case 'review_withdrawn': return 'review engano';
    default: return undefined;
  }
}

/** As palavras de cada evento que tem `conversation`, na ordem do registro. Um registro mexido, com outro tipo ou sem texto, é deixado de fora: o `status` não pode cair por isso. */
export function toConversations(events: readonly RunEvent[]): ConversationInfo[] {
  return events.flatMap((event) => {
    const command = conversationCommand(event);
    const said: unknown = (event as { conversation?: { said?: unknown } | null }).conversation?.said;
    if (command === undefined || typeof said !== 'string') return [];
    return [{ seq: event.seq, at: event.at, command, said }];
  });
}

/** A pessoa foi chamada porque o fluxo, o gasto ou o tempo chegou ao limite, e não por uma dúvida? */
function isLimit({ status, reason, limited }: RunState): boolean {
  return status === 'waiting' && (reason === undefined ? limited : reason === 'cost_limit' || reason === 'time_limit');
}

function toAttempts({ attempts }: RunState): Details['attempts'] {
  return attempts.map(({ step, result, halt, check }) => {
    const tried = triedOf(halt);
    return {
      ...(result === undefined ? { step, verdict: null, summary: '' } : toTried(result, tried === undefined ? undoneText(result) : tried.map(oneLine).join('; '))),
      ...(check === undefined ? {} : { check: toTried(check) }),
    };
  });
}

const MAX_SUMMARY = 200;

/** Um resultado numa linha. `blockedBy`, de uma visita que travou, é o que ela tentou ou o que o condutor desfez. */
function toTried({ step, verdict, failure = '', summary }: Result, blockedBy?: string): Tried {
  const first = summary.split('\n').find((line) => line.trim() !== '') ?? '';
  return {
    step, verdict, ...(oneLine(failure) === '' ? {} : { failure }),
    summary: verdict === 'blocked' && blockedBy !== undefined ? blockedBy : [...oneLine(first)].slice(0, MAX_SUMMARY).join(''),
  };
}

/** As linhas em que o condutor disse o que desfez. Elas vêm depois do que o agente escreveu, que pode ter uma igual. */
function undoneText({ failure, summary }: Result): string | undefined {
  const lines = summary.split('\n');
  const { undone, planted } = FORBIDDEN_NOTES;
  if (failure === 'nested_git') return lines.findLast((line) => line.startsWith(planted));
  const at = lines.findLastIndex((line) => line.startsWith(undone));
  if (at === -1) return undefined;
  return lines.slice(at, at + 2).filter((line, i) => i === 0 || line.startsWith(planted)).map(oneLine).join('; ');
}

function toTicketInfo({ run, state }: RunView): TicketInfo | undefined {
  if (state?.ticket === undefined) return undefined;
  const { version, approved, lastApproved, source, errors } = state.ticket;
  const info: TicketInfo = {
    version,
    approved,
    path: run.ticketVersion(version),
    ...(lastApproved === undefined || lastApproved === version ? {} : { approved_path: run.ticketVersion(lastApproved) }),
    source,
    ...(errors === undefined || isTerminal(state.status) ? {} : { errors }),
  };
  if (isTerminal(state.status)) return info;
  const copy = readCopy(run, state.ticket);
  const problem = copyProblem(run, state.ticket, copy);
  return { ...info, source_state: sourceState(state.ticket, copy), ...(problem === undefined ? {} : { problem }) };
}

/** Na aprovação, critérios e casos vão junto: são o que a pessoa está aprovando. */
function withContents(run: RunDir, flow: Flow, state: RunState, info: TicketInfo): Pick<Details, 'ticket' | 'repository_rules' | 'suggested_path'> {
  const ticket = state.ticket!;
  const copy = readCopy(run, ticket);
  // Um texto que não é o que foi conferido não pode ser mostrado como o que se está aprovando.
  if (copy.state !== 'ok') return { ticket: info };
  const { ticket: contents, promise, scope, after, problem, others, sections } = readTicket(copy.text);
  const delivers = deliverStep(flow) !== undefined;
  // Num fluxo que não entrega, ou que não oferece o curto, a seção dele também é texto livre, que ninguém conferiu.
  const scoped = offersShort(flow);
  const hidden = [...others, ...(delivers || !sections.includes('delivery') ? [] : ['## Delivery']), ...(scoped || !sections.includes('scope') ? [] : ['## Scope'])];
  const { base, prefixes } = state;
  const hasAgent = Object.values(flow.steps).some(({ kind }) => kind === 'agent');
  const described = after === undefined ? undefined : describeAfter(after, { project: readProject(run), base: state.base, from: state.from, source: ticket.source, run: run.id }, state.released);
  // Os nomes que ainda não existem só se mostram enquanto a espera dura, e com um ticket que passa.
  const pending = described === undefined || ticket.errors !== undefined ? [] : pendingNames(contents, ticket.found, described);
  return {
    ticket: {
      ...info, ...contents, found: ticket.found, ...(delivers ? { delivery: promise } : {}),
      ...(problem === undefined ? {} : { problem_text: problem }), ...(scope === undefined || !scoped ? {} : { scope }), ...(hidden.length === 0 ? {} : { other_sections: hidden }),
      ...(described === undefined ? {} : { after: described.dependencies }),
      ...(pending.length === 0 ? {} : { pending_names: pending }),
    },
    ...(base === undefined || !offersShort(flow) ? {} : suggestedIfReadable(run, base, copy.text)),
    ...(base === undefined || !hasAgent ? {} : { repository_rules: habitsIfReadable(run, base, delivers ? { run: run.id, kind: contents.kind, promise, ...(prefixes === undefined ? {} : { prefixes }) } : undefined) }),
  };
}

function suggestedIfReadable(run: RunDir, base: string, text: string): Pick<Details, 'suggested_path'> {
  try {
    return { suggested_path: suggest(readProject(run).repository, base, text) };
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    return {};
  }
}

/** Um repositório que sumiu ou não abre não pode esconder o resto do `status`. */
function habitsIfReadable(run: RunDir, base: string, planned: Parameters<typeof toHabitsInfo>[1]): HabitsInfo {
  try {
    return toHabitsInfo(readHabits(readProject(run).repository, base), planned);
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    return { unreadable: true };
  }
}

function toRow(view: RunView): Row {
  const { run, title, state, problem } = view;
  const ticket = toTicketInfo(view);
  if (state === undefined) {
    return {
      id: run.id, title, state: 'failed', reason: 'unreadable', detail: problem ?? '',
      step: null, last_event_at: null, idle_seconds: null,
    };
  }
  return {
    id: run.id,
    title,
    state: state.status,
    ...(state.reason === undefined ? {} : { reason: state.reason }),
    ...(state.detail === undefined ? {} : { detail: state.detail }),
    // Terminada, a execução não tem passo atual: mostra o último que rodou.
    step: isTerminal(state.status) || isTerminal(state.current) ? (state.previous?.step ?? null) : state.current,
    last_event_at: state.lastAt,
    idle_seconds: Math.max(0, Math.round((Date.now() - Date.parse(state.lastAt)) / 1000)),
    ...(ticket === undefined ? {} : { ticket }),
    ...(state.status !== 'delivered' || state.delivery === undefined ? {} : { delivery: state.delivery }),
    ...(state.changes === undefined ? {} : { changes: toChanges(run, state) }),
    ...(state.kept !== true || state.status === 'running' || state.status === 'delivered' ? {} : { proven_before: run.proven }),
    ...toUsage(view),
    ...(state.resetsAt === undefined ? {} : { resets_at: state.resetsAt }),
  };
}

function toChanges(run: RunDir, state: RunState): Row['changes'] {
  const changes = state.changes!;
  if (changes.state === 'none') return changes;
  return { ...changes, path: changes.state === 'saved' ? run.changes : (listCopies(run).whole[0] ?? run.copy(workVersion(state))) };
}

/** As que esperam outra execução e têm um motivo que a pessoa precisa resolver: vêm junto das que esperam a pessoa. */
function stuckRuns(views: RunView[]): Set<string> {
  return new Set(views.flatMap((view) => {
    const { state } = view;
    if (state === undefined || !isAwaiting(state)) return [];
    return awaitedNow(view.run, readProject(view.run), state, views).waits_for.some(({ stuck }) => stuck !== null) ? [view.run.id] : [];
  }));
}

/** Primeiro as que esperam pela pessoa, ou um motivo dela, depois as que esperam outra execução, depois as outras; em cada grupo, da mais recente para a mais antiga. */
function byUrgency(stuck: ReadonlySet<string>): (a: Row, b: Row) => number {
  const group = (row: Row): number => (row.state === 'waiting' && row.reason !== 'dependency') || stuck.has(row.id) ? 0 : isAwaiting({ status: row.state, reason: row.reason }) ? 1 : 2;
  return (a, b) => group(a) - group(b) || (b.last_event_at ?? '').localeCompare(a.last_event_at ?? '');
}

export function printRuns(views: RunView[], json: boolean): void {
  const rows = views.map(toRow).sort(byUrgency(stuckRuns(views)));
  if (json) {
    console.log(JSON.stringify(rows, null, rows.length ? 2 : 0));
    return;
  }
  if (rows.length === 0) {
    console.log('nenhuma execução');
    return;
  }
  const cells = rows.map((row) => [row.id, stateText(row), oneLine(row.step ?? '-'), idleText(row), row.title]);
  const table = [['execução', 'estado', 'passo', 'último evento', 'ticket'], ...cells];
  const widths = table[0]!.map((_, column) => Math.max(...table.map((line) => line[column]!.length)));
  for (const line of table) console.log(line.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd());
  const warnings = rows.flatMap((row) => (row.ticket?.source_state === 'changed' ? [`aviso: ${row.id}: ${sourceWarning(row.ticket)}`] : []));
  const byRun = new Map(views.map((view) => [view.run.id, view]));
  const outdated = outdatedWarnings(rows.flatMap((row) => byRun.get(row.id) ?? []));
  if (warnings.length + outdated.length > 0) console.log(['', ...warnings, ...outdated].join('\n'));
}

const PENDING_NAMES: Record<PendingKind, string> = { question: 'pergunta', approval: 'aprovação', pause: 'limite', failure: 'falha', case: 'caso', review: 'avaliação' };

/** O que espera a pessoa, de todos os projetos. Só lê: uma execução que não pode ser lida vai para `unreadable`, e não esconde as outras. */
export function printPending(views: RunView[], json: boolean, boxed: boolean): void {
  const unreadable: Unreadable[] = [];
  const candidates: Candidate[] = [];
  for (const view of views) {
    const { run, state, flow, problem } = view;
    if (state === undefined || flow === undefined) {
      unreadable.push({ run: run.id, problem: problem ?? '' });
      continue;
    }
    try {
      // Quem espera outra execução não espera a pessoa: não entra na lista, e vem como uma linha comum.
      const row: Details = state.status === 'waiting' && !isAwaiting(state) ? toDetails(view) : toRow(view);
      const limits = runtimeIfThere(run)?.limits;
      candidates.push({
        id: run.id, repository: readProject(run).repository, state, title: view.title, flow, step: row.step,
        ...(row.options === undefined ? {} : { options: row.options }),
        ...(limits === undefined ? {} : { limits }),
      });
    } catch (error) {
      unreadable.push({ run: run.id, problem: (error as Error).message });
    }
  }
  const { items, examples } = pendingItems(candidates, Date.now());
  if (json) {
    console.log(JSON.stringify({ items, examples_unreviewed: examples, unreadable, boxed }, null, items.length ? 2 : 0));
    return;
  }
  console.log(items.length === 0 ? 'nada espera você' : items.length === 1 ? '1 item espera você' : `${items.length} itens esperam você`);
  for (const item of items) printPendingItem(item);
  if (examples > 0 || unreadable.length > 0) console.log('');
  if (examples > 0) console.log(examples === 1 ? '1 entrega de exemplo sem avaliação' : `${examples} entregas de exemplo sem avaliação`);
  for (const { run, problem } of unreadable) console.log(`aviso: não consegui ler ${run}: ${shorten(problem, 300)}; ela pode estar esperando você`);
}

function printPendingItem({ run, project, title, kind, text, options, releases, waiting_seconds: seconds }: PendingItem): void {
  console.log('');
  console.log(`${run}  ${PENDING_NAMES[kind]}  ${idleText({ idle_seconds: seconds })}  ${shorten(project, 300)}: ${shorten(title, 300)}`);
  console.log(`  ${shorten(text, 300)}`);
  if (options !== undefined && options.length > 0) console.log(`  respostas: ${options.map((option) => shorten(option, 300)).join(', ')}`);
  if (releases !== undefined) console.log('usd' in releases ? `  retomar libera mais US$ ${money(releases.usd)}` : `  retomar libera mais ${releases.minutes} min`);
  console.log(`  veja: ovenbird status ${run}`);
}

export function printRun(view: RunView, json: boolean): void {
  const awaited = view.state !== undefined && isAwaiting(view.state) && view.flow !== undefined ? awaitedNow(view.run, readProject(view.run), view.state) : undefined;
  const row = toDetails(view, awaited);
  if (json) {
    console.log(JSON.stringify(row, null, 2));
    return;
  }
  console.log(`execução: ${row.id}`);
  console.log(`ticket: ${row.title}`);
  console.log(`estado: ${stateText(row)}`);
  for (const line of awaited?.lines ?? []) console.log(line);
  if (row.queue !== undefined) console.log(`esperando: ${queueText(row.queue)}`);
  if (row.detail) for (const [i, line] of (row.reason === CHECKS_FAILING ? row.detail.split('\n') : [row.detail]).entries()) console.log(`${i === 0 ? 'detalhe: ' : '  '}${oneLine(line)}`);
  if (row.delivery) {
    for (const line of deliveryLines(row.id, readProject(view.run), view.state!, row.delivery)) console.log(line);
    for (const line of deliveryWarnings(row.id, readProject(view.run).repository, view.state!)) console.log(line);
  }
  console.log(`passo: ${oneLine(row.step ?? '-')}`);
  if (row.path) console.log(`caminho: ${pathText(view.state!)}`);
  console.log(`último evento: ${idleText(row)}`);
  if (row.log) console.log(`log do passo: ${row.log}`);
  if (row.resets_at) console.log(`o limite volta em: ${new Date(row.resets_at).toLocaleString('pt-BR')}`);
  if (row.usage) printUsage(row.usage, row.usage_incomplete === true);
  if (row.times) for (const line of timeLines(row.times, oneLine)) console.log(line);
  if (row.state === 'waiting' && row.reason !== undefined && !isAwaiting({ status: row.state, reason: row.reason })) console.log(`para continuar: ovenbird resume ${row.id}`);
  if (row.changes) console.log(changesText(row.changes));
  if (row.proven_before) console.log(`mudança que tinha passado na prova, antes do ajuste: ${row.proven_before}`);
  if (row.ticket) printTicket(row.ticket, [...(row.repository_rules === undefined ? [] : rulesText(view.run, row.repository_rules)), ...(row.suggested_path === undefined ? [] : [suggestionLine(row.suggested_path)])]);
  for (const id of row.screen_cases ?? []) {
    console.log(`aviso: ${oneLine(id)} é de tela, e ainda não há quem o execute: no fim, a execução vai perguntar se você o aceita sem prova`);
  }
  if (row.rules) for (const line of planRuleLines(row.rules)) console.log(line);
  if (row.proof) console.log(proofLines(row.proof, ticketCases(view.run, view.state!)).join('\n'));
  if (row.reviewer) console.log(reviewerLines(row.reviewer).join('\n'));
  if (row.unmet_rules) for (const line of ruleReportLines(row.unmet_rules, (text) => shorten(text, 300))) console.log(`- ${line}`);
  if (row.decisions) {
    console.log('decisões do agente:');
    for (const { step, text } of row.decisions) console.log(`- ${oneLine(step)}: ${oneLine(text)}`);
  }
  if (row.attempts) printAttempts(row);
  if (row.review) printReview(row.id, row.review);
  if (row.conversations) {
    console.log('vieram por uma conversa, com as palavras como o agente as registrou:');
    for (const { seq, command, said } of row.conversations) console.log(`  #${seq} ${oneLine(command)}: "${oneLine(said)}"`);
  }
  if (row.question === undefined || row.options === undefined) return;
  const { previous } = row;
  const summary = oneLine(previous?.summary ?? '') || '(sem resumo)';
  console.log('');
  console.log(`pergunta: ${oneLine(row.question)}`);
  console.log(`passo anterior: ${previous ? `${oneLine(previous.step)} (${oneLine(previous.verdict)}): ${summary}` : '(nenhum)'}`);
  if (row.halt?.text !== undefined) console.log(`motivo: ${row.halt.text}`);
  if (row.halt !== undefined) console.log(`já tentou: ${row.halt.tried.map(oneLine).join('; ')}`);
  console.log(`respostas possíveis: ${row.options.map(oneLine).join(', ')}`);
  console.log(`para responder: ovenbird answer ${row.id} <resposta> [texto]`);
  for (const verdict of row.ticket_changes ?? []) {
    console.log(`para mudar o ticket: edite ${oneLine(row.ticket!.source)} e rode ovenbird answer ${row.id} ${shellWord(verdict)}`);
  }
}

/** O que a comparação com o que foi provado diz, numa linha. */
export function comparedText(compared: Compared): string {
  if ('problem' in compared) return `comparação: não deu para comparar: ${oneLine(compared.problem)}`;
  const { files, dropped = [] } = compared;
  const some = (list: string[]): string => upTo(list.map((file) => oneLine(file)), 10);
  if (files.length === 0 && dropped.length === 0) return 'comparação: igual ao que foi provado';
  if (files.length === 0) return `comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em ${some(dropped)}`;
  const head = isAdjusted(compared) ? `comparação: difere do que foi provado: ${some(files)}` : `comparação: só a documentação difere do que foi provado: ${some(files)}`;
  return dropped.length === 0 ? head : `${head}; o squash ficou sem uma mudança da entrega em ${some(dropped)}`;
}

function printReview(id: string, { state, number, text, items, compared }: ReviewInfo): void {
  const adjusted = isAdjusted(compared) ? ' com ajuste' : '';
  const now = {
    unreviewed: 'não avaliada', accepted: `aceita${adjusted} (#${number})`, defective: `aceita${adjusted} (#${number}), com defeito depois`, refused: `recusada (#${number}): ${oneLine(text)}`,
  };
  console.log(`avaliação: ${now[state]}`);
  if (compared !== undefined) console.log(comparedText(compared));
  if (state === 'unreviewed') console.log(`para avaliar: ovenbird review ${id} aceitaria, ou recusaria <motivo>`);
  if (items.length > 0) console.log('itens:');
  for (const { item, kind, text, case: ending } of items) console.log(`  ${itemText({ seq: item, kind, text })}; ${endingText(ending)}`);
  for (const { item, case: ending } of items) if (ending === null) console.log(missingCase(id, item));
}

function endingText(ending: CaseRecord | null): string {
  if (ending === null) return 'sem caso ainda';
  return 'none' in ending ? `fica sem caso: ${oneLine(ending.none)}` : `caso: ${oneLine(ending.file)}`;
}

/** As medidas dos projetos escolhidos. `all` serve para saber quando um nome sozinho não diz qual é o projeto. `overall` é a sequência geral, quando ela deve aparecer. */
export function printStats(all: Stats[], chosen: Stats[], overall: Overall | null, unreadable: Unreadable[], json: boolean): void {
  if (json) {
    const shown = overall === null ? null : { streak: overall.streak, target: TARGET, held_by: overall.held_by, projects: overall.projects };
    console.log(JSON.stringify({ overall: shown, projects: chosen, unreadable }, null, 2));
    return;
  }
  if (chosen.length === 0 && unreadable.length === 0) console.log('nenhuma execução');
  if (overall !== null) {
    printOverall(overall);
    console.log('');
  }
  chosen.forEach((stats, i) => {
    if (i > 0) console.log('');
    const shared = all.filter(({ project }) => project === stats.project).length > 1;
    console.log(`projeto: ${oneLine(stats.project)}${shared ? ` (${oneLine(stats.repository)})` : ''}`);
    printStreak(stats);
    console.log(`entregas: ${deliveriesText(stats)}`);
    const { unreviewed } = stats.deliveries;
    const { cases, checks, deliveries } = stats.unproven;
    const total = stats.deliveries.accepted + stats.deliveries.adjusted + stats.deliveries.defective + stats.deliveries.refused + unreviewed.length;
    if (cases + checks > 0) console.log(`aceitos sem prova: ${cases + checks} em ${deliveries} das ${total} entregas`);
    if (stats.defects > 0) console.log(`defeitos depois do aceite: ${stats.defects}`);
    printStops(stats.stops);
    if (stats.deliveries.uncompared.length > 0) console.log(`aceitas sem comparação: ${upTo(stats.deliveries.uncompared, 10)}`);
    if (unreviewed.length > 0) console.log(`sem avaliação: ${upTo(unreviewed, 10)}`);
    if (stats.open_items.length > 0) console.log('sem caso:');
    for (const { run, item, kind, text } of stats.open_items) console.log(`  ${run} ${itemText({ seq: item, kind, text })}`);
  });
  printUnreadable(unreadable);
}

function printStops({ last, before }: Stats['stops']): void {
  if (last.runs === 0) {
    console.log('paradas para perguntar: nenhuma execução ainda');
    return;
  }
  const older = before.runs === 0 ? '' : `; ${before.stopped} ${before.runs === 1 ? 'da anterior' : `das ${before.runs} anteriores`}`;
  console.log(`paradas para perguntar: ${last.stopped} ${last.runs === 1 ? 'da última execução' : `das últimas ${last.runs} execuções`}${older}`);
  for (const [key, count] of Object.entries(last.reasons)) console.log(`  ${reasonText(key)}: ${count}`);
}

const PAUSE_TEXTS: Record<Pause, string> = {
  cost_limit: 'limite de gasto', time_limit: 'limite de tempo', usage_limit: 'limite de uso do plano', paid_credits: 'crédito pago em uso',
  free_limit: 'cota gratuita do opencode',
};
const STEP_TEXTS: Record<string, string> = { repeated: 'mesma falha repetida', exhausted: 'tentativas esgotadas', [FLOW_START]: 'começo do fluxo' };

/** Um motivo com nome, ou `<passo>: <veredito>`. */
function reasonText(key: string): string {
  const named = own<string>({ ...STOP_REASONS, ...PAUSE_TEXTS }, key);
  if (named !== undefined) return named;
  const [, step = '', verdict = ''] = /^(.*): (.*)$/s.exec(key) ?? [];
  return `${oneLine(step)}: ${own(STEP_TEXTS, verdict) ?? oneLine(verdict)}`;
}

/** Uma execução ilegível pode ser uma recusa, e a sequência não a viu. */
export function printUnreadable(unreadable: Unreadable[]): void {
  for (const one of unreadable) console.log(unreadableText(one));
}

export function unreadableText({ run, problem }: Unreadable): string {
  return `aviso: não consegui ler ${run}: ${oneLine(problem)}; se ela era deste projeto, a sequência pode ser menor`;
}

export function printStreak({ streak, held_by: held }: Stats): void {
  console.log(`sequência: ${streak} de ${TARGET}${heldText(held)}`);
}

export function printOverall({ streak, held_by: held }: Overall): void {
  console.log(`sequência geral: ${streak} de ${TARGET}${heldText(held)}`);
}

function heldText(held: Stats['held_by']): string {
  if (held === null) return '';
  if (held.adjusted === true) return `, desde ${held.run}, aceita com ajuste`;
  return held.item === undefined ? `, até avaliar ${held.run}` : `, até registrar o caso de ${held.run} #${held.item}`;
}

function deliveriesText({ deliveries: { accepted, adjusted, defective, refused, unreviewed } }: Stats): string {
  const parts = [
    [accepted, 'aceita', 'aceitas'],
    [adjusted, 'aceita com ajuste', 'aceitas com ajuste'],
    [defective, 'com defeito', 'com defeito'],
    [refused, 'recusada', 'recusadas'],
    [unreviewed.length, 'não avaliada', 'não avaliadas'],
  ] as const;
  const total = parts.reduce((sum, [count]) => sum + count, 0);
  if (total === 0) return 'nenhuma';
  return `${total} (${parts.filter(([count]) => count > 0).map(([count, one, many]) => `${count} ${count === 1 ? one : many}`).join(', ')})`;
}

function upTo(items: string[], limit: number): string {
  return `${items.slice(0, limit).join(', ')}${items.length > limit ? ` e mais ${items.length - limit}` : ''}`;
}

function printAttempts({ id, reason, attempts = [] }: Details): void {
  console.log('');
  console.log(`tentativas: ${attempts.length}`);
  attempts.forEach(({ check, ...work }, i) => console.log(`${i + 1}. ${triedText(work)}${check === undefined ? '' : `; ${triedText(check)}`}`));
  console.log('antes de continuar: a premissa do ticket ou o desenho da solução pode estar errado?');
  if (reason === undefined) return;
  console.log(`se estiver: ovenbird cancel ${id}, ajuste o ticket e rode de novo; o que foi feito, se houve algo, fica em changes.patch`);
}

function triedText({ step, verdict, failure, summary }: Tried): string {
  const parts = [oneLine(step), verdict === null ? 'interrompido' : `${oneLine(verdict)}${failure === undefined ? '' : ` (${oneLine(failure)})`}`, summary];
  return parts.filter((part) => part !== '').join(': ');
}

function printUsage({ usd, seconds, limits, role, model }: UsageInfo, incomplete: boolean): void {
  const atLeast = incomplete ? 'ao menos ' : '';
  const running = role === undefined ? '' : ', sem contar o passo em andamento';
  console.log(`gasto dos agentes: ${atLeast}US$ ${money(usd)}${limits === undefined ? '' : ` de ${money(limits.usd)}`}, estimado a preço de API${running}`);
  console.log(`tempo dos agentes: ${atLeast}${(seconds / 60).toFixed(1).replace('.', ',')}${limits === undefined ? '' : ` de ${limits.minutes}`} min`);
  if (role !== undefined) console.log(`agente em andamento: ${role}${model === undefined ? '' : `, com ${model}`}`);
}

function changesText({ state, path, detail }: NonNullable<Row['changes']>): string {
  if (state === 'none') return 'mudança: nenhuma';
  if (state === 'saved') return `mudança: ${path}`;
  return `mudança: não foi salva (${oneLine(detail ?? '')}); o trabalho continua em ${path}`;
}

function rulesText(run: RunDir, info: HabitsInfo): string[] {
  const unused = 'unreadable' in info ? undefined : info.pull_request?.unused_template;
  return [...habitsLines(info, readProject(run).repository), ...(unused === undefined ? [] : [templateWarning(unused)])];
}

/** `rules` é o jeito do repositório: ele vem junto do que a entrega promete, que o segue. */
function printTicket(ticket: TicketInfo, rules: readonly string[]): void {
  const { version, approved, path, approved_path: before, problem, kind, criteria = [], cases = [], names = [], delivery } = ticket;
  console.log(`versão do ticket: ${version} (${approved ? 'aprovada' : 'espera aprovação'}): ${path}`);
  if (before !== undefined) console.log(`última versão aprovada: ${before}`);
  if (problem !== undefined) console.log(`aviso: ${problem}`);
  for (const error of ticket.errors ?? []) console.log(`não passa mais na conferência: ${oneLine(error)}`);
  const warning = sourceWarning(ticket);
  if (warning !== undefined) console.log(`aviso: ${warning}`);
  if (kind === undefined) return;
  console.log(`tipo: ${kind}`);
  if (ticket.problem_text !== undefined) console.log(`problema: ${indented(ticket.problem_text, 2)}`);
  if (ticket.scope !== undefined) {
    console.log(`arquivos previstos: ${ticket.scope.files.map(oneLine).join(', ') || 'nenhum'}`);
    console.log(`risco que o ticket declara: ${ticket.scope.risk.map((risk) => RISK_NAMES[risk]).join(', ') || 'nenhum'}`);
  }
  for (const line of dependencyLines(ticket.after ?? [])) console.log(line);
  for (const line of ticket.pending_names ?? []) console.log(line);
  if (ticket.other_sections !== undefined) console.log(`também vai aos agentes, e está só no arquivo: ${ticket.other_sections.map(oneLine).join(', ')}`);
  if (delivery !== undefined) {
    console.log(`o que você vai receber: ${indented(delivery.title, 2)}`);
    console.log(`o que muda para quem usa: ${indented(delivery.changes, 2)}`);
    console.log(`como conferir à mão: ${indented(delivery.check, 2)}`);
  }
  for (const line of rules) console.log(line);
  for (const { id, text } of criteria) {
    console.log('');
    console.log(`critério ${id}: ${indented(text, 2)}`);
    for (const item of cases.filter(({ criterion }) => criterion === id)) printCase(item, ticket);
  }
  if (names.length === 0) return;
  console.log('');
  console.log('nomes que o ticket define:');
  for (const { name, text } of names) console.log(`  ${oneLine(name)}: ${indented(text, 4)}`);
}

function sourceWarning({ version, approved, source, source_state: state }: TicketInfo): string | undefined {
  const kept = `a execução segue com a versão ${version}${approved ? ', já aprovada' : ', que está em aprovação'}`;
  if (state === 'changed') return `o ticket mudou em ${oneLine(source)}; ${kept}`;
  if (state === 'missing') return `não encontrei o original do ticket em ${oneLine(source)}; ${kept}`;
  return undefined;
}

function printCase(item: Case, { names = [], found = {} }: TicketInfo): void {
  const uses = item.uses.map((name) => {
    const where = names.some((defined) => defined.name === name) ? 'definido no ticket' : own(found, name);
    return `${oneLine(name)}${where === undefined ? '' : ` (${oneLine(where)})`}`;
  });
  console.log(`  ${oneLine(item.id)} (${item.level})`);
  console.log(`    ação: ${indented(item.action, 6)}`);
  console.log(`    esperado: ${indented(item.expected, 6)}`);
  console.log(`    usa: ${uses.length === 0 ? 'nada interno' : uses.join(', ')}`);
  if (item.old_code !== undefined) console.log('    código antigo: precisa falhar');
}

/** Texto de várias linhas, com as seguintes recuadas. Cada linha é limpa por conta própria. */
function indented(text: string, spaces: number): string {
  const [first = '', ...rest] = text.split('\n');
  const lines = rest.map((line) => ' '.repeat(spaces + /^\s*/.exec(line)![0].replaceAll('\t', '    ').length) + oneLine(line));
  return [oneLine(first), ...lines.map((line) => line.trimEnd())].join('\n');
}

function stateText(row: Row): string {
  return row.reason === undefined ? row.state : `${row.state} (${row.reason})`;
}

function idleText({ idle_seconds: seconds }: Pick<Row, 'idle_seconds'>): string {
  if (seconds === null) return '-';
  if (seconds < 60) return `há ${seconds} s`;
  if (seconds < 3600) return `há ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `há ${Math.floor(seconds / 3600)} h`;
  const days = Math.floor(seconds / 86400);
  return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
}
