import fs from 'node:fs';
import { openBox } from './sandbox.ts';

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
  /** Opções do `bwrap`. Sem elas, o script enxerga a máquina inteira. */
  box?: string[];
  declared: readonly string[];
  cwd: string;
  input: unknown;
  logPath: string;
  /** Arquivo da trava, que já está presa em `LOCK_FD`. */
  lockPath: string;
  timeoutSeconds: number;
  isCancelled: () => boolean;
};

export const CHECK_EVERY_MS = 200;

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
  const box = openBox({
    ...(options.box === undefined ? {} : { args: options.box }),
    command: options.command,
    cwd: options.cwd,
    input: JSON.stringify(options.input),
    stdout: 'pipe',
    stderr: log,
    lockPath: options.lockPath,
    // Um script comum enxerga a máquina inteira, e é da pessoa: só o isolado, que roda código do agente, tem limite.
    limited: options.box !== undefined,
  });
  let stopped: Outcome | undefined;
  const stop = (outcome: Outcome): void => {
    stopped ??= outcome;
    box.kill();
  };
  const deadline = performance.now() + options.timeoutSeconds * 1000;
  const watch = setInterval(() => {
    if (options.isCancelled()) stop({ kind: 'cancelled' });
    else if (performance.now() >= deadline) {
      stop({ kind: 'failed', reason: 'timeout', detail: `passou de ${options.timeoutSeconds} s` });
    }
  }, CHECK_EVERY_MS);
  const chunks: Buffer[] = [];
  let size = 0;
  box.child.stdout!.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_OUTPUT_BYTES) stop(broken('a saída passou de 1 MiB'));
    else chunks.push(chunk);
  });
  const { code, signal, over } = await box.closed.finally(() => clearInterval(watch));

  if (stopped) return stopped;
  if (over !== undefined) return broken(`o passo ${over}`);
  if (code !== 0) return broken(code === null ? `o passo morreu com ${signal}` : `o passo saiu com código ${code}`);
  return readVerdict(Buffer.concat(chunks), options.declared);
}
