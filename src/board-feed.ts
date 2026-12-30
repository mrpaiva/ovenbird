// O quadro, uma vez: lê as execuções do disco, escreve uma linha JSON na saída padrão e sai com 0. Só lê.
import { board, type Seen } from './board.ts';
import { readBaseline } from './prover.ts';
import type { RunState } from './state.ts';
import { listRuns, readProject, type RunDir, viewRun } from './store.ts';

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
function hasEvidence(run: RunDir, state: RunState | undefined): boolean {
  if (state === undefined || state.status !== 'running' || state.started || state.baseline === undefined) return false;
  return readBaseline(run, state.baseline) !== undefined;
}

function look(run: RunDir): Seen {
  const view = viewRun(run);
  const project = projectOf(run);
  const title = view.title === NO_COPY ? '' : view.title;
  try {
    return { run: run.id, title, project, flow: view.flow, state: view.state, hasEvidence: hasEvidence(run, view.state) };
  } catch {
    // Uma evidência que não pode ser lida deixa a execução em `you`, e não derruba o quadro.
    return { run: run.id, title, project, hasEvidence: false };
  }
}

process.stdout.write(`${JSON.stringify(board(listRuns().map(look), new Date().toISOString()))}\n`);
