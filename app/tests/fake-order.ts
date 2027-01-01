// Um programa do pedido falso, que o teste põe no lugar de `src/run-order.ts`. Anota em `pedidos` a linha que recebeu e espera `pedido-modo`, na pasta dele, dizer o que responder:
// `calado` não responde ainda; `feito`, `recusa` e `morre` respondem e terminam.
import fs from 'node:fs';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';

const at = (name: string): string => path.join(import.meta.dirname, name);
const input = await text(process.stdin);
fs.appendFileSync(at('pedidos'), input);
const { run } = JSON.parse(input) as { run: string };
/** Um modo só de uma execução vem antes do modo de todas. */
const mode = (): string => fs.readFileSync(fs.existsSync(at(`pedido-modo-${run}`)) ? at(`pedido-modo-${run}`) : at('pedido-modo'), 'utf8');
while (mode() === 'calado') await sleep(20);
if (mode() === 'morre') throw new Error('EACCES: sem permissão');
const isDone = mode() === 'feito';
process.stdout.write(`${JSON.stringify(isDone ? { v: 1, done: true } : { v: 1, refused: ['a execução já tem um condutor vivo', '  veja: ovenbird status'] })}\n`);
process.exitCode = isDone ? 0 : 1;
