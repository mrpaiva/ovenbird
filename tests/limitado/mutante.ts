import { spawn, spawnSync, type StdioOptions } from 'node:child_process';

/** O que cada mutante pode usar, somando todos os processos dele. Decisão do dono do projeto, no CLAUDE.md. */
const MEMORY = '2G';
export const MUTANT_SECONDS = 60;

export type Ended = { code: number | null; out: string; /** Só vem se foi um limite que o encerrou: isso não é uma falha de teste. */ over?: 'memory' | 'time' };
export type MutantOptions = { cwd?: string; env?: NodeJS.ProcessEnv; seconds?: number; /** Recebe o que o comando escreve, à medida que sai. */ show?: (text: string) => void; onLate?: () => void };

let systemd: boolean | undefined;
/** O systemd da pessoa responde? Na nuvem e em contêineres ele costuma não existir. */
export function hasSystemd(): boolean {
  return (systemd ??= spawnSync('systemd-run', scope('ovenbird-mutante-teste', ['true']), { stdio: 'ignore' }).status === 0);
}

const scope = (unit: string, command: readonly string[]): string[] => [
  '--user', '--scope', '--quiet', `--unit=${unit}`, '-p', `MemoryMax=${MEMORY}`, '-p', 'MemorySwapMax=0', ...command,
];

/** Sem o systemd não há um limite da soma sem ser administrador: vale o do `prlimit`, de cada processo. */
const capped = (command: readonly string[]): string[] => [`--data=${2 * 1024 ** 3}`, '--', ...command];

/** O que o Node escreve, ou como ele morre, quando o `prlimit` nega a memória. */
const DENIED = /Array buffer allocation failed|Failed to allocate memory|out of memory|signal"?: ?["']SIGABRT/i;

let count = 0;

/** Roda um código sabotado com limite de memória e de tempo, e diz se foi um deles que o encerrou. */
export async function runMutant(command: readonly string[], { cwd, env, seconds = MUTANT_SECONDS, show, onLate }: MutantOptions = {}): Promise<Ended> {
  const unit = `ovenbird-mutante-${process.pid}-${++count}`;
  const timed = ['timeout', String(seconds), ...command];
  const stdio: StdioOptions = ['ignore', 'pipe', 'pipe'];
  const child = hasSystemd() ? spawn('systemd-run', scope(unit, timed), { cwd, env, stdio }) : spawn('prlimit', capped(timed), { cwd, env, stdio });
  let out = '';
  let denied = false;
  let tail = '';
  for (const stream of [child.stdout!, child.stderr!]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      if (stream === child.stdout) out += text;
      denied ||= DENIED.test(tail + text);
      tail = (tail + text).slice(-100);
      show?.(text);
    });
  }
  let late = false;
  // O `timeout` só pede para parar. Quem não atende, ou deixou outro processo com a saída aberta, é encerrado aqui.
  const timer = setTimeout(() => {
    late = true;
    onLate?.();
    if (hasSystemd()) spawnSync('systemctl', ['--user', 'kill', '--signal=SIGKILL', `${unit}.scope`], { stdio: 'ignore' });
    child.kill('SIGKILL');
    for (const stream of [child.stdout!, child.stderr!]) stream.destroy();
  }, seconds * 1000 + 500);
  const code = await new Promise<number | null>((resolve, reject) => child.on('error', reject).on('close', resolve)).finally(() => clearTimeout(timer));
  const memory = hasSystemd() ? endedByMemory(unit) || code === 137 : denied;
  if (memory && !late) return { code, out, over: 'memory' };
  return { code, out, ...(late || code === 124 ? { over: 'time' as const } : {}) };
}

/** Um grupo encerrado por falta de memória continua conhecido pelo systemd até alguém o limpar. */
function endedByMemory(unit: string): boolean {
  const { stdout } = spawnSync('systemctl', ['--user', 'show', '-p', 'Result', '--value', `${unit}.scope`], { encoding: 'utf8' });
  if (stdout.trim() === 'success') return false;
  spawnSync('systemctl', ['--user', 'reset-failed', `${unit}.scope`], { stdio: 'ignore' });
  return stdout.trim() === 'oom-kill';
}

export const limitText = (): string => `limite de cada mutante: ${MEMORY} de memória, ${hasSystemd() ? 'somando os processos dele, pelo systemd-run' : 'por processo, pelo prlimit: o systemd-run não funciona aqui'}`;

if (import.meta.main) {
  const command = process.argv.slice(2);
  if (command.length === 0) {
    console.error('diga o comando: npm run mutante -- node --test <arquivo>');
    process.exit(2);
  }
  console.error(`${limitText()}, e ${MUTANT_SECONDS} s`);
  const { code, over } = await runMutant(command, { show: (text) => process.stdout.write(text) });
  if (over === 'memory') console.error(`ESTOUROU A MEMÓRIA: passou de ${MEMORY}. Isto não é uma falha de teste.`);
  if (over === 'time') console.error(`PASSOU DO TEMPO: não terminou em ${MUTANT_SECONDS} s. Isto não é uma falha de teste.`);
  process.exit(over === 'memory' ? 137 : over === 'time' ? 124 : code ?? 1);
}
