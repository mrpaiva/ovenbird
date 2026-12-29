import os from 'node:os';
import path from 'node:path';
import { checkAll, digestOf } from './conferir.ts';
import type { Item, Place } from './entrega.ts';
import { type Round, roundWith } from './lista.ts';
import { closeHome, openHomes } from './tentativa.ts';

export const ROOT = path.join(import.meta.dirname, '..', '..');
export const PLACE: Place = { root: ROOT, deliveries: path.join(import.meta.dirname, 'entregas'), programs: path.join(import.meta.dirname, 'defeitos') };
/** Um registro só para esta aprovação: o teto vale para a soma de tudo o que está nele. */
export const RECORDS = path.join(os.homedir(), '.local', 'state', 'ovenbird-medida', 'issue-53');

export const itemsOf = ({ correct, defects }: Round): Item[] => [...correct, ...defects];

if (import.meta.main) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(1));
  process.on('exit', () => [...openHomes].forEach(closeHome));
  const items = [...new Map((['pctt0b', '0ujmon'] as const).flatMap((second) => itemsOf(roundWith(second))).map((item) => [item.id, item])).values()];
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((id) => !items.some((item) => item.id === id));
  if (unknown.length > 0) {
    console.error(`item desconhecido: ${unknown.join(', ')}\nos que existem: ${items.map(({ id }) => id).join(', ')}`);
    process.exit(2);
  }
  try {
    const all = await checkAll(PLACE, items.filter(({ id }) => wanted.length === 0 || wanted.includes(id)), RECORDS, digestOf(), console.log);
    process.exitCode = all ? 0 : 1;
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
