import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { oneLine } from './errors.ts';
import { holders, isAlive, killProcess, type ProcessId } from './process.ts';

/** Condutor, vigia e `bwrap` recebem a trava sempre neste descritor. */
export const LOCK_FD = 3;

/**
 * Pega a trava exclusiva e devolve o descritor aberto, ou `undefined` se ela já tem dono.
 * A trava vale enquanto alguém mantiver o descritor aberto: quem o herda também a segura.
 * Um `flock` morto por sinal (Ctrl+C no terminal) conta como tentativa sem sucesso.
 */
export function acquireLock(path: string): number | undefined {
  const fd = fs.openSync(path, 'a');
  const result = spawnSync('flock', ['-n', '3'], { stdio: ['ignore', 'ignore', 'pipe', fd], encoding: 'utf8' });
  if (result.status === 0) return fd;
  fs.closeSync(fd);
  if (result.status === 1 || result.signal !== null) return undefined;
  throw new Error(`não consegui usar o flock: ${result.error?.message ?? result.stderr.trim()}`);
}

/**
 * Abre o arquivo, espera a trava exclusiva dele e devolve o descritor aberto. A trava é do kernel: cai com o processo, até num
 * `kill -9`. O Node abre o arquivo sem deixá-lo passar aos filhos, então um git que sobreviva à queda não a segura. Sem `wait`,
 * uma trava ocupada e uma que não pode ser usada dão o mesmo erro. O `flock` é procurado no `PATH` de `env`.
 */
export function waitForLock(file: string, wait: boolean, env: NodeJS.ProcessEnv): number {
  const fd = fs.openSync(file, 'a');
  try {
    const { status, error, stderr } = spawnSync('flock', wait ? ['3'] : ['-n', '3'], {
      cwd: '/', env, stdio: ['ignore', 'ignore', 'pipe', fd], encoding: 'utf8',
    });
    if (error) throw error;
    if (status !== 0) throw new Error(oneLine(stderr) || `o flock saiu com ${status}`);
    return fd;
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

/**
 * Pega a trava de uma execução já criada e só a devolve quando nenhum processo do último passo está vivo.
 * Devolve `undefined` se isso não acontece em `seconds`. `waiting` roda a cada tentativa sem sucesso.
 */
export async function acquireIdle(path: string, seconds: number, waiting = (): void => {}): Promise<number | undefined> {
  const deadline = performance.now() + seconds * 1000;
  for (;;) {
    killOrphans(path);
    const fd = acquireLock(path);
    // O kernel solta a trava de um processo que morre um pouco antes de encerrar o isolamento inteiro.
    if (fd !== undefined && !lastStepAlive(path)) return fd;
    if (fd !== undefined) fs.closeSync(fd);
    else waiting();
    if (performance.now() >= deadline) return undefined;
    await sleep(50);
  }
}

/** Guarda no arquivo da trava qual é o processo 1 de cada isolamento aberto: um agente e o comando dele são dois. */
export function recordStep(path: string, ...inits: ProcessId[]): void {
  fs.writeFileSync(path, JSON.stringify(inits.length === 1 ? inits[0] : inits));
}

/**
 * O que uma caixa fechada segura em `LOCK_FD` no lugar da trava. De dentro dela, `/proc/1/fd/3` alcança o arquivo
 * que estiver ali: se fosse a trava, um comando do agente poderia soltá-la ou escrever nela. Este só serve para
 * achar a caixa, e o que há nele não vale nada.
 */
export function boxFile(path: string): string {
  return `${path}.box`;
}

function lastStepAlive(path: string): boolean {
  if (boxHolders(path).length > 0) return true;
  try {
    return ([] as ProcessId[]).concat(JSON.parse(fs.readFileSync(path, 'utf8')) as ProcessId | ProcessId[]).some(isAlive);
  } catch {
    // Vazio, ou cortado por uma queda. Um passo vivo ainda seguraria a trava, ou o arquivo que faz as vezes dela.
    return false;
  }
}

function boxHolders(path: string): ProcessId[] {
  const file = boxFile(path);
  return fs.existsSync(file) ? holders(file, LOCK_FD).map(({ id }) => id) : [];
}

/** Há condutor cuidando da execução? Só lê, para nunca atrapalhar quem está começando. */
export function isConducted(path: string): boolean {
  return isLocked(path) && orphans(path).length === 0;
}

/**
 * Se o condutor morre enquanto o `bwrap` se prepara, este pode ficar parado para sempre, segurando a trava ou o
 * arquivo que faz as vezes dela. Um condutor vivo sempre segura a trava também, então só `bwrap` com ela, ou
 * ninguém, quer dizer que ninguém cuida do passo.
 */
function orphans(path: string): ProcessId[] {
  const found = holders(path, LOCK_FD);
  return found.every(({ name }) => name === 'bwrap') ? [...found.map(({ id }) => id), ...boxHolders(path)] : [];
}

/** `spared` são os processos de outro isolamento que segue de pé, com o condutor cuidando dele. */
export function killOrphans(path: string, spared: readonly number[] = []): void {
  orphans(path).filter(({ pid }) => !spared.includes(pid)).forEach(killProcess);
}

/**
 * Consulta `/proc/locks` sem tentar pegar a trava. Só conta a trava exclusiva (`WRITE`): a partilhada (`READ`) é de
 * outro leitor testando, em `isHeldUnseen`.
 * O dispositivo vem do ponto de montagem porque o de `stat` difere do que o kernel mostra em btrfs.
 */
export function isLocked(path: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(path, 'r');
  } catch {
    return false;
  }
  try {
    const mountId = /^mnt_id:\s*(\d+)$/m.exec(fs.readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))?.[1];
    const mount = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').find((l) => l.startsWith(`${mountId} `));
    const [major, minor] = (mount?.split(' ')[2] ?? '').split(':').map(Number);
    const inode = String(fs.fstatSync(fd, { bigint: true }).ino);
    return fs.readFileSync('/proc/locks', 'utf8').split('\n').some((line) => {
      const fields = line.trim().split(/\s+/);
      if (fields[1] !== 'FLOCK' || fields[3] !== 'WRITE') return false;
      const [lockMajor = '', lockMinor = '', lockInode] = (fields[5] ?? '').split(':');
      return lockInode === inode && parseInt(lockMajor, 16) === major && parseInt(lockMinor, 16) === minor;
    });
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Testa a trava com `flock -s -n`, para quando `/proc/locks` não mostra o dono, como dentro de uma caixa que esconde
 * os processos. Abre só para leitura, para valer também em disco só de leitura. Fechar o descritor solta a trava de
 * leitura. É o 4 e não o `LOCK_FD`: `holders` procura quem está no 3, e um leitor testando ali esconderia um `bwrap` largado.
 * Só a saída 1 quer dizer presa: sem o programa, morto por sinal ou com outro código, devolve `false`.
 */
export function isHeldUnseen(path: string): boolean {
  if (isLocked(path)) return false;
  let fd: number;
  try {
    fd = fs.openSync(path, 'r');
  } catch {
    return false;
  }
  try {
    return spawnSync('flock', ['-s', '-n', '4'], { stdio: ['ignore', 'ignore', 'ignore', 'ignore', fd] }).status === 1;
  } finally {
    fs.closeSync(fd);
  }
}
