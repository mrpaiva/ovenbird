import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test, type TestContext } from 'node:test';
import { timeoutSeconds } from '../src/run/flow.ts';
import { flow, kill, person, script, until, World } from './world.ts';

/** `a` termina; `b` espera o arquivo `go` e só então responde. */
const pausing = () =>
  flow('a', {
    a: script('a', { done: 'b' }),
    b: script('b', { done: 'c', exhausted: 'cancelled' }, { max_visits: 5 }),
    c: script('c', { done: 'delivered' }),
  });
const done = `reply({ verdict: 'done' });`;
const PAUSE = `while (!fs.existsSync(home + '/go')) await sleep(20); ${done}`;

async function inStepB(t: TestContext): Promise<[World, string]> {
  const world = new World(t).uncached().write({ flow: pausing(), scripts: { a: done, b: PAUSE, c: done } });
  const id = world.run();
  await until(() => world.seen('b').length === 1);
  return [world, id];
}
async function crashed(t: TestContext): Promise<[World, string]> {
  const [world, id] = await inStepB(t);
  kill(world.conductor());
  await until(() => world.processes().length === 0);
  return [world, id];
}
const go = (world: World) => fs.writeFileSync(world.path('go'), '');

test('28: passar de timeout_seconds encerra o passo inteiro e marca timeout', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'delivered' }, { timeout_seconds: 1 }) }),
    scripts: { a: `spawn('setsid', ['sleep', '9873'], { detached: true, stdio: 'ignore' }).unref(); await sleep(60000);` },
  });
  const id = world.run();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason], ['failed', 'timeout']);
  assert.deepEqual(world.processes(), []);
  const [started, failed] = world.events(id).slice(-2).map((e) => Date.parse(e.at));
  assert.ok(failed! - started! >= 1000 && failed! - started! < 2500, `${failed! - started!} ms`);
});

test('28: sem o campo, o prazo é de 1800 segundos', () => {
  assert.equal(timeoutSeconds({ kind: 'script', command: ['x'], next: {} }), 1800);
  assert.equal(timeoutSeconds({ kind: 'script', command: ['x'], next: {}, timeout_seconds: 7 }), 7);
});

test('28: o condutor aplica o prazo de 1800 segundos quando o fluxo não traz o campo', async (t) => {
  const world = new World(t).write({ flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: `await sleep(60000);` } });
  // Um relógio mil vezes mais rápido, só para os programas deste teste.
  fs.writeFileSync(world.path('clock.mjs'), `const real = performance.now.bind(performance); performance.now = () => real() * 1000;`);
  world.env.NODE_OPTIONS = `--import ${world.path('clock.mjs')}`;
  const id = world.run();
  await until(() => world.story(id).length === 3);
  const [started, failed] = world.events(id).slice(-2);
  assert.equal((failed as { reason: string }).reason, 'timeout');
  assert.equal((failed as { detail: string }).detail, 'passou de 1800 s');
  const elapsed = Date.parse(failed!.at) - Date.parse(started!.at);
  assert.ok(elapsed >= 1800 && elapsed < 4000, `${elapsed} ms`);
});

test('29: cancel faz o condutor encerrar o passo e gravar ended, sem processo vivo em 5 s', async (t) => {
  const world = new World(t).uncached().write({
    flow: flow('a', { a: script('a', { done: 'delivered' }) }),
    scripts: { a: `spawn('setsid', ['sleep', '9874'], { detached: true, stdio: 'ignore' }).unref(); await sleep(60000);` },
  });
  const id = world.run();
  await until(() => world.processes('sleep 9874').length > 0);
  const time = await world.elapsed(async () => {
    const result = world.cli('cancel', id);
    assert.equal(result.code, 0, result.err);
    await until(() => world.processes().length === 0, 1);
  });
  assert.ok(time < 5000, `${time} ms`);
  assert.deepEqual(world.story(id).slice(-2), ['step_started a', 'ended cancelled']);
  assert.equal(world.status(id).state, 'cancelled');
});

test('29: em waiting, failed e interrupted, o próprio comando grava', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'ask' }), ask: person({ ok: 'delivered' }) }), scripts: { a: done },
  });
  const waiting = world.run();
  await world.settled(waiting);
  world.write({ scripts: { a: `process.exit(3);` } });
  const failed = world.run();
  await world.settled(failed);
  world.write({ scripts: { a: `await sleep(60000);` } });
  const interrupted = world.run();
  await until(() => world.seen('a').length === 3);
  kill(world.conductor());
  await world.settled(interrupted);
  for (const id of [waiting, failed, interrupted]) {
    assert.equal(world.cli('cancel', id).code, 0);
    assert.equal(world.story(id).at(-1), 'ended cancelled');
    // Terminada, não se cancela de novo.
    const again = world.cli('cancel', id);
    assert.equal(again.code, 1);
    assert.match(again.err, /já terminou/);
    assert.equal(world.story(id).filter((e) => e === 'ended cancelled').length, 1);
  }
});

test('29: em delivered sai com 1', async (t) => {
  const world = new World(t).write({ flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: done } });
  const id = world.run();
  await world.settled(id);
  assert.equal(world.cli('cancel', id).code, 1);
  assert.equal(world.story(id).at(-1), 'ended delivered');
});

test('29: se a execução termina enquanto cancel espera, ele sai com 1 e não grava outro fim', async (t) => {
  const [world, id] = await inStepB(t);
  process.kill(world.conductor(), 'SIGSTOP');
  const cancelling = world.cliAsync('cancel', id);
  await until(() => fs.existsSync(world.runPath(id, 'cancel')));
  // Põe no lugar do condutor alguém que grava o fim e solta a trava.
  const ended = { v: 1, seq: world.events(id).length + 1, at: new Date().toISOString(), type: 'ended', state: 'delivered' };
  fs.appendFileSync(world.runPath(id, 'events.jsonl'), JSON.stringify(ended) + '\n');
  kill(world.conductor());
  const result = await cancelling;
  assert.equal(result.code, 1);
  assert.match(result.err, /terminou antes do cancelamento/);
  assert.deepEqual(world.story(id).filter((e) => e.startsWith('ended')), ['ended delivered']);
});

test('29: com o aviso travado depois de uma queda, cancel ainda deixa zero processos em 5 s', async (t) => {
  const [world, id] = await inStepB(t);
  fs.writeFileSync(world.path('bin/notify-send'), '#!/bin/sh\ntrap "" TERM\nsleep 600\n', { mode: 0o755 });
  kill(world.conductor());
  await until(() => world.status(id).state === 'failed');
  const time = await world.elapsed(async () => {
    assert.equal(world.cli('cancel', id).code, 0);
    await until(() => world.processes().length === 0);
  });
  assert.ok(time < 5000, `${time} ms`);
});

test('29: um aviso travado é encerrado em 2 s, e não nos 5 de antes', async (t) => {
  const world = new World(t).uncached().write({ flow: flow('ask', { ask: person({ ok: 'delivered' }) }) });
  fs.writeFileSync(world.path('bin/notify-send'), `#!/bin/sh
echo $$ > "$HOME/avisando.novo"
mv "$HOME/avisando.novo" "$HOME/avisando"
exec sleep 600
`, { mode: 0o755 });
  world.run();
  await until(() => fs.existsSync(world.path('avisando')));
  const pid = fs.readFileSync(world.path('avisando'), 'utf8').trim();
  const time = await world.elapsed(() => until(() => !fs.existsSync(`/proc/${pid}`)));
  // O prazo é de 2 s e o antigo era de 5: o limite fica no meio, longe dos dois.
  assert.ok(time < 3500, `${time} ms`);
});

test('29: condutor que não atende em 5 s faz cancel sair com 1 e dizer isso', async (t) => {
  const [world, id] = await inStepB(t);
  const conductor = world.conductor();
  process.kill(conductor, 'SIGSTOP');
  const time = await world.elapsed(() => {
    const result = world.cli('cancel', id);
    assert.equal(result.code, 1);
    assert.match(result.err, /não atendeu em 5 segundos/);
  });
  assert.ok(time < 7000, `${time} ms`);
  // O pedido fica na pasta: quando o condutor volta, ele atende.
  process.kill(conductor, 'SIGCONT');
  assert.equal((await world.settled(id)).state, 'cancelled');
});

test('29: um pedido de cancelamento antigo não derruba a retomada', async (t) => {
  const [world, id] = await inStepB(t);
  const conductor = world.conductor();
  process.kill(conductor, 'SIGSTOP');
  world.cli('cancel', id);
  kill(conductor);
  await until(() => world.processes().length === 0);
  assert.ok(fs.existsSync(world.runPath(id, 'cancel')));
  go(world);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('30: consultas durante a retomada a mostram como running e não a impedem', async (t) => {
  const [world, id] = await crashed(t);
  let resumed = false;
  let polls = 0;
  const states: string[] = [];
  const poll = async () => {
    while (polls++ < 60) {
      const after = resumed;
      const { out } = await world.cliAsync('status', id, '--json');
      const { state } = JSON.parse(out);
      if (after) states.push(state);
    }
  };
  const resume = async () => {
    const result = await world.cliAsync('resume', id);
    resumed = true;
    return result;
  };
  const [result] = await Promise.all([resume(), poll(), poll(), poll()]);
  assert.equal(result.code, 0);
  assert.deepEqual([...new Set(states)], ['running']);
  go(world);
  assert.equal((await world.settled(id)).state, 'delivered');
});

