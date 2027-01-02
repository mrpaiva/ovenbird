import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { acquireLock } from '../src/system/lock.ts';
import { flow, kill, script, until, World } from './world.ts';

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
    // O programa de verdade, com um condutor que morre sozinho pouco depois de abrir o passo.
    fs.cpSync(SRC, path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'conductor.ts'), `
      import fs from 'node:fs';
      import { runScript } from './system/runner.ts';
      fs.writeFileSync(${JSON.stringify(path.join(dir, 'abriu'))}, '');
      setTimeout(() => process.kill(process.pid, 'SIGKILL'), ${(round % 24) / 2});
      runScript({ command: ['sleep', '9875'], declared: [], cwd: '/', input: {}, logPath: ${JSON.stringify(path.join(dir, 'log'))},
        lockPath: ${JSON.stringify(path.join(dir, 'lock'))}, timeoutSeconds: 99, isCancelled: () => false });
    `);
    const watcher = spawn('sh', [path.join(dir, 'src', 'watch.sh'), process.execPath, dir], {
      detached: true, env: world.env, stdio: ['ignore', 'ignore', 'ignore', lock],
    });
    fs.closeSync(lock);
    await new Promise((resolve) => watcher.on('exit', resolve));
    assert.ok(fs.existsSync(path.join(dir, 'abriu')), `queda ${round}: o condutor de mentira não abriu, e nada foi provado`);
    await sleep(50);
    const free = acquireLock(path.join(dir, 'lock'));
    assert.notEqual(free, undefined, `queda ${round}: a trava ficou presa`);
    fs.closeSync(free!);
  };
  const rounds = Array.from({ length: 96 }, (_, i) => i);
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let round = rounds.pop(); round !== undefined; round = rounds.pop()) await crash(round);
  }));
  assert.deepEqual(world.processes(), []);
});

test('limpeza: o fim de um teste encerra também o processo que nasce depois que ela olhou', async (t) => {
  let clean = async (): Promise<void> => {};
  const world = new World({ after: (hook: typeof clean) => (clean = hook) } as unknown as TestContext);
  const born = [spawn('sleep', ['9876'], { env: world.env, stdio: 'ignore' })];
  t.after(() => born.forEach((child) => child.kill('SIGKILL')));
  const look = world.processes.bind(world);
  world.processes = (match) => {
    const seen = look(match);
    if (born.length === 1) born.push(spawn('sleep', ['9877'], { env: world.env, stdio: 'ignore' }));
    return seen;
  };
  await clean();
  assert.equal(born.length, 2);
  assert.deepEqual(look(), []);
});

/** Um `bwrap` parado na preparação: segura a trava e a saída, e não diz qual é o processo 1. */
const STUCK = `(exec 5<&-; read _ < "$HOME/fifo") &\n`;
const single = () => flow('a', { a: script('a', { done: 'delivered' }, { timeout_seconds: 1 }) });

function withStuckBwrap(t: TestContext, end: string): World {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  spawnSync('mkfifo', [world.path('fifo')]);
  fs.writeFileSync(world.path('bin/bwrap'), `#!/bin/sh\n${STUCK}${end}\n`, { mode: 0o755 });
  return world;
}

test('28: se só o bwrap de fora morre na preparação, o passo falha em vez de rodar para sempre', async (t) => {
  const world = withStuckBwrap(t, 'sleep 0.3; kill -9 $$');
  const status = await world.settled(world.run());
  assert.deepEqual([status.state, status.reason], ['failed', 'step_broken']);
});

for (const command of ['resume', 'cancel']) {
  test(`24, 26, 29: vigia e condutor mortos na preparação do bwrap aparecem como interrupted, e ${command} funciona`, async (t) => {
    const world = withStuckBwrap(t, 'wait');
    const id = world.run();
    await until(() => world.processes('bwrap').length >= 2);
    for (const pid of [...world.processes('watch.sh'), world.conductor()]) kill(pid);
    await until(() => world.processes('conductor.ts').length === 0);
    // O bwrap parado segue vivo e com a trava, mas ninguém cuida da execução.
    assert.ok(world.processes('bwrap').length > 0);
    assert.equal(world.status(id).reason, 'interrupted');
    fs.rmSync(world.path('bin/bwrap'));
    const result = world.cli(command, id);
    assert.equal(result.code, 0, result.err);
    assert.equal((await world.settled(id)).state, command === 'resume' ? 'delivered' : 'cancelled');
  });
}
