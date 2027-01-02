import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import type { EventBody } from '../src/run/journal.ts';
import { type Facts, overallStreak, sharedStreak } from '../src/evaluation/stats.ts';
import { accepted, defect, Deliveries, noCase, refused, run, single } from './reviews.ts';

type Later = EventBody & { minute?: number };

/** Uma entrega que terminou no minuto `ended`, do projeto e do repositório dados, e o que a pessoa registrou depois. */
function of(project: string, id: string, ended: number, after: Later[] = [], repository = `/srv/${project}`): Facts {
  return run(id, single, ended - 3, [
    { type: 'step_started', step: 'build', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'build', verdict: 'done' },
    { type: 'ended', state: 'delivered' },
    ...after,
  ], project, repository);
}

test('sequência geral, critério 1: aceitas em loja, site e loja dão 3, com a lista passada fora de ordem', () => {
  const facts = [of('site', 'b', 20, [accepted(21)]), of('loja', 'a', 30, [accepted(31)]), of('loja', 'c', 10, [accepted(11)])];
  assert.deepEqual(overallStreak(facts), { streak: 3, held_by: null, projects: 2 });
});

test('sequência geral, critério 1: uma entrega sem avaliação de site entre duas aceitas de loja dá 1, e segura essa', () => {
  const facts = [of('loja', 'a', 30, [accepted(31)]), of('site', 'bbbbbb', 20), of('loja', 'c', 10, [accepted(11)])];
  assert.deepEqual(overallStreak(facts), { streak: 1, held_by: { run: 'bbbbbb' }, projects: 2 });
});

test('sequência geral, critério 1: com a lista da mais antiga para a mais nova, a conta começa pela mais nova e para na não avaliada', () => {
  const facts = [
    of('site', 'a', 5, [accepted(6)]),
    of('loja', 'b', 10, [accepted(11)]),
    of('site', 'cccccc', 20),
    of('loja', 'd', 30, [accepted(31)]),
  ];
  assert.deepEqual(overallStreak(facts), { streak: 1, held_by: { run: 'cccccc' }, projects: 2 });
});

test('sequência geral, critério 1: o mesmo nome em dois repositórios conta como dois projetos', () => {
  const facts = [of('loja', 'a', 30, [accepted(31)]), of('loja', 'b', 20, [accepted(21)], '/srv/outro')];
  assert.deepEqual(overallStreak(facts), { streak: 2, held_by: null, projects: 2 });
});

test('sequência geral, critério 2: recusa em site sem caso dá 0, e segura pelo item 5 dela', () => {
  const facts = [of('loja', 'a', 10, [accepted(11)]), of('site', 'bbbbbb', 20, [refused(21)])];
  assert.deepEqual(overallStreak(facts), { streak: 0, held_by: { run: 'bbbbbb', item: 5 }, projects: 2 });
});

test('sequência geral, critério 2: defeito em site depois do aceite dá 0, e segura pelo item 6', () => {
  const facts = [of('loja', 'a', 10, [accepted(11)]), of('site', 'bbbbbb', 20, [accepted(21), defect(22)])];
  assert.deepEqual(overallStreak(facts), { streak: 0, held_by: { run: 'bbbbbb', item: 6 }, projects: 2 });
});

test('sequência geral, critério 2: com o caso registrado, só conta a entrega de loja que terminou depois da recusa', () => {
  const facts = [
    of('loja', 'antes', 10, [accepted(11)]),
    of('site', 'bbbbbb', 20, [refused(21), noCase(5, 22)]),
    of('loja', 'depois', 30, [accepted(31)]),
  ];
  assert.deepEqual(overallStreak(facts), { streak: 1, held_by: null, projects: 2 });
});

test('sequência geral, critério 2: as aceitas de site que terminaram antes da recusa de loja não contam, mesmo com o caso registrado', () => {
  const facts = [
    of('loja', 'a', 10, [refused(40), noCase(5, 41)]),
    of('site', 'b', 20, [accepted(21)]),
    of('site', 'c', 30, [accepted(31)]),
  ];
  assert.deepEqual(overallStreak(facts), { streak: 0, held_by: null, projects: 2 });
});

test('sequência geral, critério 3: demo recusada e exemplo-frete sem avaliação não mudam a sequência de loja e site', () => {
  const facts = [
    of('loja', 'a', 10, [accepted(11)]),
    of('demo', 'd', 20, [refused(21)]),
    of('exemplo-frete', 'e', 30),
    of('site', 'b', 40, [accepted(41)]),
  ];
  assert.deepEqual(overallStreak(facts), { streak: 2, held_by: null, projects: 2 });
});

test('sequência geral, critério 3: demonstra e loja-exemplo são projetos reais e contam', () => {
  const facts = [of('demonstra', 'x', 10, [accepted(11)]), of('loja-exemplo', 'y', 20, [accepted(21)])];
  assert.deepEqual(overallStreak(facts), { streak: 2, held_by: null, projects: 2 });
});

test('sequência geral, critério 4: sem dois projetos reais não há linha geral, e uma execução sem entrega já conta como projeto', () => {
  assert.equal(sharedStreak([of('loja', 'a', 10, [accepted(11)]), of('demo', 'd', 20, [accepted(21)])]), null);
  const running = run('r', single, 1, [{ type: 'step_started', step: 'build', visit: 1, interrupted: false }], 'site', '/srv/site');
  assert.deepEqual(sharedStreak([of('loja', 'a', 10, [accepted(11)]), running]), { streak: 1, held_by: null, projects: 2 });
});

test('sequência geral, critério 4: com uma aceita em cada projeto, stats abre com a linha geral, e cada projeto mantém a sua', async (t) => {
  const world = new Deliveries(t, { name: 'loja' });
  world.review(await world.deliver(), 'aceitaria');
  fs.mkdirSync(world.path('site'));
  world.write({ project: { name: 'site', repository: 'site' } });
  world.review(await world.deliver(), 'aceitaria');
  assert.deepEqual(world.lines('stats').slice(0, 4), ['sequência geral: 2 de 10', '', 'projeto: loja', 'sequência: 1 de 10']);
  const overall = { streak: 2, target: 10, held_by: null, projects: 2 };
  assert.deepEqual(JSON.parse(world.cli('stats', '--json').out).overall, overall);
  const named = world.lines('stats', 'loja');
  assert.equal(named[0], 'projeto: loja');
  assert.ok(!named.some((line) => line.startsWith('sequência geral')));
  assert.deepEqual(JSON.parse(world.cli('stats', 'loja', '--json').out).overall, overall);
});

test('sequência geral, critério 4: com loja e demo, nem stats nem review mostram a linha geral, e o JSON traz null', async (t) => {
  const world = new Deliveries(t, { name: 'loja' });
  world.review(await world.deliver(), 'aceitaria');
  fs.mkdirSync(world.path('demo'));
  world.write({ project: { name: 'demo', repository: 'demo' } });
  const demo = await world.deliver();
  assert.ok(!world.review(demo, 'aceitaria').some((line) => line.startsWith('sequência geral')));
  assert.ok(!world.lines('stats').some((line) => line.startsWith('sequência geral')));
  assert.equal(JSON.parse(world.cli('stats', '--json').out).overall, null);
});

test('sequência geral, critério 5: aceitaria em site, com loja aceita, termina com as duas linhas', async (t) => {
  const world = new Deliveries(t, { name: 'loja' });
  world.review(await world.deliver(), 'aceitaria');
  fs.mkdirSync(world.path('site'));
  world.write({ project: { name: 'site', repository: 'site' } });
  const site = await world.deliver();
  assert.deepEqual(world.review(site, 'aceitaria').slice(-2), ['sequência: 1 de 10', 'sequência geral: 2 de 10']);
});

test('sequência geral, critério 5: recusaria em site termina com as duas linhas em 0, e a linha geral é a primeira de stats', async (t) => {
  const world = new Deliveries(t, { name: 'loja' });
  world.review(await world.deliver(), 'aceitaria');
  fs.mkdirSync(world.path('site'));
  world.write({ project: { name: 'site', repository: 'site' } });
  const site = await world.deliver();
  const held = `, até registrar o caso de ${site} #5`;
  assert.deepEqual(world.review(site, 'recusaria', 'a cor voltou').slice(-2), [`sequência: 0 de 10${held}`, `sequência geral: 0 de 10${held}`]);
  assert.equal(world.lines('stats')[0], `sequência geral: 0 de 10${held}`);
});

test('sequência geral, critério 6: com a de site recusada, a segunda linha de stats loja é a sequência dela', async (t) => {
  const world = new Deliveries(t, { name: 'loja' });
  world.review(await world.deliver(), 'aceitaria');
  fs.mkdirSync(world.path('site'));
  world.write({ project: { name: 'site', repository: 'site' } });
  world.review(await world.deliver(), 'recusaria', 'a cor voltou');
  assert.equal(world.lines('stats', 'loja')[1], 'sequência: 1 de 10');
});
