import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { memoryLimit } from '../../src/system/memory.ts';

/** `most`, ou o limite que este processo já tem, se for menor: ninguém pode aumentar o próprio. */
export function allowed(most: number): number {
  const own = /^Max data size +(\S+) +(\S+)/m.exec(fs.readFileSync('/proc/self/limits', 'utf8'))?.slice(1) ?? [];
  return Math.min(Math.floor(most), ...own.filter((text) => text !== 'unlimited').map(Number));
}

/**
 * O comando, com um limite de memória que ele e todo processo que ele abrir recebem. É de cada um, e não da soma deles.
 * Fora da caixa do Ovenbird, nada mais segura um teste: em 30/12/2026, um só passou de 18 GB e derrubou o computador, duas vezes.
 */
export function limited(command: readonly string[]): [program: string, args: string[]] {
  return ['prlimit', [`--data=${allowed(memoryLimit())}`, '--', ...command]];
}

if (import.meta.main) {
  const command = process.argv.slice(2);
  if (command.length === 0) {
    console.error('diga o comando: npm run limitado -- node --test <arquivo>');
    process.exit(2);
  }
  console.error(`limite: ${Math.floor(allowed(memoryLimit()) / 1024 / 1024)} MB de memória por processo`);
  const child = spawn(...limited(command), { stdio: 'inherit' });
  // Quem encerra só este processo quer encerrar o comando: sem isto, os testes continuariam rodando sozinhos.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal));
  child.on('error', (error) => {
    console.error(`não deu para limitar a memória com o prlimit, do util-linux: ${error.message}`);
    process.exitCode = 1;
  });
  // Como o shell: 128 mais o número do sinal.
  child.on('exit', (code, signal) => (process.exitCode = code ?? 128 + os.constants.signals[signal!]));
}
