#!/usr/bin/env node
import fs from 'node:fs';
import { BadUsage, Refused } from './errors.ts';
import { copyFlow, loadFlow, loadRequest } from './intake.ts';
import { Journal } from './journal.ts';
import { launchConductor } from './launch.ts';
import { acquireLock } from './lock.ts';
import { printRun, printRuns } from './report.ts';
import { draftRun, findRun, listRuns, publishRun, type RunDir, viewRun } from './store.ts';

const USAGE = `uso:
  ovenbird check <fluxo.json>
  ovenbird run <projeto.json> <ticket.md>
  ovenbird status [execução] [--json]`;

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
