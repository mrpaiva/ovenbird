// Um leitor falso, que o teste põe no lugar de `src/board-feed.ts`. Faz o que está escrito em `modo`, na pasta dele, e muda junto com o arquivo:
// `vivo` manda um quadro e um sinal de vida por segundo; `calado` fica vivo sem dizer nada; `morre` termina com erro; `versao` manda uma linha de outra versão.
// Anota em `aberturas` a hora em que abriu e quantos outros leitores estavam vivos.
import fs from 'node:fs';
import path from 'node:path';

const at = (name: string): string => path.join(import.meta.dirname, name);
const isAlive = (pid: string): boolean => {
  try {
    return process.kill(Number(pid), 0);
  } catch {
    return false;
  }
};
const before = fs.existsSync(at('aberturas')) ? fs.readFileSync(at('aberturas'), 'utf8').trimEnd().split('\n').map((line) => line.split(' ')[0]!) : [];
fs.appendFileSync(at('aberturas'), `${process.pid} ${Date.now()} ${before.filter(isAlive).length}\n`);

const say = (value: object): void => void process.stdout.write(`${JSON.stringify({ v: 1, at: '2026-01-01T12:00:00.000Z', ...value })}\n`);
let mode = '';
let spoke = 0;
const look = (): void => {
  const now = fs.readFileSync(at('modo'), 'utf8');
  if (now === 'morre') throw new Error('EACCES: sem permissão');
  if (now === 'versao' && mode !== now) say({ v: 2, type: 'board', cards: [], projects: [] });
  if (now === 'vivo') {
    if (spoke === 0) say({ type: 'board', cards: [{ run: 'aaaaa1', project: 'k', title: `Leitor ${before.length + 1}`, column: 'code' }], projects: [{ key: 'k', name: 'loja', cancelled: 0, old: 0 }] });
    else if (Date.now() - spoke >= 1000) say({ type: 'alive' });
    if (spoke === 0 || Date.now() - spoke >= 1000) spoke = Date.now();
  }
  mode = now;
};
look();
setInterval(look, 20);
process.stdin.resume().on('end', () => process.exit(0));
