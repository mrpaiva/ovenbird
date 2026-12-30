import { type Flow, hasProof, isDeliver, isProve, isTerminal, own } from './flow.ts';
import { failsWhole } from './proof.ts';
import { isAdjusted } from './review.ts';
import { isAwaiting, reviewState, type RunState } from './state.ts';
import { isExample } from './stats.ts';

/** Em que coluna do quadro uma execução está. */
export type Column = 'queue' | 'proof' | 'code' | 'check' | 'you' | 'delivered';

/** A ordem das colunas na tela. */
const COLUMNS: readonly Column[] = ['queue', 'proof', 'code', 'check', 'you', 'delivered'];

/** Quanto tempo uma entrega que não pede mais nada fica no quadro, contado da entrega. */
const KEPT_MS = 7 * 86_400_000;

/** `review` é o texto da avaliação, e só vem em `delivered`. */
export type Card = { run: string; project: string; title: string; column: Column; review?: string };
export type Board = {
  v: 1;
  type: 'board';
  at: string;
  cards: Card[];
  /** `cancelled` e `old` contam o que ficou fora do quadro: as canceladas e as entregas antigas. */
  projects: { key: string; name: string; cancelled: number; old: number }[];
};

/**
 * Uma execução como o disco a mostra. `project` falta quando o `project.json` não pôde ser lido; `flow` e `state` faltam
 * quando a execução não pôde ser lida; `hasEvidence` diz se a evidência dos testes do projeto está inteira.
 */
export type Seen = {
  run: string;
  title: string;
  project?: { name: string; repository: string };
  flow?: Flow;
  state?: RunState;
  hasEvidence: boolean;
};

/**
 * Monta o quadro: um cartão por execução que está no quadro, na ordem da tela, e um projeto por chave, mesmo sem cartão. As
 * canceladas e as entregas antigas não viram cartão: contam no projeto, em `cancelled` e `old`.
 */
export function board(seen: readonly Seen[], at: string): Board {
  const projects = new Map<string, { key: string; name: string; cancelled: number; old: number }>();
  const shown: { card: Card; when: string | undefined }[] = [];
  for (const one of seen) {
    const project = projectOf(one.project);
    if (!projects.has(project.key)) projects.set(project.key, { ...project, cancelled: 0, old: 0 });
    const counts = projects.get(project.key)!;
    const place = placeOf(one, at);
    if (place === 'old') counts.old += 1;
    else if (place === 'cancelled') counts.cancelled += 1;
    else {
      const card: Card = { run: one.run, project: project.key, title: one.title === '' ? one.run : one.title, ...place };
      shown.push({ card, when: whenOf(place.column, one.state) });
    }
  }
  const cards = shown.toSorted(byScreen).map(({ card }) => card);
  return { v: 1, type: 'board', at, cards, projects: [...projects.values()] };
}

/** Onde uma execução fica: fora do quadro (cancelada, ou entrega antiga), ou num cartão, com o texto da avaliação se é entrega. */
type Place = 'old' | 'cancelled' | { column: Column; review?: string };

function placeOf(one: Seen, at: string): Place {
  const column = columnOf(one);
  if (column === undefined) return 'cancelled';
  if (column !== 'delivered') return { column };
  try {
    const state = one.state!;
    // Sete dias exatos ainda aparecem. Uma data ilegível também mantém o cartão, porque a comparação dá falso.
    if (!asksMore(state) && Date.parse(at) - Date.parse(state.endedAt!) > KEPT_MS) return 'old';
    const review = reviewText(state);
    return review === undefined ? { column } : { column, review };
  } catch {
    // Uma avaliação que não dá para entender não pode derrubar o quadro nem sumir: a pessoa precisa olhar.
    return { column: 'you' };
  }
}

/** Uma entrega ainda pede algo: uma recusa ou um defeito sem caso, ou uma avaliação que falta fora dos exemplos. */
function asksMore(state: RunState): boolean {
  if (state.review.items.some(({ case: recorded }) => recorded === undefined)) return true;
  return reviewState(state.review) === 'unreviewed' && !isExample(state.project);
}

/** O texto da avaliação de uma entrega. Um exemplo sem avaliação não tem texto. */
function reviewText(state: RunState): string | undefined {
  switch (reviewState(state.review)) {
    case 'unreviewed':
      return isExample(state.project) ? undefined : 'Falta avaliar';
    case 'accepted':
      return isAdjusted(state.review.accepted?.compared) ? 'Aceita com ajuste' : '✓ Aceita';
    case 'defective':
      return 'Aceita, com defeito depois';
    case 'refused':
      return 'Recusada';
  }
}

/** A hora que ordena um cartão dentro da coluna. `undefined` vai ao fim da coluna. */
function whenOf(column: Column, state: RunState | undefined): string | undefined {
  if (column === 'delivered') return state?.endedAt;
  // Em "Sua vez", a espera conta do último evento, e só quando a execução está parada de verdade.
  if (column === 'you') return state?.status === 'waiting' || state?.status === 'failed' ? state.lastAt : undefined;
  return state?.createdAt;
}

type Shown = { card: Card; when: string | undefined };

/** A ordem da tela: pela coluna; dentro dela, pela hora, e no empate, pelo identificador. */
function byScreen(a: Shown, b: Shown): number {
  const byColumn = COLUMNS.indexOf(a.card.column) - COLUMNS.indexOf(b.card.column);
  if (byColumn !== 0) return byColumn;
  return compareWhen(a.when, b.when, a.card.column === 'delivered') || a.card.run.localeCompare(b.card.run);
}

/** Sem hora, vai ao fim. Entre horas, a mais antiga primeiro, ou a mais nova primeiro quando `newestFirst`. Como `byNewest`, de `stats.ts`. */
function compareWhen(a: string | undefined, b: string | undefined, newestFirst: boolean): number {
  if (a === undefined || b === undefined) return (a === undefined ? 1 : 0) - (b === undefined ? 1 : 0);
  const order = a.localeCompare(b);
  return newestFirst ? -order : order;
}

/** A chave de um projeto é o nome e a pasta do `project.json`, como em `projectKey` de `stats.ts`. Sem ele, `unknown` não coincide com nenhum. */
function projectOf(project: Seen['project']): { key: string; name: string } {
  if (project === undefined) return { key: 'unknown', name: 'projeto desconhecido' };
  return { key: JSON.stringify([project.name, project.repository]), name: project.name };
}

/** A coluna de uma execução, ou `undefined` quando ela é cancelada. Uma entrega antiga sai do quadro depois, em `placeOf`. */
export function columnOf(one: Seen): Column | undefined {
  try {
    const { flow, state } = one;
    // Sem o fluxo ou o estado, a execução não pode ser lida: ela precisa da pessoa, e não some do quadro.
    if (flow === undefined || state === undefined) return 'you';
    switch (state.status) {
      case 'cancelled':
        return undefined;
      case 'delivered':
        return 'delivered';
      case 'waiting':
        return isAwaiting(state) ? 'queue' : 'you';
      case 'running':
        return runningColumn(flow, state, one.hasEvidence);
      default:
        // Parada, falhada ou um estado que este quadro não conhece: a pessoa precisa olhar.
        return 'you';
    }
  } catch {
    // Um fluxo ou um estado que não dá para entender não pode derrubar o quadro.
    return 'you';
  }
}

function runningColumn(flow: Flow, state: RunState, hasEvidence: boolean): Column {
  if (state.queued !== undefined) return state.queued === 'agent' || state.queued === 'proof' ? 'queue' : 'you';
  // Com o próximo passo de pessoa, ou com o fim, vale a coluna do último trabalho feito.
  if (isTerminal(state.current) || own(flow.steps, state.current)?.kind === 'person') {
    const last = state.lastWork?.result.step;
    return last === undefined ? 'queue' : stepColumn(flow, state, last);
  }
  if (runsChecks(flow, state, hasEvidence)) return 'proof';
  return stepColumn(flow, state, state.current);
}

/**
 * Os testes do projeto no código de partida precisam rodar antes do próximo passo. É a mesma conta de `needsBaseline`, em
 * `src/proving.ts`, com uma diferença: num passo que já começou, vale a coluna do passo. `needsBaseline` pede o `Journal` e o
 * ticket aprovado, que o quadro não tem, e por isso a conta é refeita aqui, com as mesmas funções.
 */
function runsChecks(flow: Flow, state: RunState, hasEvidence: boolean): boolean {
  if (state.started || !hasProof(flow)) return false;
  const step = own(flow.steps, state.current);
  if (step === undefined || !(step.kind === 'agent' || isProve(step))) return false;
  if (state.baseline === undefined || !hasEvidence) return true;
  // Antes do primeiro agente, um item que falha inteiro para a execução uma vez, e avisa a pessoa.
  const untold = state.toldFailing !== true && ![...state.visits.keys()].some((name) => own(flow.steps, name)?.kind === 'agent');
  return untold && state.baseline.checks.some(failsWhole);
}

const ROLE_COLUMN: Record<string, Column> = { tester: 'proof', planner: 'code', implementer: 'code', reviewer: 'check' };

/** A coluna de um passo pelo tipo e pelo papel dele. O nome nunca entra. */
function stepColumn(flow: Flow, state: RunState, name: string): Column {
  const step = own(flow.steps, name);
  if (step === undefined) return 'you';
  if (step.kind === 'agent') return own(ROLE_COLUMN, step.role) ?? 'you';
  if (isProve(step)) {
    if (step.prove === 'old') return 'proof';
    return step.prove === 'new' ? 'check' : 'you';
  }
  if (isDeliver(step)) return 'check';
  if (step.kind === 'script') {
    // Um script antes do implementador, num fluxo que o tem, ainda é prova do código de partida.
    const hasImplementer = Object.values(flow.steps).some((other) => other.kind === 'agent' && other.role === 'implementer');
    return hasImplementer && state.attempts.length === 0 ? 'proof' : 'check';
  }
  return 'you';
}
