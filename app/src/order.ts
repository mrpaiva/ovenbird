import { isUtf8 } from 'node:buffer';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import type { PanelProblem, RunPanel } from '../../src/window/index.ts';
import { isRecord, isText, reason } from './reader.ts';

/** O pedido de uma resposta, ou o de retomar ou cancelar, como a janela o tem. O `v` não está aqui: `sendOrder` o põe. */
export type Order = { run: string; seen: number } & ({ verb: 'answer'; option: string; text?: string } | { verb: 'resume' | 'cancel' });
/** O que o programa do pedido respondeu, ou por que a janela não sabe o que ele respondeu. */
export type Outcome = { done: true } | { refused: string[] } | { unknown: string };

/** O máximo que se guarda da saída, e do erro: do erro, só o fim, como o leitor faz. Uma saída maior não pode ser lida. */
const MAX_BYTES = 64 * 1024;
/** O máximo de caracteres do texto da resposta. É o `TEXT_LIMIT` de `src/run-order.ts`; o aplicativo só importa tipos do motor, por isso o número está aqui. */
const TEXT_LIMIT = 10_000;
/** Os campos do pedido que a página pode mandar, além de `v`, que a janela não aceita. */
const FIELDS = ['run', 'seen', 'verb', 'option', 'text'];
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

/** A resposta que o programa escreveu, se é exatamente uma das duas formas. Ao abandonar uma nova prova, o sim traz também `kept`, a branch que volta a valer, que a confirmação já disse. `JSON.parse` aceita com ou sem a quebra no fim. */
function readAnswer(bytes: Buffer): Outcome | undefined {
  // `isUtf8` antes do `JSON.parse`: um byte inválido lido sem conferir mudaria a linha que a pessoa vai ler.
  if (!isUtf8(bytes)) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString());
  } catch {
    return undefined;
  }
  const kept = isRecord(value) && isText(value.kept) ? { kept: value.kept } : {};
  if (isDeepStrictEqual(value, { v: 1, done: true, ...kept })) return { done: true };
  const refused = typeof value === 'object' && value !== null && 'refused' in value ? value.refused : undefined;
  if (Array.isArray(refused) && refused.length > 0 && refused.every((line): line is string => typeof line === 'string') && isDeepStrictEqual(value, { v: 1, refused })) {
    return { refused };
  }
  return undefined;
}

/**
 * O pedido que a página manda, conferido contra a última mensagem que ela recebeu: devolve um pedido novo, montado campo a campo, ou
 * nada. Nada é copiado inteiro do que veio da página. Confere, nesta ordem: que é um objeto, que a última mensagem é uma execução
 * com caixa, que só tem campos conhecidos, que a execução e o número batem, e que o verbo cabe na caixa. Um pedido de retomar só cabe
 * na caixa que retoma, e o de cancelar, na que traz os textos da confirmação, os dois sem resposta nem texto. Numa aprovação ou pergunta, o texto tem até `TEXT_LIMIT` caracteres, e a resposta é
 * uma das oferecidas.
 */
export function orderFrom(asked: unknown, shown: RunPanel | PanelProblem | undefined): Order | undefined {
  if (!isRecord(asked) || shown?.type !== 'run' || shown.stop === undefined) return undefined;
  if (!Object.keys(asked).every((key) => FIELDS.includes(key))) return undefined;
  const { run, seen, verb, option, text } = asked;
  if (run !== shown.run || seen !== shown.seen) return undefined;
  if (verb === 'resume' || verb === 'cancel') {
    const isOffered = verb === 'resume' ? shown.stop.act === 'resume' : shown.stop.cancel !== undefined;
    return isOffered && !('option' in asked) && !('text' in asked) ? { run: shown.run, seen: shown.seen, verb } : undefined;
  }
  if (verb !== 'answer' || (shown.stop.act !== 'approve' && shown.stop.act !== 'answer')) return undefined;
  let typed: string | undefined;
  if (text !== undefined) {
    if (!isText(text) || text.length > TEXT_LIMIT) return undefined;
    typed = text;
  }
  const item = shown.stop.options?.find(({ verdict }) => verdict === option);
  if (item === undefined) return undefined;
  return { run: shown.run, seen: shown.seen, verb: 'answer', option: item.verdict, ...(typed === undefined ? {} : { text: typed }) };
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
