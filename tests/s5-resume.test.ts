import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { test, type TestContext } from 'node:test';
import { acquireLock, recordStep } from '../src/system/lock.ts';
import { identify } from '../src/system/process.ts';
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
  const world = new World(t).write({ flow: pausing(), scripts: { a: done, b: PAUSE, c: done } });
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
const file = (world: World, id: string) => world.runPath(id, 'events.jsonl');

test('24: condutor morto no meio do passo aparece como failed interrupted, sem gravar nada', async (t) => {
  const [world, id] = await crashed(t);
  const before = fs.readFileSync(file(world, id));
  const status = world.status(id);
  assert.equal(status.state, 'failed');
  assert.equal(status.reason, 'interrupted');
  assert.equal(status.step, 'b');
  assert.match(world.cli('status').out, /failed \(interrupted\)/);
  assert.ok(fs.readFileSync(file(world, id)).equals(before), 'o events.jsonl mudou');
});

test('6: o kill -9 do condutor não deixa vivo nenhum processo do passo', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'delivered' }) }),
    scripts: { a: `spawn('setsid', ['sleep', '9872'], { detached: true, stdio: 'ignore' }).unref(); await sleep(60000);` },
  });
  world.run();
  await until(() => world.processes('sleep 9872').length > 0);
  kill(world.conductor());
  await until(() => world.processes().length === 0, 3);
});

for (const [name, torn] of [['sem fim de linha', '{"v":1,"seq":5,"ty'], ['com fim de linha', '{"v":1,"seq":5,"ty\n'], ['inteira, só sem o fim', null]] as const) {
  test(`25: última linha incompleta (${name}) é descartada ao retomar`, async (t) => {
    const [world, id] = await crashed(t);
    const good = fs.readFileSync(file(world, id), 'utf8');
    assert.equal(world.story(id).length, 4);
    // Sem o fim de linha, até um step_finished inteiro não chegou a ser confirmado: `b` roda de novo.
    const tail = torn ?? JSON.stringify({ v: 1, seq: 5, at: new Date().toISOString(), type: 'step_finished', step: 'b', verdict: 'done' });
    fs.appendFileSync(file(world, id), tail);
    assert.equal(world.status(id).reason, 'interrupted');
    assert.equal(fs.readFileSync(file(world, id), 'utf8'), good + tail);
    go(world);
    assert.equal(world.cli('resume', id).code, 0);
    assert.equal((await world.settled(id)).state, 'delivered');
    assert.ok(fs.readFileSync(file(world, id), 'utf8').startsWith(good));
    assert.deepEqual(world.events(id).map((e) => e.seq), world.events(id).map((_, i) => i + 1));
    assert.deepEqual(world.story(id).slice(4), [
      'resumed b interrupted', 'step_started b', 'step_finished b done', 'step_started c', 'step_finished c done', 'ended delivered',
    ]);
    assert.equal(world.events(id)[4]!.discarded, tail.trimEnd());
  });
}

for (const [name, spoil] of [
  ['linha do meio ilegível', (lines: string[]) => (lines[1] = '{"v":1,"se')],
  ['seq faltando', (lines: string[]) => lines.splice(1, 1)],
] as const) {
  test(`25: ${name} faz resume, answer e cancel saírem com 1 sem alterar o arquivo`, async (t) => {
    const [world, id] = await crashed(t);
    const lines = fs.readFileSync(file(world, id), 'utf8').split('\n');
    spoil(lines);
    fs.writeFileSync(file(world, id), lines.join('\n'));
    const before = fs.readFileSync(file(world, id));
    for (const args of [['resume', id], ['answer', id, 'x'], ['cancel', id]]) {
      const result = world.cli(...args);
      assert.equal(result.code, 1);
      assert.match(result.err, /events\.jsonl/);
    }
    assert.ok(fs.readFileSync(file(world, id)).equals(before), 'o events.jsonl mudou');
    const [row] = JSON.parse(world.cli('status', '--json').out);
    assert.deepEqual([row.state, row.reason], ['failed', 'unreadable']);
  });
}

test('26: com condutor vivo, resume e answer saem com 1 e não iniciam outro', async (t) => {
  const [world, id] = await inStepB(t);
  const before = world.story(id);
  const conductor = world.conductor();
  assert.equal(world.cli('resume', id).code, 1);
  assert.equal(world.cli('answer', id, 'continue').code, 1);
  assert.deepEqual(world.story(id), before);
  assert.equal(world.conductor(), conductor);
  assert.equal(world.seen('b').length, 1);
});

test('26: enquanto algum processo segura a trava, resume e answer saem com 1', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'ask' }), ask: person({ ok: 'delivered' }) }), scripts: { a: `reply({ verdict: 'x' });` },
  });
  const failed = world.run();
  await world.settled(failed);
  world.write({ scripts: { a: done } });
  const waiting = world.run();
  await world.settled(waiting);
  for (const [id, args] of [[failed, ['resume', failed]], [waiting, ['answer', waiting, 'ok']]] as const) {
    const before = world.story(id);
    const lock = acquireLock(world.runPath(id, 'lock'))!;
    const refused = world.cli(...args);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /já tem um condutor ou passo vivo/);
    assert.deepEqual(world.story(id), before);
    fs.closeSync(lock);
    assert.equal(world.cli(...args).code, 0);
    await world.settled(id);
  }
});

test('26: o processo do passo segura a trava, e o script não consegue soltá-la', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'delivered' }) }),
    scripts: { a: `for (let fd = 3; fd < 20; fd++) { try { if (fs.readlinkSync('/proc/self/fd/' + fd).endsWith('/lock')) fs.writeFileSync(home + '/vazou', ''); } catch {} } await sleep(60000);` },
  });
  const id = world.run();
  await until(() => world.seen('a').length === 1);
  // O condutor para de existir como dono: só o isolamento do passo mantém a trava.
  const holders = world.processes().filter((pid) => {
    try {
      return fs.readdirSync(`/proc/${pid}/fd`).some((fd) => fs.readlinkSync(`/proc/${pid}/fd/${fd}`) === world.runPath(id, 'lock'));
    } catch {
      return false;
    }
  });
  const names = holders.map((pid) => fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim()).sort();
  assert.ok(names.filter((name) => name === 'bwrap').length >= 1, names.join());
  assert.ok(!names.includes('sh'), 'o vigia não pode segurar a trava');
  assert.equal(fs.existsSync(world.path('vazou')), false);
});

test('26: com a trava livre e um processo do passo antigo ainda morrendo, resume sai com 1', async (t) => {
  const [world, id] = await crashed(t);
  // O kernel solta a trava antes de encerrar o isolamento inteiro; um processo preso em disco demora a morrer.
  const old = spawn('sleep', ['9876'], { env: world.env, stdio: 'ignore' });
  recordStep(world.runPath(id, 'lock'), identify(old.pid!)!);
  const before = world.story(id);
  const refused = world.cli('resume', id);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /já tem um condutor ou passo vivo/);
  assert.deepEqual(world.story(id), before);
  old.kill('SIGKILL');
  go(world);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('26: o condutor anota o processo 1 do passo antes de o script começar', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'delivered' }) }),
    scripts: { a: `reply({ verdict: 'done', summary: fs.readFileSync(input.run_dir + '/lock', 'utf8') });` },
  });
  const id = world.run();
  await world.settled(id);
  const seen = (world.events(id).at(-2) as { summary: string }).summary;
  assert.match(seen, /^\{"pid":\d+,"born":"\d+"\}$/);
  assert.equal(seen, fs.readFileSync(world.runPath(id, 'lock'), 'utf8'));
});

test('26: de várias retomadas ao mesmo tempo, só uma vale', async (t) => {
  const [world, id] = await crashed(t);
  const results = await Promise.all([1, 2, 3, 4].map(() => world.cliAsync('resume', id)));
  assert.deepEqual(results.map((r) => r.code).sort(), [0, 1, 1, 1]);
  go(world);
  await world.settled(id);
  assert.equal(world.seen('b').length, 2);
});

test('27: resume repete só o passo que não terminou, na mesma visita e com interrupted', async (t) => {
  const [world, id] = await crashed(t);
  go(world);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.seen('a').length, 1);
  assert.deepEqual(world.seen('b').map((s) => [s.visit, s.interrupted]), [[1, false], [1, true]]);
  assert.deepEqual(world.seen('b')[1]!.previous, world.seen('b')[0]!.previous);
  assert.deepEqual(world.seen('c').map((s) => [s.visit, s.interrupted]), [[1, false]]);
});

test('27: vale para toda falha, e a repetição não gasta max_visits', async (t) => {
  const world = new World(t).write({
    flow: flow('a', {
      a: script('a', { again: 'a', done: 'delivered', exhausted: 'cancelled' }, { max_visits: 2 }),
    }),
    // Quebra duas vezes na primeira visita; depois pede a segunda, que ainda tem de caber no limite.
    scripts: { a: `if (count <= 2) process.exit(9); reply({ verdict: input.visit === 1 ? 'again' : 'done' });` },
  });
  const id = world.run();
  for (let i = 0; i < 2; i++) {
    assert.equal((await world.settled(id)).reason, 'step_broken');
    assert.equal(world.cli('resume', id).code, 0);
  }
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(world.seen('a').map((s) => [s.visit, s.interrupted]), [[1, false], [1, true], [1, true], [2, false]]);
});

test('27: queda entre dois passos não repete o que já terminou nem marca o seguinte como interrompido', async (t) => {
  const [world, id] = await crashed(t);
  // Deixa o registro como se a queda tivesse vindo logo depois do step_finished de `a`.
  const lines = fs.readFileSync(file(world, id), 'utf8').split('\n').slice(0, 3);
  fs.writeFileSync(file(world, id), lines.join('\n') + '\n');
  go(world);
  world.cli('resume', id);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.seen('a').length, 1);
  assert.deepEqual([world.seen('b')[1]!.visit, world.seen('b')[1]!.interrupted], [1, false]);
});

test('27: delivered, cancelled e waiting não são retomadas', async (t) => {
  for (const [next, state] of [['delivered', 'delivered'], ['cancelled', 'cancelled'], ['ask', 'waiting']] as const) {
    const world = new World(t).write({
      flow: flow('a', { a: script('a', { done: next, other: 'ask' }), ask: person({ ok: 'delivered' }) }), scripts: { a: done },
    });
    const id = world.run();
    assert.equal((await world.settled(id)).state, state);
    const before = world.story(id);
    assert.equal(world.cli('resume', id).code, 1);
    assert.deepEqual(world.story(id), before);
  }
});
