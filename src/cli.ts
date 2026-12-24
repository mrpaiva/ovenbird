#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import type { Flow, Project } from './flow.ts';
import { Journal } from './journal.ts';
import { launchConductor } from './launch.ts';
import { acquireLock } from './lock.ts';
import { printRun, printRuns } from './report.ts';
import { draftRun, findRun, listRuns, publishRun, type RunDir, viewRun } from './store.ts';

const USAGE = `uso:
  ovenbird run <projeto.json> <ticket.md>
  ovenbird status [execução] [--json]`;

/** O pedido foi entendido e recusado: saída 1. */
class Refused extends Error {}
/** Os argumentos estão errados: saída 2. */
class BadUsage extends Error {}

function main(args: string[]): void {
  const [command, ...rest] = args;
  switch (command) {
    case 'run':
      return run(...exactly(rest, 2));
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

function exactly(args: string[], count: number): [string, string] {
  if (args.length !== count) throw new BadUsage(`esperava ${count} argumentos e recebi ${args.length}`);
  return args as [string, string];
}

function run(projectPath: string, ticketPath: string): void {
  const base = path.dirname(path.resolve(projectPath));
  const given = JSON.parse(fs.readFileSync(projectPath, 'utf8')) as Project;
  const project = { ...given, repository: path.resolve(base, given.repository), flow: path.resolve(base, given.flow) };
  const flow = JSON.parse(fs.readFileSync(project.flow, 'utf8')) as Flow;

  const draft = draftRun();
  let started: RunDir;
  let lock: number;
  try {
    fs.cpSync(path.dirname(project.flow), draft.flowDir, { recursive: true });
    fs.writeFileSync(draft.project, JSON.stringify(project, null, 2) + '\n');
    fs.copyFileSync(ticketPath, draft.ticket);
    lock = acquireLock(draft.lock)!;
    new Journal(draft.events).append({ type: 'run_created', project: project.name, flow: flow.flow });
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
