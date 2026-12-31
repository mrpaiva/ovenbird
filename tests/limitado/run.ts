import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { memoryLimit } from '../../src/memory.ts';

/**
 * O comando, com um limite de memória que ele e todo processo que ele abrir recebem: cada um, sozinho, usa até um quarto da do computador.
 * Fora da caixa do Ovenbird, nada mais segura um teste: em 30/12/2026, um só passou de 18 GB e derrubou o computador, duas vezes.
 */
export function limited(command: readonly string[]): [program: string, args: string[]] {
  return ['prlimit', [`--data=${Math.floor(memoryLimit())}`, '--', ...command]];
}

if (import.meta.main) {
  const command = process.argv.slice(2);
  if (command.length === 0) {
    console.error('diga o comando: npm run limitado -- node --test <arquivo>');
    process.exit(2);
  }
  console.error(`limite: ${Math.floor(memoryLimit() / 1024 / 1024)} MB de memória por processo`);
  const { status, signal, error } = spawnSync(...limited(command), { stdio: 'inherit' });
  if (error !== undefined) console.error(`não deu para limitar a memória com o prlimit, do util-linux: ${error.message}`);
  // Como o shell: 128 mais o número do sinal.
  process.exitCode = status ?? (signal === null ? 1 : 128 + os.constants.signals[signal]);
}
