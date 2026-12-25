import fs from 'node:fs';
import path from 'node:path';
import { type Flow, isTerminal, needsCopy, type Terminal } from './flow.ts';
import type { EventBody, Journal, Usage } from './journal.ts';
import { acquireLock } from './lock.ts';
import { computeState, type RunState } from './state.ts';
import { listRuns, readProject, type RunDir, viewRun } from './store.ts';
import { BrokenCopy, type Copy, dropCopy, findCommonDir, openCopy, restore, saveChanges } from './worktree.ts';

/** A versão do ticket a que a cópia de trabalho pertence. */
export function workVersion(state: RunState): number {
  return state.ticket?.lastApproved ?? 1;
}

/** As cópias que uma versão do ticket deixou nesta pasta. */
function copies(run: RunDir): string[] {
  return fs.readdirSync(run.dir).filter((name) => /^worktree-\d+$/.test(name)).map((name) => path.join(run.dir, name));
}

/** Apaga as cópias que uma queda deixou em execuções já encerradas, e só as que têm a mudança salva ou nada a salvar. */
export function dropLeftovers(): void {
  for (const run of listRuns()) {
    if (copies(run).length === 0) continue;
    const { state } = viewRun(run);
    if (state === undefined || !isTerminal(state.status) || state.changes === undefined || state.changes.state === 'unsaved') continue;
    const lock = acquireLock(run.lock);
    if (lock === undefined) continue; // Quem encerrou ainda está apagando.
    try {
      for (const dir of copies(run)) dropCopy(dir, findCommonDir(readProject(run).repository));
    } catch {
      // Um repositório que não existe mais não pode impedir a execução que está começando.
    } finally {
      fs.closeSync(lock);
    }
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
  let copy: Copy | undefined;
  let result: Pick<EventBody & { type: 'ended' }, 'changes' | 'detail'> = { changes: 'none' };
  try {
    if (state.copied) {
      copy = openCopy(run, workVersion(state), state.base!, readProject(run));
      // Encerrada no meio de um script isolado, a cópia ainda tem o que ele deixou.
      if (state.started && state.session === undefined && state.tree !== undefined) restore(copy, state.tree);
      if (saveChanges(copy, run.changes)) result = { changes: 'saved' };
    }
  } catch (error) {
    if (!(error instanceof BrokenCopy) && (error as NodeJS.ErrnoException).code === undefined) throw error;
    result = { changes: 'unsaved', detail: (error as Error).message };
  }
  journal.append({ type: 'ended', state: end, ...result, ...(usage === undefined ? {} : { usage }) });
  if (result.changes !== 'unsaved' && copy !== undefined) dropCopy(copy.dir, copy.commonDir);
}
