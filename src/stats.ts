import { type Item, type ReviewState, reviewState, type RunState, type Stop } from './state.ts';

/** Quantas entregas aceitas seguidas abrem a conversa sobre merge automático. */
export const TARGET = 10;
/** Quantas execuções entram em cada lado da comparação das paradas. */
const WINDOW = 10;

/** O que uma execução traz para a conta. */
export type Facts = { id: string; repository: string; state: RunState };

/** Uma execução que não pôde ser lida, e por isso ficou fora da conta. */
export type Unreadable = { run: string; problem: string };

/** Um item sem caso, com a execução dele. */
export type OpenItem = { run: string; item: number; kind: Item['kind']; text: string };

/** As medidas de um projeto, como o `stats --json` as mostra. */
export type Stats = {
  project: string;
  repository: string;
  streak: number;
  target: number;
  /** O item sem caso que segura a sequência em 0, ou a entrega sem avaliação que a interrompe. */
  held_by: { run: string; item?: number } | null;
  deliveries: { accepted: number; defective: number; refused: number; unreviewed: string[] };
  /** O que a pessoa aceitou sem prova nas entregas: casos do ticket, testes do projeto e em quantas entregas. */
  unproven: { cases: number; checks: number; deliveries: number };
  defects: number;
  open_items: OpenItem[];
  /** As últimas execuções contra as de antes. `reasons` conta cada parada, da mais comum para a menos. */
  stops: { last: Window & { reasons: Record<string, number> }; before: Window };
};

type Window = { runs: number; stopped: number };
type Delivery = { id: string; endedAt: string; review: ReviewState };

/** Um projeto é o nome mais o repositório: o mesmo nome em outro lugar é outra conta. */
export function projectStats(facts: Facts[]): Stats[] {
  const groups = Map.groupBy(facts, ({ repository, state }) => JSON.stringify([state.project, repository]));
  return [...groups.values()].map(measure).sort((a, b) => a.project.localeCompare(b.project) || a.repository.localeCompare(b.repository));
}

function measure(facts: Facts[]): Stats {
  const { repository, state: { project } } = facts[0]!;
  const deliveries = facts
    .filter(({ state }) => state.status === 'delivered')
    .map(({ id, state }): Delivery => ({ id, endedAt: state.endedAt!, review: reviewState(state.review) }))
    .sort(byNewest);
  const ids = (review: ReviewState): string[] => deliveries.filter((delivery) => delivery.review === review).map(({ id }) => id);
  // Só uma entrega tem registros.
  const items = facts.flatMap(({ id, state }) => state.review.items.map((item) => ({ run: id, ...item })));
  const open = items.filter((item) => item.case === undefined).sort((a, b) => b.at.localeCompare(a.at) || a.run.localeCompare(b.run) || b.seq - a.seq);
  const lastOpened = items.reduce((last, { at }) => (at > last ? at : last), '');
  return {
    project, repository,
    ...(open[0] === undefined ? countStreak(deliveries.filter(({ endedAt }) => endedAt > lastOpened)) : { streak: 0, held_by: { run: open[0].run, item: open[0].seq } }),
    target: TARGET,
    deliveries: { accepted: ids('accepted').length, defective: ids('defective').length, refused: ids('refused').length, unreviewed: ids('unreviewed') },
    unproven: countUnproven(facts),
    defects: items.filter(({ kind }) => kind === 'defect').length,
    open_items: open.map(({ run, seq, kind, text }) => ({ run, item: seq, kind, text })),
    stops: countStops(facts),
  };
}

function countUnproven(facts: Facts[]): Stats['unproven'] {
  const accepted = facts.filter(({ state }) => state.status === 'delivered').flatMap(({ state }) => state.proof?.accepted ?? []);
  return {
    cases: accepted.reduce((sum, { cases }) => sum + cases.length, 0),
    checks: accepted.reduce((sum, { checks }) => sum + checks.length, 0),
    deliveries: accepted.filter(({ cases, checks }) => cases.length + checks.length > 0).length,
  };
}

/** Da mais nova avaliada para trás, quantas aceitas há até a primeira sem avaliação. */
function countStreak(deliveries: Delivery[]): Pick<Stats, 'streak' | 'held_by'> {
  const newest = deliveries.findIndex(({ review }) => review !== 'unreviewed');
  if (newest === -1) return { streak: 0, held_by: null };
  const reviewed = deliveries.slice(newest);
  const stop = reviewed.findIndex(({ review }) => review !== 'accepted');
  if (stop === -1) return { streak: reviewed.length, held_by: null };
  const { id, review } = reviewed[stop]!;
  // Uma recusa só chega aqui se o relógio voltou: ela interrompe, e não há o que avaliar nela.
  return { streak: stop, held_by: review === 'unreviewed' ? { run: id } : null };
}

/** Entra a execução que já trabalhou e terminou, ou que já parou: a que ainda anda sem parar não diz nada. */
function countStops(facts: Facts[]): Stats['stops'] {
  const known = facts
    .filter(({ state }) => state.worked && (state.endedAt !== undefined || state.stops.length > 0))
    .sort((a, b) => b.state.createdAt.localeCompare(a.state.createdAt) || a.id.localeCompare(b.id))
    .map(({ state }) => state.stops);
  const last = known.slice(0, WINDOW);
  const reasons = Map.groupBy(last.flat(), stopKey);
  const ordered = [...reasons].map(([key, { length }]) => [key, length] as const).sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
  return { last: { ...count(last), reasons: Object.fromEntries(ordered) }, before: count(known.slice(WINDOW, 2 * WINDOW)) };
}

function count(runs: Stop[][]): Window {
  return { runs: runs.length, stopped: runs.filter((stops) => stops.length > 0).length };
}

function stopKey(stop: Stop): string {
  return 'reason' in stop ? stop.reason : `${stop.step}: ${stop.verdict}`;
}

/** Duas que terminaram no mesmo instante ficam sempre na mesma ordem. */
function byNewest(a: Delivery, b: Delivery): number {
  return b.endedAt.localeCompare(a.endedAt) || a.id.localeCompare(b.id);
}
