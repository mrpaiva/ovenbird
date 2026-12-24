#!/usr/bin/env node
import fs from 'node:fs';
import { BadUsage, oneLine, Refused } from './errors.ts';
import { declaredVerdicts, type Flow, own } from './flow.ts';
import { copyFlow, loadFlow, loadRequest } from './intake.ts';
import { Journal } from './journal.ts';
import { launchConductor } from './launch.ts';
import { acquireLock } from './lock.ts';
import { printRun, printRuns } from './report.ts';
import type { RunState } from './state.ts';
import { draftRun, findRun, listRuns, publishRun, type RunDir, viewRun } from './store.ts';

const USAGE = `uso:
  ovenbird check <fluxo.json>
  ovenbird run <projeto.json> <ticket.md>
  ovenbird status [execução] [--json]
  ovenbird answer <execução> <resposta> [texto]`;

function main(args: string[]): void {
  const [command, ...rest] = args;
  switch (command) {
    case 'check':
      return check(exactly(rest, 1)[0]!);
    case 'run': {
      const [project, ticket] = exactly(rest, 2);
      return run(project!, ticket!);
    }
    case 'status':
      return status(rest);
    case 'answer': {
      if (rest.length > 3) throw new BadUsage('texto com espaços precisa vir entre aspas');
      if (rest.length < 2) throw new BadUsage('faltam a execução e a resposta');
      return answer(rest[0]!, rest[1]!, rest[2] ?? '');
    }
    case 'help':
    case '--help':
    case '-h':
      console.log(USAGE);
      return;
    default:
      throw new BadUsage(command === undefined ? 'falta o comando' : `comando desconhecido: ${command}`);
  }
}

function exactly(args: string[], count: number): string[] {
  if (args.length !== count) throw new BadUsage(`esperava ${count} argumento(s) e recebi ${args.length}`);
  return args;
}

function check(flowPath: string): void {
  loadFlow(flowPath);
  console.log('válido');
}

function run(projectPath: string, ticketPath: string): void {
  const request = loadRequest(projectPath, ticketPath);
  const draft = draftRun();
  let started: RunDir;
  let lock: number;
  try {
    copyFlow(request, draft.flowDir);
    fs.writeFileSync(draft.project, JSON.stringify(request.project, null, 2) + '\n');
    fs.writeFileSync(draft.ticket, request.ticket);
    lock = acquireLock(draft.lock)!;
    new Journal(draft.events).append({ type: 'run_created', project: request.project.name, flow: request.flow.flow });
    started = publishRun(draft);
  } catch (error) {
    fs.rmSync(draft.dir, { recursive: true, force: true });
    throw error;
  }
  launchConductor(started, lock);
  console.log(started.id);
}

function status(args: string[]): void {
  const json = args.includes('--json');
  const [id, ...extra] = args.filter((arg) => arg !== '--json');
  if (extra.length > 0 || id?.startsWith('-')) throw new BadUsage(`argumento inesperado: ${extra[0] ?? id}`);
  if (id === undefined) {
    printRuns(listRuns().map(viewRun), json);
    return;
  }
  printRun(viewRun(existing(id)), json);
}

function answer(id: string, verdict: string, text: string): void {
  const { run, flow, state } = readable(id);
  if (state.status !== 'waiting') throw new Refused(`a execução ${id} não espera resposta: está ${describe(state)}`);
  const step = own(flow.steps, state.current)!;
  const options = declaredVerdicts(step);
  if (!options.includes(verdict)) {
    throw new Refused(`"${oneLine(verdict)}" não é uma resposta possível`, `respostas possíveis: ${options.map(oneLine).join(', ')}`);
  }
  const { lock, journal } = takeOver(run, state);
  journal.append({ type: 'answered', step: state.current, verdict, text });
  launchConductor(run, lock);
  console.log(`resposta gravada; a execução ${id} continua`);
}

/**
 * Pega a trava de uma execução parada. A decisão foi tomada sobre `seen`; se algo aconteceu desde então,
 * recusa, para uma resposta atrasada não cair na pergunta seguinte.
 */
function takeOver(run: RunDir, seen: RunState): { lock: number; journal: Journal } {
  // Um condutor que acabou de parar pode levar um instante para soltar a trava.
  const lock = acquireLock(run.lock, 1);
  if (lock === undefined) throw new Refused(`a execução ${run.id} já tem um condutor ou passo vivo`);
  const journal = new Journal(run.events);
  if (journal.events.length !== seen.lastSeq) throw new Refused(`a execução ${run.id} mudou agora há pouco; veja o status`);
  return { lock, journal };
}

function readable(id: string): { run: RunDir; flow: Flow; state: RunState } {
  const { run, flow, state, problem } = viewRun(existing(id));
  if (flow === undefined || state === undefined) throw new Refused(`não consigo ler a execução ${id}: ${problem}`);
  return { run, flow, state };
}

function describe(state: RunState): string {
  return state.reason === undefined ? state.status : `${state.status} (${state.reason})`;
}

function existing(id: string): RunDir {
  const found = findRun(id);
  if (found === undefined) throw new Refused(`a execução ${id} não existe`);
  return found;
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  if (error instanceof BadUsage) console.error(USAGE);
  process.exitCode = error instanceof BadUsage ? 2 : 1;
}
