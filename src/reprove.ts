import { findMove, shortName, type Move } from './branch.ts';
import { blockedMove, MAX_TRIES } from './delivering.ts';
import { conflictText } from './delivery.ts';
import { oneLine, Refused } from './system/index.ts';
import { deliverStep, type Flow, own, type Project } from './flow.ts';
import { Comparison, type Place } from './overlap.ts';
import { checkDelivered } from './publishing.ts';
import { reviewState, type RunState } from './state.ts';
import type { RunDir } from './store.ts';
import { BrokenCopy, onCopy, openObjects } from './worktree.ts';

/**
 * O que `reprove` vai provar: o passo que entrega, a base de hoje e a mudança já junta com ela. Recusa com o texto do
 * critério 3 da issue 44 quando não há o que refazer. Não grava nada: quem chama tem a trava, e só então grava.
 */
export function planReopening(run: RunDir, flow: Flow, project: Project, state: RunState): { step: string; base: string; tree: string; name: string } {
  const delivery = checkDelivered(run, state);
  if (reviewState(state.review) === 'refused') throw new Refused('você recusou esta entrega');
  if (delivery.from === undefined) throw new Refused('esta entrega não partiu de uma branch, e não há uma base de hoje para provar');
  const name = oneLine(shortName(delivery.from));
  try {
    return onCopy(() => {
      const copy = openObjects(run, project, delivery.base);
      const move: Move | undefined = findMove(copy, project.repository, delivery.from!, delivery.base, delivery.commit);
      if (move === undefined) throw new Refused(`a prova desta entrega já é da ${name} de hoje`);
      if (move.tip !== undefined) {
        const comparison = new Comparison();
        try {
          const place: Place = comparison.placeOf(project.repository);
          if (comparison.isIn(run.id, delivery, { place, tip: move.tip })) throw new Refused(`esta entrega já está na ${name}`);
        } finally {
          comparison.close();
        }
      }
      if (move.conflicts !== undefined && move.conflicts.length > 0) {
        throw new Refused(`a mudança dá conflito com ${name} em ${conflictText(move.conflicts)}; junte você mesmo, ou rode o ticket outra vez`);
      }
      if (move.tip === undefined) throw new Refused(`a ${name}, de onde esta entrega partiu, não existe mais`);
      const step = deliverStep(flow);
      if (step === undefined || own(flow.steps, step)!.next.base_changed === undefined) {
        throw new Refused(`o fluxo da execução ${run.id} não refaz a prova: o passo ${oneLine(step ?? 'deliver')} não tem base_changed em next`);
      }
      const blocked = blockedMove(copy, run.stage, name, { tip: move.tip, conflicts: move.conflicts, tree: move.tree }, state.broken?.base === move.tip && state.broken!.times >= MAX_TRIES);
      if (blocked !== undefined) throw new Refused(blocked.summary);
      return { step, base: move.tip, tree: move.tree!, name };
    });
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    throw new Refused(`não deu para conferir se esta prova ainda vale: ${oneLine(error.message)}`);
  }
}
