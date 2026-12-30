import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { deliverySteps, DeliveryWorld } from './deliveries.ts';
import { FIXED, write } from './proofs.ts';
import { HOME, SAVED, type SavedRuns, SavedWorld } from './saved.ts';
import { approval } from './tickets.ts';
import { CLI, script, until } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const load = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(SAVED, name), 'utf8'));
const saved = load('runs.json') as SavedRuns;
const { waiting, crashed } = saved.ids;

/** Os arquivos abertos pelo caminho, por algo que pode ter começado antes de uma mudança: nenhum sai de `src/`. */
const DOORS = ['after-crash.ts', 'board-feed.ts', 'cli.ts', 'conductor.ts', 'relay.ts', 'watch.sh'];

test('módulos, critério 7: status, pending e o quadro mostram das execuções antigas o mesmo que o motor antigo mostrou', async (t) => {
  const world = new SavedWorld(t).restore(saved);
  const expected = load('expected.json') as Record<string, object>;
  // A issue 65 pôs dois campos no `status <execução> --json`: o número do último evento e a pasta da execução. Só eles são novos.
  for (const [name, seen] of [['waiting', 2], ['crashed', 4], ['delivered', 21]] as const) {
    const key = `status ${name} --json`;
    assert.ok(key in expected && !('seen' in expected[key]!) && !('dir' in expected[key]!), key);
    expected[key] = { ...expected[key], seen, dir: `${HOME}/.local/state/ovenbird/runs/${saved.ids[name]}` };
  }
  assert.deepEqual(await world.readings(saved.ids, path.join(ROOT, 'src')), expected);
});

test('módulos, critério 8: approved leva até delivered a execução antiga que esperava', async (t) => {
  const world = new SavedWorld(t).restore(saved);
  assert.equal(world.git('rev-parse', 'main').trim(), saved.base);
  const before = world.events(waiting);
  world.approve(waiting);
  const status = await world.settled(waiting);
  assert.equal(status.state, 'delivered', status.detail);
  assert.equal(status.delivery.base, saved.base);
  assert.deepEqual(world.events(waiting).slice(0, before.length), before);
});

test('módulos, critério 9: resume retoma do passo gravado a execução antiga que caiu', async (t) => {
  const world = new SavedWorld(t).restore(saved);
  // O segundo passo só fica parado na primeira vez, que foi a da queda.
  fs.writeFileSync(world.path('seen/second-001.json'), '{}');
  const before = world.events(crashed);
  const { code, err } = world.cli('resume', crashed);
  assert.equal(code, 0, err);
  const status = await world.settled(crashed);
  assert.equal(status.state, 'delivered', status.detail);
  assert.deepEqual(fs.readdirSync(world.path('seen')).sort(), ['second-001.json', 'second-002.json', 'third-001.json']);
  const [, second] = world.seen('second');
  assert.deepEqual([second!.interrupted, second!.results.first!.verdict], [true, 'done']);
  assert.deepEqual(world.events(crashed).slice(0, before.length), before);
});

test('módulos, critério 10: os seis arquivos abertos pelo caminho estão em src/', () => {
  const files = fs.readdirSync(path.join(ROOT, 'src'));
  assert.deepEqual(DOORS.filter((name) => !files.includes(name)), []);
});

test('módulos, critério 11: com o resto do motor fora do disco, o condutor aberto prova, roda o comando de um agente e entrega', async (t) => {
  const world = new DeliveryWorld(t, {
    steps: deliverySteps({ approve: approval({ approved: 'hold' }), hold: script('hold', { done: 'write_proof' }) }),
    script: { implementer: [`const text = await run('echo do-comando'); ${write(FIXED)} answer('done', { summary: text });`] },
    scripts: { hold: `while (!fs.existsSync(home + '/siga')) await sleep(20); reply({ verdict: 'done' });` },
  });
  const engine = world.path('motor');
  for (const name of ['src', 'roles', 'package.json']) fs.cpSync(path.join(ROOT, name), path.join(engine, name), { recursive: true });
  world.program = path.join(engine, 'src/cli.ts');
  const id = await world.approved();
  await until(() => fs.readdirSync(world.path('seen')).some((name) => name.startsWith('hold-')));

  world.program = CLI;
  const others = fs.readdirSync(path.join(engine, 'src')).filter((name) => !DOORS.includes(name));
  assert.ok(others.length > 0);
  for (const name of others) fs.rmSync(path.join(engine, 'src', name), { recursive: true });
  fs.writeFileSync(world.path('siga'), '');
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered', status.detail);
  assert.match(JSON.stringify(world.events(id).filter(({ type }) => type === 'step_finished')), /do-comando/);
});
