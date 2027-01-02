import fs from 'node:fs';
import path from 'node:path';
import { type Flow, hasProof, isTerminal, needsCopy, type Project, type Terminal } from './flow.ts';
import type { EventBody, Journal, Usage } from './journal.ts';
import { acquireLock } from './system/index.ts';
import { computeState, type RunState } from './state.ts';
import { listRuns, readProject, type RunDir, syncRun, viewRun } from './store.ts';
import { readIfThere, saveVersion } from './versions.ts';
import { BrokenCopy, ChangedAfterProof, type Copy, createCopy, discard, dropCopy, findCommonDir, finishDrop, layTree, listCopies, onCopy, openCopy, saveChanges, saveTree } from './worktree.ts';

/** A versão do ticket a que a cópia de trabalho pertence. */
export function workVersion(state: RunState): number {
  return state.ticket?.lastApproved ?? 1;
}

/**
 * Guarda o trabalho feito para uma versão do ticket que já foi trocada, e apaga a cópia dela. Código escrito
 * para o texto antigo pode contrariar o novo, então a versão nova começa limpa. Com `ending`, quem encerra: a cópia
 * que já foi salva e não pode ser apagada agora fica para a próxima limpeza, e o encerramento segue. Salvar nunca é tolerado.
 */
export function retireCopies(run: RunDir, state: RunState, project: Project, ending = false): void {
  // Ao encerrar, a mudança dessas cópias já está salva: se não dá para apagá-las agora, a próxima limpeza as tira.
  const drop = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      if (!ending) throw error;
    }
  };
  const { whole, dropping } = listCopies(run);
  // Uma cópia só troca de nome depois de salva.
  for (const dir of dropping) drop(() => finishDrop(dir, findCommonDir(project.repository)));
  const { older } = state;
  // Ela ia para uma base nova, e a cópia ainda era da antiga: o que vale é o que ia ser escrito.
  if (older?.carried !== undefined && !fs.existsSync(run.oldChanges(older.version))) saveTree(run, project, state.base!, older.carried, run.oldChanges(older.version));
  for (const dir of whole) {
    const version = Number(dir.slice(dir.lastIndexOf('-') + 1));
    if (version >= workVersion(state)) continue;
    // Já salva no fim de uma espera, contra a base antiga: comparar agora com a base nova desfaria a mudança da outra execução.
    const saved = older?.version === version && older.saved === true;
    if (!saved && (older?.version !== version || older.carried === undefined)) {
      saveChanges(openCopy(run, version, state.base!, project, older?.version === version ? older.laid : undefined), run.oldChanges(version));
    }
    drop(() => dropCopy(dir, findCommonDir(project.repository)));
  }
}

/**
 * A cópia desta versão do ticket. Antes de o primeiro passo usá-la, o que existir pode ter ficado pela metade: ela nasce de
 * novo, com a mudança que já havia, se a base mudou.
 */
export function prepareCopy(run: RunDir, state: RunState, project: Project): Copy {
  retireCopies(run, state, project);
  if (state.copied) return currentCopy(run, state, project);
  const copy = createCopy(run, workVersion(state), state.base!, project);
  return state.carried === undefined ? copy : layTree(copy, state.carried);
}

/** A cópia que já existe. */
export function currentCopy(run: RunDir, state: RunState, project: Project): Copy {
  return openCopy(run, workVersion(state), state.base!, project, state.laid);
}

/**
 * Guarda em `target` o trabalho atual, comparado com a base dele: a cópia, se há uma, ou a mudança que ainda não foi escrita nela.
 * Devolve `false` se não há mudança. Com `proven`, a mudança precisa ser a que foi provada.
 */
export function saveWork(run: RunDir, state: RunState, project: Project, target: string, proven?: string): boolean {
  if (state.copied) return saveChanges(currentCopy(run, state, project), target, proven);
  if (proven !== undefined) throw new ChangedAfterProof();
  return state.carried !== undefined && saveTree(run, project, state.base!, state.carried, target);
}

/** O detalhe de `changed_after_proof`, que o passo de entrega e o fim da execução podem dar. */
export function changedText(id: string): string {
  return `a cópia de trabalho mudou depois da prova, então o que seria entregue não foi provado; para provar de novo: ovenbird resume ${id}`;
}

/**
 * Apaga as cópias que uma queda deixou em execuções já encerradas, e só as que têm a mudança salva ou nada a salvar.
 * Não espera a trava de um repositório: se ela está ocupada, a sobra dele fica para a próxima vez.
 */
export function dropLeftovers(): void {
  for (const run of listRuns()) {
    const { whole, dropping } = listCopies(run);
    if (whole.length + dropping.length === 0) continue;
    const { state } = viewRun(run);
    if (state === undefined || !isTerminal(state.status) || state.changes === undefined || state.changes.state === 'unsaved') continue;
    const lock = acquireLock(run.lock);
    if (lock === undefined) continue; // Quem encerrou ainda está apagando.
    dropCopies(run, readProject(run), false);
    fs.closeSync(lock);
  }
}

/** Uma cópia que não dá para apagar não muda o que já foi salvo, nem impede outra execução. */
export function dropCopies(run: RunDir, { repository }: Project, wait: boolean): void {
  try {
    const { whole, dropping } = listCopies(run);
    for (const dir of dropping) finishDrop(dir, findCommonDir(repository), wait);
    for (const dir of whole) dropCopy(dir, findCommonDir(repository), wait);
  } catch {
    // O próximo `run` tenta de novo.
  }
}

/**
 * Encerra a execução. A mudança é gravada e conferida antes do evento, e a cópia só é apagada depois dele,
 * e só quando não há mais nada nela a perder. Num fluxo que prova, só se entrega a árvore que foi julgada. Quem chama
 * tem a trava.
 */
export function endRun(run: RunDir, flow: Flow, journal: Journal, end: Terminal, usage?: Usage, died: { died_at?: string } = {}): void {
  if (!needsCopy(flow)) {
    journal.append({ type: 'ended', state: end, ...died });
    return;
  }
  const state = computeState(flow, journal.events);
  const project = readProject(run);
  // Encerrada no meio de um passo, as pastas dele ainda estão lá.
  for (const dir of [run.deliverable, run.out, run.desk, run.stage]) discard(dir);
  if (end === 'cancelled' && state.reopened !== undefined) {
    cancelReopened(run, state, project, journal, usage, died);
    return;
  }
  const proven = end === 'delivered' && hasProof(flow) ? (state.proof?.now?.tree ?? 'nenhuma') : undefined;
  let result: Pick<EventBody & { type: 'ended' }, 'changes' | 'detail'> = { changes: 'none' };
  try {
    onCopy(() => {
      retireCopies(run, state, project, true);
      if (saveWork(run, state, project, run.changes, proven)) result = { changes: 'saved' };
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
    if (!state.copied && state.carried !== undefined) {
      // Nenhuma pasta tem a mudança: encerrada agora, ninguém mais a acharia.
      journal.append({ type: 'failed', step: state.current, reason: 'copy_broken', detail: `${error.message}; a mudança continua guardada na execução, e não numa pasta; quando resolver: ovenbird cancel ${run.id}, ou ovenbird resume ${run.id}` });
      return;
    }
    result = { changes: 'unsaved', detail: error.message };
  }
  journal.append({ type: 'ended', state: end, ...result, ...(usage === undefined ? {} : { usage }), ...died });
  if (result.changes !== 'unsaved') dropCopies(run, project, true);
}

/** Os arquivos que a entrega deixa e que uma nova prova reescreve: `entrega.md`, `pr.md` e `changes.patch`. */
const deliveredFiles = (run: RunDir): string[] => [run.delivery, run.pull, run.changes];

/**
 * Guarda a entrega que vai ser reaberta na pasta de número `number`. Um arquivo que não existe na origem some do destino,
 * porque a pasta pode ser de uma tentativa que caiu antes.
 */
export function keepDelivery(run: RunDir, number: number): void {
  const dir = run.deliveries(number);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of deliveredFiles(run)) copyOrDrop(file, path.join(dir, path.basename(file)));
  syncRun(run);
}

/** Devolve à execução os arquivos da entrega guardada na pasta `number`, como estavam antes da reabertura. */
export function restoreDelivery(run: RunDir, number: number): void {
  const dir = run.deliveries(number);
  if (!fs.existsSync(dir)) throw new BrokenCopy(`a cópia da entrega anterior sumiu: ${dir}`);
  for (const file of deliveredFiles(run)) copyOrDrop(path.join(dir, path.basename(file)), file);
  syncRun(run);
}

function copyOrDrop(from: string, to: string): void {
  if (!fs.existsSync(from)) {
    fs.rmSync(to, { force: true });
    return;
  }
  saveVersion(to, fs.readFileSync(from));
}

/**
 * A entrega nova já estava escrita, e os textos da antiga voltaram: um cancelamento caiu antes do evento. Compara a
 * `entrega.md`, que traz o commit da base; o `pr.md` novo pode sair igual ao antigo.
 */
export function isHalfAbandoned(run: RunDir, { reopened, delivery, earlier }: RunState): boolean {
  if (reopened === undefined || delivery === undefined || delivery.base === earlier.at(-1)!.delivery.base) return false;
  const kept = readIfThere(path.join(run.deliveries(earlier.length), path.basename(run.delivery)));
  return kept !== undefined && kept === readIfThere(run.delivery);
}

/**
 * Cancela uma nova prova: a entrega de antes volta com os arquivos dela, e o que a nova prova escreveu não é guardado.
 * Os arquivos voltam antes do evento, para uma queda no meio poder ser repetida.
 */
function cancelReopened(run: RunDir, state: RunState, project: Project, journal: Journal, usage: Usage | undefined, died: { died_at?: string }): void {
  try {
    onCopy(() => restoreDelivery(run, state.earlier.length));
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    journal.append({ type: 'failed', step: state.current, reason: 'copy_broken', detail: `${error.message}; quando resolver: ovenbird cancel ${run.id}`, ...(usage === undefined ? {} : { usage }) });
    return;
  }
  journal.append({ type: 'ended', state: 'cancelled', ...(usage === undefined ? {} : { usage }), ...died });
  dropCopies(run, project, true);
}
