import { type ReviewState, reviewState, type RunState } from './state.ts';

/** Quantas entregas aceitas seguidas abrem a conversa sobre merge automático. */
export const TARGET = 10;

/** O que uma execução traz para a conta. */
export type Facts = { id: string; repository: string; state: RunState };

/** As medidas de um projeto, como o `stats --json` as mostra. */
export type Stats = {
  project: string;
  repository: string;
  streak: number;
  target: number;
  /** A entrega sem avaliação que interrompe a sequência. */
  held_by: { run: string } | null;
  deliveries: { accepted: number; unreviewed: string[] };
};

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
  return {
    project, repository, ...countStreak(deliveries),
    target: TARGET,
    deliveries: { accepted: ids('accepted').length, unreviewed: ids('unreviewed') },
  };
}

/** Da mais nova avaliada para trás, quantas aceitas há até a primeira sem avaliação. */
function countStreak(deliveries: Delivery[]): Pick<Stats, 'streak' | 'held_by'> {
  const newest = deliveries.findIndex(({ review }) => review !== 'unreviewed');
  if (newest === -1) return { streak: 0, held_by: null };
  const reviewed = deliveries.slice(newest);
  const stop = reviewed.findIndex(({ review }) => review !== 'accepted');
  if (stop === -1) return { streak: reviewed.length, held_by: null };
  return { streak: stop, held_by: { run: reviewed[stop]!.id } };
}

/** Duas que terminaram no mesmo instante ficam sempre na mesma ordem. */
function byNewest(a: Delivery, b: Delivery): number {
  return b.endedAt.localeCompare(a.endedAt) || a.id.localeCompare(b.id);
}
