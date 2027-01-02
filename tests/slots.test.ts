import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parseMachine, placeOf, queueOf } from '../src/run/slots.ts';
import { flow, script, until, World } from './world.ts';

const single = () => flow('a', { a: script('a', { done: 'delivered' }) });
const QUEUE_EVENTS = ['queued', 'slot_granted', 'step_started'];

/** Segura uma vaga com um processo vivo: a entrada travada por `flock -o`, que não passa a trava ao `sleep`. */
function hold(world: World, slot: 'agent' | 'proof', name: string): ChildProcess {
  const dir = world.path('.local/state/ovenbird/slots', slot);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, '');
  return spawn('flock', ['-o', file, 'sleep', '60'], { stdio: 'ignore' });
}

/** Solta a vaga: mata o `flock` e apaga a entrada, como a execução faria. */
function free(world: World, slot: 'agent' | 'proof', name: string, child: ChildProcess): void {
  child.kill();
  fs.rmSync(world.path('.local/state/ovenbird/slots', slot, name), { force: true });
}

/** O motivo da recusa, ou uma palavra que nunca bate se o arquivo foi aceito. */
function problemOf(text: string): string {
  const parsed = parseMachine(text);
  return 'problem' in parsed ? parsed.problem : 'aceito';
}

function writeMachine(world: World, machine: object): void {
  fs.mkdirSync(world.path('.config/ovenbird'), { recursive: true });
  fs.writeFileSync(world.path('.config/ovenbird/machine.json'), JSON.stringify(machine));
}

function types(world: World, id: string): string[] {
  return fs.existsSync(world.runPath(id, 'events.jsonl')) ? world.events(id).map((event) => event.type) : [];
}

test('issue 39, critério 1: sem vaga livre, o passo espera, grava queued, e depois slot_granted antes de começar', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  const holders = [hold(world, 'proof', '000000001-outra1'), hold(world, 'proof', '000000002-outra2')];
  const id = world.run();
  await until(() => types(world, id).includes('queued'));
  assert.equal(types(world, id).includes('step_started'), false);
  free(world, 'proof', '000000001-outra1', holders[0]!);
  free(world, 'proof', '000000002-outra2', holders[1]!);
  await until(() => types(world, id).includes('step_started'));
  assert.deepEqual(types(world, id).filter((type) => QUEUE_EVENTS.includes(type)), QUEUE_EVENTS);
  await world.settled(id);
});

test('issue 39, critério 1: quem não espera não grava queued nem slot_granted', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  const id = world.run();
  await world.settled(id);
  assert.deepEqual(types(world, id).filter((type) => QUEUE_EVENTS.includes(type)), ['step_started']);
});

test('issue 39, critério 2: machine.json com um total de prova 1 deixa a segunda execução na fila', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `await sleep(60000);` } });
  writeMachine(world, { version: 1, slots: { proof: 1 } });
  const holder = hold(world, 'proof', '000000001-outra1');
  const id = world.run();
  await until(() => types(world, id).includes('queued'));
  free(world, 'proof', '000000001-outra1', holder);
  world.cli('cancel', id);
  await world.settledAlone(id);
});

test('issue 39, critério 3: machine.json inválido recusa run com 1 e o caminho, sem gravar nada', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  writeMachine(world, { version: 1, slots: { agent: 0 } });
  const result = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(result.code, 1);
  assert.equal(result.err.trim(), `${world.path('.config/ovenbird/machine.json')}: slots.agent precisa ser um inteiro de 1 a 10, e é 0`);
  assert.equal(fs.existsSync(world.path('.local/state/ovenbird/runs')), false);
});

test('issue 39, critério 5: cancelar uma execução na fila a encerra em até 5 s, sem começar o passo', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  const holders = [hold(world, 'proof', '000000001-outra1'), hold(world, 'proof', '000000002-outra2')];
  const id = world.run();
  await until(() => types(world, id).includes('queued'));
  assert.equal(world.cli('cancel', id).code, 0);
  await until(() => types(world, id).includes('ended'), 5);
  assert.equal(types(world, id).includes('step_started'), false);
  holders.forEach((child) => child.kill());
});

test('issue 39, critério 7: queueOf dá a posição de quem espera, e as vagas ocupadas', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: `reply({ verdict: 'done' });` } });
  const holders = [hold(world, 'proof', '000000001-outra1'), hold(world, 'proof', '000000002-outra2')];
  const id = world.run();
  await until(() => types(world, id).includes('queued'));
  // `status` mostra `failed (interrupted)` numa execução viva dentro desta caixa: a conta é conferida direto, com o HOME do mundo.
  const home = process.env.HOME;
  process.env.HOME = world.home;
  try {
    assert.deepEqual(queueOf('proof', id), { slot: 'proof', position: 1, busy: 2, total: 2 });
  } finally {
    process.env.HOME = home;
  }
  holders.forEach((child) => child.kill());
  fs.rmSync(world.path('.local/state/ovenbird/slots'), { recursive: true, force: true });
  await world.settledAlone(id);
});

test('issue 39, critério 3: parseMachine aceita 1 e 10, e recusa o que não é inteiro de 1 a 10 com o texto exato', () => {
  assert.deepEqual(parseMachine('{"version":1}'), { totals: { agent: 3, proof: 2 } });
  assert.deepEqual(parseMachine('{"version":1,"slots":{"agent":1,"proof":10}}'), { totals: { agent: 1, proof: 10 } });
  assert.deepEqual(parseMachine('{"version":1,"slots":{"agent":0}}'), { problem: 'slots.agent precisa ser um inteiro de 1 a 10, e é 0' });
  assert.deepEqual(parseMachine('{"version":1,"slots":{"proof":11}}'), { problem: 'slots.proof precisa ser um inteiro de 1 a 10, e é 11' });
  assert.deepEqual(parseMachine('{"version":1,"slots":{"agent":1.5}}'), { problem: 'slots.agent precisa ser um inteiro de 1 a 10, e é 1.5' });
  assert.deepEqual(parseMachine('{"version":1,"slots":{"proof":"2"}}'), { problem: 'slots.proof precisa ser um inteiro de 1 a 10, e é "2"' });
  assert.deepEqual(parseMachine('{"version":1,"slots":{"agent":null}}'), { problem: 'slots.agent precisa ser um inteiro de 1 a 10, e é null' });
  assert.match(problemOf('{'), /^não é um JSON válido: /);
  assert.deepEqual(parseMachine('[]'), { problem: 'precisa ser um objeto JSON' });
  assert.match(problemOf('{"version":1,"slots":{"tela":1}}'), /slots: campo desconhecido: tela/);
  assert.match(problemOf('{"version":1,"tela":1}'), /campo desconhecido: tela/);
  assert.match(problemOf('{"slots":{}}'), /falta o campo version/);
  assert.match(problemOf('{"version":2}'), /version precisa ser 1/);
});

test('issue 39, critério 7: placeOf conta a posição e as vagas ocupadas, também depois de diminuir o total', () => {
  assert.deepEqual(placeOf(2, 3, 2), { position: 1, busy: 2 });
  assert.deepEqual(placeOf(4, 5, 3), { position: 2, busy: 3 });
  assert.deepEqual(placeOf(2, 3, 1), { position: 2, busy: 1 });
  assert.deepEqual(placeOf(0, 1, 3), { position: 1, busy: 1 });
});
