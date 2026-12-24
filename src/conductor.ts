import fs from 'node:fs';
import { Journal } from './journal.ts';
import { declaredVerdicts, type Flow, own, timeoutSeconds } from './flow.ts';
import { LOCK_FD } from './lock.ts';
import { notify, reasonToNotify } from './notify.ts';
import { runScript } from './runner.ts';
import { computeState, nextAction, type RunState, type TicketState } from './state.ts';
import { currentTitle, readFlow, readProject, type RunDir, runDir, syncRun } from './store.ts';
import { type Ticket, readTicket } from './ticket.ts';
import { copyProblem, readCopy } from './versions.ts';

async function conduct(run: RunDir, flow: Flow, journal: Journal): Promise<void> {
  const project = readProject(run);
  const { current, ticket } = computeState(flow, journal.events);
  const given = readGiven(run, ticket);
  // Cancelar não usa o ticket, e é a saída de quem não consegue restaurar a cópia.
  if (given.problem !== undefined && current !== 'cancelled') {
    journal.append({ type: 'failed', step: current, reason: 'ticket_altered', detail: given.problem });
    return;
  }

  for (;;) {
    const state = computeState(flow, journal.events);
    if (state.status !== 'running') return;
    if (fs.existsSync(run.cancel)) {
      journal.append({ type: 'ended', state: 'cancelled' });
      return;
    }
    const action = nextAction(flow, state);

    if (action.do === 'end') {
      journal.append({ type: 'ended', state: action.state });
      return;
    }
    const step = own(flow.steps, action.step)!;
    if (step.kind === 'person') {
      journal.append({ type: 'asked', step: action.step, question: step.question, options: declaredVerdicts(step) });
      return;
    }
    if (action.do !== 'run' || step.kind !== 'script') throw new Error(`passo ${step.kind} não é executado aqui`);
    if (given.problem !== undefined || state.ticket?.approved === false) throw new Error(`o passo ${action.step} não pode rodar sem o ticket aprovado`);
    const { visit, interrupted } = action;
    const started = journal.append({ type: 'step_started', step: action.step, visit, interrupted });
    const outcome = await runScript({
      command: step.command,
      declared: declaredVerdicts(step),
      cwd: run.flowDir,
      input: { v: 1, run: run.id, step: action.step, visit, interrupted, run_dir: run.dir, ...given.input, project, ...history(state) },
      logPath: run.log(started.seq, action.step),
      lockPath: run.lock,
      timeoutSeconds: timeoutSeconds(step),
      isCancelled: () => fs.existsSync(run.cancel),
    });
    if (outcome.kind === 'verdict') {
      journal.append({ type: 'step_finished', step: action.step, ...outcome.value });
    } else if (outcome.kind === 'failed') {
      journal.append({ type: 'failed', step: action.step, reason: outcome.reason, detail: outcome.detail });
    }
  }
}

type Approved = Ticket & { version: number; path: string; found: Record<string, string> };
type Given = { problem: string } | { problem?: undefined; input: { ticket: string; approved?: Approved } };

/** O ticket que os passos recebem. Ele só muda com uma resposta, e nenhuma chega enquanto há condutor. */
function readGiven(run: RunDir, ticket: TicketState | undefined): Given {
  if (ticket === undefined) return { input: { ticket: fs.readFileSync(run.ticket, 'utf8') } };
  const copy = readCopy(run, ticket);
  if (copy.state !== 'ok') return { problem: copyProblem(run, ticket, copy)! };
  const { version, found } = ticket;
  const approved = { version, path: run.ticketVersion(version), ...readTicket(copy.text).ticket, found };
  return { input: { ticket: copy.text, approved } };
}

function history(state: RunState) {
  // Sem protótipo, para um passo chamado `__proto__` virar uma chave comum.
  const results: Record<string, unknown> = Object.create(null);
  for (const [name, { step: _, ...result }] of state.results) results[name] = result;
  return { previous: state.previous, results, answers: state.answers };
}

const run = runDir(process.argv[2]!);
const flow = readFlow(run);
// Fica aqui, e não no `run`, porque com muitos arquivos copiados o disco demora mais que os 2 s do início.
syncRun(run);
const journal = new Journal(run.events);
await conduct(run, flow, journal);

// Solta a trava antes de avisar: quem responder na hora não pode esbarrar num condutor que já parou.
fs.closeSync(LOCK_FD);
const state = computeState(flow, journal.events);
const reason = reasonToNotify(flow, state);
if (reason !== undefined) notify(currentTitle(run, state), reason);
