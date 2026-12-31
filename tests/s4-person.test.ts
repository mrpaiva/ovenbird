import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { flow, kill, person, script, until, World } from './world.ts';

const asking = () =>
  flow('prove', {
    prove: script('prove', { failed: 'ask', passed: 'delivered' }),
    ask: person({ continue: 'fix', cancel: 'cancelled' }, 'Tento de novo?'),
    fix: script('fix', { done: 'after' }),
    after: script('after', { done: 'delivered' }),
  });
const scripts = {
  prove: `reply({ verdict: 'failed', summary: 'a cor não mudou' });`,
  fix: `reply({ verdict: 'done' });`,
  after: `reply({ verdict: 'done' });`,
};
async function waiting(t: import('node:test').TestContext): Promise<[World, string]> {
  const world = new World(t).write({ ticket: '# Trocar a cor\n', flow: asking(), scripts });
  const id = world.run();
  assert.equal((await world.settled(id)).state, 'waiting');
  return [world, id];
}

test('18: passo de pessoa grava asked, fica em waiting e não deixa processo vivo', async (t) => {
  const [world, id] = await waiting(t);
  assert.deepEqual(world.events(id).at(-1), {
    ...world.events(id).at(-1), type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'cancel'],
  });
  assert.deepEqual(world.processes(), []);
});

test('19: status mostra a pergunta, o resumo do passo anterior e as respostas', async (t) => {
  const [world, id] = await waiting(t);
  const { out } = world.cli('status', id);
  assert.match(out, /^estado: waiting$/m);
  assert.match(out, /^pergunta: Tento de novo\?$/m);
  assert.match(out, /^passo anterior: prove \(failed\): a cor não mudou$/m);
  assert.match(out, /^respostas possíveis: continue, cancel$/m);
  const json = world.status(id);
  assert.equal(json.question, 'Tento de novo?');
  assert.deepEqual(json.options, ['continue', 'cancel']);
  assert.equal(json.previous.summary, 'a cor não mudou');
});

test('8: as que esperam vêm primeiro, mesmo mais antigas', async (t) => {
  const [world, first] = await waiting(t);
  world.write({ flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: `reply({ verdict: 'done' });` } });
  const second = world.run();
  await world.settled(second);
  assert.deepEqual(JSON.parse(world.cli('status', '--json').out).map((r: any) => r.id), [first, second]);
});

test('20: pergunta feita há 30 dias continua em waiting e ainda aceita resposta', async (t) => {
  const [world, id] = await waiting(t);
  const old = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  const file = world.runPath(id, 'events.jsonl');
  fs.writeFileSync(file, world.events(id).map((e) => JSON.stringify({ ...e, at: old }) + '\n').join(''));
  const before = fs.readFileSync(file);
  assert.equal(world.status(id).state, 'waiting');
  assert.match(world.cli('status', id).out, /^último evento: há 30 dias$/m);
  assert.ok(fs.readFileSync(file).equals(before), 'o events.jsonl mudou');
  assert.equal(world.cli('answer', id, 'cancel').code, 0);
});

test('21: answer grava o texto, segue o destino e entrega a resposta aos passos seguintes', async (t) => {
  const [world, id] = await waiting(t);
  const result = world.cli('answer', id, 'continue', 'use o azul do tema');
  assert.equal(result.code, 0, result.err);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(world.story(id).slice(4), [
    'answered ask continue', 'step_started fix', 'step_finished fix done', 'step_started after', 'step_finished after done', 'ended delivered',
  ]);
  const at = world.events(id)[4]!.at;
  const answer = { step: 'ask', verdict: 'continue', text: 'use o azul do tema', at };
  assert.deepEqual(world.seen('fix')[0]!.answers, [answer]);
  assert.deepEqual(world.seen('after')[0]!.answers, [answer]);
  assert.deepEqual(world.seen('fix')[0]!.previous, { step: 'ask', verdict: 'continue', summary: 'use o azul do tema', data: {} });
  assert.equal(world.seen('fix')[0]!.results.prove!.summary, 'a cor não mudou');
});

test('21: cada passo recebe todas as respostas, em ordem', async (t) => {
  const world = new World(t).write({
    flow: flow('one', { one: person({ go: 'two' }), two: person({ on: 'a' }), a: script('a', { done: 'delivered' }) }), scripts: { a: scripts.fix },
  });
  const id = world.run();
  await world.settled(id);
  world.cli('answer', id, 'go', 'primeira');
  await world.settled(id);
  world.cli('answer', id, 'on', 'segunda');
  await world.settled(id);
  assert.deepEqual(world.seen('a')[0]!.answers.map((a) => [a.step, a.verdict, a.text]), [['one', 'go', 'primeira'], ['two', 'on', 'segunda']]);
});

test('21: resposta que leva a cancelled encerra a execução', async (t) => {
  const [world, id] = await waiting(t);
  assert.equal(world.cli('answer', id, 'cancel').code, 0);
  assert.equal((await world.settled(id)).state, 'cancelled');
  assert.equal(world.story(id).at(-1), 'ended cancelled');
  assert.equal(world.notices().length, 1); // Só o da pergunta: quem cancelou não precisa de aviso.
});

test('17: na execução de verdade, continue libera conserto e prova, e nova falha volta a perguntar', async (t) => {
  const limits = { max_visits: 2 };
  const world = new World(t).write({
    flow: flow('fix', {
      fix: script('fix', { done: 'prove', exhausted: 'ask' }, limits),
      prove: script('prove', { passed: 'delivered', failed: 'fix', exhausted: 'ask' }, limits),
      ask: person({ continue: 'fix', cancel: 'cancelled' }),
    }),
    scripts: { fix: `reply({ verdict: 'done' });`, prove: `reply({ verdict: 'failed', failure: 'case-' + input.visit });` },
  });
  const id = world.run();
  for (const visits of [2, 3, 4]) {
    assert.equal((await world.settled(id)).state, 'waiting');
    assert.equal(world.seen('fix').length, visits);
    assert.equal(world.seen('prove').length, visits);
    assert.equal(world.cli('answer', id, 'continue').code, 0);
  }
});

test('22: resposta não declarada sai com 1, lista as possíveis e não grava', async (t) => {
  const [world, id] = await waiting(t);
  const before = world.story(id);
  for (const verdict of ['sim', 'constructor']) {
    const result = world.cli('answer', id, verdict);
    assert.equal(result.code, 1);
    assert.match(result.err, /continue, cancel/);
  }
  assert.deepEqual(world.story(id), before);
});

test('22: execução que não espera, ou que não existe, sai com 1 e não grava', async (t) => {
  const [world, id] = await waiting(t);
  world.cli('answer', id, 'cancel');
  await world.settled(id);
  const before = world.story(id);
  assert.equal(world.cli('answer', id, 'continue').code, 1);
  assert.deepEqual(world.story(id), before);
  assert.match(world.cli('answer', 'zzzzzz', 'continue').err, /não existe/);
  assert.equal(world.cli('answer', 'zzzzzz', 'continue').code, 1);
  assert.equal(world.cli('answer', id).code, 2);
  assert.equal(world.cli('answer', id, 'a', 'b', 'c').code, 2);
});

test('22: de duas respostas ao mesmo tempo, uma é gravada e a outra sai com 1', async (t) => {
  // O fluxo volta depressa à mesma pergunta: a resposta atrasada não pode valer para a pergunta nova.
  const world = new World(t).write({
    flow: flow('ask', { ask: person({ continue: 'quick', cancel: 'cancelled' }), quick: script('quick', { done: 'ask' }) }),
    scripts: { quick: `reply({ verdict: 'done' });` },
  });
  const id = world.run();
  await world.settled(id);
  for (let round = 1; round <= 5; round++) {
    const results = await Promise.all([1, 2, 3].map((n) => world.cliAsync('answer', id, 'continue', String(n))));
    assert.deepEqual(results.map((r) => r.code).sort(), [0, 1, 1], JSON.stringify(results));
    await world.settled(id);
    assert.equal(world.events(id).filter((e) => e.type === 'answered').length, round);
  }
});

test('22: resposta chamada antes de a pergunta existir não vale para ela, por mais que demore a começar', async (t) => {
  const world = new World(t).write({
    flow: flow('ask', { ask: person({ continue: 'quick', cancel: 'cancelled' }), quick: script('quick', { done: 'ask' }) }),
    scripts: { quick: `reply({ verdict: 'done' });` },
  });
  const id = world.run();
  await world.settled(id);
  // Como numa máquina ocupada: o programa é chamado agora, mas só começa quando o arquivo aparece.
  fs.writeFileSync(world.path('late.mjs'), `import fs from 'node:fs'; while (!fs.existsSync(process.env.HOME + '/start')) await new Promise((r) => setTimeout(r, 10));`);
  world.env.NODE_OPTIONS = `--import ${world.path('late.mjs')}`;
  const late = world.cliAsync('answer', id, 'continue', 'atrasada');
  delete world.env.NODE_OPTIONS;
  assert.equal(world.cli('answer', id, 'continue', 'primeira').code, 0);
  await until(() => world.events(id).filter((e) => e.type === 'asked').length === 2);
  fs.writeFileSync(world.path('start'), '');
  const result = await late;
  assert.equal(result.code, 1);
  assert.match(result.err, /mudou agora há pouco/);
  assert.equal(world.events(id).filter((e) => e.type === 'answered').length, 1);
  assert.equal(world.cli('answer', id, 'cancel').code, 0);
});

test('23: waiting, failed e delivered avisam com o título e o motivo', async (t) => {
  const [world, id] = await waiting(t);
  const texts = () => world.notices().map((args) => args.slice(args.indexOf('--') + 1));
  assert.deepEqual(texts(), [['Trocar a cor', 'espera sua resposta: Tento de novo?; veja com ovenbird pending']]);
  world.cli('answer', id, 'continue');
  await world.settled(id);
  assert.deepEqual(texts()[1], ['Trocar a cor', 'terminou (delivered)']);
  world.write({ ticket: '# Outro\n', flow: asking(), scripts: { ...scripts, prove: `reply({ verdict: 'talvez' });` } });
  await world.settled(world.run());
  assert.equal(texts()[2]![0], 'Outro');
  assert.match(texts()[2]![1]!, /parou no passo prove \(invalid_verdict\)/);
  assert.equal(texts().length, 3);
});

test('23: condutor morto com kill -9 é avisado pelo vigia, sem segurar a trava', async (t) => {
  const world = new World(t).write({ ticket: '# Trocar a cor\n', flow: asking(), scripts: { ...scripts, prove: `await sleep(60000);` } });
  const id = world.run();
  await until(() => world.seen('prove').length === 1);
  kill(world.conductor());
  await until(() => world.notices().length === 1);
  const [title, reason] = world.notices()[0]!.slice(-2);
  assert.equal(title, 'Trocar a cor');
  assert.match(reason!, /interrupted/);
  await until(() => world.processes().length === 0);
  assert.equal(world.status(id).reason, 'interrupted');
});

test('23: condutor morto enquanto avisa não vira um aviso falso de queda', async (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: `reply({ verdict: 'done' });` },
  });
  fs.appendFileSync(world.path('bin/notify-send'), 'sleep 1\n');
  const id = world.run();
  await until(() => world.notices().length === 1);
  kill(world.conductor());
  await world.settled(id);
  for (const args of world.notices()) assert.equal(args.at(-1), 'terminou (delivered)');
});

for (const [name, body] of [
  ['falha', '#!/bin/sh\nexit 1\n'],
  ['trava', '#!/bin/sh\ntrap "" TERM\nsleep 600\n'],
  ['não existe na máquina', null],
] as const) {
  test(`23: se a notificação ${name}, o estado não muda`, async (t) => {
    const world = new World(t).write({ flow: asking(), scripts });
    if (body === null) world.onlyPrograms('node', 'sh', 'flock', 'bwrap');
    else fs.writeFileSync(world.path('bin/notify-send'), body, { mode: 0o755 });
    const id = world.run();
    await until(() => world.status(id).state === 'waiting');
    // A trava já está solta: dá para responder sem esperar o aviso terminar.
    assert.equal(world.cli('answer', id, 'continue').code, 0);
    await until(() => world.status(id).state === 'delivered');
    assert.equal(world.story(id).at(-1), 'ended delivered');
  });
}
