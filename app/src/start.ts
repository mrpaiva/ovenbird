import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import manifest from '../package.json' with { type: 'json' };
import { cleanEnvironment } from './environment.ts';
import { failure, NOT_ISOLATED } from './failure.ts';
import { NODE_VARIABLE } from './reader.ts';

/** Só o administrador escreve aqui, e o perfil do AppArmor vale para este caminho. */
export const ELECTRON = path.join('/opt/ovenbird-electron', manifest.devDependencies.electron);

/** O que a janela avisa a quem a abriu. */
export type Notice = 'opened' | 'already-open';

/** Quanto do erro guardar: a última linha basta, e o Chromium pode escrever muito. */
const KEPT = 64 * 1024;

/** Abre a janela e espera ela fechar. Devolve o código de saída. */
export function open(electron: string, entry: string): Promise<number> {
  const refuse = (text: string): number => {
    console.error(text);
    return 1;
  };
  if (!fs.existsSync(electron)) return Promise.resolve(refuse(NOT_ISOLATED));
  if (!fs.existsSync(path.join(import.meta.dirname, '../dist/main.cjs'))) {
    return Promise.resolve(refuse('A janela não abriu: falta compilar. Rode npm run build em app/.'));
  }

  return new Promise((resolve) => {
    // O canal `ipc` só serve para a janela avisar que abriu, ou que já havia outra.
    const child = spawn(path.join(electron, 'electron'), [entry], {
      env: { ...cleanEnvironment(process.env), [NODE_VARIABLE]: process.execPath }, stdio: ['ignore', 'inherit', 'pipe', 'ipc'],
    });
    let opened = false;
    let errors = '';
    child.once('message', (notice) => {
      opened = true;
      if (notice === 'already-open' satisfies Notice) console.log('O Ovenbird já está aberto.');
    });
    child.stderr!.setEncoding('utf8').on('data', (text: string) => {
      if (opened) process.stderr.write(text);
      else errors = (errors + text).slice(-KEPT);
    });
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal));
    child.once('error', (error) => {
      // Um programa que nem começou também avisa que terminou, e o motivo é este.
      child.removeAllListeners('close');
      resolve(refuse(failure(error.message, '')));
    });
    child.once('close', (code, signal) => {
      if (opened) resolve(code === 0 ? 0 : 1);
      else resolve(refuse(failure(errors, `o Electron terminou com ${signal ?? `o código ${code}`}, sem dizer por quê`)));
    });
  });
}
