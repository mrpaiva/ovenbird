import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { type AgentOutcome, agentArgs, type Finished, readOutcome, runClaude, type Worker } from './claude.ts';
import type { AgentStep, Flow } from './flow.ts';
import type { Journal, Usage } from './journal.ts';
import { findProgram } from './preflight.ts';
import { writePrompt } from './prompt.ts';
import { balance, type RuntimePlan } from './runtime.ts';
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

/** Roda um passo `agent` e grava o resultado. */
export async function runAgent(work: AgentWork, state: RunState, step: AgentStep, action: Action & { do: 'run' }): Promise<void> {
  const { run, journal, runtime, copy } = work;
  const worker = step.role as Worker;
  const { model, effort } = runtime.roles[worker]!;
  const left = balance(runtime, state);
  clean(copy);
  const tree = snapshot(copy);
  const session = randomUUID();
  const { seq } = journal.append({
    type: 'step_started', step: action.step, visit: action.visit, interrupted: action.interrupted, session, tree,
  });
  writeBoxFiles(run.box);
  fs.mkdirSync(run.sessions, { recursive: true });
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
  if (outcome.kind === 'verdict') recordVerdict(work, state, action.step, outcome, usage);
  else if (outcome.kind === 'paused') {
    const { kind: _, ...pause } = outcome;
    journal.append({ type: 'paused', step: action.step, ...pause, ...withUsage(usage) });
  } else if (outcome.kind === 'failed') {
    journal.append({ type: 'failed', step: action.step, reason: outcome.reason, detail: outcome.detail, ...withUsage(usage) });
  }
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
