// O programa do pedido: lê pela entrada uma linha JSON com o que outro programa pede a uma execução, a resposta (`answer`), a
// retomada (`resume`) ou o cancelamento conferido (`cancel`), confere a forma e a grava com `answerRun`, `resumeRun` ou `cancelRun`.
// Sem argumento. Escreve numa linha: `{"v":1,"done":true}` se gravou, ou `{"v":1,"refused":[...]}` se não, com saída 1.
// O cancelamento só vale se a execução ainda está no evento que a pessoa viu e sem condutor vivo; se só a nova prova de uma
// entrega foi abandonada, a saída traz `"kept":"<branch>"`, com a branch da entrega que volta a valer.
// Um erro que não é recusa vai para o erro, sem nada na saída. Um pedido que não entende é recusado, nunca ignorado.
import { isUtf8 } from 'node:buffer';
import { buffer } from 'node:stream/consumers';
import { answerRun, cancelRun, resumeRun } from '../control/index.ts';
import { calledAt, closeInherited, oneLine, Refused } from '../system/index.ts';
import { isRecord } from '../run/index.ts';

/** O máximo de caracteres do texto da resposta. */
const TEXT_LIMIT = 10_000;
/** Os campos do pedido, além de `v`. */
const FIELDS = ['run', 'seen', 'verb', 'option', 'text'];

type Order = { run: string; seen: number } & ({ verb: 'answer'; option: string; text?: string } | { verb: 'resume' | 'cancel' });

const NOT_JSON = 'pedido não entendido: a entrada não é um JSON inteiro';
const VERSION = 'pedido não entendido: este motor só entende a versão 1';

/** Confere a forma do pedido. Cada recusa diz o que falta ou sobra, e quem chama não grava nada. */
function readOrder(bytes: Buffer): Order {
  let value: unknown;
  try {
    // `isUtf8` antes do `JSON.parse`: um byte inválido lido sem conferir gravaria outro texto.
    if (!isUtf8(bytes)) throw new SyntaxError('UTF-8 inválido');
    value = JSON.parse(bytes.toString());
  } catch {
    throw new Refused(NOT_JSON);
  }
  if (!isRecord(value)) throw new Refused(NOT_JSON);
  if (value.v !== 1) throw new Refused(VERSION);

  const { run, seen, verb, option, text } = value;
  const field = (name: string): Refused => new Refused(`pedido não entendido: ${name}`);
  if (typeof run !== 'string') throw field('run');
  if (typeof seen !== 'number' || !Number.isInteger(seen) || seen < 1) throw field('seen');
  if (verb !== 'answer' && verb !== 'resume' && verb !== 'cancel') throw field('verb');
  if (verb === 'answer') {
    if (typeof option !== 'string') throw field('option');
    if (text !== undefined && typeof text !== 'string') throw field('text');
    if (typeof text === 'string' && text.length > TEXT_LIMIT) throw new Refused(`o texto passa de ${TEXT_LIMIT} caracteres; nada foi gravado`);
  } else {
    // Retomar e cancelar não levam resposta: `option` e `text` são recusados, de qualquer valor, também `null`.
    if (option !== undefined) throw field('option');
    if (text !== undefined) throw field('text');
  }
  const extra = Object.keys(value).find((key) => key !== 'v' && !FIELDS.includes(key));
  if (extra !== undefined) throw field(oneLine(extra));
  return verb === 'answer' ? { run, seen, verb, option: option as string, text: text as string | undefined } : { run, seen, verb };
}

/** O programa do pedido: lê a entrada, grava o pedido e diz se ele valeu. */
export async function runOrder(): Promise<void> {
  closeInherited();

  // A saída fechada por quem pediu não derruba o programa: `EPIPE` é ignorado, e os outros erros seguem.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') throw error;
    });
  }

  try {
    const order = readOrder(await buffer(process.stdin));
    // `answerRun`, `resumeRun` e `cancelRun` conferem o número visto e gravam com a trava; os dois primeiros soltam o condutor. Nada é escrito antes de eles responderem.
    const asked = { seen: String(order.seen), askedAt: calledAt() };
    let kept: string | undefined;
    if (order.verb === 'answer') await answerRun(order.run, order.option, { text: order.text, ...asked });
    else if (order.verb === 'resume') await resumeRun(order.run, asked);
    else ({ kept } = await cancelRun(order.run, asked));
    process.stdout.write(`${JSON.stringify({ v: 1, done: true, kept })}\n`);
  } catch (error) {
    process.exitCode = 1;
    if (error instanceof Refused) process.stdout.write(`${JSON.stringify({ v: 1, refused: error.message.split('\n') })}\n`);
    else process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  }
}
