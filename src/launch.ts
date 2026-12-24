import { spawn } from 'node:child_process';
import path from 'node:path';
import { readTitle, type RunDir } from './store.ts';

const here = import.meta.dirname;

/** Lança o vigia e o condutor soltos do terminal. Eles herdam a trava que já está presa em `lockFd`. */
export function launchConductor(run: RunDir, lockFd: number): void {
  const child = spawn(
    'sh',
    [
      path.join(here, 'watch.sh'),
      readTitle(run), 'parou: o condutor morreu no meio do trabalho (interrupted)',
      process.execPath, path.join(here, 'conductor.ts'), run.dir,
    ],
    { cwd: run.dir, detached: true, stdio: ['ignore', 'ignore', 'ignore', lockFd] },
  );
  if (child.pid === undefined) throw new Error('não consegui iniciar o condutor');
  child.unref();
}
