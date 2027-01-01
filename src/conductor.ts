import fs from 'node:fs';
import { Journal, type Usage } from './journal.ts';
import { runAgent } from './agent.ts';
import { runDelivery } from './delivering.ts';
import { dropLeftovers, endRun, prepareCopy } from './ending.ts';
import { declaredVerdicts, type Flow, hasProof, isDeliver, isProve, needsCopy, own, type Project, timeoutSeconds } from './flow.ts';
import { LOCK_FD } from './lock.ts';
import { reasonToNotify } from './notice.ts';
import { notify } from './notify.ts';
import { needsBaseline, prepareBaseline, runProof } from './proving.ts';
import { type Outcome, runScript } from './runner.ts';
import { commandBox, WORK, writeBoxFiles } from './sandbox.ts';
import { computeState, isAwaiting, nextAction, owesWait, type RunState, type TicketState } from './state.ts';
import { type WaitOutcome, waitForOthers } from './dependency.ts';
import { currentTitle, readFlow, readProject, readRuntime, type RunDir, runDir, syncRun } from './store.ts';
import { takeStepSlot } from './slots.ts';
import { type Ticket, readTicket } from './ticket.ts';
import { copyProblem, readCopy } from './versions.ts';
import { BrokenCopy, type Copy, discard, exportDeliverable, lockedPaths, onCopy } from './worktree.ts';

async function conduct(run: RunDir, flow: Flow, journal: Journal): Promise<void> {
  const project = readProject(run);
  const { current, ticket } = computeState(flow, journal.events);
  let given = readGiven(run, ticket);
  // Cancelar não usa o ticket, e é a saída de quem não consegue restaurar a cópia.
  if (given.problem !== undefined && current !== 'cancelled') {
    journal.append({ type: 'failed', step: current, reason: 'ticket_altered', detail: given.problem });
    return;
  }

  /** Gasto de um agente cancelado, que nenhum evento contou ainda. */
  let spent: Usage | undefined;
  for (;;) {
    let state = computeState(flow, journal.events);
    // Uma espera de agente deixa a execução em `waiting`, e quem acabou de rodar o agente que apontou ainda precisa seguir.
    if (state.status !== 'running' && !isAwaiting(state)) return;
    if (fs.existsSync(run.cancel)) {
      endRun(run, flow, journal, 'cancelled', spent);
      return;
    }
    const action = nextAction(flow, state);

    if (action.do === 'end') {
      endRun(run, flow, journal, action.state);
      return;
    }
    // Antes da vaga, dos testes do projeto e de qualquer passo desta versão, pelo ticket: ele pode depender de outra execução.
    // No meio do trabalho, pela espera que um agente apontou.
    if (owesWait(state) && given.problem === undefined) {
      let outcome: WaitOutcome;
      try {
        outcome = await waitForOthers({ run, flow, journal, project, state, text: given.input.ticket });
      } catch (error) {
        if (!(error instanceof BrokenCopy)) throw error;
        journal.append({ type: 'failed', step: state.current, reason: 'copy_broken', detail: error.message });
        continue;
      }
      if (outcome === 'cancelled') {
        endRun(run, flow, journal, 'cancelled', spent);
        return;
      }
      if (outcome === 'over') {
        // A base mudou: a cópia do ticket é lida de novo, com o que `found` diz agora.
        given = readGiven(run, computeState(flow, journal.events).ticket);
        if (given.problem !== undefined) {
          journal.append({ type: 'failed', step: state.current, reason: 'ticket_altered', detail: given.problem });
          return;
        }
        continue;
      }
    }
    const step = own(flow.steps, action.step)!;
    if (step.kind === 'person') {
      journal.append({ type: 'asked', step: action.step, question: step.question, options: declaredVerdicts(step) });
      return;
    }
    if (action.do !== 'run') throw new Error(`não sei executar ${action.do} num passo ${step.kind}`);
    if (given.problem !== undefined || state.ticket?.approved === false) throw new Error(`o passo ${action.step} não pode rodar sem o ticket aprovado`);
    if (step.kind === 'agent' && step.role === 'reviewer' && project.review !== true) {
      journal.append({ type: 'step_started', step: action.step, visit: action.visit, interrupted: action.interrupted });
      journal.append({ type: 'step_finished', step: action.step, verdict: 'skipped', summary: 'revisão desligada no projeto' });
      continue;
    }
    const { visit, interrupted } = action;
    let outcome: Outcome;
    /** A vaga deste passo, devolvida ao fim da volta. */
    let release: (() => void) | undefined;
    try {
      const { ticket: text, approved } = given.input;
      // Antes de cada agente e de cada prova, porque a evidência dos testes do projeto pode ter sido apagada.
      const checksBase = hasProof(flow) && (step.kind === 'agent' || isProve(step))
        && needsBaseline({ run, flow, journal, project, approved: approved! }, state);
      // Os testes da base usam vaga de prova, e só quando o projeto tem algum. O passo de agente não pede vaga aqui:
      // `runAgent` pede a de agente em volta de cada modelo, e a de prova do revisor em `checkFindings` e `recheck`.
      const slot = checksBase ? (project.checks !== undefined && project.checks.length > 0 ? 'proof' : undefined)
        : isDeliver(step) || step.kind === 'agent' ? undefined
        : 'proof';
      if (slot !== undefined) {
        release = await takeStepSlot(run, journal, action.step, slot);
        if (release === undefined) continue;
        state = computeState(flow, journal.events);
      }
      if (checksBase) {
        await prepareBaseline({ run, flow, journal, project, approved: approved! }, state, action.step);
        continue;
      }
      if (isProve(step)) {
        // No código de partida, só interessa a cópia que já existe: antes do implementador não há o que julgar.
        const copy = step.prove === 'new' || state.copied || state.carried !== undefined ? onCopy(() => prepareCopy(run, state, project)) : undefined;
        const { scope } = readTicket(text);
        await runProof({ run, flow, journal, project, approved: approved!, ...(scope === undefined ? {} : { scope }) }, copy, state, step, action);
        continue;
      }
      if (step.kind === 'agent') {
        if (step.role === 'tester') {
          spent = await runAgent({ run, flow, journal, project, runtime: readRuntime(run), ticket: text, approved: approved! }, state, step, action);
          continue;
        }
        const copy = onCopy(() => prepareCopy(run, state, project));
        spent = await runAgent({ run, flow, journal, project, runtime: readRuntime(run), copy, ticket: text, approved: approved! }, state, step, action);
        continue;
      }
      if (isDeliver(step)) {
        runDelivery({ run, flow, journal, project, kind: approved!.kind, cases: approved!.cases, promise: readTicket(text).promise }, onCopy(() => prepareCopy(run, state, project)), state, action);
        continue;
      }
      const isolated = step.isolated === true ? onCopy(() => isolate(run, prepareCopy(run, state, project))) : undefined;
      const started = journal.append({
        type: 'step_started', step: action.step, visit, interrupted, ...(isolated === undefined ? {} : { tree: isolated.tree }),
      });
      outcome = await runScript({
        command: step.command,
        declared: declaredVerdicts(step),
        cwd: run.flowDir,
        input: {
          v: 1, run: run.id, step: action.step, visit, interrupted,
          ...(isolated === undefined ? { run_dir: run.dir } : { worktree: WORK }),
          ...given.input, project, ...history(state),
        },
        logPath: run.log(started.seq, action.step),
        lockPath: run.lock,
        timeoutSeconds: timeoutSeconds(step),
        isCancelled: () => fs.existsSync(run.cancel),
        ...(isolated === undefined ? {} : { box: onCopy(() => isolatedBox(run, project, isolated.copy)) }),
      });
      if (isolated !== undefined) discard(run.deliverable);
    } catch (error) {
      release?.();
      if (!(error instanceof BrokenCopy)) throw error;
      journal.append({ type: 'failed', step: action.step, reason: 'copy_broken', detail: error.message });
      continue;
    } finally {
      // Antes de gravar o resultado e de avisar: quem espera a vaga não pode ficar atrás de um condutor que já parou.
      release?.();
      release = undefined;
    }
    if (outcome.kind === 'verdict') {
      journal.append({ type: 'step_finished', step: action.step, ...outcome.value });
    } else if (outcome.kind === 'failed') {
      journal.append({ type: 'failed', step: action.step, reason: outcome.reason, detail: outcome.detail });
    }
  }
}

/** O script julga uma pasta só dele, com o que a mudança leva. O que ele fizer nela some, e nunca faz parte da mudança. */
function isolate(run: RunDir, copy: Copy): { copy: Copy; tree: string } {
  return { tree: exportDeliverable(copy, run.deliverable), copy: { ...copy, dir: run.deliverable } };
}

function isolatedBox(run: RunDir, { readonly = {}, tools = [] }: Project, copy: Copy): string[] {
  writeBoxFiles(run.box);
  return commandBox({ boxDir: run.box, work: { dir: copy.dir, locked: lockedPaths(copy) }, readonly, tools, flowDir: run.flowDir });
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
if (needsCopy(flow)) dropLeftovers();
const journal = new Journal(run.events);
await conduct(run, flow, journal);

// Solta a trava antes de avisar: quem responder na hora não pode esbarrar num condutor que já parou.
fs.closeSync(LOCK_FD);
const state = computeState(flow, journal.events);
const reason = reasonToNotify(flow, state);
if (reason !== undefined) notify(currentTitle(run, state), reason);
