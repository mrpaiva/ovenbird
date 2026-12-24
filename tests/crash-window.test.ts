import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { acquireLock } from '../src/lock.ts';
import { World } from './world.ts';

const SRC = path.join(import.meta.dirname, '..', 'src');

/**
 * Enquanto se prepara, o bwrap passa por um instante em que a morte do condutor não o encerra, e ele
 * fica parado segurando a trava. Sem a limpeza do vigia isso aparece em cerca de 1 a cada 6 quedas daqui.
 */
test('6, 26: condutor morto enquanto o bwrap começa não deixa processo nem trava', async (t) => {
  const world = new World(t);
  const crash = async (round: number): Promise<void> => {
    const dir = world.path(`queda-${round}`);
    fs.mkdirSync(dir);
    const lock = acquireLock(path.join(dir, 'lock'))!;
    fs.writeFileSync(path.join(dir, 'conductor.mjs'), `
      import { runScript } from ${JSON.stringify(path.join(SRC, 'runner.ts'))};
      setTimeout(() => process.kill(process.pid, 'SIGKILL'), ${(round % 24) / 2});
      runScript({ command: ['sleep', '9875'], declared: [], cwd: '/', input: {}, logPath: ${JSON.stringify(path.join(dir, 'log'))},
        lockFd: 3, timeoutSeconds: 99, isCancelled: () => false });
    `);
    const watcher = spawn('sh', [path.join(SRC, 'watch.sh'), 'Queda', 'motivo', process.execPath, path.join(dir, 'conductor.mjs')], {
      detached: true, env: world.env, stdio: ['ignore', 'ignore', 'ignore', lock],
    });
    fs.closeSync(lock);
    await new Promise((resolve) => watcher.on('exit', resolve));
    await sleep(100);
    const free = acquireLock(path.join(dir, 'lock'));
    assert.notEqual(free, undefined, `queda ${round}: a trava ficou presa`);
    fs.closeSync(free!);
  };
  const rounds = Array.from({ length: 96 }, (_, i) => i);
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let round = rounds.pop(); round !== undefined; round = rounds.pop()) await crash(round);
  }));
  assert.deepEqual(world.processes(), []);
  assert.equal(world.notices().length, 96);
});
