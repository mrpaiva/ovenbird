import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  type AgentOutcome, agentArgs, type Finished, hasSession, PROBE_PROMPT, probeArgs, readOutcome, readStream, runClaude, type Worker,
} from './claude.ts';
import { serveCommands } from './commands.ts';
import { oneLine } from './errors.ts';
import type { AgentStep, Flow, Project } from './flow.ts';
import type { EventBody, Journal, Pause, Usage } from './journal.ts';
import { findProgram } from './preflight.ts';
import { writeContinue, writePrompt } from './prompt.ts';
import { BrokenRoles, type Instructions, readInstructions } from './roles.ts';
import { balance, grantedLimits, rolesInUse, type RuntimePlan } from './runtime.ts';
import { commandBox, programBox, writeBoxFiles } from './sandbox.ts';
import { type Action, FORBIDDEN_NOTES, type RunState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Ticket } from './ticket.ts';
import { baseTree, BrokenCopy, clean, type Copy, diffSummary, ignoredFiles, lockedPaths, onCopy, readDiff, snapshot, undoProtected } from './worktree.ts';

export type AgentWork = {
  run: RunDir;
  flow: Flow;
  journal: Journal;
  project: Project;
  runtime: RuntimePlan;
  copy: Copy;
  ticket: string;
  approved: Ticket & { found: Record<string, string> };
};

/**
 * Roda um passo `agent` e grava o resultado. Se foi cancelado, não grava nada e devolve o gasto,
 * para quem encerra a execução.
 */
export async function runAgent(work: AgentWork, state: RunState, step: AgentStep, action: Action & { do: 'run' }): Promise<Usage | undefined> {
  const { run, journal, runtime, copy } = work;
  const worker = step.role as Worker;
  const { model, effort } = runtime.roles[worker]!;
  const session = action.interrupted ? state.session : undefined;
  const counted = session === undefined ? 0 : (state.sessions.get(session) ?? 0);

  let { rejected } = state;
  if (session !== undefined) {
    const stream = { ...readStream(run.stream(state.startedSeq!, action.step)), overage: false };
    const answered = readOutcome({ stream, seconds: 0, problem: '' }, worker);
    // Uma resposta recusada também pode ter ficado só no disco. E a recusa anterior já não vale, se o agente voltou a falar.
    if (answered.kind === 'failed' && answered.reason === 'invalid_verdict') rejected ??= answered.detail;
    else if (stream.models.length === 0) rejected ??= state.untold;
    // Um condutor pode ter morrido depois de o programa responder: a resposta já foi paga, e está no disco.
    if (state.unread && answered.kind === 'verdict') {
      const file = fs.statSync(run.stream(state.startedSeq!, action.step));
      const seconds = state.open ? Math.max(0, (file.mtimeMs - Date.parse(state.startedAt!)) / 1000) : 0;
      const usage = measure({ stream, seconds, problem: '' }, counted);
      // Um trecho já contado não pode somar os ciclos de novo.
      if (usage !== undefined && !state.open) usage.cycles = 0;
      conclude(work, state, action.step, worker, session, answered, usage, state.tree!);
      return undefined;
    }
  }

  let instructions: Instructions;
  try {
    instructions = readInstructions(run.roles, worker);
  } catch (error) {
    if (!(error instanceof BrokenRoles)) throw error;
    recordStop(journal, action.step, { kind: 'failed', reason: 'roles_broken', detail: error.message.replaceAll('\n', '; ') }, undefined);
    return undefined;
  }
  const left = balance(runtime, state);
  let spentOut = limitReached(runtime, state, left);
  if (spentOut !== undefined) {
    recordStop(journal, action.step, spentOut, undefined);
    return undefined;
  }
  writeBoxFiles(run.box);
  fs.mkdirSync(run.sessions, { recursive: true });
  let probes: Usage | undefined;
  if (!state.probed) {
    const { outcome, usage } = await probeModels(work, action.step, state, left);
    if (outcome.kind === 'cancelled') return usage;
    if (outcome.kind !== 'verdict') {
      recordStop(journal, action.step, outcome.kind === 'failed' ? { ...outcome, reason: 'agent_unavailable' } : outcome, usage);
      return undefined;
    }
    probes = usage;
    left.usd = Math.max(0, Number((left.usd - usage.usd).toFixed(4)));
    left.seconds = Math.max(0, left.seconds - usage.seconds);
    spentOut = limitReached(runtime, state, left);
    if (spentOut !== undefined) {
      recordStop(journal, action.step, spentOut, usage);
      return undefined;
    }
  }
  // Uma visita retomada continua com a árvore do começo dela: é contra essa que "não mudou nada" é medido.
  const tree = (action.interrupted ? state.tree : undefined) ?? onCopy(() => {
    clean(copy);
    return snapshot(copy);
  });
  const mounted = { dir: copy.dir, locked: worker === 'implementer' ? onCopy(() => lockedPaths(copy)) : [] };
  const socket = path.join(run.box, 'run.sock');
  const box = openProgram(work, { work: mounted, ...(worker === 'implementer' ? { writable: true, socket } : {}) });
  if (typeof box === 'string') {
    recordStop(journal, action.step, { kind: 'failed', reason: 'agent_broken', detail: box }, probes);
    return undefined;
  }
  const resume = session !== undefined && hasSession(run.sessions, session);
  const id = resume ? session : randomUUID();
  const prompt = resume ? writeContinue(instructions, rejected) : writePrompt(instructions, {
    lost: action.interrupted,
    worker, ticket: work.ticket, found: work.approved.found, protects: work.project.protected ?? [], answers: state.answers, decisions: state.decisions,
    ...(rejected === undefined ? {} : { rejected }),
    ...(state.plan === undefined ? {} : { plan: state.plan }),
    ...(state.lastWork === undefined ? {} : { lastWork: state.lastWork }),
    ...onCopy(() => (worker === 'planner' && tree !== baseTree(copy) ? { diff: describeDiff(copy, tree) } : {})),
  });
  const { seq } = journal.append({
    type: 'step_started', step: action.step, visit: action.visit, interrupted: action.interrupted, session: id, tree, ...withUsage(probes),
  });
  const { readonly = {}, tools = [] } = work.project;
  const commands = worker === 'implementer'
    ? await serveCommands({
        socketPath: socket, logPath: run.commandsLog(seq, action.step), lockPath: run.lock,
        box: () => commandBox({ boxDir: run.box, work: mounted, readonly, tools }),
      })
    : undefined;
  const finished = await runClaude({
    box,
    args: agentArgs({ worker, model, effort, usd: left.usd, session: id, resume }),
    prompt,
    streamPath: run.stream(seq, action.step),
    logPath: run.log(seq, action.step),
    lockPath: run.lock,
    cwd: run.dir,
    seconds: left.seconds,
    isCancelled: () => fs.existsSync(run.cancel),
    worker,
  }).finally(() => commands?.close());
  const usage = measure(finished, resume ? counted : 0);
  const outcome = readOutcome(finished, worker);
  if (outcome.kind === 'cancelled') return usage;
  if (outcome.kind === 'verdict') conclude(work, state, action.step, worker, id, outcome, usage, tree);
  else recordStop(journal, action.step, outcome, usage);
  return undefined;
}

/** A caixa do programa, ou por que ela não pode ser montada: o programa ou a pasta do login podem ter sumido desde o `run`. */
function openProgram({ run, runtime }: AgentWork, extra: Partial<Parameters<typeof programBox>[0]> = {}): string[] | string {
  const program = findProgram();
  if (program === undefined) return 'o programa claude não está mais no PATH';
  try {
    return programBox({ boxDir: run.box, program, login: runtime.login!, sessions: run.sessions, ...extra });
  } catch (error) {
    return `não consegui ler a pasta do login: ${(error as Error).message}`;
  }
}

/** Sem saldo, o passo nem começa: a visita e a conversa ficam para depois do `resume`. */
function limitReached(runtime: RuntimePlan, state: RunState, left: { usd: number; seconds: number }): Halted | undefined {
  const { usd, minutes } = grantedLimits(runtime, state);
  if (left.usd <= 0) {
    return { kind: 'paused', reason: 'cost_limit', detail: `os agentes já gastaram o limite de US$ ${usd}` };
  }
  if (left.seconds <= 0) {
    return { kind: 'paused', reason: 'time_limit', detail: `os agentes já usaram o limite de ${minutes} minutos` };
  }
  return undefined;
}

type Halted = { kind: 'paused'; reason: Pause; detail: string; resets_at?: string } | { kind: 'failed'; reason: string; detail: string };

function recordStop(journal: Journal, step: string, { kind, ...rest }: Halted, usage: Usage | undefined): void {
  journal.append({ type: kind, step, ...rest, ...withUsage(usage) } as EventBody);
}

/**
 * Antes do primeiro agente, pergunta a cada modelo do fluxo se ele responde: um nome errado no implementador
 * precisa aparecer antes de o planejador gastar. Para no primeiro que não responde.
 */
async function probeModels(work: AgentWork, step: string, state: RunState, left: { usd: number; seconds: number }): Promise<{ outcome: AgentOutcome; usage: Usage }> {
  const { run, flow, journal, runtime } = work;
  const total: Usage = { usd: 0, seconds: 0, models: [] };
  let outcome: AgentOutcome = { kind: 'verdict', verdict: 'available', summary: '' };
  const models = [...new Set(rolesInUse(flow).map((role) => runtime.roles[role]!.model))];
  journal.append({ type: 'probing', step, models });
  for (const model of models) {
    const rest = { usd: Number((left.usd - total.usd).toFixed(4)), seconds: left.seconds - total.seconds };
    const spentOut = limitReached(runtime, state, rest);
    if (spentOut !== undefined) return { outcome: spentOut as AgentOutcome, usage: total };
    const box = openProgram(work);
    if (typeof box === 'string') return { outcome: { kind: 'failed', reason: 'agent_broken', detail: box }, usage: total };
    const finished = await runClaude({
      box,
      args: probeArgs(model, rest.usd),
      prompt: PROBE_PROMPT,
      streamPath: run.probe(model, 'jsonl'),
      logPath: run.probe(model, 'log'),
      lockPath: run.lock,
      cwd: run.dir,
      seconds: rest.seconds,
      isCancelled: () => fs.existsSync(run.cancel),
    });
    const usage = measure(finished, 0);
    if (usage === undefined) total.incomplete = true;
    total.usd = Number((total.usd + (usage?.usd ?? 0)).toFixed(6));
    total.seconds = Number((total.seconds + finished.seconds).toFixed(1));
    total.models.push(...finished.stream.models);
    outcome = readOutcome(finished);
    if (outcome.kind === 'verdict') continue;
    if (outcome.kind === 'failed') outcome = { ...outcome, detail: `o modelo ${model} não respondeu ao pedido mínimo: ${outcome.detail}` };
    break;
  }
  return { outcome, usage: total };
}

const MAX_LISTED = 20;

/** Confere o que ficou na cópia, porque o relato do agente não prova nada. Desfaz o proibido e, se houve algum, o veredito vira `blocked`. */
function inspect(copy: Copy, notePath: string, session: string, outcome: AgentOutcome & { kind: 'verdict' }, before: string): AgentOutcome & { kind: 'verdict' } {
  const found = readNote(notePath, session);
  const note = (more: Partial<Forbidden>): void => {
    for (const key of ['planted', 'undone'] as const) found[key] = [...new Set([...found[key], ...(more[key] ?? [])])].sort();
    writeNote(notePath, found);
  };
  clean(copy, (planted) => note({ planted }));
  undoProtected(copy, (undone) => note({ undone }));
  const { planted, undone } = found;
  const ignored = ignoredFiles(copy);
  const notes = [outcome.summary];
  if (undone.length > 0) notes.push(`${FORBIDDEN_NOTES.undone}: ${undone.map(oneLine).join(', ')}`);
  if (planted.length > 0) notes.push(`${FORBIDDEN_NOTES.planted}: ${planted.map(oneLine).join(', ')}`);
  if (ignored.length > 0) {
    const more = ignored.length > MAX_LISTED ? ` e mais ${ignored.length - MAX_LISTED}` : '';
    notes.push(`o git ignora estes arquivos, que ficam fora da mudança: ${ignored.slice(0, MAX_LISTED).map(oneLine).join(', ')}${more}`);
  }
  const summary = notes.filter((note) => note !== '').join('\n');
  if (undone.length === 0 && planted.length === 0) {
    // "Terminei" sem ter mudado nada desde o começo da visita não é ter terminado.
    const idle = outcome.verdict === 'done' && snapshot(copy) === before;
    return { ...outcome, summary, ...(idle ? { verdict: 'no_change' } : {}) };
  }
  const { decisions } = outcome;
  return {
    kind: 'verdict', verdict: 'blocked', failure: undone.length > 0 ? 'protected_files' : 'nested_git', summary,
    ...(decisions === undefined ? {} : { decisions }),
  };
}

/** O que uma conversa deixou de proibido na cópia. */
type Forbidden = { session: string; planted: string[]; undone: string[] };

function readNote(file: string, session: string): Forbidden {
  const note = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Forbidden) : undefined;
  return note?.session === session ? note : { session, planted: [], undone: [] };
}

/** Grava inteira ou não grava: uma nota pela metade impediria a conferência de recomeçar. */
function writeNote(file: string, note: Forbidden): void {
  const draft = `${file}.new`;
  fs.writeFileSync(draft, JSON.stringify(note), { flush: true });
  fs.renameSync(draft, file);
}

/** Passando disso, o planejador recebe só a lista do que mudou. */
export const MAX_DIFF_BYTES = 100 * 1024;

function describeDiff(copy: Copy, tree: string): { text: string; cut: boolean } {
  const text = readDiff(copy, tree, MAX_DIFF_BYTES);
  return text === undefined ? { text: diffSummary(copy, tree), cut: true } : { text, cut: false };
}

/** Grava o veredito de uma visita, depois de conferir a cópia. `tree` é a árvore do começo dela. */
function conclude(
  { run, journal, copy }: AgentWork, state: RunState, step: string, worker: Worker, session: string, answered: AgentOutcome & { kind: 'verdict' }, usage: Usage | undefined, tree: string,
): void {
  let checked = answered;
  try {
    if (worker === 'implementer') checked = onCopy(() => inspect(copy, run.forbidden, session, answered, tree));
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    recordStop(journal, step, { kind: 'failed', reason: 'copy_broken', detail: error.message }, usage);
    return;
  }
  const { verdict, summary, failure, plan, stop, decisions } = checked;
  if (plan !== undefined && state.plan !== undefined && plan.reason.trim() === '') {
    recordStop(journal, step, { kind: 'failed', reason: 'invalid_verdict', detail: 'o plano revisado não diz por que mudou (reason)' }, usage);
    return;
  }
  const data = {
    ...(plan === undefined ? {} : { plan: { revision: (state.plan?.revision ?? 0) + 1, ...plan } }),
    ...(stop === undefined ? {} : { stop }),
    ...(decisions === undefined ? {} : { decisions }),
  };
  journal.append({
    type: 'step_finished', step, verdict, summary,
    ...(failure === undefined ? {} : { failure }),
    ...(Object.keys(data).length === 0 ? {} : { data }),
    ...withUsage(usage),
  });
}

function withUsage(usage: Usage | undefined): { usage?: Usage } {
  return usage === undefined ? {} : { usage };
}

/** O gasto deste trecho, ou `undefined` se o programa morreu sem dizer. `counted` é o que já foi somado desta conversa. */
function measure({ stream, seconds }: Finished, counted: number): Usage | undefined {
  const total = stream.result?.total_cost_usd;
  if (total === undefined) return undefined;
  // Depois de uma morte à força o programa recomeça a conta do zero, e o total fica menor que o já contado.
  const usd = total >= counted ? total - counted : total;
  return { usd: Number(usd.toFixed(6)), seconds: Number(seconds.toFixed(1)), models: stream.models, session_usd: total, cycles: stream.cycles };
}
