import { spawn, spawnSync, type StdioOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { allowed } from './run.ts';

/** O que cada mutante pode usar, somando todos os processos dele. Decisão do dono do projeto, no CLAUDE.md. */
const MEMORY = '2G';
export const MUTANT_SECONDS = 60;

export type Ended = { code: number; out: string; /** Só vem se foi um limite que o encerrou: isso não é uma falha de teste. */ over?: 'memory' | 'time' };
export type MutantOptions = { cwd?: string; env?: NodeJS.ProcessEnv; seconds?: number; /** Recebe o que o comando escreve, à medida que sai. */ show?: (text: string) => void };

let systemd: boolean | undefined;
/** O systemd da pessoa responde? Na nuvem e em contêineres ele costuma não existir. */
export function hasSystemd(): boolean {
  return (systemd ??= spawnSync('systemd-run', scope(`ovenbird-mutante-${process.pid}-teste`, ['true']), { stdio: 'ignore' }).status === 0);
}

let literal: string[] | undefined;
/** Desde a versão 258, o `systemd-run` troca as variáveis do comando: `$$` vira `$`. A opção que o impede existe desde a 254, e antes dela recusa o comando. */
const asWritten = (): string[] =>
  (literal ??= spawnSync('systemd-run', ['--help'], { encoding: 'utf8' }).stdout?.includes('--expand-environment') ? ['--expand-environment=no'] : []);

const scope = (unit: string, command: readonly string[]): string[] => [
  '--user', '--scope', '--quiet', ...asWritten(), `--unit=${unit}`, '-p', `MemoryMax=${MEMORY}`, '-p', 'MemorySwapMax=0', ...command,
];

/** Sem o systemd não há um limite da soma sem ser administrador: vale o do `prlimit`, de cada processo. */
const capped = (command: readonly string[]): string[] => [`--data=${allowed(2 * 1024 ** 3)}`, '--', ...command];

/** O que o Node escreve quando fica sem memória. Vale também com o systemd: o Node vê os 2 GB do grupo e desiste antes de passar deles. */
const DENIED = /Array buffer allocation failed|Failed to allocate memory|Fatal [^\n]*out of memory/i;

/** Marca no ambiente tudo o que um mutante abre: é por ela que se acha o que ele deixar para trás, mesmo solto dele. */
const MARK = 'OVENBIRD_MUTANTE';
let count = 0;

/** Roda um código sabotado com limite de memória e de tempo, e diz se foi um deles que o encerrou. No fim, encerra o que ele deixou para trás. */
export async function runMutant(command: readonly string[], { cwd, env = process.env, seconds = MUTANT_SECONDS, show }: MutantOptions = {}): Promise<Ended> {
  const unit = `ovenbird-mutante-${process.pid}-${++count}`;
  const timed = ['timeout', String(seconds), ...command];
  const stdio: StdioOptions = ['ignore', 'pipe', 'pipe'];
  const options = { cwd, env: { ...env, [MARK]: unit }, stdio };
  const child = hasSystemd() ? spawn('systemd-run', scope(unit, timed), options) : spawn('prlimit', capped(timed), options);
  let out = '';
  let denied = false;
  for (const stream of [child.stdout!, child.stderr!]) {
    let tail = '';
    stream.setEncoding('utf8').on('data', (text: string) => {
      if (stream === child.stdout) out += text;
      denied ||= DENIED.test(tail + text);
      tail = (tail + text).slice(-200);
      show?.(text);
    });
  }
  let late = false;
  // O `timeout` só pede para parar. Quem não atende, ou deixou outro processo com a saída aberta, é encerrado aqui.
  const timer = setTimeout(() => {
    late = true;
    killMarked(unit);
    // Quem apagou o próprio ambiente não tem a marca. O grupo do systemd o alcança; sem ele, ao menos não prende quem espera.
    if (hasSystemd()) spawnSync('systemctl', ['--user', 'kill', '--signal=SIGKILL', `${unit}.scope`], { stdio: 'ignore' });
    for (const stream of [child.stdout!, child.stderr!]) stream.destroy();
  }, seconds * 1000 + 500);
  const code = await new Promise<number>((resolve, reject) => {
    child.on('error', reject).on('close', (status, signal) => resolve(status ?? 128 + os.constants.signals[signal!]));
  }).finally(() => {
    clearTimeout(timer);
    killMarked(unit);
  });
  if (late || code === 124) return { code: 124, out, over: 'time' };
  if (code !== 0 && ((hasSystemd() && await endedByMemory(unit)) || denied)) return { code, out, over: 'memory' };
  return { code, out };
}

/** Encerra os processos de um mutante, ou de todos os deste programa. */
function killMarked(unit = `ovenbird-mutante-${process.pid}-`): void {
  killAllWith(`${MARK}=${unit}`, unit.endsWith('-'));
}

/** Encerra todo processo que recebeu esta linha no ambiente, ou uma que começa com ela. */
export function killAllWith(entry: string, prefix: boolean): void {
  for (const pid of fs.readdirSync('/proc').map(Number).filter((pid) => pid > 0 && pid !== process.pid)) {
    try {
      const env = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
      if (env.some((own) => (prefix ? own.startsWith(entry) : own === entry))) process.kill(pid, 'SIGKILL');
    } catch {
      // De outro usuário, ou terminou durante a leitura.
    }
  }
}

/** O systemd só dá o resultado depois de ver o grupo vazio. Um grupo que estourou continua conhecido por ele até alguém o limpar. */
async function endedByMemory(unit: string): Promise<boolean> {
  for (let tries = 0; tries < 40; tries++) {
    const { stdout } = spawnSync('systemctl', ['--user', 'show', '-p', 'ActiveState', '-p', 'Result', `${unit}.scope`], { encoding: 'utf8' });
    if (/^Result=oom-kill$/m.test(stdout)) {
      spawnSync('systemctl', ['--user', 'reset-failed', `${unit}.scope`], { stdio: 'ignore' });
      return true;
    }
    if (/^ActiveState=(inactive|failed)$/m.test(stdout)) return false;
    await sleep(50);
  }
  return false;
}

export const limitText = (): string => `limite de cada mutante: ${MEMORY} de memória, ${hasSystemd() ? 'somando os processos dele, pelo systemd-run' : 'por processo, pelo prlimit: o systemd-run não funciona aqui'}`;

if (import.meta.main) {
  const command = process.argv.slice(2);
  if (command.length === 0) {
    console.error('diga o comando: npm run mutante -- node --test <arquivo>');
    process.exit(2);
  }
  console.error(`${limitText()}, e ${MUTANT_SECONDS} s`);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      killMarked();
      process.exit(128 + os.constants.signals[signal]);
    });
  }
  const { code, over } = await runMutant(command, { show: (text) => process.stdout.write(text) });
  if (over === 'memory') console.error(`ESTOUROU A MEMÓRIA: passou de ${MEMORY}. Isto não é uma falha de teste.`);
  if (over === 'time') console.error(`PASSOU DO TEMPO: não terminou em ${MUTANT_SECONDS} s. Isto não é uma falha de teste.`);
  if (over === undefined) console.error(`o comando terminou dentro dos limites, e saiu com ${code}`);
  process.exit(over === 'memory' ? 137 : code);
}
