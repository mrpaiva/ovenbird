import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { oneLine } from './errors.ts';
import { homeDir } from './paths.ts';
import { findOnPath } from './sandbox.ts';

const MIN_FREE_BYTES = 2 * 1024 ** 3;

export function freeBytes(dir: string): number {
  let existing = dir;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  const { bavail, bsize } = fs.statfsSync(existing);
  return bavail * bsize;
}

export function freeSpaceProblem(bytes: number, dir: string): string | undefined {
  if (bytes >= MIN_FREE_BYTES) return undefined;
  return `há ${(bytes / 1024 ** 3).toFixed(1)} GiB livres em ${dir}, e uma execução pede ao menos 2; libere espaço nesse disco`;
}

/** O que dizer quando não há `bwrap` no PATH da pessoa, ou `undefined` quando há. */
export function bwrapProblem(): string | undefined {
  if (findOnPath('bwrap') === undefined) return 'não achei o bwrap; instale com: sudo apt install bubblewrap';
  return undefined;
}

/**
 * Roda dentro da caixa: tenta ler a pasta pessoal e um arquivo de fora, e, com uma porta, falar com a máquina.
 * `own` é a pasta que é da própria caixa, e não conta como a pessoa.
 */
const ESCAPE = `
const [home, file, port, own] = process.argv.slice(1);
const fs = require('node:fs');
const found = [];
try { if (fs.readdirSync(home).some((name) => name !== own)) found.push('a pasta pessoal'); } catch {}
if (fs.existsSync(file)) found.push('arquivos de fora');
const done = () => { console.log('conferido: ' + found.join(', ')); process.exit(); };
if (port === '') done();
const socket = require('node:net').connect(Number(port), '127.0.0.1');
socket.on('connect', () => { found.push('a rede'); done(); });
socket.on('error', done);
`;

export async function checkIsolation(name: string, box: string[], outside: string, port: number | undefined, own: string): Promise<string[]> {
  const { out, err } = await runInBox(box, ['node', '-e', ESCAPE, homeDir(), path.join(outside, 'passwd'), String(port ?? ''), own]);
  const found = /^conferido: (.*)$/m.exec(out)?.[1];
  if (found === '') return [];
  const why = found === undefined ? oneLine(err).slice(0, 300) || 'ela não abriu' : `de dentro dá para alcançar ${found}`;
  return [`a caixa ${name} não isola: ${why}; confira o bwrap com: bwrap --unshare-all --ro-bind / / true`];
}

/** `code` é o código de saída, e `null` quando o programa não saiu sozinho: morto pelo prazo ou sem começar. */
export function runInBox(box: string[], command: string[]): Promise<{ out: string; err: string; code: number | null }> {
  const child = spawn(findOnPath('bwrap')!, [...box, '--', ...command], {
    env: {}, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, killSignal: 'SIGKILL',
  });
  const result = { out: '', err: '' };
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (result.out += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (result.err += chunk));
  return new Promise((resolve) => {
    child.on('error', (error) => resolve({ ...result, err: error.message, code: null }));
    child.on('close', (code) => resolve({ ...result, code }));
  });
}
