import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import {
  type AgentOutcome, agentArgs, type Finished, PROBE_PROMPT, probeArgs, readOutcome, runClaude, type Worker,
} from './claude.ts';
import type { AgentStep, Flow } from './flow.ts';
import type { EventBody, Journal, Pause, Usage } from './journal.ts';
import { findProgram } from './preflight.ts';
import { writePrompt } from './prompt.ts';
import { balance, rolesInUse, type RuntimePlan } from './runtime.ts';
import { programBox, writeBoxFiles } from './sandbox.ts';
import type { Action, RunState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Ticket } from './ticket.ts';
import { clean, type Copy, lockedPaths, snapshot } from './worktree.ts';

export type AgentWork = {
  run: RunDir;
  flow: Flow;
  journal: Journal;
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
  const left = balance(runtime, state);
  writeBoxFiles(run.box);
  fs.mkdirSync(run.sessions, { recursive: true });
  let probes: Usage | undefined;
  if (!state.probed) {
    const { outcome, usage } = await probeModels(work, left);
    if (outcome.kind === 'cancelled') return usage;
    if (outcome.kind !== 'verdict') {
      recordStop(journal, action.step, outcome.kind === 'failed' ? { ...outcome, reason: 'agent_unavailable' } : outcome, usage);
      return undefined;
    }
    probes = usage;
    left.usd = Math.max(0, Number((left.usd - usage.usd).toFixed(4)));
    left.seconds = Math.max(0, left.seconds - usage.seconds);
  }
  clean(copy);
  const tree = snapshot(copy);
  const session = randomUUID();
  const { seq } = journal.append({
    type: 'step_started', step: action.step, visit: action.visit, interrupted: action.interrupted, session, tree, ...withUsage(probes),
  });
  const finished = await runClaude({
    box: programBox({
      boxDir: run.box, program: findProgram()!, login: runtime.login!, sessions: run.sessions,
      work: { dir: copy.dir, locked: lockedPaths(copy) }, writable: worker === 'implementer',
    }),
    args: agentArgs({ worker, model, effort, usd: left.usd, session, resume: false }),
    prompt: writePrompt({
      worker, ticket: work.ticket, found: work.approved.found, answers: state.answers, ...(state.plan === undefined ? {} : { plan: state.plan }),
    }),
    streamPath: run.stream(seq, action.step),
    logPath: run.log(seq, action.step),
    lockPath: run.lock,
    cwd: run.dir,
    seconds: left.seconds,
    isCancelled: () => fs.existsSync(run.cancel),
    check: () => undefined,
  });
  const usage = measure(finished, 0);
  const outcome = readOutcome(finished, worker);
  if (outcome.kind === 'cancelled') return usage;
  if (outcome.kind === 'verdict') recordVerdict(work, state, action.step, outcome, usage);
  else recordStop(journal, action.step, outcome, usage);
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
async function probeModels({ run, flow, runtime }: AgentWork, left: { usd: number; seconds: number }): Promise<{ outcome: AgentOutcome; usage: Usage }> {
  const total: Usage = { usd: 0, seconds: 0, models: [] };
  let outcome: AgentOutcome = { kind: 'verdict', verdict: 'available', summary: '' };
  for (const model of new Set(rolesInUse(flow).map((role) => runtime.roles[role]!.model))) {
    const finished = await runClaude({
      box: programBox({ boxDir: run.box, program: findProgram()!, login: runtime.login!, sessions: run.sessions }),
      args: probeArgs(model, left.usd - total.usd),
      prompt: PROBE_PROMPT,
      streamPath: run.probe(model, 'jsonl'),
      logPath: run.probe(model, 'log'),
      lockPath: run.lock,
      cwd: run.dir,
      seconds: left.seconds - total.seconds,
      isCancelled: () => fs.existsSync(run.cancel),
      check: () => undefined,
    });
    const usage = measure(finished, 0);
    total.usd = Number((total.usd + (usage?.usd ?? 0)).toFixed(6));
    total.seconds += Math.round(finished.seconds);
    total.models.push(...finished.stream.models);
    outcome = readOutcome(finished);
    if (outcome.kind === 'verdict') continue;
    if (outcome.kind === 'failed') outcome = { ...outcome, detail: `o modelo ${model} não respondeu ao pedido mínimo: ${outcome.detail}` };
    break;
  }
  return { outcome, usage: total };
}

function recordVerdict({ journal }: AgentWork, state: RunState, step: string, outcome: AgentOutcome & { kind: 'verdict' }, usage?: Usage): void {
  const { verdict, summary, failure, plan } = outcome;
  journal.append({
    type: 'step_finished', step, verdict, summary,
    ...(failure === undefined ? {} : { failure }),
    ...(plan === undefined ? {} : { data: { plan: { revision: (state.plan?.revision ?? 0) + 1, ...plan } } }),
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
  return { usd: Number(usd.toFixed(6)), seconds: Math.round(seconds), models: stream.models, session_usd: total };
}
