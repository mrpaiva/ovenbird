import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { flow, script, until, World } from './world.ts';

const good = () => flow('a', { a: script('a', { done: 'delivered' }) });
const agents = () =>
  flow('plan', {
    plan: { kind: 'agent', role: 'planner', next: { planned: 'implement' } },
    implement: { kind: 'agent', role: 'implementer', next: { done: 'delivered' } },
  });

test('12: check imprime válido e sai com 0, inclusive com passos agent', (t) => {
  const world = new World(t);
  for (const value of [good(), agents()]) {
    world.write({ flow: value });
    assert.deepEqual(world.cli('check', 'flow/flow.json'), { code: 0, out: 'válido\n', err: '' });
  }
});

test('10: check sai com 1 e imprime uma linha por erro', (t) => {
  const world = new World(t).write({
    flow: flow('a', { a: script('a', { done: 'nada', ok: 'delivered' }), solto: script('s', { done: 'delivered' }) }),
  });
  const result = world.cli('check', 'flow/flow.json');
  assert.equal(result.code, 1);
  assert.equal(result.out, '');
  assert.deepEqual(result.err.trimEnd().split('\n'), [
    'passo a: next.done leva a nada, que não existe',
    'passo solto: não pode ser alcançado a partir de a',
  ]);
});

test('10: arquivo ausente ou que não é JSON sai com 1', (t) => {
  const world = new World(t).write({ flow: good() });
  fs.writeFileSync(world.path('quebrado.json'), '{');
  for (const [file, reason] of [['nada.json', /não existe/], ['quebrado.json', /não é um JSON válido/], ['flow', /é uma pasta/]] as const) {
    const result = world.cli('check', file);
    assert.equal(result.code, 1);
    assert.match(result.err, reason);
  }
  assert.equal(world.cli('check').code, 2);
});

const refusals: [string, (world: World) => void, RegExp][] = [
  ['fluxo inválido', (w) => w.write({ flow: flow('a', { a: script('a', {}) }) }), /passo a: next está vazio/],
  ['passo agent', (w) => w.write({ flow: agents() }), /passo plan: um passo agent só roda num fluxo com aprovação do ticket[^]*passo implement: um passo agent/],
  ['ticket inexistente', (w) => fs.rmSync(w.path('ticket.md')), /ticket.*não existe/],
  ['ticket vazio', (w) => w.write({ flow: good(), ticket: ' \n\n' }), /ticket está vazio/],
  ['projeto com campo desconhecido', (w) => w.write({ flow: good(), project: { cor: 'azul' } }), /projeto: campo desconhecido: cor/],
  ['projeto com outra version', (w) => w.write({ flow: good(), project: { version: 2 } }), /projeto: version/],
  ['repository que não existe', (w) => w.write({ flow: good(), project: { repository: 'nada' } }), /repository.*nada/],
  ['flow que não existe', (w) => w.write({ flow: good(), project: { flow: 'nada.json' } }), /fluxo.*nada\.json não existe/],
  ['projeto inexistente', (w) => fs.rmSync(w.path('project.json')), /projeto.*não existe/],
  ['pasta de fluxo maior que 10 MiB', (w) => {
    const size = 10 * 1024 * 1024 - fs.statSync(w.path('flow/flow.json')).size;
    fs.writeFileSync(w.path('flow/peso'), Buffer.alloc(size + 1));
  }, /passa de 10 MiB/],
];
for (const [name, spoil, reason] of refusals) {
  test(`13: run recusa ${name} e não cria pasta`, (t) => {
    const world = new World(t).write({ flow: good() });
    spoil(world);
    const result = world.cli('run', 'project.json', 'ticket.md');
    assert.equal(result.code, 1);
    assert.equal(result.out, '');
    assert.match(result.err, reason);
    const runs = world.path('.local/state/ovenbird/runs');
    assert.deepEqual(fs.existsSync(runs) ? fs.readdirSync(runs) : [], []);
  });
}

test('13: pasta de fluxo com exatamente 10 MiB é aceita', async (t) => {
  const world = new World(t).write({ flow: good() });
  const others = fs.statSync(world.path('flow/flow.json')).size;
  fs.writeFileSync(world.path('flow/steps/a.mjs'), `process.stdin.resume(); console.log('{"verdict":"done"}'); process.exit()`);
  const script = fs.statSync(world.path('flow/steps/a.mjs')).size;
  fs.writeFileSync(world.path('flow/peso'), Buffer.alloc(10 * 1024 * 1024 - others - script));
  assert.equal((await world.settled(world.run())).state, 'delivered');
});

test('14: a execução em andamento usa as cópias; a próxima usa os arquivos novos', async (t) => {
  const steps = flow('a', { a: script('a', { done: 'b' }), b: script('b', { done: 'delivered' }) });
  const world = new World(t).write({
    ticket: '# Antigo\n',
    flow: steps,
    scripts: {
      a: `while (!fs.existsSync(home + '/go')) await sleep(20); reply({ verdict: 'done' });`,
      b: `reply({ verdict: 'done', summary: 'b antigo' });`,
    },
  });
  // Um link para fora da pasta também precisa ser congelado.
  fs.writeFileSync(world.path('fora.txt'), 'antigo');
  fs.symlinkSync(world.path('fora.txt'), world.path('flow/link.txt'));
  const old = world.run();
  await until(() => world.seen('a').length === 1);
  world.write({
    ticket: '# Novo\n',
    project: { name: 'outro' },
    flow: flow('b', { b: script('b', { done: 'cancelled' }) }),
    scripts: { b: `reply({ verdict: 'done', summary: 'b novo' });` },
  });
  fs.writeFileSync(world.path('fora.txt'), 'novo');
  fs.writeFileSync(world.path('go'), '');

  assert.equal((await world.settled(old)).state, 'delivered');
  assert.equal((world.events(old).at(-2) as any).summary, 'b antigo');
  assert.equal(world.seen('b')[0]!.ticket, '# Antigo\n');
  assert.equal(world.seen('b')[0]!.project.name, 'demo');
  assert.equal(fs.readFileSync(world.runPath(old, 'flow/link.txt'), 'utf8'), 'antigo');

  const next = world.run();
  assert.equal((await world.settled(next)).state, 'cancelled');
  assert.equal((world.events(next).at(-2) as any).summary, 'b novo');
  assert.equal(world.seen('b')[1]!.ticket, '# Novo\n');
});

test('13: link em círculo na pasta do fluxo é recusado', (t) => {
  const world = new World(t).write({ flow: good() });
  fs.symlinkSync('..', world.path('flow/steps/volta'));
  assert.match(world.cli('run', 'project.json', 'ticket.md').err, /link em círculo/);
});

