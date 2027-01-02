// A leitura de uma execução para quem a mostra: `look` dá o que o cartão do quadro usa, e `workOf`, o tempo e o gasto. Só lê, e nada roda ao abrir este arquivo. A origem no git de cada pasta é lida uma vez na vida do programa.
import fs from 'node:fs';
import path from 'node:path';
import type { Seen } from './board.ts';
import { awaitedNow } from './dependency.ts';
import { casesIfThere, money, runtimeIfThere, toTimes, toUsage } from './figures.ts';
import { type Flow, isApproval, own } from './flow.ts';
import { isConducted } from './system/index.ts';
import { readBaseline } from './prover.ts';
import { queueOf } from './slots.ts';
import { isAwaiting, type RunState } from './state.ts';
import { diedAt, readEvents, readProject, type RunDir, type RunView } from './store.ts';
import { git } from './worktree.ts';

/** O texto que `currentTitle` devolve quando não acha nenhuma cópia do ticket. Aqui conta como sem título. */
const NO_COPY = '(ticket sem cópia)';

/** O título de uma execução no quadro. Sem cópia do ticket, é vazio, e o cartão mostra o identificador. */
function titleOf(view: RunView): string {
  return view.title === NO_COPY ? '' : view.title;
}

/**
 * Cada pasta de projeto é lida uma vez só. Também fica guardada a pasta sem origem, ou que não é do git: não se pergunta duas
 * vezes.
 */
const origins = new Map<string, string | undefined>();

/**
 * O `remote.origin.url` da configuração local da pasta, sem rede. `undefined` se a pasta não tem origem, se sumiu, ou se o git
 * não a lê. A busca do git para na pasta: uma pasta comum dentro de outro repositório não ganha a origem dele.
 */
function readOrigin(repository: string): string | undefined {
  try {
    if (!path.isAbsolute(repository)) return undefined;
    const dir = fs.realpathSync(repository);
    const url = git(['config', '--local', '--get', 'remote.origin.url'], { cwd: dir, ok: [0, 1], env: { GIT_CEILING_DIRECTORIES: path.dirname(dir) } }).replace(/\n$/, '');
    return url === '' ? undefined : url;
  } catch {
    return undefined;
  }
}

function originOf(repository: string): string | undefined {
  if (!origins.has(repository)) origins.set(repository, readOrigin(repository));
  return origins.get(repository);
}

/**
 * O nome e a pasta do projeto, se o `project.json` pode ser lido, e a origem dele, se a pasta tem uma. Quem decide o nome que
 * não serve é `board.ts`.
 */
function projectOf(run: RunDir): Seen['project'] {
  try {
    const { name, repository } = readProject(run);
    const origin = originOf(repository);
    return { name, repository, ...(origin === undefined ? {} : { origin }) };
  } catch {
    return undefined;
  }
}

/**
 * Só num passo de testes que não começou, com a base gravada, a coluna depende da evidência. Numa execução que caiu, a mesma
 * conta diz a frase da queda, e um erro ao ler a evidência conta como evidência que falta. Numa execução que roda, o erro segue.
 */
function hasEvidence(run: RunDir, state: RunState): boolean {
  const died = state.status === 'failed' && state.reason === 'interrupted';
  if ((state.status !== 'running' && !died) || state.started || state.baseline === undefined) return false;
  try {
    return readBaseline(run, state.baseline) !== undefined;
  } catch (error) {
    if (died) return false;
    throw error;
  }
}

/**
 * O passo gravado no último `failed` de uma execução que falhou por outro motivo que a queda. Um erro ao ler os eventos, ou um
 * `failed` sem passo, deixa a falha sem etapa: o cartão sai com a pergunta de um motivo que a janela não conhece.
 */
function failedStepOf(run: RunDir, state: RunState): Pick<Seen, 'failedStep'> {
  if (state.status !== 'failed' || state.reason === 'interrupted') return {};
  try {
    const failed = readEvents(run).findLast((event) => event.type === 'failed');
    return failed !== undefined && 'step' in failed && typeof failed.step === 'string' ? { failedStep: failed.step } : {};
  } catch {
    return {};
  }
}

/**
 * A hora da última escrita de uma execução que caiu, a mesma que `diedAt` dá. Só quem caiu tem essa leitura: nas outras, o
 * último evento já é a hora. Um erro ao ler deixa valer o último evento.
 */
function diedOf(run: RunDir, state: RunState): Pick<Seen, 'diedAt'> {
  if (state.status !== 'failed' || state.reason !== 'interrupted') return {};
  try {
    const { died_at: died } = diedAt(run, state);
    return died === undefined ? {} : { diedAt: died };
  } catch {
    return {};
  }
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

/**
 * O que a pergunta ou o limite precisa: os limites do `runtime.json` numa parada por gasto ou tempo, e os casos do ticket numa
 * aprovação. Um erro ao ler só tira isso do cartão: a espera segue, sem o motivo ou sem a contagem.
 */
function askedOf(run: RunDir, flow: Flow, state: RunState): Pick<Seen, 'cases' | 'limits'> {
  try {
    if (state.status !== 'waiting') return {};
    if (state.reason === 'cost_limit' || state.reason === 'time_limit') {
      const { usd, minutes } = runtimeIfThere(run)?.limits ?? {};
      const limits = { ...(usd === undefined ? {} : { usd: money(usd) }), ...(minutes === undefined ? {} : { minutes }) };
      return Object.keys(limits).length === 0 ? {} : { limits };
    }
    if (state.reason !== undefined) return {};
    const step = own(flow.steps, state.current);
    if (step === undefined || !isApproval(step)) return {};
    const cases = casesIfThere(run, state)?.length;
    return cases === undefined ? {} : { cases };
  } catch {
    return {};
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

/**
 * O tempo e o gasto de uma execução, como o `status` os mostra. Um erro ao ler os eventos tira só o pé do cartão: o quadro segue.
 * O gasto só vale se um evento gravou `usage`: `state.usage` já existe, com 0, quando o primeiro agente começa.
 */
export function workOf(view: RunView): Pick<Seen, 'times' | 'spent'> {
  const { run, flow, state } = view;
  if (flow === undefined || state === undefined) return {};
  try {
    const times = toTimes(run, flow, state);
    if (!Number.isFinite(times.total)) return {};
    const { usage, usage_incomplete: incomplete } = toUsage(view);
    const isRecorded = readEvents(run).some((event) => 'usage' in event && event.usage !== undefined);
    if (usage === undefined || !isRecorded) return { times };
    if (!Number.isFinite(usage.usd)) return {};
    return { times, spent: { usd: money(usage.usd), incomplete: incomplete === true } };
  } catch {
    return {};
  }
}

/**
 * Uma execução como o quadro a vê. Uma que não pode ser lida sai sem fluxo nem estado, com o condutor vivo, se há, e com o erro
 * da leitura, que vai para o cartão. O erro de `viewRun` ou o de ler a evidência é o que fica.
 */
export function look(view: RunView, views: RunView[], machineProblem: string | undefined): Seen {
  const { run } = view;
  const project = projectOf(run);
  const title = titleOf(view);
  let problem = view.problem;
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
        hasBadMachine: machineProblem !== undefined,
        ...(machineProblem === undefined ? {} : { machineProblem }),
        position: positionOf(run, state),
        ...awaitedOf(run, state, views),
        ...askedOf(run, flow, state),
        ...failedStepOf(run, state),
        ...diedOf(run, state),
      };
    }
  } catch (error) {
    // Uma evidência que não pode ser lida deixa a execução em `you`, e não derruba o quadro; o erro vai para o cartão.
    problem = (error as Error).message;
  }
  return { run: run.id, title, project, hasEvidence: false, isConducted: conductedOf(run), ...(problem === undefined ? {} : { problem }) };
}
