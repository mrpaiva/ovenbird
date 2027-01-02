import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { acquireLock } from '../../src/system/lock.ts';
import { passedItems } from './conferir.ts';
import { git, type Place } from './entrega.ts';
import type { Round } from './lista.ts';
import { judgeRound, placeResult, renderResult } from './nota.ts';
import { type Answer, ceilingText, fits, type Line, MAX_CEILING, money, pendingOf, pilotProblem, RESERVE, reviewedOf, type Slot, slotsOf, spentOf, triesOf } from './registro.ts';
import { Attempt, type Claude, closeHome, exampleFile, LIMIT } from './tentativa.ts';

export type Given = {
  place: Place; round: Round; digest: string; ceiling: number; claude: Claude;
  /** A pasta do registro. */
  records: string;
  say: (line: string) => void;
};

const now = (): string => new Date().toISOString();
const recordFile = (dir: string): string => path.join(dir, 'tentativas.jsonl');

/** Uma linha cortada por uma queda só pode ser a última, e é ignorada: o começo sem fim já conta a reserva. */
export function readLines(dir: string): Line[] {
  const file = recordFile(dir);
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  return lines.slice(0, -1).filter((line) => line !== '').map((line) => JSON.parse(line) as Line);
}

export function append(dir: string, line: Line): void {
  const file = recordFile(dir);
  // Uma linha cortada fica para trás, e não se junta com a nova.
  const torn = fs.existsSync(file) && !/(^|\n)$/.test(fs.readFileSync(file, 'utf8'));
  if (torn) fs.truncateSync(file, fs.readFileSync(file).lastIndexOf('\n') + 1);
  fs.appendFileSync(file, `${JSON.stringify(line)}\n`, { flush: true });
}

/** O modelo e o esforço que o Ovenbird dá ao revisor de cada caminho. */
export function reviewerOf(chosen: 'full' | 'short'): { model: string; effort: string } {
  const { roles, short } = JSON.parse(fs.readFileSync(exampleFile('claude.json'), 'utf8'));
  return chosen === 'short' ? short.reviewer : roles.reviewer;
}

/**
 * Escreve o resultado no documento quando não há mais o que fazer: a rodada acabou, ou o que falta não cabe no teto.
 * Um resultado desta mesma lista que já está lá é refeito; o de outra só sai quando há alguma revisão para pôr no lugar.
 */
export function publishResult({ round, digest, records }: Pick<Given, 'round' | 'digest' | 'records'>, document: string, ceiling = MAX_CEILING): boolean {
  const lines = readLines(records);
  const text = fs.readFileSync(document, 'utf8');
  if (!slotsOf(round).some((slot) => reviewedOf(triesOf(lines, slot, digest)) !== undefined)) return false;
  if (!text.includes(`\`${digest}\``) && pendingOf(round, lines, digest).length > 0 && fits(spentOf(lines), ceiling)) return false;
  const result = renderResult(round, lines, digest, { full: reviewerOf('full'), short: reviewerOf('short') });
  fs.writeFileSync(document, placeResult(text, result));
  return true;
}

/** Guarda o que o dono do projeto disse de um achado de `para ler`. Lança o motivo de não guardar. */
export function readFinding({ round, digest, records }: Pick<Given, 'round' | 'digest' | 'records'>, name: string, answer: Answer): void {
  const all = judgeRound(round, readLines(records), digest).flatMap(({ toRead }) => toRead);
  const found = all.find(({ n, finding }) => `${n}.${finding}` === name);
  if (found === undefined) throw new Error(`${name} não está em para ler; o que está: ${all.map(({ n, finding }) => `${n}.${finding}`).join(', ') || 'nada'}`);
  if (answer === 'pegou' && !round.defects.some(({ id }) => id === found.item)) throw new Error(`${name} é de uma mudança certa, que não tem defeito plantado para pegar: responda falso ou antigo`);
  append(records, { type: 'read', n: found.n, finding: found.finding, answer });
}

/** O que falta para a rodada começar. Nada aqui chama um modelo. */
export function missingFor(given: Pick<Given, 'round' | 'digest' | 'records'>): string | undefined {
  const passed = passedItems(given.records, given.digest);
  const missing = [...new Set(slotsOf(given.round).map(({ item }) => item.id))].filter((id) => !passed.includes(id));
  return missing.length === 0 ? undefined : `falta conferir com esta lista e este código: ${missing.join(', ')}; rode npm run revisor`;
}

/** Faz as revisões que faltam, uma de cada vez, e para antes de passar do teto. Devolve se a rodada chegou ao fim. */
export async function runRound(given: Given): Promise<boolean> {
  const { round, digest, ceiling, records, say } = given;
  const missing = missingFor(given);
  if (missing !== undefined) {
    say(missing);
    return false;
  }
  fs.mkdirSync(records, { recursive: true });
  const lock = acquireLock(path.join(records, 'trava'));
  if (lock === undefined) {
    say('já há uma rodada aberta');
    return false;
  }
  try {
    // Uma queda pode ter deixado uma execução viva, com o revisor ainda gastando.
    for (const { home } of openStarts(readLines(records))) closeHome(home);
    const pending = pendingOf(round, readLines(records), digest);
    if (pending.length === 0) return true;
    say(`faltam ${pending.length} revisões; gasto até aqui: US$ ${money(spentOf(readLines(records)))}; teto: US$ ${ceilingText(ceiling)}; limite de cada uma: US$ ${LIMIT.usd}`);
    for (;;) {
      const lines = readLines(records);
      const problem = pilotProblem(round, lines, digest, reviewerOf('full').model);
      if (problem !== undefined) return stop(say, `o piloto não fechou: ${problem}`);
      const [slot, ...rest] = pendingOf(round, lines, digest);
      if (slot === undefined) return true;
      const spent = spentOf(lines);
      if (!fits(spent, ceiling)) return stop(say, `parou no teto: US$ ${money(spent)} de US$ ${ceilingText(ceiling)}, ${rest.length + 1} revisões não feitas`);
      const why = await reviewOnce(given, slot);
      if (why !== undefined) return stop(say, why);
    }
  } finally {
    fs.closeSync(lock);
  }
}

function stop(say: Given['say'], line: string): false {
  say(line);
  return false;
}

const openStarts = (lines: Line[]): Extract<Line, { type: 'start' }>[] => (
  lines.filter((line) => line.type === 'start').filter(({ n }) => !lines.some((line) => line.type === 'end' && line.n === n))
);

/** Uma revisão. Devolve por que a rodada inteira precisa parar, se precisa. */
async function reviewOnce({ place, digest, claude, records, say }: Given, { item, time, pilot }: Slot): Promise<string | undefined> {
  const version = versionOf(claude.program);
  const attempt = new Attempt(place, item);
  try {
    // Até aqui o programa é o falso. A linha do começo só entra quando o próximo passo pode gastar.
    await attempt.toReview(claude.login);
    const n = readLines(records).filter((line) => line.type === 'start').length + 1;
    append(records, { type: 'start', n, item: item.id, time, digest, at: now(), home: attempt.home, commit: commitOf(), version });
    const reviewed = await attempt.review(claude.program);
    append(records, { type: 'end', n, at: now(), ...reviewed });
    const { outcome, usd } = reviewed;
    const found = outcome.kind === 'reviewed' ? `${outcome.findings.filter(({ confirmed }) => confirmed).length} achado(s) confirmado(s)` : `parou: ${outcome.reason}`;
    say(`${n}. ${item.id}, vez ${time}: ${found}; US$ ${usd === undefined ? `${money(RESERVE)}, porque ela não disse quanto gastou` : money(usd)}`);
    if (outcome.kind === 'plan_limit') return `a rodada parou: ${outcome.reason}${outcome.resets_at === undefined ? '' : `; o limite volta em ${outcome.resets_at}`}`;
    return pilot && outcome.kind === 'stopped' ? `o piloto não fechou: ${item.id}: ${outcome.reason}` : undefined;
  } finally {
    attempt.close();
  }
}

export function versionOf(program: string): string {
  const { stdout } = spawnSync(program, ['--version'], { encoding: 'utf8' });
  return stdout?.trim().split(/\s/)[0] ?? '';
}

/** O commit do Ovenbird que fez a medida. */
function commitOf(): string {
  try {
    return git(import.meta.dirname, ['rev-parse', '--short', 'HEAD']).trim();
  } catch {
    return 'desconhecido';
  }
}
