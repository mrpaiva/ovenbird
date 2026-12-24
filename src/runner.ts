import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

export const MAX_OUTPUT_BYTES = 1024 * 1024;

export type Verdict = { verdict: string; failure?: string; summary?: string; data?: unknown };
export type Outcome =
  | { kind: 'verdict'; value: Verdict }
  | { kind: 'cancelled' }
  | { kind: 'failed'; reason: 'step_broken' | 'invalid_verdict' | 'timeout'; detail: string };

/** Interpreta o que o script imprimiu. `declared` são os vereditos que ele pode devolver. */
export function readVerdict(stdout: Buffer, declared: readonly string[]): Outcome {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(stdout));
  } catch {
    const start = stdout.toString('utf8', 0, 200).trim();
    return broken(start ? `a saída não é um único objeto JSON: ${start}` : 'o script não imprimiu nada');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return broken('a saída não é um único objeto JSON');
  }
  const { verdict, failure, summary, data } = value as Record<string, unknown>;
  if (typeof verdict !== 'string' || !declared.includes(verdict)) {
    return {
      kind: 'failed',
      reason: 'invalid_verdict',
      detail: `veredito ${JSON.stringify(verdict) ?? 'ausente'}; o passo declara ${declared.join(', ')}`,
    };
  }
  if (failure !== undefined && typeof failure !== 'string') return broken('o campo failure não é um texto');
  if (summary !== undefined && typeof summary !== 'string') return broken('o campo summary não é um texto');
  return {
    kind: 'verdict',
    value: {
      verdict,
      ...(failure === undefined ? {} : { failure }),
      ...(summary === undefined ? {} : { summary }),
      ...(data === undefined ? {} : { data }),
    },
  };
}

function broken(detail: string): Outcome {
  return { kind: 'failed', reason: 'step_broken', detail };
}

export type ScriptRun = {
  command: string[];
  declared: readonly string[];
  cwd: string;
  input: unknown;
  logPath: string;
  lockFd: number;
  timeoutSeconds: number;
  isCancelled: () => boolean;
};

const CHECK_EVERY_MS = 200;

/** Executa um script no `bwrap` e só volta quando nenhum processo dele está vivo. */
export async function runScript(options: ScriptRun): Promise<Outcome> {
  const log = fs.openSync(options.logPath, 'a');
  try {
    return await execute(options, log);
  } catch (error) {
    return broken(`não consegui executar o passo: ${(error as Error).message}`);
  } finally {
    fs.closeSync(log);
  }
}

async function execute(options: ScriptRun, log: number): Promise<Outcome> {
  const child = spawn(
    'bwrap',
    [
      '--dev-bind', '/', '/', '--proc', '/proc', '--unshare-pid', '--die-with-parent',
      // O processo 1 do isolamento segura a trava, então o script não consegue soltá-la.
      '--sync-fd', '3', '--info-fd', '4',
      '--', ...options.command,
    ],
    { cwd: options.cwd, stdio: ['pipe', 'pipe', log, options.lockFd, 'pipe'] },
  );
  const [stdin, stdout, info] = [child.stdin!, child.stdout!, child.stdio[4] as NodeJS.ReadableStream];

  let stopped: Outcome | undefined;
  let init: { pid: number; born: string | undefined } | undefined;
  const kill = (): void => {
    // Antes de informar o processo 1, o bwrap ainda não ligou a morte dele à sua; espera-se o aviso.
    if (init === undefined) return;
    killProcess(init.pid);
    child.kill('SIGKILL');
  };
  const stop = (outcome: Outcome): void => {
    stopped ??= outcome;
    kill();
  };

  let infoText = '';
  info.on('data', (chunk) => {
    infoText += chunk;
    const pid = /"child-pid": (\d+)/.exec(infoText)?.[1];
    if (pid === undefined || init !== undefined) return;
    init = { pid: Number(pid), born: processStat(Number(pid))?.born };
    if (stopped) kill();
  });
  const deadline = performance.now() + options.timeoutSeconds * 1000;
  const watch = setInterval(() => {
    if (options.isCancelled()) stop({ kind: 'cancelled' });
    else if (performance.now() >= deadline) {
      stop({ kind: 'failed', reason: 'timeout', detail: `passou de ${options.timeoutSeconds} s` });
    }
  }, CHECK_EVERY_MS);
  const chunks: Buffer[] = [];
  let size = 0;
  stdout.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_OUTPUT_BYTES) stop(broken('a saída passou de 1 MiB'));
    else chunks.push(chunk);
  });
  stdin.on('error', () => {}); // O script pode terminar sem ler a entrada.
  stdin.end(JSON.stringify(options.input));

  const { code, signal } = await new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal }));
  }).finally(() => clearInterval(watch));
  if (init !== undefined) await waitUntilDead(init.pid, init.born);

  if (stopped) return stopped;
  if (code !== 0) return broken(code === null ? `o passo morreu com ${signal}` : `o passo saiu com código ${code}`);
  return readVerdict(Buffer.concat(chunks), options.declared);
}

function killProcess(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Já tinha terminado.
  }
}

/**
 * O kernel só dá o processo 1 por encerrado depois de encerrar todos os do mesmo isolamento.
 * Seguir antes disso deixaria processos do passo vivos, então aqui não há prazo.
 */
async function waitUntilDead(pid: number, born: string | undefined): Promise<void> {
  for (;;) {
    const now = processStat(pid);
    if (now === undefined || now.born !== born || now.state === 'Z' || now.state === 'X') return;
    await sleep(2);
  }
}

function processStat(pid: number): { state: string; born: string } | undefined {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { state: fields[0]!, born: fields[19]! };
  } catch {
    return undefined;
  }
}
