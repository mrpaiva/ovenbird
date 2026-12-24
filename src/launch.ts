import { spawn } from 'node:child_process';
import path from 'node:path';
import type { RunDir } from './store.ts';

/** Lança o vigia e o condutor soltos do terminal. Eles herdam a trava que já está presa em `lockFd`. */
export function launchConductor(run: RunDir, lockFd: number): void {
  const child = spawn(
    'sh',
    [path.join(import.meta.dirname, 'watch.sh'), process.execPath, run.dir],
    { cwd: run.dir, detached: true, stdio: ['ignore', 'ignore', 'ignore', lockFd] },
  );
  if (child.pid === undefined) throw new Error('não consegui iniciar o condutor');
  child.unref();
}
