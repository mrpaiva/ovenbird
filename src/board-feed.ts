// O quadro: lê as execuções do disco e escreve uma linha JSON na saída padrão. Sem argumento, uma vez e sai com 0; com `--follow`, fica aberto e escreve de novo quando o quadro muda, com um sinal de vida a cada 5 s, até a entrada fechar. Só lê. A origem no git de cada pasta é lida uma vez na vida do leitor aberto (uma origem trocada só aparece quando ele reabre); o `machine.json` é lido a cada leitura. Com `--follow`, o `events.jsonl` só é relido quando o inode, o tamanho ou a data mudam. Com `--follow`, um evento de tipo desconhecido faz o leitor recomeçar uma vez por execução, no mesmo processo, com o motor do disco; a origem no git é lida de novo quando ele recomeça.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { type Board, board, hasFoot, type Spend, sameBoard, type Seen, type SeenSlots, todayOf } from './board.ts';
import { awaitedNow } from './dependency.ts';
import { type Flow, isApproval, isRecord, own } from './flow.ts';
import { isConducted } from './lock.ts';
import { casesIfThere, money, runtimeIfThere, toTimes, toUsage } from './figures.ts';
import { NODE_FILE } from './paths.ts';
import { readBaseline } from './prover.ts';
import { aliveSlots, type Machine, queueOf, readMachine } from './slots.ts';
import { isAwaiting, type RunState } from './state.ts';
import { diedAt, keepEvents, lastWrite, listRuns, readEvents, readProject, type RunDir, type RunView, viewRun } from './store.ts';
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
function workOf(view: RunView): Pick<Seen, 'times' | 'spent'> {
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

/** O gasto que um evento grava, se é um número de zero para cima; senão `undefined`, e a soma não o conta. */
function usdOf(spent: unknown): number | undefined {
  return isRecord(spent) && typeof spent.usd === 'number' && Number.isFinite(spent.usd) && spent.usd >= 0 ? spent.usd : undefined;
}

/**
 * A última escrita de uma execução. Se `lastWrite` falha (por exemplo, `logs` gravado como arquivo), vale a data do `events.jsonl`;
 * se nem ela pode ser lida, não há hora, e a execução não conta como escrita de hoje.
 */
function writtenOf(run: RunDir): Pick<Spend, 'written'> {
  try {
    return { written: new Date(lastWrite(run)).toISOString() };
  } catch {
    try {
      return { written: new Date(fs.statSync(run.events).mtimeMs).toISOString() };
    } catch {
      return {};
    }
  }
}

/**
 * O gasto de uma execução para o `today`. Uma que não pode ser lida conta como escrita pela última vez; um erro ao ler os eventos
 * também, e o gasto já lido fica. Uma execução com um gasto que não é número também conta como escrita pela última vez.
 * `diedNow` é a hora da queda de uma execução que caiu, como `diedAt` a dá.
 */
function spendOf(view: RunView, diedNow: string | undefined): Spend {
  const { run, flow, state } = view;
  const spend: Spend = { recorded: [], died: [], incomplete: false };
  if (flow === undefined || state === undefined) return { ...spend, ...writtenOf(run) };
  try {
    for (const event of readEvents(run)) {
      if ('usage' in event && event.usage !== undefined) spend.recorded.push({ at: event.at, usd: usdOf(event.usage) });
      if (event.type === 'run_created' && event.prepared !== undefined) spend.recorded.push({ at: event.at, usd: usdOf(event.prepared) });
      if ('died_at' in event && typeof event.died_at === 'string') spend.died.push(event.died_at);
    }
    if (diedNow !== undefined) spend.died.push(diedNow);
    // Por último: `toUsage` pode lançar com um `usd` que é texto, e os gastos já lidos precisam estar guardados.
    spend.incomplete = toUsage(view).usage_incomplete === true;
  } catch {
    return { ...spend, ...writtenOf(run) };
  }
  // Um gasto que não é número fica fora da soma, e uma queda sem hora não cai em nenhum dia: nos dois casos vale a última escrita.
  const hasLostHour = state.status === 'failed' && state.reason === 'interrupted' && diedNow === undefined;
  const hasBadAmount = spend.recorded.some(({ usd }) => usd === undefined);
  return hasLostHour || hasBadAmount ? { ...spend, ...writtenOf(run) } : spend;
}

/**
 * Uma execução como o quadro a vê. Uma que não pode ser lida sai sem fluxo nem estado, com o condutor vivo, se há, e com o erro
 * da leitura, que vai para o cartão. O erro de `viewRun` ou o de ler a evidência é o que fica.
 */
function look(view: RunView, views: RunView[], machineProblem: string | undefined): Seen {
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

/**
 * As vagas como o quadro as mostra. Com `machine.json` inválido, o erro dele vai no lugar delas, e a pasta nem é lida. Um erro ao
 * ler uma vaga tira o campo inteiro, e o resto do quadro segue.
 */
function seenSlots(machine: Machine): SeenSlots | undefined {
  if ('problem' in machine) return { problem: machine.problem };
  try {
    return { alive: aliveSlots(), totals: machine.totals };
  } catch {
    return undefined;
  }
}

/**
 * Lê o quadro agora, com tudo o que ele mostra. Uma pasta que sumiu depois da lista não vira cartão ilegível: é conferida por
 * último, para pegar o sumiço em qualquer ponto da leitura.
 */
function read(views: RunView[]): Board {
  // O `machine.json` é lido uma vez, para a coluna dos cartões e as vagas seguirem a mesma leitura. A posição na fila lê o arquivo por conta própria, em `queueOf`.
  const machine = readMachine();
  const machineProblem = 'problem' in machine ? machine.problem : undefined;
  const seen = views.map((view) => look(view, views, machineProblem));
  // O gasto é lido antes da hora do quadro: uma escrita vista aqui nunca fica no futuro.
  const spends = views.map((view, i) => spendOf(view, seen[i]!.diedAt));
  const now = new Date();
  const at = now.toISOString();
  // Um dia pode ter 23 ou 25 horas: a meia-noite é a do relógio local, e não a de 24 horas antes.
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  // Só quem vira cartão fora de `you` tem o tempo lido: uma entrega antiga ou uma cancelada não precisa dele.
  const ready = seen.map((one, i) => (hasFoot(one, at) ? { ...one, ...workOf(views[i]!) } : one));
  // As pastas são conferidas uma vez só: uma que sumiu sai do quadro e do gasto de hoje juntos.
  const exists = views.map(({ run }) => fs.existsSync(run.dir));
  return board(ready.filter((_, i) => exists[i]), at, seenSlots(machine), todayOf(spends.filter((_, i) => exists[i]), midnight, at));
}

/** Escreve uma mensagem numa linha JSON, na saída padrão. */
function write(message: object): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

/** Quanto tempo o leitor aberto espera entre duas leituras, contado do fim da anterior. */
const READ_MS = 1000;
/** De quanto em quanto tempo o leitor aberto escreve um sinal de vida, com mudança ou sem. */
const ALIVE_MS = 5000;

/**
 * Os identificadores das execuções que já fizeram o leitor recomeçar, separados por vírgula. Vão ao programa novo pelo ambiente,
 * porque o leitor não grava nada em disco.
 */
const RESTARTED = 'OVENBIRD_FEED_RESTARTED';

/** Se o arquivo pode ser usado com este modo: existe, é um arquivo comum e o modo é permitido. */
function isUsable(file: string, mode: number): boolean {
  try {
    fs.accessSync(file, mode);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Troca o programa deste processo pelo motor do disco, sem trocar a entrada nem a saída. Não há filho: dois processos dividiriam
 * a entrada, e fechar um não fecharia o outro. Espera a saída esvaziar antes, porque `execve` não espera o que o Node ainda não
 * escreveu. Os arquivos são conferidos antes: um `execve` que falha derruba o processo, sem dar para tratar. Se não dá para
 * recomeçar, a função volta e o leitor segue com o motor que tem.
 */
async function restart(ids: readonly string[]): Promise<void> {
  // Um laço, e não uma espera só: um sinal de vida pode entrar na fila durante a espera.
  while (process.stdout.writableLength > 0) await new Promise<void>((resolve) => process.stdout.write('', () => resolve()));
  // Daqui até o fim da função não há `await`: nada mais escreve na saída entre a conferência e a troca.
  const script = process.argv[1];
  if (process.execve === undefined || script === undefined) return;
  if (!isUsable(NODE_FILE, fs.constants.R_OK | fs.constants.X_OK) || !isUsable(script, fs.constants.R_OK)) return;
  process.execve(NODE_FILE, [NODE_FILE, ...process.execArgv, script, ...process.argv.slice(2)], { ...process.env, [RESTARTED]: ids.join(',') });
}

/**
 * O leitor aberto: escreve o quadro logo, e de novo sempre que ele muda, até a entrada fechar. Um sinal de vida sai a cada
 * `ALIVE_MS`. Os ouvintes da entrada e da saída só existem aqui: sem `--follow`, o leitor não toca na entrada.
 */
async function follow(): Promise<void> {
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    // A saída fechada é o fim de quem lia: o leitor sai com 0, sem erro.
    if (error.code !== 'EPIPE') throw error;
    process.exit(0);
  });
  const quit = (): void => process.exit(0);
  process.stdin.on('end', quit);
  process.stdin.on('error', quit);
  // O que vem na entrada é descartado: o leitor só lê o disco.
  process.stdin.resume();
  // Quem já fez o leitor recomeçar vem do ambiente. Um valor que não é de uma execução da lista é ignorado, e uma pasta que sumiu é
  // esquecida: o filtro por `listRuns()` faz as duas coisas.
  let restarted = new Set((process.env[RESTARTED] ?? '').split(','));
  // Só o leitor aberto guarda o que leu dos eventos: a lista é vista de novo a cada leitura, e quem saiu dela é esquecido.
  const readNow = async (): Promise<Board> => {
    const runs = listRuns();
    keepEvents(runs);
    restarted = new Set(runs.map(({ id }) => id).filter((id) => restarted.has(id)));
    const views = runs.map((run) => viewRun(run));
    const unknown = views.filter(({ run, isUnknownEvent }) => isUnknownEvent === true && !restarted.has(run.id)).map(({ run }) => run.id);
    // Se `restart` volta, o leitor não recomeçou: as execuções de `unknown` não entram em `restarted`, e a leitura seguinte tenta de novo.
    if (unknown.length > 0) await restart([...restarted, ...unknown]);
    return read(views);
  };
  let shown = await readNow();
  write(shown);
  setInterval(() => write({ v: 1, type: 'alive', at: new Date().toISOString() }), ALIVE_MS);
  for (;;) {
    await sleep(READ_MS);
    const next = await readNow();
    if (!sameBoard(shown, next)) {
      shown = next;
      write(shown);
    }
  }
}

const args = process.argv.slice(2);
// Com mais de um argumento, diz o primeiro que não é `--follow`; com `--follow` repetido, diz o segundo.
const unexpected = args.find((arg) => arg !== '--follow') ?? args[1];
if (unexpected !== undefined) {
  process.stderr.write(`argumento inesperado: ${unexpected}\n`);
  process.exitCode = 1;
} else if (args.length === 0) {
  write(read(listRuns().map((run) => viewRun(run))));
} else {
  await follow();
}
