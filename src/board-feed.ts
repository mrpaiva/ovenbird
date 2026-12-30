// O quadro, uma vez: lê as execuções do disco, escreve uma linha JSON na saída padrão e sai com 0. Só lê.
import { board, type Seen } from './board.ts';
import { awaitedNow } from './dependency.ts';
import { isConducted } from './lock.ts';
import { readBaseline } from './prover.ts';
import { readMachine } from './slots.ts';
import { isAwaiting, type RunState } from './state.ts';
import { listRuns, readProject, type RunDir, type RunView, viewRun } from './store.ts';

/** O texto que `currentTitle` devolve quando não acha nenhuma cópia do ticket. Aqui conta como sem título. */
const NO_COPY = '(ticket sem cópia)';

/** O nome e a pasta do projeto, se o `project.json` pode ser lido. */
function projectOf(run: RunDir): Seen['project'] {
  try {
    const { name, repository } = readProject(run);
    return typeof name === 'string' && name.trim() !== '' ? { name, repository } : undefined;
  } catch {
    return undefined;
  }
}

/** Só num passo de testes que está rodando, sem começar, e com a base gravada: é o único caso em que a coluna depende da evidência. */
function hasEvidence(run: RunDir, state: RunState): boolean {
  if (state.status !== 'running' || state.started || state.baseline === undefined) return false;
  return readBaseline(run, state.baseline) !== undefined;
}

/** O que falta em cada dependência de uma espera de outra execução, para o cartão. Um erro ao conferir não derruba o quadro. */
function awaitedOf(run: RunDir, state: RunState, views: RunView[]): Seen['awaited'] {
  if (!isAwaiting(state)) return undefined;
  try {
    return awaitedNow(run, readProject(run), state, views).waits_for.map(({ stuck }) => stuck);
  } catch (error) {
    // Um erro ao conferir não derruba o quadro: vira um item preso, e a execução fica em `you`.
    return [`não deu para conferir: ${(error as Error).message}`];
  }
}

/** Se a execução tem condutor vivo. Um erro ao olhar a trava não derruba o quadro: conta como sem condutor. */
function conductedOf(run: RunDir): boolean {
  try {
    return isConducted(run.lock);
  } catch {
    return false;
  }
}

/** Uma execução como o quadro a vê. Uma que não pode ser lida sai sem fluxo nem estado, e com o condutor vivo, se há. */
function look(view: RunView, views: RunView[], hasBadMachine: boolean): Seen {
  const { run } = view;
  const project = projectOf(run);
  const title = view.title === NO_COPY ? '' : view.title;
  try {
    const { flow, state } = view;
    if (flow !== undefined && state !== undefined) {
      return { run: run.id, title, project, flow, state, hasEvidence: hasEvidence(run, state), hasBadMachine, awaited: awaitedOf(run, state, views) };
    }
  } catch {
    // Uma evidência que não pode ser lida deixa a execução em `you`, e não derruba o quadro.
  }
  return { run: run.id, title, project, hasEvidence: false, isConducted: conductedOf(run) };
}

const views = listRuns().map((run) => viewRun(run));
// O `machine.json` é lido uma vez, para todos os cartões seguirem a mesma leitura.
const hasBadMachine = 'problem' in readMachine();
process.stdout.write(`${JSON.stringify(board(views.map((view) => look(view, views, hasBadMachine)), new Date().toISOString()))}\n`);
