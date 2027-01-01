import { isApproval, type Flow, own, type PersonStep } from './flow.ts';
import { PAUSES } from './journal.ts';
import { itemText } from './review.ts';
import { reviewState, type RunState } from './state.ts';
import type { Facts } from './stats.ts';
import type { Limits } from './runtime.ts';
import { isExample } from './store.ts';

/** O que espera a pessoa: o que está parado, um caso em aberto ou uma entrega sem avaliação. */
export type PendingKind = 'question' | 'approval' | 'pause' | 'failure' | 'case' | 'review';

/** Uma execução com o que a tela e o `--json` precisam dela. `limits` vem do `runtime.json`, quando dá para ler. */
export type Candidate = Facts & {
  title: string;
  flow: Flow;
  step: string | null;
  options?: string[];
  limits?: Limits;
};

export type PendingItem = {
  run: string;
  project: string;
  repository: string;
  title: string;
  kind: PendingKind;
  step?: string;
  item?: number;
  text: string;
  options?: string[];
  releases?: { usd: number } | { minutes: number };
  since: string;
  waiting_seconds: number;
  seen: number;
};

const REVIEW_TEXT = 'você aceitaria esta entrega?';

/** Os itens de todas as execuções, o que está parado primeiro. `examples` conta as entregas de exemplo sem avaliação, que não viram item. */
export function pendingItems(candidates: Candidate[], now: number): { items: PendingItem[]; examples: number } {
  let examples = 0;
  const found: PendingItem[] = [];
  for (const candidate of candidates) {
    const { state } = candidate;
    const { status } = state;
    if (status === 'waiting') {
      const paused = waitingItem(candidate, now);
      if (paused !== undefined) found.push(paused);
    } else if (status === 'failed') {
      found.push(make(candidate, 'failure', { step: candidate.step, text: reasonText(state), since: state.lastAt }, now));
    } else if (status === 'delivered') {
      for (const item of state.review.items) {
        if (item.case !== undefined) continue;
        found.push(make(candidate, 'case', { item: item.seq, text: itemText(item), since: item.at }, now));
      }
      if (reviewState(state.review) !== 'unreviewed') continue;
      if (isExample(state.project)) examples += 1;
      else found.push(make(candidate, 'review', { text: REVIEW_TEXT, since: state.endedAt! }, now));
    }
  }
  return { items: found.sort(byUrgency), examples };
}

/** Uma execução parada: uma pergunta, uma aprovação ou um limite. Um motivo que não é de limite não entra. */
function waitingItem(candidate: Candidate, now: number): PendingItem | undefined {
  const { state, flow, step } = candidate;
  const since = state.lastAt;
  if (state.reason === undefined) {
    const current = own(flow.steps, state.current);
    const question = current?.kind === 'person' ? (current as PersonStep).question : '';
    const kind = current !== undefined && isApproval(current) ? 'approval' : 'question';
    return make(candidate, kind, { step, text: question, options: candidate.options ?? [], since }, now);
  }
  if (!isPause(state.reason)) return undefined;
  return make(candidate, 'pause', { step, text: reasonText(state), releases: releasesOf(state.reason, candidate.limits), since }, now);
}

function isPause(reason: string): reason is (typeof PAUSES)[number] {
  return (PAUSES as readonly string[]).includes(reason);
}

/** O motivo e o detalhe numa linha só de quem os lê; sem detalhe, só o motivo. */
function reasonText({ reason = '', detail = '' }: RunState): string {
  return detail === '' ? reason : `${reason}: ${detail}`;
}

/** O que a pessoa libera ao retomar: o limite inteiro de `runtime.json`, e só onde ele existe. */
export function releasesOf(reason: string, limits: Candidate['limits']): PendingItem['releases'] {
  if (limits === undefined) return undefined;
  if (reason === 'cost_limit') return limits.usd === undefined ? undefined : { usd: limits.usd };
  if (reason === 'time_limit') return limits.minutes === undefined ? undefined : { minutes: limits.minutes };
  return undefined;
}

type Fields = Pick<PendingItem, 'text' | 'since'> & { step?: string | null } & Partial<Pick<PendingItem, 'item' | 'options' | 'releases'>>;

function make(candidate: Candidate, kind: PendingKind, { step, item, text, options, releases, since }: Fields, now: number): PendingItem {
  return {
    run: candidate.id,
    project: candidate.state.project,
    repository: candidate.repository,
    title: candidate.title,
    kind,
    ...(step === undefined || step === null ? {} : { step }),
    ...(item === undefined ? {} : { item }),
    text,
    ...(options === undefined ? {} : { options }),
    ...(releases === undefined ? {} : { releases }),
    since,
    waiting_seconds: Math.max(0, Math.round((now - Date.parse(since)) / 1000)),
    seen: candidate.state.lastSeq,
  };
}

const GROUP_OF: Record<PendingKind, number> = { question: 0, approval: 0, pause: 0, failure: 0, case: 1, review: 2 };

/** Primeiro o que está parado, depois os casos, depois as avaliações; em cada grupo, da mais recente para a mais antiga. */
function byUrgency(x: PendingItem, y: PendingItem): number {
  return GROUP_OF[x.kind] - GROUP_OF[y.kind] || y.since.localeCompare(x.since) || x.run.localeCompare(y.run) || (y.item ?? 0) - (x.item ?? 0);
}
