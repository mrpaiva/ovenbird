import { spawn } from 'node:child_process';
import { NODE_FILE, WATCH_FILE } from './paths.ts';

/** Lança o vigia e o condutor soltos do terminal. Eles herdam a trava que já está presa em `lockFd`. */
export function launchConductor(dir: string, lockFd: number): void {
  const child = spawn(
    'sh',
    [WATCH_FILE, NODE_FILE, dir],
    { cwd: dir, detached: true, stdio: ['ignore', 'ignore', 'ignore', lockFd] },
  );
  if (child.pid === undefined) throw new Error('não consegui iniciar o condutor');
  child.unref();
}
