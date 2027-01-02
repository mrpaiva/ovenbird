import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../../src/agent/preflight.ts';
import { checkAll, digestOf } from './conferir.ts';
import type { Item, Place } from './entrega.ts';
import { type Round, roundWith } from './lista.ts';
import { MAX_CEILING } from './registro.ts';
import { publishResult, readFinding, runRound } from './rodada.ts';
import { SECOND_SHORT, UNREVIEWED_COUNTS } from './respostas.ts';
import { closeHome, openHomes } from './tentativa.ts';

export const ROOT = path.join(import.meta.dirname, '..', '..');
export const PLACE: Place = { root: ROOT, deliveries: path.join(import.meta.dirname, 'entregas'), programs: path.join(import.meta.dirname, 'defeitos') };
/** Um registro só para esta aprovação: o teto vale para a soma de tudo o que está nele. */
export const RECORDS = path.join(os.homedir(), '.local', 'state', 'ovenbird-medida', 'issue-53');

export const itemsOf = ({ correct, defects }: Round): Item[] => [...correct, ...defects];

const USAGE = `uso: npm run revisor [-- <item>...]         confere, sem gasto
     npm run revisor -- rodar --teto <valor>, até ${MAX_CEILING}   faz as revisões pagas que faltam
     npm run revisor -- ler <achado> <pegou|falso|antigo>   responde a um item de para ler, sem gasto`;
const DOCUMENT = path.join(ROOT, 'docs', 'criterios-revisor.md');

/** Argumentos que não dizem o que fazer. */
class BadUsage extends Error {}

async function main([first, ...rest]: string[]): Promise<boolean> {
  if (first === 'rodar') return round(rest);
  if (first === 'ler') return read(rest);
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
  const measure = theMeasure(SECOND_SHORT, UNREVIEWED_COUNTS);
  const program = findProgram();
  if (program === undefined) throw new Error('falta o claude no PATH');
  const login = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
  const ended = await runRound({ ...measure, place: PLACE, ceiling, claude: { program, login }, say: console.log });
  if (publishResult(measure, DOCUMENT, ceiling)) console.log(`o resultado está em ${path.relative(process.cwd(), DOCUMENT)}`);
  return ended;
}

/** A rodada que a spec aprovou, com as respostas do dono do projeto. */
export function theMeasure(second: typeof SECOND_SHORT, counts: typeof UNREVIEWED_COUNTS): { round: Round; digest: string; records: string } {
  const missing = [
    ...(second === undefined ? ['qual é a segunda entrega da curta (Q3 da spec), em SECOND_SHORT'] : []),
    ...(counts === undefined ? ['se uma mudança certa sem revisão conta contra a nota boa (critério 21), em UNREVIEWED_COUNTS'] : []),
  ];
  if (second === undefined || counts === undefined) throw new Error(`falta a resposta do dono do projeto, em tests/revisor/respostas.ts: ${missing.join('; ')}`);
  return { round: { ...roundWith(second), unreviewedCounts: counts }, digest: digestOf(), records: RECORDS };
}

async function read([name, answer, ...rest]: string[]): Promise<boolean> {
  if (name === undefined || rest.length > 0 || !(answer === 'pegou' || answer === 'falso' || answer === 'antigo')) throw new BadUsage('faltam o achado e a resposta');
  const measure = theMeasure(SECOND_SHORT, UNREVIEWED_COUNTS);
  readFinding(measure, name, answer);
  console.log(publishResult(measure, DOCUMENT) ? 'resposta guardada, e o resultado foi refeito' : 'resposta guardada; o resultado sai quando a rodada terminar');
  return true;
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
