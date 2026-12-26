import fs from 'node:fs';
import { type Flow, hasProof, isTerminal, needsCopy, type Project, type Terminal } from './flow.ts';
import type { EventBody, Journal, Usage } from './journal.ts';
import { acquireLock } from './lock.ts';
import { computeState, type RunState } from './state.ts';
import { listRuns, readProject, type RunDir, viewRun } from './store.ts';
import { BrokenCopy, ChangedAfterProof, type Copy, createCopy, discard, dropCopy, findCommonDir, finishDrop, layTree, listCopies, onCopy, openCopy, saveChanges } from './worktree.ts';

/** A versão do ticket a que a cópia de trabalho pertence. */
export function workVersion(state: RunState): number {
  return state.ticket?.lastApproved ?? 1;
}

/**
 * Guarda o trabalho feito para uma versão do ticket que já foi trocada, e apaga a cópia dela. Código escrito
 * para o texto antigo pode contrariar o novo, então a versão nova começa limpa.
 */
export function retireCopies(run: RunDir, state: RunState, project: Project): void {
  const { whole, dropping } = listCopies(run);
  // Uma cópia só troca de nome depois de salva.
  for (const dir of dropping) finishDrop(dir, findCommonDir(project.repository));
  for (const dir of whole) {
    const version = Number(dir.slice(dir.lastIndexOf('-') + 1));
    if (version >= workVersion(state)) continue;
    const copy = openCopy(run, version, state.base!, project);
    saveChanges(copy, run.oldChanges(version));
    dropCopy(copy.dir, copy.commonDir);
  }
}

/**
 * A cópia desta versão do ticket. Antes de o primeiro passo usá-la, o que existir pode ter ficado pela metade: ela nasce de
 * novo, com a mudança que já havia, se a base mudou.
 */
export function prepareCopy(run: RunDir, state: RunState, project: Project): Copy {
  retireCopies(run, state, project);
  if (state.copied) return openCopy(run, workVersion(state), state.base!, project);
  const copy = createCopy(run, workVersion(state), state.base!, project);
  if (state.carried !== undefined) layTree(copy, state.carried);
  return copy;
}

/** O detalhe de `changed_after_proof`, que o passo de entrega e o fim da execução podem dar. */
export function changedText(id: string): string {
  return `a cópia de trabalho mudou depois da prova, então o que seria entregue não foi provado; para provar de novo: ovenbird resume ${id}`;
}

/** Apaga as cópias que uma queda deixou em execuções já encerradas, e só as que têm a mudança salva ou nada a salvar. */
export function dropLeftovers(): void {
  for (const run of listRuns()) {
    const { whole, dropping } = listCopies(run);
    if (whole.length + dropping.length === 0) continue;
    const { state } = viewRun(run);
    if (state === undefined || !isTerminal(state.status) || state.changes === undefined || state.changes.state === 'unsaved') continue;
    const lock = acquireLock(run.lock);
    if (lock === undefined) continue; // Quem encerrou ainda está apagando.
    dropCopies(run, readProject(run));
    fs.closeSync(lock);
  }
}

/** Uma cópia que não dá para apagar não muda o que já foi salvo, nem impede outra execução. */
function dropCopies(run: RunDir, { repository }: Project): void {
  try {
    const { whole, dropping } = listCopies(run);
    for (const dir of dropping) finishDrop(dir, findCommonDir(repository));
    for (const dir of whole) dropCopy(dir, findCommonDir(repository));
  } catch {
    // O próximo `run` tenta de novo.
  }
}

/**
 * Encerra a execução. A mudança é gravada e conferida antes do evento, e a cópia só é apagada depois dele,
 * e só quando não há mais nada nela a perder. Num fluxo que prova, só se entrega a árvore que foi julgada. Quem chama
 * tem a trava.
 */
export function endRun(run: RunDir, flow: Flow, journal: Journal, end: Terminal, usage?: Usage): void {
  if (!needsCopy(flow)) {
    journal.append({ type: 'ended', state: end });
    return;
  }
  const state = computeState(flow, journal.events);
  const project = readProject(run);
  // Encerrada no meio de um passo, as pastas dele ainda estão lá.
  for (const dir of [run.deliverable, run.out, run.desk, run.stage]) discard(dir);
  const proven = end === 'delivered' && hasProof(flow) ? (state.proof?.now?.tree ?? 'nenhuma') : undefined;
  let result: Pick<EventBody & { type: 'ended' }, 'changes' | 'detail'> = { changes: 'none' };
  try {
    onCopy(() => {
      retireCopies(run, state, project);
      if (!state.copied && state.carried === undefined) {
        if (proven !== undefined) throw new ChangedAfterProof();
        return;
      }
      const copy = prepareCopy(run, state, project);
      if (saveChanges(copy, run.changes, proven)) result = { changes: 'saved' };
    });
  } catch (error) {
    if (error instanceof ChangedAfterProof) {
      journal.append({ type: 'failed', step: state.previous!.step, reason: 'changed_after_proof', detail: changedText(run.id) });
      return;
    }
    if (!(error instanceof BrokenCopy)) throw error;
    if (proven !== undefined) {
      // Sem ler a cópia, não dá para dizer que ela é o que foi provado.
      journal.append({ type: 'failed', step: state.previous!.step, reason: 'copy_broken', detail: error.message });
      return;
    }
    result = { changes: 'unsaved', detail: error.message };
  }
  journal.append({ type: 'ended', state: end, ...result, ...(usage === undefined ? {} : { usage }) });
  if (result.changes !== 'unsaved') dropCopies(run, project);
}
