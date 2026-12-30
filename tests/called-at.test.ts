import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { flow, person, World } from './world.ts';

async function waiting(t: TestContext): Promise<[World, string]> {
  const world = new World(t).write({ flow: flow('ask', { ask: person({ again: 'ask', ok: 'delivered' }) }) });
  const id = world.run();
  assert.equal((await world.settled(id)).state, 'waiting');
  return [world, id];
}

async function delivered(t: TestContext): Promise<[World, string]> {
  const [world, id] = await waiting(t);
  const answer = world.cli('answer', id, 'ok');
  assert.equal(answer.code, 0, answer.err);
  assert.equal((await world.settled(id)).state, 'delivered');
  return [world, id];
}

/** Põe a hora do último evento em agora mais `ahead` milissegundos. Só este arquivo lê o relógio para isso. */
function setLastEvent(world: World, id: string, ahead = 0): void {
  const events = world.events(id);
  const at = new Date(Date.now() + ahead).toISOString();
  events.at(-1)!.at = at;
  // Troca o arquivo de uma vez: escrito no lugar, ele fica vazio por um instante, e o programa já aberto pode lê-lo assim.
  const fresh = world.path('events.novo');
  fs.writeFileSync(fresh, events.map((e) => JSON.stringify(e) + '\n').join(''));
  fs.renameSync(fresh, world.runPath(id, 'events.jsonl'));
}

/** Chama o comando 10 vezes com o último evento 50 ms à frente, e o programa só começa depois desse evento. */
async function refusedWhenLate(world: World, id: string, command: (i: number) => string[]): Promise<void> {
  fs.writeFileSync(world.path('late.mjs'), 'await new Promise((r) => setTimeout(r, 300));');
  const before = world.events(id).length;
  for (let i = 1; i <= 10; i++) {
    world.env.NODE_OPTIONS = `--import ${world.path('late.mjs')}`;
    const late = world.cliAsync(...command(i));
    delete world.env.NODE_OPTIONS;
    setLastEvent(world, id, 50);
    const { code, err } = await late;
    assert.equal(code, 1, `chamada ${i}: ${err}`);
    assert.match(err, /mudou agora há pouco/);
    assert.equal(world.events(id).length, before, `chamada ${i} gravou evento`);
  }
}

test('issue 18, critério 1: resposta chamada logo depois do último evento nunca é recusada pela hora', async (t) => {
  const [world, id] = await waiting(t);
  const refused: string[] = [];
  for (let i = 1; i <= 40; i++) {
    setLastEvent(world, id);
    const { code, err } = world.cli('answer', id, 'again');
    if (code !== 0) refused.push(err);
    await world.settled(id);
  }
  assert.deepEqual(refused, []);
  assert.equal(world.events(id).filter((e) => e.type === 'answered').length, 40);
});

test('issue 18, critério 1a: avaliação chamada logo depois do último evento nunca é recusada pela hora', async (t) => {
  const [world, id] = await delivered(t);
  const refused: string[] = [];
  for (let i = 1; i <= 40; i++) {
    setLastEvent(world, id);
    const { code, err } = world.cli('review', id, 'recusaria', `motivo ${i}`);
    if (code !== 0) refused.push(err);
  }
  assert.deepEqual(refused, []);
  assert.equal(world.events(id).filter((e) => e.type === 'reviewed').length, 40);
});

test('issue 18, critério 2: resposta chamada 50 ms antes do último evento continua recusada', async (t) => {
  const [world, id] = await waiting(t);
  await refusedWhenLate(world, id, () => ['answer', id, 'again']);
});

test('issue 18, critério 2a: avaliação chamada 50 ms antes do último evento continua recusada', async (t) => {
  const [world, id] = await delivered(t);
  await refusedWhenLate(world, id, (i) => ['review', id, 'recusaria', `tarde ${i}`]);
});

test('issue 18, critério 3: último evento no futuro, por relógio atrasado, não impede a resposta', async (t) => {
  const [world, id] = await waiting(t);
  setLastEvent(world, id, 3_600_000);
  const { code, err } = world.cli('answer', id, 'again');
  assert.equal(code, 0, err);
  await world.settled(id);
});
