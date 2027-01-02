// O laço de um leitor aberto: acompanha as execuções até a entrada fechar. Serve a qualquer programa que o chame; só lê o disco, e importar o arquivo não faz nada.
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { NODE_FILE } from '../system/index.ts';
import { keepEvents, listRuns, type RunView, viewRun } from '../run/index.ts';

/** Escreve uma mensagem numa linha JSON, na saída padrão. */
export function write(message: object): void {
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
 * O leitor aberto: escreve logo o que `read` devolve, e de novo sempre que `same` diz que mudou, até a entrada fechar. Um sinal
 * de vida sai a cada `ALIVE_MS`. Os ouvintes da entrada e da saída só existem aqui: quem não a chama não toca na entrada.
 */
export async function followRuns<T extends object>(read: (views: RunView[]) => T, same: (shown: T, next: T) => boolean): Promise<void> {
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
  const readNow = async (): Promise<T> => {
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
    if (!same(shown, next)) {
      shown = next;
      write(shown);
    }
  }
}
