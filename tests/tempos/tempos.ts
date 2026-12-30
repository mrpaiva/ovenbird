import fs from 'node:fs';
import type { Timed } from './reporter.ts';

/** O arquivo `tempos.json`: de cada teste, o menor tempo entre as rodadas, em ms, ou `null` se o CI o pula. */
export type Times = { runs: number[]; measured: string; tests: Record<string, Record<string, number | null>> };
/** O que se sabe de uma rodada do CI. `at` é a data que o GitHub dá, como `2026-12-30T14:54:28Z`. */
export type Run = { id: number; at: string; tests: Timed[] };

export const TIMES = 'tests/tempos/tempos.json';
export const REASONS = 'tests/tempos/motivos.json';
/** Até aqui, o teste entra no rápido. */
export const FAST_MS = 300;
export const GOAL_MS = 2000;
export const SLOW_MS = 5000;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Os tempos de um texto JSON. Recusa o que não tem o formato de `Times`. */
export function readTimes(text: string): Times {
  const value: unknown = JSON.parse(text);
  if (!isObject(value) || !isObject(value.tests)) throw new Error('esperava um objeto com "tests"');
  if (typeof value.measured !== 'string') throw new Error('falta a data em "measured"');
  for (const [file, names] of Object.entries(value.tests)) {
    if (!isObject(names)) throw new Error(`em ${file}, esperava um objeto com os nomes dos testes`);
    for (const [name, ms] of Object.entries(names)) {
      if (ms !== null && !(Number.isInteger(ms) && (ms as number) >= 0)) throw new Error(`em ${file}, o tempo de "${name}" não é um inteiro a partir de 0 nem null`);
    }
  }
  return value as Times;
}

/** O tempo guardado de um teste, `null` se o CI o pula, ou nada se ele não está no arquivo. */
export function timeOf(times: Times, file: string, name: string): number | null | undefined {
  // Um teste pode se chamar `constructor`: só vale o que está escrito no arquivo.
  const names = times.tests[file] ?? {};
  return Object.hasOwn(names, name) ? names[name] : undefined;
}

/** Os testes que o registro de uma rodada mostra, ou por que ela não serve. */
export function readLog(log: string): Timed[] | string {
  const tests: Timed[] = [];
  let total: number | undefined;
  for (const line of log.split('\n')) {
    // `gh run view --log` põe o job, o passo e a hora antes de cada linha.
    const [, job, text] = /^([^\t]*)\t[^\t]*\t\S+ (.*?)\r?$/.exec(line) ?? [];
    if (job?.startsWith('parte ') && text!.startsWith('tempo {')) {
      const test = parseTimed(text!.slice('tempo '.length));
      if (test === undefined) return `não entendi a linha: ${text}`;
      tests.push(test);
    }
    const counted = job === 'test' ? /^total: \d+ de \d+ arquivos, (\d+) testes,/.exec(text!) : null;
    if (counted !== null) total = Number(counted[1]);
  }
  if (tests.length === 0) return 'não tem nenhuma linha tempo';
  if (total === undefined) return 'não tem a linha total: do job test';
  return tests.length === total ? tests : `tem ${tests.length} linhas tempo para ${total} testes`;
}

function parseTimed(text: string): Timed | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(value) || typeof value.file !== 'string' || typeof value.name !== 'string') return undefined;
  if (value.ms !== null && !(Number.isInteger(value.ms) && (value.ms as number) >= 0)) return undefined;
  return value as Timed;
}

/** Os testes da rodada mais recente, cada um com o menor tempo entre todas, em ordem alfabética. */
export function merge(runs: readonly Run[]): Times {
  const [newest, ...older] = runs.toSorted((a, b) => (a.at === b.at ? b.id - a.id : a.at < b.at ? 1 : -1));
  if (newest === undefined) throw new Error('nenhuma rodada para juntar');
  const least = new Map<string, number>();
  const key = (test: Timed): string => JSON.stringify([test.file, test.name]);
  for (const test of [newest, ...older].flatMap(({ tests }) => tests)) {
    if (test.inside || test.ms === null) continue;
    least.set(key(test), Math.min(test.ms, least.get(key(test)) ?? Infinity));
  }
  const files = new Map<string, Map<string, number | null>>();
  for (const test of newest.tests.filter(({ inside }) => !inside)) {
    const names = files.get(test.file) ?? new Map<string, number | null>();
    if (names.has(test.name)) throw new Error(`nome repetido em ${test.file}: ${test.name}. Dê outro nome a um deles`);
    files.set(test.file, names.set(test.name, least.get(key(test)) ?? null));
  }
  const sorted = <T>(map: Map<string, T>): [string, T][] => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    runs: [newest, ...older].map(({ id }) => id),
    measured: newest.at.slice(0, 10),
    tests: Object.fromEntries(sorted(files).map(([file, names]) => [file, Object.fromEntries(sorted(names))])),
  };
}

/** Diz o que aconteceu com um arquivo ou programa, em português quando o motivo é ele faltar. */
export function because(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'o arquivo não existe' : error.message;
}

/** Lê e confere um arquivo, ou diz por que não deu. */
export function load<T>(file: string, read: (text: string) => T): { value: T } | { problem: string } {
  try {
    return { value: read(fs.readFileSync(file, 'utf8')) };
  } catch (error) {
    return { problem: because(error) };
  }
}
