import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { flow, script, until, World } from './world.ts';

const single = (next: Record<string, string> = { done: 'delivered' }) => flow('a', { a: script('a', next) });

/** O menor tempo de três: o que se mede é o programa, e não o resto que a máquina fazia na hora. */
async function fastest(world: World, action: () => void): Promise<number> {
  const times = [await world.elapsed(action), await world.elapsed(action), await world.elapsed(action)];
  return Math.min(...times);
}

test('1: run imprime o identificador em até 2 s', async (t) => {
  const world = new World(t).uncached().write({ flow: single(), scripts: { a: `await sleep(60000);` } });
  let result = { code: null as number | null, out: '', err: '' };
  const time = await fastest(world, () => (result = world.cli('run', 'project.json', 'ticket.md')));
  assert.ok(time < 2000, `${time} ms`);
  assert.equal(result.code, 0);
  assert.match(result.out, /^[a-z0-9]{6}\n$/);
  assert.equal(world.status(result.out.trim()).state, 'running');
});

test('1: run também cabe em 2 s com uma pasta de 3 mil arquivos', async (t) => {
  const world = new World(t).uncached().write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  for (let dir = 0; dir < 3; dir++) {
    fs.mkdirSync(world.path('flow', `d${dir}`));
    for (let file = 0; file < 1000; file++) fs.writeFileSync(world.path('flow', `d${dir}`, `f${file}`), 'x'.repeat(100));
  }
  let id = '';
  const time = await fastest(world, () => (id = world.run()));
  assert.ok(time < 2000, `${time} ms`);
  assert.equal(fs.readdirSync(world.runPath(id, 'flow', 'd2')).length, 1000);
});

test('1: a execução continua depois que o terminal fecha', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `while (!fs.existsSync(home + '/go')) await sleep(20); reply({ verdict: 'done' });` } });
  // `script` abre um terminal de verdade; ao sair, o terminal deixa de existir e o kernel manda SIGHUP.
  const terminal = spawnSync('script', ['-qec', `${process.execPath} ${process.cwd()}/src/cli.ts run project.json ticket.md`, '/dev/null'], {
    cwd: world.home, env: world.env, encoding: 'utf8',
  });
  const id = terminal.stdout.trim();
  assert.match(id, /^[a-z0-9]{6}$/);
  assert.equal(world.status(id).state, 'running');
  fs.writeFileSync(world.path('go'), '');
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('2: segue o veredito e entrega previous e results, na cópia do fluxo', async (t) => {
  const world = new World(t).write({
    ticket: '# Trocar a cor\n\nDetalhes.\n',
    flow: flow('a', {
      a: script('a', { left: 'b', right: 'c' }),
      b: script('b', { done: 'c' }),
      c: script('c', { done: 'delivered' }),
    }),
    scripts: {
      a: `reply({ verdict: 'left', summary: 'fui pela esquerda', data: { n: 1 } });`,
      b: `reply({ verdict: 'done', summary: process.cwd() });`,
      c: `reply({ verdict: 'done' });`,
    },
  });
  const id = world.run();
  await world.settled(id);
  assert.deepEqual(world.story(id), [
    'run_created',
    'step_started a', 'step_finished a left',
    'step_started b', 'step_finished b done',
    'step_started c', 'step_finished c done',
    'ended delivered',
  ]);
  const [a] = world.seen('a');
  assert.deepEqual(a, {
    v: 1, run: id, step: 'a', visit: 1, interrupted: false, run_dir: world.runPath(id),
    ticket: '# Trocar a cor\n\nDetalhes.\n',
    project: { version: 1, name: 'demo', repository: world.path('repo'), flow: world.path('flow/flow.json') },
    previous: null, results: {}, answers: [],
  });
  const [b] = world.seen('b');
  assert.deepEqual(b!.previous, { step: 'a', verdict: 'left', summary: 'fui pela esquerda', data: { n: 1 } });
  const [c] = world.seen('c');
  assert.deepEqual(c!.previous, { step: 'b', verdict: 'done', summary: world.runPath(id, 'flow'), data: {} });
  assert.deepEqual(c!.results, {
    a: { verdict: 'left', summary: 'fui pela esquerda', data: { n: 1 } },
    b: { verdict: 'done', summary: world.runPath(id, 'flow'), data: {} },
  });
});

for (const end of ['delivered', 'cancelled']) {
  test(`3: veredito que leva a ${end} grava ended e encerra o condutor`, async (t) => {
    const world = new World(t).write({ flow: single({ done: end, other: 'delivered' }), scripts: { a: `reply({ verdict: 'done' });` } });
    const id = world.run();
    assert.equal((await world.settled(id)).state, end);
    assert.equal(world.story(id).at(-1), `ended ${end}`);
    assert.deepEqual(world.processes(), []);
  });
}

const twoSteps = (next: Record<string, string>) =>
  flow('a', { a: script('a', next), b: script('b', { done: 'delivered' }) });

for (const [verdict, next] of [
  ['ok', { passed: 'b', failed: 'b' }],
  ['exhausted', { passed: 'b', exhausted: 'b' }],
  ['repeated', { passed: 'b', repeated: 'b' }],
  ['constructor', { passed: 'b' }],
] as const) {
  test(`4: veredito ${verdict} não aceito vira invalid_verdict e nada mais roda`, async (t) => {
    const world = new World(t).write({
      flow: twoSteps(next), scripts: { a: `reply({ verdict: '${verdict}' });`, b: `reply({ verdict: 'done' });` },
    });
    const id = world.run();
    const status = await world.settled(id);
    assert.equal(status.state, 'failed');
    assert.equal(status.reason, 'invalid_verdict');
    assert.deepEqual(world.story(id), ['run_created', 'step_started a', 'failed a invalid_verdict']);
    assert.deepEqual(world.seen('b'), []);
  });
}

for (const [name, body] of [
  ['código 1 depois de imprimir um veredito', `reply({ verdict: 'passed' }); process.exitCode = 1;`],
  ['nenhuma saída', ``],
  ['saída que não é JSON', `console.log('tudo certo');`],
  ['dois objetos', `reply({ verdict: 'passed' }); reply({ verdict: 'passed' });`],
  ['texto antes do objeto', `console.log('rodando'); reply({ verdict: 'passed' });`],
  ['uma lista', `reply([{ verdict: 'passed' }]);`],
  ['mais de 1 MiB', `const big = JSON.stringify({ verdict: 'passed', summary: 'x'.repeat(1024 * 1024) }); process.stdout.write(big);`],
  ['morte por sinal', `reply({ verdict: 'passed' }); process.kill(process.pid, 'SIGKILL');`],
] as const) {
  test(`5: ${name} vira step_broken e guarda o stderr`, async (t) => {
    const world = new World(t).write({
      flow: twoSteps({ passed: 'b' }),
      scripts: { a: `fs.writeSync(2, 'pista do erro');${body}`, b: `reply({ verdict: 'done' });` },
    });
    const id = world.run();
    const status = await world.settled(id);
    assert.equal(status.state, 'failed');
    assert.equal(status.reason, 'step_broken');
    assert.deepEqual(world.seen('b'), []);
    assert.equal(fs.readFileSync(world.runPath(id, 'logs', '2-a.log'), 'utf8'), 'pista do erro');
  });
}

test('5: saída de exatamente 1 MiB é aceita', async (t) => {
  const world = new World(t).write({
    flow: single(),
    scripts: { a: `const shell = JSON.stringify({ verdict: 'done', summary: '' }).length;
      process.stdout.write(JSON.stringify({ verdict: 'done', summary: 'x'.repeat(1024 * 1024 - shell) }));` },
  });
  assert.equal((await world.settled(world.run())).state, 'delivered');
});

test('5: comando que não existe é falha do bwrap e vira step_broken', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: { kind: 'script', command: ['nao-existe-mesmo'], next: { done: 'delivered' } } }),
  });
  const id = world.run();
  assert.equal((await world.settled(id)).reason, 'step_broken');
  assert.match(fs.readFileSync(world.runPath(id, 'logs', '2-a.log'), 'utf8'), /bwrap.*nao-existe-mesmo/);
});

test('5: sem o bwrap na máquina, o passo vira step_broken', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  world.onlyPrograms('node', 'sh', 'flock', 'notify-send');
  const status = await world.settled(world.run());
  assert.equal(status.reason, 'step_broken');
  assert.match(status.detail, /bwrap/);
});

test('6: nenhum processo do passo sobrevive, nem os destacados', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'b' }), b: script('b', { done: 'delivered' }) }),
    scripts: {
      a: `spawn('setsid', ['sleep', '9871'], { detached: true, stdio: 'ignore' }).unref();
          spawn('sleep', ['9871'], { stdio: 'inherit' }).unref();
          while (!fs.readdirSync('/proc').some((p) => { try { return fs.readFileSync('/proc/' + p + '/cmdline', 'utf8') === 'sleep\\0' + '9871\\0'; } catch { return false; } })) await sleep(5);
          await sleep(500); reply({ verdict: 'done' }); process.exit();`,
      b: `await sleep(1500); reply({ verdict: 'done' });`,
    },
  });
  const id = world.run();
  await until(() => world.processes('sleep 9871').length > 0);
  await until(() => world.story(id).includes('step_finished a done'));
  assert.deepEqual(world.processes('sleep 9871'), []);
  assert.equal(world.status(id).state, 'running');
});

test('6: processo do passo preso gravando em disco demora a morrer, e o passo seguinte espera', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'b' }), b: script('b', { done: 'delivered' }) }),
    scripts: {
      a: `spawn('setsid', ['node', 'steps/disk.mjs', 'preso-no-disco'], { detached: true, stdio: 'ignore' }).unref();
          while (!fs.existsSync(home + '/ready')) await sleep(5);
          reply({ verdict: 'done' }); process.exit();`,
      b: `reply({ verdict: 'done' });`,
    },
  });
  fs.writeFileSync(world.path('flow/steps/disk.mjs'), `
    import fs from 'node:fs';
    const fd = fs.openSync(process.env.HOME + '/big', 'w');
    const block = Buffer.alloc(256 * 1024 * 1024, 1);
    fs.writeSync(fd, block, 0, block.length, 0);
    fs.writeFileSync(process.env.HOME + '/ready', '');
    for (;;) { fs.fsyncSync(fd); fs.writeSync(fd, block, 0, block.length, 0); }
  `);
  const id = world.run();
  await until(() => world.seen('b').length === 1);
  assert.deepEqual(world.processes('preso-no-disco'), []);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('7: step_finished está em disco antes de o passo seguinte começar', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'b' }), b: script('b', { done: 'delivered' }) }),
    scripts: {
      a: `reply({ verdict: 'done' });`,
      b: `reply({ verdict: 'done', summary: fs.readFileSync(input.run_dir + '/events.jsonl', 'utf8') });`,
    },
  });
  // strace não faz parte do ambiente; a ordem gravar → fsync é conferida em journal.test.ts.
  const id = world.run();
  await world.settled(id);
  const seenByB = (world.events(id).at(-2) as { summary: string }).summary;
  assert.match(seenByB, /"type":"step_finished","step":"a"/);
});

test('8: sem execuções', (t) => {
  const world = new World(t);
  assert.deepEqual(world.cli('status'), { code: 0, out: 'nenhuma execução\n', err: '' });
  assert.deepEqual(world.cli('status', '--json'), { code: 0, out: '[]\n', err: '' });
});

test('8: status mostra id, título, estado, passo e tempo, da mais recente para a mais antiga', async (t) => {
  const world = new World(t);
  const ids: string[] = [];
  for (const [title, verdict] of [['Primeiro', 'done'], ['Segundo', 'nada'], ['Terceiro', 'done']]) {
    world.write({ ticket: `\n# ${title}\n`, flow: single(), scripts: { a: `reply({ verdict: '${verdict}' });` } });
    const id = world.run();
    await world.settled(id);
    ids.push(id);
    await sleep(5);
  }
  const rows = JSON.parse(world.cli('status', '--json').out);
  assert.deepEqual(rows.map((r: any) => [r.id, r.title, r.state, r.step]), [
    [ids[2], 'Terceiro', 'delivered', 'a'],
    [ids[1], 'Segundo', 'failed', 'a'],
    [ids[0], 'Primeiro', 'delivered', 'a'],
  ]);
  const lines = world.cli('status').out.split('\n');
  assert.match(lines[2]!, new RegExp(`^${ids[1]} +failed \\(invalid_verdict\\) +a +há \\d+ s +Segundo$`));
});

test('8, 30: status nunca tenta pegar a trava', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `await sleep(60000);` } });
  const id = world.run();
  fs.writeFileSync(world.path('bin/flock'), '#!/bin/sh\ntouch "$HOME/usou-flock"\nexit 1\n', { mode: 0o755 });
  assert.equal(world.status(id).state, 'running');
  assert.equal(world.cli('status').code, 0);
  assert.equal(fs.existsSync(world.path('usou-flock')), false);
});

test('8: uma execução com arquivos estragados não esconde as outras', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  const [good, bad] = [world.run(), world.run()];
  await world.settled(good);
  for (const content of ['null', '{', '{}']) {
    fs.writeFileSync(world.runPath(bad, 'project.json'), content);
    const rows = JSON.parse(world.cli('status', '--json').out);
    assert.deepEqual(new Map(rows.map((r: any) => [r.id, r.state])), new Map([[good, 'delivered'], [bad, 'failed']]));
  }
});

test('argumentos errados saem com 2 e execução inexistente com 1', (t) => {
  const world = new World(t);
  for (const args of [[], ['voar'], ['run'], ['run', 'a', 'b', 'c'], ['status', '--jason'], ['status', 'a', 'b']]) {
    const result = world.cli(...args);
    assert.equal(result.code, 2, args.join(' '));
    assert.match(result.err, /uso:/);
  }
  assert.equal(world.cli('status', 'zzzzzz').code, 1);
  assert.equal(world.cli('status', '../../').code, 1);
});
