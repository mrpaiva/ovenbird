// As outras execuções, para quem trabalha numa: confere se dá para esperar pela que um agente apontou, e, se não dá, por quê; e lista as que ainda vão trazer algo, para os agentes. Só lê o git e as execuções; não grava nada, e não espera por nenhuma delas.
import { issueOf, keyOf, nameOf, stepOf, type Who } from './after.ts';
import { shortName } from './branch.ts';
import { oneLine } from './system/index.ts';
import { deliverStep, type Flow, type Project } from './flow.ts';
import type { WaitsOn } from './journal.ts';
import { attempt, Comparison, folderExists, isSamePlace, type Place, repositoryOf } from './overlap.ts';
import { whoOf } from './dependency.ts';
import { isAwaiting, reviewState, type RunState } from './state.ts';
import { listRuns, findRun, type RunDir, viewRun, type RunView } from './store.ts';
import { readCopy } from './versions.ts';
import { readTicket } from './ticket.ts';

/** Espera pela execução apontada (`wait`), ou a pergunta segue à pessoa: sem motivo (`ask`), ou com o motivo que a linha do resumo diz. */
export type Pointed = 'wait' | 'ask' | { why: string };

/** Uma execução que ainda vai trazer algo, como a lista de um agente a mostra: o nome, o título, o estado e os arquivos. */
export type OtherRun = { run: string; title: string; state: string; files: string[] };

/** Quantas outras execuções uma conversa recebe, da mais nova para a mais antiga. */
const MAX_OTHERS = 10;

/**
 * Quem a execução `run` pode esperar, quando um agente aponta `name`. Sem a base ou a branch de partida desta execução, ou
 * sem um jeito de entregar nela, a pergunta segue à pessoa sem a linha. `BrokenCopy` sai daqui: quem chama a trata.
 */
export function judgePointed(name: string, run: RunDir, flow: Flow, project: Project, state: RunState): Pointed {
  const { base, from } = state;
  if (base === undefined || from === undefined || deliverStep(flow) === undefined) return 'ask';
  const comparison = new Comparison();
  try {
    const here = comparison.placeOf(project.repository);
    const tip = comparison.refsOf(here).get(from);
    if (tip === undefined) return 'ask';
    const why = reasonFor({ name, self: run.id, here, base, from, tip, comparison, released: state.released });
    return why === undefined ? 'wait' : { why };
  } finally {
    comparison.close();
  }
}

/** O que impede a espera, na ordem do ticket: `undefined` se dá para esperar. */
function reasonFor({ name, self, here, base, from, tip, comparison, released, view: known }: {
  name: string; self: string | undefined; here: Place; base: string; from: string; tip: string; comparison: Comparison; released: readonly WaitsOn[]; view?: RunView;
}): string | undefined {
  if (name === self) return 'é esta execução';
  const other = findRun(name);
  if (other === undefined) return 'não existe neste repositório';
  const repository = repositoryOf(other);
  if (repository === undefined) return 'não pode ser lida';
  // Uma pasta que ainda existe tem de ser do mesmo repositório. Uma pasta sumida é conferida depois, pela junção.
  if (folderExists(repository)) {
    const place = attempt(() => comparison.placeOf(repository));
    if (place === undefined || !isSamePlace(place, here)) return 'não existe neste repositório';
  }
  const view = known ?? viewRun(other);
  const { state: theirs, flow: theirFlow } = view;
  if (theirs === undefined || theirFlow === undefined) {
    return folderExists(repository) ? 'não pode ser lida' : 'não existe neste repositório';
  }
  const delivery = theirs.status === 'delivered' ? theirs.delivery : undefined;
  if (delivery !== undefined && comparison.isIn(other.id, delivery, { place: here, tip: base })) return `já está na ${oneLine(shortName(from))}`;
  // A mesma dependência, citada pela issue dela, também conta: `#25` é o `25.md`.
  const issue = issueOf(theirs.ticket?.source ?? '');
  const sent = new Set(released.map(keyOf));
  if (sent.has(keyOf({ run: name })) || (issue !== undefined && sent.has(keyOf({ issue: `#${issue}` })))) return 'você mandou seguir sem ela';
  // Junta depois que esta execução começou: a espera acaba na hora, e o trabalho recomeça sobre a base de hoje.
  if (delivery !== undefined && comparison.isIn(other.id, delivery, { place: here, tip })) return undefined;
  if (!folderExists(repository)) return 'não existe neste repositório';
  if (theirs.status === 'cancelled') return 'foi cancelada';
  if (theirs.status === 'delivered' && reviewState(theirs.review) === 'refused') return 'você a recusou';
  if (deliverStep(theirFlow) === undefined || (theirs.status === 'delivered' && delivery === undefined)) return 'não cria uma branch';
  return undefined;
}

/** O que a lista mostra do estado de uma execução. `joined` vale só para uma entregue que já foi juntada depois que esta começou. */
export function stateText(state: RunState, joined: boolean): string {
  if (isAwaiting(state)) return 'espera outra execução';
  if (state.status === 'running') return `em ${stepOf(state)}`;
  if (state.status === 'waiting') return `espera a pessoa em ${stepOf(state)}`;
  if (state.status === 'failed') return `falhou em ${stepOf(state)}`;
  return joined ? 'entregue, e já juntada depois que esta começou' : 'entregue, e ainda não juntada';
}

/**
 * As outras execuções do repositório que ainda vão trazer algo, da mais nova para a mais antiga, até `MAX_OTHERS`. Quem
 * pergunta é `who`, e `released` são as que a pessoa mandou não esperar: elas saem daqui e aparecem à parte. Sem a base,
 * a branch de partida, ou com uma delas que o git não acha, a lista é vazia. Uma execução que não dá para ler sai da lista.
 */
export function otherRuns(who: Who, released: readonly WaitsOn[] = []): OtherRun[] {
  const { base, from } = who;
  if (base === undefined || from === undefined) return [];
  const comparison = new Comparison();
  try {
    const here = attempt(() => comparison.placeOf(who.project.repository));
    const tip = here === undefined ? undefined : attempt(() => comparison.refsOf(here).get(from));
    if (here === undefined || tip === undefined) return [];
    const views = (attempt(() => listRuns()) ?? []).map((run) => viewRun(run))
      .sort((a, b) => (b.state?.createdAt ?? '').localeCompare(a.state?.createdAt ?? '') || b.run.id.localeCompare(a.run.id));
    const out: OtherRun[] = [];
    for (const view of views) {
      if (out.length === MAX_OTHERS) break;
      const item = attempt(() => otherOf(view, { who, base, from, here, tip, comparison, released }));
      if (item !== undefined) out.push(item);
    }
    return out;
  } finally {
    comparison.close();
  }
}

/** A linha de uma execução da lista, ou nada, se ela não deve aparecer. */
function otherOf(view: RunView, { who, base, from, here, tip, comparison, released }: {
  who: Who; base: string; from: string; here: Place; tip: string; comparison: Comparison; released: readonly WaitsOn[];
}): OtherRun | undefined {
  const { run, state } = view;
  if (state === undefined) return undefined;
  if (reviewState(state.review) === 'refused') return undefined;
  const reason = reasonFor({ name: run.id, self: who.run, here, base, from, tip, comparison, released, view });
  if (reason !== undefined) return undefined;
  const delivery = state.status === 'delivered' ? state.delivery : undefined;
  const joined = delivery !== undefined && tip !== base && comparison.isIn(run.id, delivery, { place: here, tip });
  const repository = repositoryOf(run);
  const files = delivery === undefined
    ? plannedFiles(run, state)
    : attempt(() => comparison.changedFiles(placeFor(repository, here, comparison), delivery)) ?? [];
  return { run: run.id, title: view.title, state: stateText(state, joined), files };
}

/** O lugar em que a entrega de uma execução é lida: a pasta do repositório dela, se ainda existe; senão, o daqui. */
function placeFor(repository: string | undefined, here: Place, comparison: Comparison): Place {
  if (repository === undefined || !folderExists(repository)) return here;
  return attempt(() => comparison.placeOf(repository)) ?? here;
}

/** Antes da entrega, os arquivos são os de `## Scope` do ticket. Sem uma cópia boa dele, nenhum. */
function plannedFiles(run: RunDir, state: RunState): string[] {
  if (state.ticket === undefined) return [];
  const copy = readCopy(run, state.ticket);
  return copy.state === 'ok' ? readTicket(copy.text).scope?.files ?? [] : [];
}

/**
 * O que um agente recebe de outras execuções, ao começar uma conversa: a lista e as que a pessoa mandou não esperar. Sem
 * base, sem branch de partida, ou num fluxo que não cria uma branch, nada: a seção não aparece. Quem revisa não recebe a lista.
 */
export function briefOthers(run: RunDir, flow: Flow, project: Project, state: RunState): { others?: OtherRun[]; released?: string[] } {
  const { base, from } = state;
  if (base === undefined || from === undefined || deliverStep(flow) === undefined) return {};
  return { others: otherRuns(whoOf(run, project, state), state.released), released: state.released.map(nameOf) };
}
