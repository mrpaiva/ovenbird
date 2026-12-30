import { type Flow, hasProof, isDeliver, isProve, isTerminal, own } from './flow.ts';
import { failsWhole } from './proof.ts';
import { isAwaiting, type RunState } from './state.ts';

/** Em que coluna do quadro uma execução está. */
export type Column = 'queue' | 'proof' | 'code' | 'check' | 'you' | 'delivered';

export type Card = { run: string; project: string; title: string; column: Column };
export type Board = { v: 1; type: 'board'; at: string; cards: Card[]; projects: { key: string; name: string }[] };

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

/** Monta o quadro: um cartão por execução que não foi cancelada, e um projeto por chave, mesmo sem cartão. */
export function board(seen: readonly Seen[], at: string): Board {
  const projects = new Map<string, { key: string; name: string }>();
  const cards: Card[] = [];
  for (const one of seen) {
    const project = projectOf(one.project);
    if (!projects.has(project.key)) projects.set(project.key, project);
    const column = columnOf(one);
    if (column === undefined) continue;
    cards.push({ run: one.run, project: project.key, title: one.title === '' ? one.run : one.title, column });
  }
  return { v: 1, type: 'board', at, cards, projects: [...projects.values()] };
}

/** A chave de um projeto é o nome e a pasta do `project.json`, como em `projectKey` de `stats.ts`. Sem ele, `unknown` não coincide com nenhum. */
function projectOf(project: Seen['project']): { key: string; name: string } {
  if (project === undefined) return { key: 'unknown', name: 'projeto desconhecido' };
  return { key: JSON.stringify([project.name, project.repository]), name: project.name };
}

/** A coluna de uma execução, ou `undefined` quando ela é cancelada e não vira cartão. */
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
