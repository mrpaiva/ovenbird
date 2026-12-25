import fs from 'node:fs';
import { type Flow, isTerminal, needsCopy, type Project, type Terminal } from './flow.ts';
import type { EventBody, Journal, Usage } from './journal.ts';
import { acquireLock } from './lock.ts';
import { computeState, type RunState } from './state.ts';
import { listRuns, readProject, type RunDir, viewRun } from './store.ts';
import { BrokenCopy, dropCopy, findCommonDir, finishDrop, listCopies, onCopy, openCopy, restore, saveChanges } from './worktree.ts';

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
 * e só quando não há mais nada nela a perder. Quem chama tem a trava.
 */
export function endRun(run: RunDir, flow: Flow, journal: Journal, end: Terminal, usage?: Usage): void {
  if (!needsCopy(flow)) {
    journal.append({ type: 'ended', state: end });
    return;
  }
  const state = computeState(flow, journal.events);
  const project = readProject(run);
  let result: Pick<EventBody & { type: 'ended' }, 'changes' | 'detail'> = { changes: 'none' };
  try {
    onCopy(() => {
      retireCopies(run, state, project);
      if (!state.copied) return;
      const copy = openCopy(run, workVersion(state), state.base!, project);
      // Encerrada no meio de um script isolado, a cópia ainda tem o que ele deixou.
      if (state.started && state.session === undefined && state.tree !== undefined) restore(copy, state.tree);
      if (saveChanges(copy, run.changes)) result = { changes: 'saved' };
    });
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    result = { changes: 'unsaved', detail: error.message };
  }
  journal.append({ type: 'ended', state: end, ...result, ...(usage === undefined ? {} : { usage }) });
  if (result.changes !== 'unsaved') dropCopies(run, project);
}
