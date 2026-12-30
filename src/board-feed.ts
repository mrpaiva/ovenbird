// O quadro, uma vez: lê as execuções do disco, escreve uma linha JSON na saída padrão e sai com 0. Só lê.
import { board, type Seen } from './board.ts';
import { awaitedNow } from './dependency.ts';
import { isConducted } from './lock.ts';
import { readBaseline } from './prover.ts';
import { queueOf, readMachine } from './slots.ts';
import { isAwaiting, type RunState } from './state.ts';
import { listRuns, readProject, type RunDir, type RunView, viewRun } from './store.ts';

/** O texto que `currentTitle` devolve quando não acha nenhuma cópia do ticket. Aqui conta como sem título. */
const NO_COPY = '(ticket sem cópia)';

/** O título de uma execução no quadro. Sem cópia do ticket, é vazio, e o cartão mostra o identificador. */
function titleOf(view: RunView): string {
  return view.title === NO_COPY ? '' : view.title;
}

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

/**
 * O que falta em cada dependência de uma espera de outra execução, para o cartão, e o título da primeira que falta.
 * Um erro ao conferir não derruba o quadro.
 */
function awaitedOf(run: RunDir, state: RunState, views: RunView[]): Pick<Seen, 'awaited' | 'awaitedTitle'> {
  if (!isAwaiting(state)) return {};
  try {
    const { waits_for } = awaitedNow(run, readProject(run), state, views);
    const first = waits_for[0]?.run;
    // Sem execução na primeira que falta, não há título: a frase diz só `Espera outra execução.`.
    const other = first === undefined || first === null ? undefined : views.find((view) => view.run.id === first);
    const awaitedTitle = other === undefined ? undefined : titleOf(other) || other.run.id;
    return { awaited: waits_for.map(({ stuck }) => stuck), ...(awaitedTitle === undefined ? {} : { awaitedTitle }) };
  } catch (error) {
    // Um erro ao conferir não derruba o quadro: vira um item preso, e a execução fica em `you`.
    return { awaited: [`não deu para conferir: ${(error as Error).message}`] };
  }
}

/** O lugar na fila de uma execução numa vaga, se deu para saber. Um erro ao ler a fila só tira a posição; a coluna segue. */
function positionOf(run: RunDir, state: RunState): number | undefined {
  if (state.status !== 'running' || state.queued === undefined) return undefined;
  try {
    const queue = queueOf(state.queued, run.id);
    return queue !== undefined && 'position' in queue ? queue.position : undefined;
  } catch {
    return undefined;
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
  const title = titleOf(view);
  try {
    const { flow, state } = view;
    if (flow !== undefined && state !== undefined) {
      return {
        run: run.id,
        title,
        project,
        flow,
        state,
        hasEvidence: hasEvidence(run, state),
        hasBadMachine,
        position: positionOf(run, state),
        ...awaitedOf(run, state, views),
      };
    }
  } catch {
    // Uma evidência que não pode ser lida deixa a execução em `you`, e não derruba o quadro.
  }
  return { run: run.id, title, project, hasEvidence: false, isConducted: conductedOf(run) };
}

const views = listRuns().map((run) => viewRun(run));
// O `machine.json` é lido uma vez, para a coluna de todos os cartões seguir a mesma leitura. A posição na fila lê o arquivo por conta própria, em `queueOf`.
const hasBadMachine = 'problem' in readMachine();
process.stdout.write(`${JSON.stringify(board(views.map((view) => look(view, views, hasBadMachine)), new Date().toISOString()))}\n`);
