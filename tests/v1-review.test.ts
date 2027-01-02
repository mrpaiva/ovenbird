import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { projectStats } from '../src/evaluation/stats.ts';
import { accepted, Deliveries, delivery, measure, run, single } from './reviews.ts';
import { flow, person, World } from './world.ts';

// Uma entrega sem branch, como estas, não tem o que comparar: o aceite diz isso e conta do mesmo jeito.
const L = 'comparação: não deu para comparar: a execução não criou uma branch';

test('V1: aceitaria grava o aceite, com o texto dado, e imprime a sequência', async (t) => {
  const world = new Deliveries(t);
  const first = await world.deliver();
  assert.deepEqual(world.review(first, 'aceitaria'), ['avaliação gravada: aceitaria (#5)', L, 'sequência: 1 de 10']);
  const second = await world.deliver();
  assert.deepEqual(world.review(second, 'aceitaria', 'ficou ótima'), ['avaliação gravada: aceitaria (#5)', L, 'sequência: 2 de 10']);
  const { v, seq, type, ...rest } = world.events(second).at(-1) as any;
  assert.deepEqual([v, seq, type, rest.result, rest.text], [1, 5, 'reviewed', 'accepted', 'ficou ótima']);
});

test('V1: entrega de antes desta fatia é avaliada do mesmo jeito', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  // Uma pasta antiga é igual a uma nova sem avaliação: os eventos são os mesmos.
  assert.deepEqual(world.story(id), ['run_created', 'step_started build', 'step_finished build done', 'ended delivered']);
  world.review(id, 'aceitaria');
  assert.equal(world.status(id).review.state, 'accepted');
});

test('V2: entrega sem avaliação aparece como não avaliada e não conta', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  assert.deepEqual(world.status(id).review, { state: 'unreviewed', number: null, text: '', items: [] });
  assert.deepEqual(world.lines('stats'), ['projeto: demo', 'sequência: 0 de 10', 'entregas: 1 (1 não avaliada)', 'paradas para perguntar: 0 da última execução', `sem avaliação: ${id}`]);
});

test('V2: três aceitas e uma mais nova sem avaliação dão 3', () => {
  const { streak, held_by, deliveries } = measure(delivery('a', 10, accepted(11)), delivery('b', 20, accepted(21)), delivery('c', 30, accepted(31)), delivery('d', 40));
  assert.deepEqual([streak, held_by, deliveries], [3, null, { accepted: 3, adjusted: 0, defective: 0, refused: 0, unreviewed: ['d'], uncompared: ['c', 'b', 'a'] }]);
});

test('V3: status de uma entrega mostra a avaliação e o comando que falta', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  assert.deepEqual(world.lines('status', id).slice(-2), ['avaliação: não avaliada', `para avaliar: ovenbird review ${id} aceitaria, ou recusaria <motivo>`]);
  world.review(id, 'aceitaria', 'boa');
  assert.deepEqual(world.lines('status', id).slice(-2), ['avaliação: aceita (#5)', L]);
  assert.deepEqual(world.status(id).review, { state: 'accepted', number: 5, text: 'boa', items: [], compared: { problem: 'a execução não criou uma branch' } });
});

test('V3 V5: execução que não é uma entrega não mostra avaliação e não pode ser avaliada', async (t) => {
  const world = new World(t).write({ flow: flow('ask', { ask: person({ go: 'delivered', stop: 'cancelled' }) }) });
  const id = world.run();
  await world.settled(id);
  const refused = () => {
    assert.doesNotMatch(world.cli('status', id).out, /avalia/);
    assert.equal('review' in world.status(id), false);
    const before = world.events(id).length;
    const { code, err } = world.cli('review', id, 'aceitaria');
    assert.equal(world.events(id).length, before);
    return [code, err.trim()];
  };
  assert.deepEqual(refused(), [1, `só dá para avaliar uma entrega; a execução ${id} está waiting`]);
  world.cli('answer', id, 'stop');
  await world.settled(id);
  assert.deepEqual(refused(), [1, `só dá para avaliar uma entrega; a execução ${id} está cancelled`]);
  assert.equal(world.cli('review', 'zzzzzz', 'aceitaria').code, 1);
});

test('V5: avaliar não muda a execução, os arquivos dela nem a ordem da lista', async (t) => {
  const world = new Deliveries(t);
  const old = await world.deliver();
  await world.deliver();
  const files = () => fs.readdirSync(world.runPath(old), { recursive: true }).sort();
  const order = () => JSON.parse(world.cli('status', '--json').out).map(({ idle_seconds: _, ...row }: any) => row);
  const { seen, ...row } = world.status(old);
  const before = { files: files(), order: order(), row: { ...row, review: 0, idle_seconds: 0 } };
  world.review(old, 'aceitaria');
  const { seen: seenAfter, ...rowAfter } = world.status(old);
  assert.deepEqual({ files: files(), order: order(), row: { ...rowAfter, review: 0, idle_seconds: 0 } }, before);
  // A avaliação é um evento a mais, e só isso muda.
  assert.deepEqual([seen, seenAfter], [4, 5]);
  for (const [command, message] of [
    [['answer', old, 'done'], /não espera resposta: está delivered/],
    [['resume', old], /só dá para retomar/],
    [['cancel', old], /já terminou: delivered/],
  ] as const) {
    const { code, err } = world.cli(...command);
    assert.equal(code, 1);
    assert.match(err, message);
  }
  assert.equal(world.processes().length, 0);
});

test('V5: de dois review ao mesmo tempo, um é gravado e o outro manda ver o status', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  const results = await Promise.all(Array.from({ length: 6 }, () => world.cliAsync('review', id, 'aceitaria')));
  assert.equal(world.story(id).filter((event) => event.startsWith('reviewed')).length, 1);
  assert.equal(results.filter(({ out }) => out.startsWith('avaliação gravada')).length, 1);
  for (const { code, out, err } of results) {
    if (code === 0) assert.match(out, /^(avaliação gravada|nada mudou)/);
    else assert.match(err, /mudou agora há pouco; veja o status|já tem um condutor ou passo vivo/);
  }
});

test('V6: cada projeto tem a sua conta, e o mesmo nome em outro repositório é outro projeto', async (t) => {
  const world = new Deliveries(t);
  world.review(await world.deliver(), 'aceitaria');
  fs.mkdirSync(world.path('outro'));
  world.write({ project: { repository: 'outro' } });
  await world.deliver();
  world.write({ project: { name: 'site' } });
  await world.deliver();
  const heads = world.lines('stats').filter((line) => /^(projeto|sequência)/.test(line));
  assert.deepEqual(heads, [
    `projeto: demo (${world.path('outro')})`, 'sequência: 0 de 10', `projeto: demo (${world.path('repo')})`, 'sequência: 1 de 10', 'projeto: site', 'sequência: 0 de 10',
  ]);
  assert.deepEqual(world.lines('stats', 'site').slice(0, 2), ['projeto: site', 'sequência: 0 de 10']);
  const chosen = JSON.parse(world.cli('stats', 'demo', '--json').out).projects.map(({ project, repository }: any) => [project, repository]);
  assert.deepEqual(chosen, [['demo', world.path('outro')], ['demo', world.path('repo')]]);
  const unknown = world.cli('stats', 'loja');
  assert.deepEqual([unknown.code, unknown.err], [1, 'nenhuma execução do projeto loja\nprojetos: demo, site\n']);
});

test('V6: sem execuções, stats diz isso', (t) => {
  const world = new World(t);
  assert.equal(world.cli('stats').out, 'nenhuma execução\n');
  assert.deepEqual(JSON.parse(world.cli('stats', '--json').out).projects, []);
});

test('V6: entregas sem avaliação além de 10 viram uma contagem, com as mais novas primeiro', async (t) => {
  const world = new Deliveries(t);
  const ids: string[] = [];
  for (let i = 0; i < 11; i++) ids.unshift(await world.deliver());
  assert.equal(world.lines('stats').at(-1), `sem avaliação: ${ids.slice(0, 10).join(', ')} e mais 1`);
  world.review(ids[10]!, 'aceitaria');
  assert.equal(world.lines('stats').at(-1), `sem avaliação: ${ids.slice(0, 10).join(', ')}`);
  assert.deepEqual(world.stats().deliveries.unreviewed, ids.slice(0, 10));
});

test('V6: execução que ainda não terminou, ou foi cancelada, não é entrega', () => {
  const cancelled = run('c', single, 1, [{ type: 'ended', state: 'cancelled' }]);
  const running = run('r', single, 1, [{ type: 'step_started', step: 'build', visit: 1, interrupted: false }]);
  assert.deepEqual(measure(cancelled, running).deliveries, { accepted: 0, adjusted: 0, defective: 0, refused: 0, unreviewed: [], uncompared: [] });
  assert.deepEqual(projectStats([]), []);
});
