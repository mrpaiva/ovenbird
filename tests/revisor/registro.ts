import type { Item } from './entrega.ts';
import type { Round } from './lista.ts';
import type { Reviewed } from './tentativa.ts';

/** O que uma revisão pode custar: o limite dela, e uma folga para a resposta em andamento. */
export const RESERVE = 2.5;
export const MAX_CEILING = 30;
/** Uma revisão que parou sem veredito é refeita uma vez. */
const MAX_TRIES = 2;

export type Answer = 'pegou' | 'falso' | 'antigo';
export type Started = { type: 'start'; n: number; item: string; time: 1 | 2; digest: string; at: string; home: string; commit: string; version: string };
export type Ended = { type: 'end'; n: number; at: string } & Reviewed;
/** O que o dono do projeto diz de um achado que também falha na mudança certa. A última resposta vale. */
export type Read = { type: 'read'; n: number; finding: number; answer: Answer };
export type Line = Started | Ended | Read;
/** Uma revisão da medida: o item, e em qual das vezes. */
export type Slot = { item: Item; time: 1 | 2; pilot: boolean };

/** O piloto, depois a primeira vez de cada defeito e as mudanças certas, e só então a segunda. */
export function slotsOf({ defects, correct }: Round): Slot[] {
  const [firstDefect, firstCorrect] = [defects, correct].map((list) => list.find(({ path }) => path === 'full')!);
  const pilot = [firstDefect!, firstCorrect!];
  const rest = [...defects, ...correct].filter((item) => !pilot.includes(item));
  return [
    ...pilot.map((item): Slot => ({ item, time: 1, pilot: true })), ...rest.map((item): Slot => ({ item, time: 1, pilot: false })),
    ...defects.map((item): Slot => ({ item, time: 2, pilot: false })),
  ];
}

export type Try = { start: Started; end?: Ended };

/** As tentativas de uma revisão, só as desta lista e deste código. */
export function triesOf(lines: Line[], { item, time }: Slot, digest: string): Try[] {
  return lines.filter((line) => line.type === 'start').filter((start) => start.item === item.id && start.time === time && start.digest === digest)
    .map((start) => ({ start, end: lines.find((line) => line.type === 'end' && line.n === start.n) as Ended | undefined }));
}

export const reviewedOf = (tries: Try[]): Try | undefined => tries.find(({ end }) => end?.outcome.kind === 'reviewed');
/** Parar no limite do plano não é culpa da revisão, e não conta como vez. */
const isSpent = (tries: Try[]): boolean => tries.filter(({ end }) => end?.outcome.kind !== 'plan_limit').length >= MAX_TRIES;

/** O gasto de tudo o que está no registro, também o de outra lista: o teto é um só. Quem não disse quanto gastou conta a reserva. */
export function spentOf(lines: Line[]): number {
  const ends = lines.filter((line) => line.type === 'start').map(({ n }) => lines.find((line) => line.type === 'end' && line.n === n) as Ended | undefined);
  return ends.reduce((sum, end) => sum + (end?.usd ?? RESERVE), 0);
}

export function fits(spent: number, ceiling: number): boolean {
  return Math.round((spent + RESERVE) * 1e6) <= Math.round(ceiling * 1e6);
}

/** As revisões que ainda faltam, na ordem. */
export function pendingOf(round: Round, lines: Line[], digest: string): Slot[] {
  return slotsOf(round).filter((slot) => {
    const tries = triesOf(lines, slot, digest);
    return reviewedOf(tries) === undefined && !isSpent(tries);
  });
}

/** O que impede a rodada de passar do piloto. Uma revisão do piloto que ainda pode ser refeita não impede. */
export function pilotProblem(round: Round, lines: Line[], digest: string, model: string): string | undefined {
  for (const slot of slotsOf(round).filter(({ pilot }) => pilot)) {
    const tries = triesOf(lines, slot, digest);
    const end = reviewedOf(tries)?.end;
    if (end === undefined) {
      if (isSpent(tries)) return `${slot.item.id}: ${stopOf(tries.at(-1)!)}`;
      continue;
    }
    if (end.usd === undefined) return `${slot.item.id}: a revisão não disse quanto gastou`;
    if (!end.models.includes(model)) return `${slot.item.id}: o modelo pedido foi ${model}, e veio ${end.models.join(', ') || 'nenhum'}`;
  }
  return undefined;
}

/** Por que uma tentativa ficou sem veredito. */
export function stopOf({ end }: Try): string {
  if (end === undefined) return 'a tentativa foi interrompida';
  return end.outcome.kind === 'reviewed' ? '' : end.outcome.reason;
}

export const money = (usd: number): string => usd.toFixed(2).replace('.', ',');
export const ceilingText = (usd: number): string => (Number.isInteger(usd) ? String(usd) : money(usd));
