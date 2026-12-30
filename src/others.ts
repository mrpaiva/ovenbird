// As outras execuções, para quem trabalha numa: confere se dá para esperar pela que um agente apontou, e, se não dá, por quê. Só lê o git e as execuções; não grava nada, e não espera por nenhuma delas.
import { issueOf, keyOf } from './after.ts';
import { shortName } from './delivery.ts';
import { oneLine } from './errors.ts';
import { deliverStep, type Flow, type Project } from './flow.ts';
import type { WaitsOn } from './journal.ts';
import { attempt, Comparison, folderExists, isSamePlace, type Place, repositoryOf } from './overlap.ts';
import { reviewState, type RunState } from './state.ts';
import { findRun, type RunDir, viewRun } from './store.ts';

/** Espera pela execução apontada (`wait`), ou a pergunta segue à pessoa: sem motivo (`ask`), ou com o motivo que a linha do resumo diz. */
export type Pointed = 'wait' | 'ask' | { why: string };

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
    const why = reasonFor({ name, self: run, here, base, from, tip, comparison, released: state.released });
    return why === undefined ? 'wait' : { why };
  } finally {
    comparison.close();
  }
}

/** O que impede a espera, na ordem do ticket: `undefined` se dá para esperar. */
function reasonFor({ name, self, here, base, from, tip, comparison, released }: {
  name: string; self: RunDir; here: Place; base: string; from: string; tip: string; comparison: Comparison; released: readonly WaitsOn[];
}): string | undefined {
  if (name === self.id) return 'é esta execução';
  const other = findRun(name);
  if (other === undefined) return 'não existe neste repositório';
  const repository = repositoryOf(other);
  if (repository === undefined) return 'não pode ser lida';
  // Uma pasta que ainda existe tem de ser do mesmo repositório. Uma pasta sumida é conferida depois, pela junção.
  if (folderExists(repository)) {
    const place = attempt(() => comparison.placeOf(repository));
    if (place === undefined || !isSamePlace(place, here)) return 'não existe neste repositório';
  }
  const view = viewRun(other);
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
