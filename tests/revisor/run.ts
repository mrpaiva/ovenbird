import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../../src/preflight.ts';
import { checkAll, digestOf } from './conferir.ts';
import type { Item, Place } from './entrega.ts';
import { type Round, roundWith, SECOND_SHORT } from './lista.ts';
import { MAX_CEILING } from './registro.ts';
import { runRound } from './rodada.ts';
import { closeHome, openHomes } from './tentativa.ts';

export const ROOT = path.join(import.meta.dirname, '..', '..');
export const PLACE: Place = { root: ROOT, deliveries: path.join(import.meta.dirname, 'entregas'), programs: path.join(import.meta.dirname, 'defeitos') };
/** Um registro só para esta aprovação: o teto vale para a soma de tudo o que está nele. */
export const RECORDS = path.join(os.homedir(), '.local', 'state', 'ovenbird-medida', 'issue-53');

export const itemsOf = ({ correct, defects }: Round): Item[] => [...correct, ...defects];

const USAGE = `uso: npm run revisor [-- <item>...]         confere, sem gasto
     npm run revisor -- rodar --teto <valor>, até ${MAX_CEILING}   faz as revisões pagas que faltam`;

/** Argumentos que não dizem o que fazer. */
class BadUsage extends Error {}

async function main([first, ...rest]: string[]): Promise<boolean> {
  if (first === 'rodar') return round(rest);
  return check(first === undefined ? [] : [first, ...rest]);
}

/** Os dois lados da Q3 são conferidos: a resposta pode vir depois. */
function check(wanted: string[]): Promise<boolean> {
  const items = [...new Map((['pctt0b', '0ujmon'] as const).flatMap((second) => itemsOf(roundWith(second))).map((item) => [item.id, item])).values()];
  const unknown = wanted.filter((id) => !items.some((item) => item.id === id));
  if (unknown.length > 0) throw new BadUsage(`item desconhecido: ${unknown.join(', ')}\nos que existem: ${items.map(({ id }) => id).join(', ')}`);
  return checkAll(PLACE, items.filter(({ id }) => wanted.length === 0 || wanted.includes(id)), RECORDS, digestOf(), console.log);
}

async function round(args: string[]): Promise<boolean> {
  const ceiling = args.length === 2 && args[0] === '--teto' && /^\d+([.,]\d+)?$/.test(args[1]!) ? Number(args[1]!.replace(',', '.')) : undefined;
  if (ceiling === undefined || ceiling > MAX_CEILING) throw new BadUsage('falta um teto que valha');
  if (SECOND_SHORT === undefined) throw new Error('falta a resposta da Q3 da spec: qual é a segunda entrega da curta; ela vai em SECOND_SHORT, em tests/revisor/lista.ts');
  const program = findProgram();
  if (program === undefined) throw new Error('falta o claude no PATH');
  const login = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
  return runRound({ place: PLACE, round: roundWith(SECOND_SHORT), digest: digestOf(), ceiling, claude: { program, login }, records: RECORDS, say: console.log });
}

if (import.meta.main) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(1));
  process.on('exit', () => [...openHomes].forEach(closeHome));
  try {
    process.exitCode = (await main(process.argv.slice(2))) ? 0 : 1;
  } catch (error) {
    console.error((error as Error).message);
    if (error instanceof BadUsage) console.error(USAGE);
    process.exitCode = error instanceof BadUsage ? 2 : 1;
  }
}
