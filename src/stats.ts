import { isAdjusted } from './review.ts';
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
  /** O item sem caso que segura a sequência em 0, a entrega sem avaliação ou a aceita com ajuste que a interrompe. */
  held_by: { run: string; item?: number; adjusted?: true } | null;
  /** `adjusted` são as aceitas com ajuste, que ficam fora de `accepted`; `uncompared`, as aceitas que não foram comparadas. */
  deliveries: { accepted: number; adjusted: number; defective: number; refused: number; unreviewed: string[]; uncompared: string[] };
  /** O que a pessoa aceitou sem prova nas entregas: casos do ticket, testes do projeto e em quantas entregas. */
  unproven: { cases: number; checks: number; deliveries: number };
  defects: number;
  open_items: OpenItem[];
  /** As últimas execuções contra as de antes. `reasons` conta cada parada, da mais comum para a menos. */
  stops: { last: Window & { reasons: Record<string, number> }; before: Window };
};

type Window = { runs: number; stopped: number };
type Delivery = { id: string; endedAt: string; review: ReviewState; adjusted: boolean; uncompared: boolean };

/** A sequência geral: as entregas de todos os projetos reais, pela mesma regra de um projeto. */
export type Overall = Pick<Stats, 'streak' | 'held_by'> & { projects: number };

/** Um projeto é o nome mais o repositório: o mesmo nome em outro lugar é outra conta. */
function projectKey({ repository, state }: Facts): string {
  return JSON.stringify([state.project, repository]);
}

export function projectStats(facts: Facts[]): Stats[] {
  const groups = Map.groupBy(facts, projectKey);
  return [...groups.values()].map(measure).sort((a, b) => a.project.localeCompare(b.project) || a.repository.localeCompare(b.repository));
}

function measure(facts: Facts[]): Stats {
  const { repository, state: { project } } = facts[0]!;
  const deliveries = deliveriesOf(facts);
  const ids = (review: ReviewState): string[] => deliveries.filter((delivery) => delivery.review === review).map(({ id }) => id);
  const items = itemsOf(facts);
  const open = openOf(items);
  const adjusted = deliveries.filter((delivery) => delivery.adjusted).length;
  return {
    project, repository,
    ...sequence(facts),
    target: TARGET,
    deliveries: {
      accepted: deliveries.filter((delivery) => delivery.review === 'accepted' && !delivery.adjusted).length,
      adjusted,
      defective: ids('defective').length, refused: ids('refused').length, unreviewed: ids('unreviewed'),
      uncompared: deliveries.filter((delivery) => delivery.uncompared).map(({ id }) => id),
    },
    unproven: countUnproven(facts),
    defects: items.filter(({ kind }) => kind === 'defect').length,
    open_items: open.map(({ run, seq, kind, text }) => ({ run, item: seq, kind, text })),
    stops: countStops(facts),
  };
}

/** Só as entregas, da mais nova para a mais antiga. */
function deliveriesOf(facts: Facts[]): Delivery[] {
  return facts
    .filter(({ state }) => state.status === 'delivered')
    .map(({ id, state }): Delivery => {
      const review = reviewState(state.review);
      const compared = state.review.accepted?.compared;
      // Um defeito depois do aceite conta como defeito, com ou sem ajuste.
      return {
        id, endedAt: state.endedAt!, review,
        adjusted: review === 'accepted' && isAdjusted(compared),
        uncompared: review === 'accepted' && (compared === undefined || 'problem' in compared),
      };
    })
    .sort(byNewest);
}

function itemsOf(facts: Facts[]) {
  // Só uma entrega tem registros.
  return facts.flatMap(({ id, state }) => state.review.items.map((item) => ({ run: id, ...item })));
}

/** Os itens sem caso, do mais novo para o mais antigo. */
function openOf(items: ReturnType<typeof itemsOf>) {
  return items.filter((item) => item.case === undefined).sort((a, b) => b.at.localeCompare(a.at) || a.run.localeCompare(b.run) || b.seq - a.seq);
}

/** A regra da sequência, para um projeto ou para o conjunto de projetos. */
function sequence(facts: Facts[]): Pick<Stats, 'streak' | 'held_by'> {
  const items = itemsOf(facts);
  const open = openOf(items)[0];
  if (open !== undefined) return { streak: 0, held_by: { run: open.run, item: open.seq } };
  const lastOpened = items.reduce((last, { at }) => (at > last ? at : last), '');
  return countStreak(deliveriesOf(facts).filter(({ endedAt }) => endedAt > lastOpened));
}

/** Os projetos de exemplo, pelo nome, ficam fora da sequência geral. */
export function isExample(project: string): boolean {
  return project === 'demo' || project.startsWith('exemplo');
}

export function overallStreak(facts: Facts[]): Overall {
  const real = facts.filter(({ state }) => !isExample(state.project));
  return { ...sequence(real), projects: new Set(real.map(projectKey)).size };
}

/** Com um projeto real só, a geral repetiria a dele: então ela não existe. */
export function sharedStreak(facts: Facts[]): Overall | null {
  const overall = overallStreak(facts);
  return overall.projects < 2 ? null : overall;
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
  const stop = reviewed.findIndex(({ review, adjusted }) => review !== 'accepted' || adjusted);
  if (stop === -1) return { streak: reviewed.length, held_by: null };
  const { id, review, adjusted } = reviewed[stop]!;
  // Uma recusa só chega aqui se o relógio voltou: ela interrompe, e não há o que avaliar nela.
  if (review === 'unreviewed') return { streak: stop, held_by: { run: id } };
  return { streak: stop, held_by: adjusted ? { run: id, adjusted: true } : null };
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
