import { isUtf8 } from 'node:buffer';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { reason } from './reader.ts';

/** O pedido de uma resposta, como a janela o tem. O `v` não está aqui: `sendOrder` o põe. */
export type Order = { run: string; seen: number; verb: 'answer'; option: string; text?: string };
/** O que o programa do pedido respondeu, ou por que a janela não sabe o que ele respondeu. */
export type Outcome = { done: true } | { refused: string[] } | { unknown: string };

/** O máximo que se guarda da saída, e do erro: do erro, só o fim, como o leitor faz. Uma saída maior não pode ser lida. */
const MAX_BYTES = 64 * 1024;
const UNREADABLE = 'a resposta do motor não pôde ser lida';
/** As variáveis que são do Node, do `npm`, do Electron e da própria janela. Maiúsculas e minúsculas contam. */
const DROPPED = /^(?:NODE_|npm_|ELECTRON_|OVENBIRD_APP_)/;
const DROPPED_NAMES = ['INIT_CWD', 'CHROME_DESKTOP'];
/** O `npm` também cria estas, mas só quando cria alguma `npm_*`. */
const NPM_NAMES = ['NODE', 'COLOR'];
/** As pastas do `PATH` que o `npm` põe na frente, com ou sem barra no fim. `/x/meu-node-gyp-bin` é outra pasta, e fica. */
const NPM_DIR = /(?:^|\/)(?:node_modules\/\.bin|node-gyp-bin)\/*$/;

/** O ambiente que o programa do pedido recebe: o da pessoa, sem o que o `npm` e o Electron acrescentaram. Não muda `env`. */
export function orderEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const fromNpm = Object.keys(env).some((name) => name.startsWith('npm_'));
  const kept: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (DROPPED.test(name) || DROPPED_NAMES.includes(name)) continue;
    if (fromNpm && NPM_NAMES.includes(name)) continue;
    kept[name] = name === 'PATH' && value !== undefined ? value.split(':').filter((dir) => !NPM_DIR.test(dir)).join(':') : value;
  }
  return kept;
}

/** A resposta que o programa escreveu, se é exatamente uma das duas formas. `JSON.parse` aceita com ou sem a quebra no fim. */
function readAnswer(bytes: Buffer): Outcome | undefined {
  // `isUtf8` antes do `JSON.parse`: um byte inválido lido sem conferir mudaria a linha que a pessoa vai ler.
  if (!isUtf8(bytes)) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString());
  } catch {
    return undefined;
  }
  if (isDeepStrictEqual(value, { v: 1, done: true })) return { done: true };
  const refused = typeof value === 'object' && value !== null && 'refused' in value ? value.refused : undefined;
  if (Array.isArray(refused) && refused.length > 0 && refused.every((line): line is string => typeof line === 'string') && isDeepStrictEqual(value, { v: 1, refused })) {
    return { refused };
  }
  return undefined;
}

/**
 * Abre o programa do pedido, `src/run-order.ts` do motor, com o Node que recebeu, manda o pedido inteiro numa linha pela entrada e
 * espera ele terminar para dizer o que ele respondeu. Com `detached`, o programa tem sessão e grupo próprios: se quem chamou morre,
 * ele termina sozinho. Nunca é recusada: o que não dá para entender vira `unknown`.
 */
export function sendOrder(node: string, script: string, env: NodeJS.ProcessEnv, order: Order): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const child = spawn(node, [script], { env: orderEnvironment(env), detached: true, stdio: 'pipe' });
    child.on('error', ({ message }) => resolve({ unknown: message }));
    // Sem processo, o `error` acima chega logo depois, e os canos podem nem existir.
    if (child.pid === undefined) return;
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = Buffer.alloc(0);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BYTES) chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = Buffer.concat([stderr, chunk]).subarray(-MAX_BYTES);
    });
    child.on('close', (code, signal) => {
      if (size === 0) resolve({ unknown: reason('o programa', signal ?? `o código ${code}`, stderr.toString()) });
      else if (size > MAX_BYTES) resolve({ unknown: UNREADABLE });
      else resolve(readAnswer(Buffer.concat(chunks)) ?? { unknown: UNREADABLE });
    });
    // O programa pode terminar sem ler a entrada: a escrita que falha não pode derrubar quem chamou.
    child.stdin.on('error', () => {});
    child.stdin.end(`${JSON.stringify({ v: 1, ...order })}\n`);
  }).catch((error: unknown) => ({ unknown: error instanceof Error ? error.message : String(error) }));
}
