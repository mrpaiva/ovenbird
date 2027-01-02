// O quadro: lê as execuções do disco e escreve uma linha JSON na saída padrão. Sem argumento, uma vez e sai com 0; com `--follow`, fica aberto e escreve de novo quando o quadro muda, com um sinal de vida a cada 5 s, até a entrada fechar. Só lê. A origem no git de cada pasta é lida uma vez na vida do leitor aberto (uma origem trocada só aparece quando ele reabre); o `machine.json` é lido a cada leitura. Com `--follow`, o `events.jsonl` só é relido quando o inode, o tamanho ou a data mudam. Com `--follow`, um evento de tipo desconhecido faz o leitor recomeçar uma vez por execução, no mesmo processo, com o motor do disco; a origem no git é lida de novo quando ele recomeça.
import fs from 'node:fs';
import { type Board, board, hasFoot, type Spend, sameBoard, type SeenSlots, todayOf } from './board.ts';
import { aliveSlots, isRecord, lastWrite, listRuns, type Machine, readEvents, readMachine, type RunDir, type RunView, viewRun } from '../run/index.ts';
import { followRuns, write } from './follow.ts';
import { toUsage } from '../evaluation/index.ts';
import { look, workOf } from './seen.ts';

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

/** O programa do quadro, com os argumentos de quem o abriu. */
export async function boardFeed(args: string[]): Promise<void> {
  // Com mais de um argumento, diz o primeiro que não é `--follow`; com `--follow` repetido, diz o segundo.
  const unexpected = args.find((arg) => arg !== '--follow') ?? args[1];
  if (unexpected !== undefined) {
    process.stderr.write(`argumento inesperado: ${unexpected}\n`);
    process.exitCode = 1;
  } else if (args.length === 0) {
    write(read(listRuns().map((run) => viewRun(run))));
  } else {
    await followRuns(read, sameBoard);
  }
}
