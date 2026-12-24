import fs from 'node:fs';
import { Journal } from './journal.ts';
import { own } from './flow.ts';
import { runScript } from './runner.ts';
import { computeState, nextAction, type RunState } from './state.ts';
import { readFlow, readProject, type RunDir, runDir } from './store.ts';

/** Descritor da trava, recebido já preso de quem iniciou o condutor. */
const LOCK_FD = 3;

async function conduct(run: RunDir, journal: Journal): Promise<void> {
  const flow = readFlow(run);
  const project = readProject(run);
  const ticket = fs.readFileSync(run.ticket, 'utf8');

  for (;;) {
    const state = computeState(flow, journal.events);
    if (state.status !== 'running') return;
    const action = nextAction(flow, state);

    if (action.do === 'end') {
      journal.append({ type: 'ended', state: action.state });
      return;
    }
    const step = own(flow.steps, action.step)!;
    if (action.do === 'ask' || step.kind !== 'script') {
      throw new Error(`o condutor ainda não executa passos ${step.kind}`);
    }
    const { visit, interrupted } = action;
    const started = journal.append({ type: 'step_started', step: action.step, visit, interrupted });
    const outcome = await runScript({
      command: step.command,
      declared: Object.keys(step.next).filter((verdict) => verdict !== 'exhausted' && verdict !== 'repeated'),
      cwd: run.flowDir,
      input: { v: 1, run: run.id, step: action.step, visit, interrupted, run_dir: run.dir, ticket, project, ...history(state) },
      logPath: run.log(started.seq, action.step),
      lockFd: LOCK_FD,
    });
    if (outcome.kind === 'verdict') {
      journal.append({ type: 'step_finished', step: action.step, ...outcome.value });
    } else {
      journal.append({ type: 'failed', step: action.step, reason: outcome.reason, detail: outcome.detail });
    }
  }
}

function history(state: RunState) {
  // Sem protótipo, para um passo chamado `__proto__` virar uma chave comum.
  const results: Record<string, unknown> = Object.create(null);
  for (const [name, { step: _, ...result }] of state.results) results[name] = result;
  return { previous: state.previous, results, answers: state.answers };
}

const run = runDir(process.argv[2]!);
await conduct(run, new Journal(run.events));
