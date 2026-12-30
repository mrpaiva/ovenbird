import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readReasons } from './reporter.ts';
import { FAST_MS, isObject, load, merge, readLog, REASONS, type Run, SLOW_MS, timeOf, TIMES } from './tempos.ts';

/** Quantas rodadas da `main` o comando olha, e quantas precisam servir. */
const LATEST = 5;
const NEEDED = 3;

type Found = { databaseId: number; createdAt: string; conclusion: string; workflowName: string };

function gh(...args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync('gh', args, {
    cwd: path.join(import.meta.dirname, '..', '..'), encoding: 'utf8', maxBuffer: 512 * 1024 * 1024,
  });
  if (error !== undefined) throw new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'falta o programa gh: instale-o e entre com gh auth login' : `o gh não rodou: ${error.message}`);
  if (status !== 0) throw new Error(`o gh falhou em "gh ${args.slice(0, 3).join(' ')}": ${stderr.trim()}`);
  return stdout;
}

function ghJson(...args: string[]): unknown {
  const text = gh(...args, '--json', 'databaseId,createdAt,conclusion,workflowName');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('não entendi a resposta do gh sobre as rodadas');
  }
}

function readFound(value: unknown): Found {
  if (!isObject(value) || typeof value.databaseId !== 'number' || typeof value.createdAt !== 'string') throw new Error('não entendi a resposta do gh sobre as rodadas');
  return value as Found;
}

/** A rodada com os testes dela, ou por que ela não serve. */
function open({ databaseId: id, createdAt: at, conclusion, workflowName }: Found): Run | string {
  if (workflowName !== 'CI') return `é do workflow ${workflowName}, e não do CI`;
  if (conclusion !== 'success') return `não terminou com sucesso: ${conclusion || 'ainda não terminou'}`;
  const tests = readLog(gh('run', 'view', String(id), '--log'));
  return typeof tests === 'string' ? tests : { id, at, tests };
}

function update(args: readonly string[]): void {
  const wrong = args.find((arg) => !/^[1-9]\d*$/.test(arg));
  if (wrong !== undefined) throw new Error(`não entendi "${wrong}": esperava o número de uma rodada do CI`);
  const ids = [...new Set(args)];
  const enough = (count: number): void => {
    if (count < NEEDED) throw new Error(`preciso de ${NEEDED} rodadas com tempo, e só achei ${count}`);
  };
  if (ids.length > 0) enough(ids.length);

  const found: unknown = ids.length > 0
    ? ids.map((id) => ghJson('run', 'view', id))
    // Só `push`: o PR de uma cópia do repositório pode vir de uma branch que também se chama main.
    : ghJson('run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '--event', 'push', '--status', 'success', '--limit', String(LATEST));
  if (!Array.isArray(found)) throw new Error('não entendi a resposta do gh sobre as rodadas');
  const runs: Run[] = [];
  for (const item of found.map(readFound)) {
    const run = open(item);
    if (typeof run !== 'string') runs.push(run);
    else if (ids.length > 0) throw new Error(`a rodada ${item.databaseId} não serve: ${run}`);
    else console.error(`pulei a rodada ${item.databaseId}: ${run}`);
  }
  enough(runs.length);

  const times = merge(runs);
  const file = path.join(import.meta.dirname, 'tempos.json');
  try {
    fs.writeFileSync(`${file}.novo`, `${JSON.stringify(times, null, 2)}\n`);
    fs.renameSync(`${file}.novo`, file);
  } catch (error) {
    fs.rmSync(`${file}.novo`, { force: true });
    throw new Error(`não gravei ${TIMES}: ${(error as Error).message}`);
  }
  const all = Object.values(times.tests).flatMap((names) => Object.values(names));
  const count = (is: (ms: number) => boolean): number => all.filter((ms) => ms !== null && is(ms)).length;
  console.log(`tempos de ${all.length} testes, de ${runs.length} rodadas: ${count((ms) => ms <= FAST_MS)} até 0,3 s, ${count((ms) => ms > SLOW_MS)} acima de 5 s, ${all.filter((ms) => ms === null).length} pulados`);

  const reasons = load(path.join(import.meta.dirname, 'motivos.json'), readReasons);
  if ('problem' in reasons) return console.error(`não li ${REASONS}: ${reasons.problem}`);
  for (const [name, reason, test] of Object.entries(reasons.value).flatMap(([test, names]) => Object.entries(names).map(([name, reason]) => [name, reason, test] as const))) {
    if (timeOf(times, test, name) === undefined) console.error(`motivo de teste que não existe: ${test}: ${name}`);
    if (reason.trim() === '') console.error(`motivo vazio: ${test}: ${name}`);
  }
}

try {
  update(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
